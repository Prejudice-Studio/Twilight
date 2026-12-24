package api

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/prejudice-studio/twilight/internal/store"
	"go.uber.org/zap"
)

// embyAdminCacheMaxEntries 限制 embyIsAdmin 的内存缓存大小，
// 防止任意 emby_id 输入下 map 无限增长。
// 命中下用 LRU 风格的"超上限就丢最老"策略：写入时若超过上限，
// 先扫一遍把过期 entry（>5min）清掉；如仍超过上限，再丢一个最早的。
// 因为 5 分钟 TTL 已限制单条目寿命，这里用最简单的扫描淘汰即可（O(N) 但
// 仅在写入越界时触发，且 N 受 max 控制）。
const embyAdminCacheMaxEntries = 10000

// embyRetryOn5xx 把幂等的 emby 操作（GET/PUT policy/state 同步）包一层
// "5xx + 网络抖动重试 2 次"。
//
// 为什么需要：emby_sync 调度会对需要收回权限的本地用户调用 embySetUserEnabled，
// 里面走 /Users/<id>/Policy GET + POST。Emby 反代偶发 502 / 503 / connection
// reset 在生产环境很常见——一次失败就把该用户记成"failed sync"，下一轮还
// 要再失败一次，admin 看到的 dashboard 永远有"差几条没同步"。
//
// 重试策略：
//   - 仅在 ctx 没被 cancel 且 op 返回的 error 是网络层（含 "remote status
//     5XX"）时重试。
//   - 4xx 不重试：那是配置错误（用户不存在 / 权限不足），重试只会刷日志。
//   - 退避 `attempt*attempt * 300ms`：0/300/1200ms，三次合计 ~1.5s，远低
//     于 emby 反代的 30s 健康检查超时，不会拖累上层 ctx。
//   - 上限 3 次：再多也碰到的多半是真的 emby 死了，让 caller 认 failed
//     比让 scheduler 跑半小时还卡在某一个 user 上对运维更友好。
//
// 与 embySetPassword 的 retry 段是同思路（参见 embySetPassword 注释），但
// 那条更复杂（要兜密码 rollback），不能直接复用。
func embyRetryOn5xx(ctx context.Context, op func(ctx context.Context) error) error {
	const maxAttempts = 3
	var lastErr error
	for attempt := 0; attempt < maxAttempts; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(time.Duration(attempt*attempt) * 300 * time.Millisecond):
			}
		}
		err := op(ctx)
		if err == nil {
			return nil
		}
		if !embyErrorIsRetryable(err) {
			return err
		}
		lastErr = err
	}
	return lastErr
}

// embyErrorIsRetryable 区分"重试可能成功"vs"重试只会复读相同错误"。
// 5xx 与连接级错误归前者；4xx / ctx-canceled / DNS 解析失败归后者。
func embyErrorIsRetryable(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	// "remote status 5XX" 是 doJSONRequestWithTimeout 抛出来的标准格式。
	if idx := strings.Index(msg, "remote status "); idx >= 0 {
		// 取 status 后第一个数字字符判断。
		tail := msg[idx+len("remote status "):]
		if len(tail) > 0 && tail[0] == '5' {
			return true
		}
		// 4xx 显式不重试。
		return false
	}
	// 网络层 / TLS 抖动 / 连接 reset 走 net/http 原生 error string。
	low := strings.ToLower(msg)
	switch {
	case strings.Contains(low, "context canceled"), strings.Contains(low, "context deadline"):
		// ctx 已经死了，retry 也只会立刻拿到同样的 ctx err。
		return false
	case strings.Contains(low, "connection reset"),
		strings.Contains(low, "connection refused"),
		strings.Contains(low, "broken pipe"),
		strings.Contains(low, "eof"),
		strings.Contains(low, "i/o timeout"),
		strings.Contains(low, "no such host") == false && strings.Contains(low, "timeout"):
		return true
	}
	return false
}

func (a *App) embyIsAdmin(ctx context.Context, embyID string) bool {
	if embyID == "" || a.cfg().EmbyURL == "" {
		return false
	}
	now := time.Now()
	a.embyAdminMu.Lock()
	if cached, ok := a.embyAdminCache[embyID]; ok && now.Sub(cached.checked) < 5*time.Minute {
		a.embyAdminMu.Unlock()
		return cached.admin
	}
	a.embyAdminMu.Unlock()

	user, found, err := a.embyUserByID(ctx, embyID)
	if err != nil || !found {
		return false
	}
	policy := embyPolicy(user)
	isAdmin := boolish(policy["IsAdministrator"])
	a.embyAdminMu.Lock()
	a.evictEmbyAdminCacheLocked(now)
	a.embyAdminCache[embyID] = embyAdminCacheEntry{admin: isAdmin, checked: now}
	a.embyAdminMu.Unlock()
	return isAdmin
}

// evictEmbyAdminCacheLocked 必须持有 embyAdminMu 调用：
//  1. 先扫一遍淘汰过期项（>5min）
//  2. 若仍 ≥ max，丢掉 checked 最早的一项（防 OOM 兜底）
func (a *App) evictEmbyAdminCacheLocked(now time.Time) {
	if len(a.embyAdminCache) < embyAdminCacheMaxEntries {
		return
	}
	for k, v := range a.embyAdminCache {
		if now.Sub(v.checked) >= 5*time.Minute {
			delete(a.embyAdminCache, k)
		}
	}
	if len(a.embyAdminCache) < embyAdminCacheMaxEntries {
		return
	}
	var oldestKey string
	var oldestAt time.Time
	for k, v := range a.embyAdminCache {
		if oldestKey == "" || v.checked.Before(oldestAt) {
			oldestKey, oldestAt = k, v.checked
		}
	}
	if oldestKey != "" {
		delete(a.embyAdminCache, oldestKey)
	}
}

// embyHealth 统一封装 emby 健康探活：先 /System/Info/Public（无需鉴权），
// 失败再 /System/Info（带 token 鉴权），把"双段 fallback"集中一处。
// 之前同样的 if/else 分散在 admin_extra.go / handlers.go(×2) / telegram_bot.go，
// 而且每处超时各异（1.5s / 10s / 无超时）。统一后调用方只需选超时档位
// （embyHealthFast 1.5s / 默认 5s / 自定义 ctx），不再自己写 fallback。
func (a *App) embyHealth(ctx context.Context) (info map[string]any, ok bool) {
	info, err := a.embyHealthDetailed(ctx)
	return info, err == nil
}

func (a *App) embyHealthDetailed(ctx context.Context) (map[string]any, error) {
	if !a.embyConfigured() {
		return nil, fmt.Errorf("Emby not configured")
	}
	var info map[string]any
	publicErr := a.embyGet(ctx, "/System/Info/Public", &info)
	if publicErr == nil && info != nil {
		return info, nil
	}
	info = nil
	infoErr := a.embyGet(ctx, "/System/Info", &info)
	if infoErr == nil && info != nil {
		return info, nil
	}
	if publicErr != nil && infoErr != nil {
		return nil, fmt.Errorf("public info failed: %v; system info failed: %w", publicErr, infoErr)
	}
	if publicErr != nil {
		return nil, publicErr
	}
	if infoErr != nil {
		return nil, infoErr
	}
	return nil, fmt.Errorf("Emby returned empty system info")
}

// embyHealthFast 是 embyHealth 的 1.5 秒超时版本，专用于"系统首页摘要"
// 这类不能阻塞用户响应的场景。
func (a *App) embyHealthFast(parent context.Context) (map[string]any, bool) {
	ctx, cancel := context.WithTimeout(parent, 1500*time.Millisecond)
	defer cancel()
	return a.embyHealth(ctx)
}

func (a *App) requireNonEmbyAdmin(w http.ResponseWriter, r *http.Request, user store.User) bool {
	if user.Role == store.RoleAdmin {
		return false
	}
	if user.EmbyID == "" {
		return false
	}
	if a.embyIsAdmin(r.Context(), user.EmbyID) {
		zap.L().Warn("blocked sensitive operation for non-admin user with Emby admin account",
			zap.Int64("uid", user.UID), zap.String("username", user.Username), zap.String("emby_id", user.EmbyID))
		failWithCode(w, http.StatusForbidden, ErrEmbyAdminBlocked, "安全限制：您绑定的 Emby 账号具有管理员权限，但您不是系统管理员。为防止越权操作，已禁止此请求。请联系系统管理员。")
		return true
	}
	return false
}

func (a *App) blockRestrictedEmbyAdmin(w http.ResponseWriter, r *http.Request, route *Route, user store.User) bool {
	if route == nil || route.Auth == AuthAdmin || user.Role == store.RoleAdmin || user.EmbyID == "" {
		return false
	}
	if !a.embyIsAdmin(r.Context(), user.EmbyID) {
		return false
	}
	if embyAdminRestrictionAllowed(r.Method, r.URL.Path) {
		return false
	}
	zap.L().Warn("blocked request for non-admin user bound to Emby administrator",
		zap.Int64("uid", user.UID), zap.String("username", user.Username), zap.String("method", r.Method), zap.String("path", r.URL.Path))
	failWithCode(w, http.StatusForbidden, ErrEmbyAdminRestricted, "安全限制：当前系统账号不是管理员，但绑定的 Emby 账号具有管理员权限。除查看账号状态和退出登录外，所有操作已被禁止，请联系系统管理员处理。")
	return true
}

func embyAdminRestrictionAllowed(method, requestPath string) bool {
	if method == http.MethodPost && (requestPath == "/api/v1/auth/logout" || requestPath == "/api/v1/auth/logout/all") {
		return true
	}
	if method == http.MethodGet && (requestPath == "/api/v1/auth/me" || requestPath == "/api/v1/users/me") {
		return true
	}
	return false
}

func (a *App) embyUserByName(ctx context.Context, username string) (map[string]any, bool, error) {
	username = strings.TrimSpace(username)
	if username == "" {
		return nil, false, nil
	}
	const pageSize = 100
	const maxPages = 100
	lookupCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	query := url.Values{
		"NameStartsWith":         {username},
		"EnableTotalRecordCount": {"true"},
		"Limit":                  {strconv.Itoa(pageSize)},
	}
	for page := 0; page < maxPages; page++ {
		query.Set("StartIndex", strconv.Itoa(page*pageSize))
		var result struct {
			Items            []map[string]any `json:"Items"`
			TotalRecordCount int              `json:"TotalRecordCount"`
		}
		if err := a.embyGet(lookupCtx, "/Users/Query?"+query.Encode(), &result); err != nil {
			return nil, false, err
		}
		for _, user := range result.Items {
			if strings.EqualFold(asString(user["Name"]), username) {
				return user, true, nil
			}
		}
		if len(result.Items) < pageSize || (result.TotalRecordCount > 0 && (page+1)*pageSize >= result.TotalRecordCount) {
			return nil, false, nil
		}
	}
	return nil, false, fmt.Errorf("Emby username lookup exceeded %d pages", maxPages)
}

// embyUsers reads the remote user directory in bounded pages. Emby /Users can
// exceed the shared JSON response limit on larger installations, so callers
// must not fetch the entire directory in one response.
func (a *App) embyUsers(ctx context.Context) ([]map[string]any, error) {
	const pageSize = 200
	const maxPages = 500 // Bound a single operation to 100,000 remote accounts.
	query := url.Values{
		"EnableTotalRecordCount": {"true"},
		"Limit":                  {strconv.Itoa(pageSize)},
	}
	users := make([]map[string]any, 0, pageSize)
	for page := 0; page < maxPages; page++ {
		query.Set("StartIndex", strconv.Itoa(page*pageSize))
		var result struct {
			Items            []map[string]any `json:"Items"`
			TotalRecordCount int              `json:"TotalRecordCount"`
		}
		if err := a.embyGet(ctx, "/Users/Query?"+query.Encode(), &result); err != nil {
			return nil, err
		}
		users = append(users, result.Items...)
		if len(result.Items) < pageSize || (result.TotalRecordCount > 0 && len(users) >= result.TotalRecordCount) {
			return users, nil
		}
	}
	return nil, fmt.Errorf("Emby user list exceeded %d accounts", pageSize*maxPages)
}

func (a *App) embyUserByID(ctx context.Context, id string) (map[string]any, bool, error) {
	if strings.TrimSpace(id) == "" {
		return nil, false, nil
	}
	var user map[string]any
	if err := a.embyGet(ctx, "/Users/"+urlPathEscape(id), &user); err != nil {
		if strings.Contains(err.Error(), "remote status 404") {
			return nil, false, nil
		}
		return nil, false, err
	}
	return user, true, nil
}

func (a *App) embyCreateUser(ctx context.Context, username, password string) (map[string]any, error) {
	var created map[string]any
	if err := a.embyPost(ctx, "/Users/New", map[string]any{"Name": username}, &created); err != nil {
		return nil, err
	}
	id := asString(created["Id"])
	if id == "" {
		return nil, fmt.Errorf("Emby did not return a user id")
	}
	// 新建账号在 Emby 端带着默认策略（通常允许下载 / 转码等）。收紧失败时不能留下
	// 这个权限过宽的账号：先按 5xx 重试，仍失败就删掉新账号并回错，让调用方整体失败。
	if err := embyRetryOn5xx(ctx, func(c context.Context) error {
		return a.embyUpdatePolicy(c, id, func(policy map[string]any) {})
	}); err != nil {
		cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		if delErr := a.embyDelete(cleanupCtx, "/Users/"+urlPathEscape(id)); delErr != nil {
			zap.L().Error("failed to delete Emby user after policy hardening failure",
				zap.String("emby_user_id", id), zap.String("error", redactSensitiveText(delErr.Error())))
		}
		return nil, fmt.Errorf("apply Emby policy for new user: %w", err)
	}
	if password != "" {
		if err := a.embySetPassword(ctx, id, password); err != nil {
			_ = a.embyDelete(ctx, "/Users/"+urlPathEscape(id))
			return nil, err
		}
	}
	return created, nil
}

func (a *App) embySetPassword(ctx context.Context, userID, password string) error {
	// embySetPassword 是 Emby 标准两步：① ResetPassword=true 把账号清空成"无密码"
	// ② NewPw 写新密码。② 一旦失败（context deadline、Emby 5xx、网络抖动），账号
	// 会停留在"任何人 LoginByName 都能进"的危险状态。
	//
	// 这里加最小可用的回滚/重试：
	//   - password=="" 走 ResetPassword 单步即可，无需第二步。
	//   - password != ""：① 成功后 ② 用独立 ctx + 重试（最多 3 次，指数退避）
	//     执行；如全部失败，再 fallback 走"用一个不可登陆的强随机密码挡门"
	//     避免账号停在无密码状态，最后把原始错误返回给调用方。
	if err := a.embyPost(ctx, "/Users/"+urlPathEscape(userID)+"/Password", map[string]any{"ResetPassword": true}, nil); err != nil {
		return err
	}
	if password == "" {
		return nil
	}
	setPw := func(opCtx context.Context, pw string) error {
		return a.embyPost(opCtx, "/Users/"+urlPathEscape(userID)+"/Password", map[string]any{"CurrentPw": "", "NewPw": pw}, nil)
	}
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				lastErr = ctx.Err()
			case <-time.After(time.Duration(attempt*attempt) * 200 * time.Millisecond):
			}
		}
		if err := setPw(ctx, password); err != nil {
			lastErr = err
			continue
		}
		return nil
	}
	// 兜底：尝试用一个强随机密码堵住"无密码窗口"。这一步独立于调用方 ctx：
	// 即便外层 ctx 已经 cancel，也尽力关门，再把原 lastErr 返回给调用方。
	guardCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	guardPw := randomCode(32)
	if err := setPw(guardCtx, guardPw); err != nil {
		zap.L().Error("emby password rollback failed; account may be left without a password",
			zap.String("emby_user_id", userID),
			zap.String("guard_error", redactSensitiveText(err.Error())),
			zap.String("origin_error", redactSensitiveText(lastErr.Error())),
		)
	} else {
		zap.L().Warn("emby password write failed; account locked with random guard password",
			zap.String("emby_user_id", userID),
			zap.String("origin_error", redactSensitiveText(lastErr.Error())),
		)
	}
	return lastErr
}

func (a *App) embyUpdatePolicy(ctx context.Context, userID string, update func(map[string]any)) error {
	user, found, err := a.embyUserByID(ctx, userID)
	if err != nil {
		return err
	}
	if !found {
		return fmt.Errorf("Emby user not found")
	}
	policy := map[string]any{}
	if existing, ok := user["Policy"].(map[string]any); ok {
		for key, value := range existing {
			policy[key] = value
		}
	}
	update(policy)
	embyHardenManagedPolicy(policy)
	var ignored map[string]any
	return a.embyPost(ctx, "/Users/"+urlPathEscape(userID)+"/Policy", policy, &ignored)
}

func (a *App) embySetUserEnabled(ctx context.Context, userID string, enabled bool) error {
	return a.embyUpdatePolicy(ctx, userID, func(policy map[string]any) {
		policy["IsDisabled"] = !enabled
	})
}

// embyDeleteUser 从 Emby 删除指定用户。仅用于调度任务清理未绑定 Web 的孤立 Emby 账号。
func (a *App) embyDeleteUser(ctx context.Context, userID string) error {
	return a.embyDelete(ctx, "/Users/"+url.PathEscape(userID))
}

// embyApplyEnabledState 启停 Emby 后把状态镜像回本地 EmbyDisabled，让用户列表无需逐行
// 查 Emby 即可展示真实的 Emby 启停。uid 已知时走 O(1) 的 UpdateUser，刻意不用按 EmbyID
// 的线性扫描，避免在批量/调度场景退化成 O(n^2)。远端失败时不写镜像（保持旧值）。
func (a *App) embyApplyEnabledState(ctx context.Context, uid int64, embyID string, enabled bool) error {
	if err := a.embySetUserEnabled(ctx, embyID, enabled); err != nil {
		return err
	}
	a.mirrorEmbyDisabled(uid, !enabled)
	return nil
}

// mirrorEmbyDisabled 仅在值变化时回写 EmbyDisabled，避免无谓写盘。
//
// 同时维护 EmbyAutoDisabled（「这次停用是系统按 Web 状态做的」）：
//   - 启用：清掉标记；
//   - 停用：若本地已是「管理员单独封禁」（已停用且无标记），保持无标记，封禁优先；
//     否则按当下 Web 状态判断——Web 已停用或已过期即为系统停用，Web 正常则视为
//     管理员单独封禁 Emby。Emby 状态对账只会重新启用带标记的账号。
func (a *App) mirrorEmbyDisabled(uid int64, disabled bool) {
	if uid == 0 {
		return
	}
	cur, ok := a.store().User(uid)
	if !ok {
		return
	}
	auto := false
	if disabled {
		manualBan := cur.EmbyDisabled && !cur.EmbyAutoDisabled
		auto = !manualBan && embyShouldDisableForWebState(cur)
	}
	if cur.EmbyDisabled == disabled && cur.EmbyAutoDisabled == auto {
		return
	}
	updated, err := a.store().UpdateUser(uid, func(u *store.User) error {
		u.EmbyDisabled = disabled
		u.EmbyAutoDisabled = auto
		return nil
	})
	if err != nil {
		return
	}
	action := "emby_state_enabled"
	reason := "state_reconciled"
	if disabled {
		action = "emby_state_disabled"
		if auto {
			reason = "web_account_disabled_or_expired"
		} else {
			reason = "manual_emby_disable"
		}
	} else if cur.EmbyAutoDisabled {
		reason = "web_account_restored"
	}
	a.auditSystem("system", action, updated.UID, map[string]any{
		"emby_disabled": disabled,
		"automatic":     auto,
		"reason":        reason,
		"previous":      cur.EmbyDisabled,
	})
}

func (a *App) disableRemoteEmbyForWebState(ctx context.Context, u store.User) (bool, error) {
	if strings.TrimSpace(u.EmbyID) == "" || !embyShouldDisableForWebState(u) || strings.TrimSpace(a.cfg().EmbyURL) == "" {
		return false, nil
	}
	if err := a.embySetUserEnabled(ctx, u.EmbyID, false); err != nil {
		return false, err
	}
	a.mirrorEmbyDisabled(u.UID, true)
	// 换绑期间由本流程停用、且停用前 Emby 是开着的：记下来，换绑完成时只恢复这种账号。
	// 换绑前就被管理员单独封禁（EmbyDisabled=true）的 Emby 不打标记，完成后保持封禁。
	if u.RebindingInProgress && !u.EmbyDisabled {
		if err := a.store().MarkRebindEmbySuspended(u.UID, u.RebindingSince); err != nil {
			zap.L().Warn("mark rebind emby suspension failed", zap.Int64("uid", u.UID), zap.Error(err))
		}
	}
	return true, nil
}

// embyShouldDisableForWebState：Web 停用、到期，或 Telegram 换绑尚未完成时，远端 Emby
// 必须处于停用状态。
func embyShouldDisableForWebState(u store.User) bool {
	return !u.Active || embyAccessExpired(u) || u.RebindingInProgress
}

func (a *App) embyDisableUserForUnbind(ctx context.Context, userID string) (bool, error) {
	if strings.TrimSpace(userID) == "" {
		return false, nil
	}
	user, found, err := a.embyUserByID(ctx, userID)
	if err != nil {
		return false, err
	}
	if !found {
		return false, nil
	}
	policy := map[string]any{}
	if existing, ok := user["Policy"].(map[string]any); ok {
		for key, value := range existing {
			policy[key] = value
		}
	}
	policy["IsDisabled"] = true
	embyHardenManagedPolicy(policy)
	var ignored map[string]any
	if err := a.embyPost(ctx, "/Users/"+urlPathEscape(userID)+"/Policy", policy, &ignored); err != nil {
		return false, err
	}
	return true, nil
}

// embyShouldEnableUser 是所有“启用 Emby”路径的共同闸门。换绑未完成的账号一律不放开：
// 管理员手动启用、签到自动续期、绑定/开通 Emby 都不能绕过“先完成 Telegram 绑定”。
func (a *App) embyShouldEnableUser(u store.User) bool {
	return u.Active && !embyAccessExpired(u) && !u.RebindingInProgress
}

func embyAccessExpired(u store.User) bool {
	// 管理员与白名单不受到期约束（check_expired 同样跳过他们）。升级为白名单时
	// 旧的有限 ExpiredAt 会原样留下，若这里不排除，emby_sync / 管理员刷新 / 对账
	// 会把他们的 Emby 停掉。
	if u.Role == store.RoleAdmin || u.Role == store.RoleWhitelist {
		return false
	}
	return u.EmbyID != "" && u.ExpiredAt > 0 && !expiryIsPermanent(u.ExpiredAt) && u.ExpiredAt < time.Now().Unix()
}

func validateStrongPassword(password, label string) (bool, string) {
	if password == "" {
		return false, "missing " + label
	}
	if len(password) < 8 {
		return false, label + " must be at least 8 characters"
	}
	if len(password) > 128 {
		return false, label + " is too long"
	}
	hasLower, hasUpper, hasDigit := false, false, false
	for _, r := range password {
		switch {
		case r >= 'a' && r <= 'z':
			hasLower = true
		case r >= 'A' && r <= 'Z':
			hasUpper = true
		case r >= '0' && r <= '9':
			hasDigit = true
		}
	}
	if !hasLower || !hasUpper || !hasDigit {
		return false, label + " must include lowercase, uppercase and digits"
	}
	return true, ""
}

// embyRemoteIsAdministrator 报告远端 Emby 用户是否为服务器管理员。管理员账号不能被
// 同步任务按名称自动认领，也不能被孤儿清理删除。
func embyRemoteIsAdministrator(user map[string]any) bool {
	policy, _ := user["Policy"].(map[string]any)
	return boolish(policy["IsAdministrator"])
}
