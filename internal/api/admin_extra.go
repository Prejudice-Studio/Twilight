package api

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/prejudice-studio/twilight/internal/security"
	"github.com/prejudice-studio/twilight/internal/store"
	"go.uber.org/zap"
)

const (
	adminClearEmailsConfirmMessage = "请输入确认短语 " + confirmClearAllEmails + " 后再执行"
	adminClearEmailsSuccessMessage = "user emails cleared"
)

func (a *App) handleEmbySyncV2(w http.ResponseWriter, r *http.Request, _ Params) {
	updated := 0
	missing := []map[string]any{}
	if a.requireEmbyConfigured(w) {
		return
	}
	remote, err := a.embyUsers(r.Context())
	if err != nil {
		zap.L().Warn("admin Emby users list failed", zap.String("error", redactSensitiveText(err.Error())))
		failEmbyUpstream(w, http.StatusBadGateway, ErrEmbyRemoteUsersFailed, "读取 Emby 用户列表失败", err)
		return
	}
	remoteByID := map[string]map[string]any{}
	for _, user := range remote {
		if id := asString(user["Id"]); id != "" {
			remoteByID[id] = user
		}
	}
	for _, u := range a.store().UsersWithEmby() {
		remoteUser, exists := remoteByID[u.EmbyID]
		if !exists {
			missing = append(missing, map[string]any{"uid": u.UID, "username": u.Username, "emby_id": u.EmbyID})
			continue
		}
		name := asString(remoteUser["Name"])
		if name != "" && name != u.EmbyUsername {
			if _, err := a.store().UpdateUser(u.UID, func(u *store.User) error { u.EmbyUsername = name; return nil }); err == nil {
				updated++
			}
		}
	}
	a.audit(r, "emby_sync", "admin", 0, map[string]any{"updated": updated, "missing": len(missing)})
	ok(w, "sync complete", map[string]any{"success": updated, "failed": len(missing), "errors": missing, "updated": updated, "missing": missing})
}

func (a *App) handleEmbyActivity(w http.ResponseWriter, r *http.Request, _ Params) {
	limit := clamp(queryInt(r, "limit", 50), 1, 200)
	if a.requireEmbyConfigured(w) {
		return
	}
	var payload map[string]any
	if err := a.embyGet(r.Context(), "/System/ActivityLog/Entries?StartIndex=0&Limit="+strconv.Itoa(limit), &payload); err != nil {
		failWithCode(w, http.StatusBadGateway, ErrEmbyRemoteActivityFail, "读取 Emby 活动日志失败，请稍后重试或检查上游 Emby 状态")
		return
	}
	if items, okItems := payload["Items"]; okItems {
		ok(w, "OK", items)
		return
	}
	ok(w, "OK", payload)
}

func (a *App) handleAdminEmbyUsersV2(w http.ResponseWriter, r *http.Request, _ Params) {
	if a.requireEmbyConfigured(w) {
		return
	}
	page := clamp(queryInt(r, "page", 1), 1, 1000000)
	perPage := clamp(queryInt(r, "per_page", 50), 1, 200)
	search := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("search")))
	linkFilter := strings.TrimSpace(r.URL.Query().Get("link"))
	attributeFilter := strings.TrimSpace(r.URL.Query().Get("attribute"))
	remote, err := a.embyUsers(r.Context())
	if err != nil {
		zap.L().Warn("admin Emby users list failed", zap.String("error", redactSensitiveText(err.Error())))
		failEmbyUpstream(w, http.StatusBadGateway, ErrEmbyRemoteUsersFailed, "读取 Emby 用户列表失败", err)
		return
	}
	// 本视图只关心 Emby 绑定关系：已绑定用户用于映射 local_user，未出现在
	// 远端列表里的已绑定用户即孤儿。无关的纯 Web 账号不参与，无需整份克隆。
	users := a.store().UsersWithEmby()
	localByEmbyID := make(map[string]store.User, len(users))
	for _, u := range users {
		localByEmbyID[u.EmbyID] = u
	}
	embyUsers := make([]map[string]any, 0, len(remote))
	seen := map[string]bool{}
	totalLinked := 0
	for _, eu := range remote {
		id := asString(eu["Id"])
		name := asString(eu["Name"])
		seen[id] = true
		policy := embyPolicy(eu)
		local := any(nil)
		status := "unlinked"
		if u, okUser := localByEmbyID[id]; okUser {
			totalLinked++
			local = map[string]any{"uid": u.UID, "username": u.Username, "telegram_id": nullableInt(u.TelegramID), "active": u.Active, "role": u.Role}
			status = "synced"
			if u.EmbyUsername != "" && !strings.EqualFold(u.EmbyUsername, name) {
				status = "name_mismatch"
			}
		}
		item := map[string]any{
			"emby_id": id, "emby_name": name, "has_password": eu["HasPassword"],
			"is_admin": boolish(policy["IsAdministrator"]), "is_disabled": boolish(policy["IsDisabled"]), "is_hidden": boolish(policy["IsHidden"]),
			"last_login": emptyNil(asString(eu["LastLoginDate"])), "last_activity": emptyNil(firstNonEmpty(asString(eu["LastActivityDate"]), asString(eu["DateLastActivity"]))),
			"local_user": local, "sync_status": status,
		}
		if !adminEmbyUserMatches(item, search, linkFilter, attributeFilter) {
			continue
		}
		embyUsers = append(embyUsers, item)
	}
	orphans := []map[string]any{}
	for _, u := range users {
		if u.EmbyID != "" && !seen[u.EmbyID] {
			orphans = append(orphans, map[string]any{"uid": u.UID, "username": u.Username, "emby_id": u.EmbyID, "telegram_id": nullableInt(u.TelegramID)})
		}
	}
	totalFiltered := len(embyUsers)
	start := (page - 1) * perPage
	if start > totalFiltered {
		start = totalFiltered
	}
	end := min(start+perPage, totalFiltered)
	pageUsers := embyUsers[start:end]
	if pageUsers == nil {
		pageUsers = []map[string]any{}
	}
	allOrphans := len(orphans)
	orphanPage := clamp(queryInt(r, "orphan_page", 1), 1, 1000000)
	orphanPerPage := clamp(queryInt(r, "orphan_per_page", 300), 1, 300)
	pageOrphans := orphans
	orphanPages := 0
	orphanPages = pages(allOrphans, orphanPerPage)
	orphanStart := (orphanPage - 1) * orphanPerPage
	if orphanStart > allOrphans {
		orphanStart = allOrphans
	}
	orphanEnd := min(orphanStart+orphanPerPage, allOrphans)
	pageOrphans = orphans[orphanStart:orphanEnd]
	if pageOrphans == nil {
		pageOrphans = []map[string]any{}
	}
	ok(w, "OK", map[string]any{
		"emby_users": pageUsers, "users": pageUsers, "orphans": pageOrphans,
		"total": totalFiltered, "total_emby": len(remote), "total_linked": totalLinked, "total_orphans": allOrphans,
		"page": page, "per_page": perPage, "pages": pages(totalFiltered, perPage),
		"orphan_page": orphanPage, "orphan_per_page": orphanPerPage, "orphan_pages": orphanPages,
	})
}

func adminEmbyUserMatches(item map[string]any, search, linkFilter, attributeFilter string) bool {
	if search != "" {
		haystack := strings.ToLower(strings.Join([]string{
			asString(item["emby_id"]), asString(item["emby_name"]),
			asString(item["last_login"]), asString(item["last_activity"]),
		}, " "))
		if local, ok := item["local_user"].(map[string]any); ok {
			haystack += " " + strings.ToLower(strings.Join([]string{asString(local["username"]), asString(local["uid"]), asString(local["telegram_id"])}, " "))
		}
		if !strings.Contains(haystack, search) {
			return false
		}
	}
	linked := item["local_user"] != nil
	if linkFilter == "linked" && !linked || linkFilter == "unlinked" && linked || linkFilter == "name_mismatch" && asString(item["sync_status"]) != "name_mismatch" {
		return false
	}
	switch attributeFilter {
	case "admin":
		return boolish(item["is_admin"])
	case "disabled":
		return boolish(item["is_disabled"])
	case "hidden":
		return boolish(item["is_hidden"])
	}
	return true
}

func (a *App) handleEmbyBroadcast(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	text := stringValue(payload, "text")
	if text == "" {
		failWithCode(w, http.StatusBadRequest, ErrEmbyBroadcastTextEmpty, "请填写广播消息内容")
		return
	}
	header := firstNonEmpty(stringValue(payload, "header"), "通知")
	userIDs := map[string]bool{}
	for _, id := range stringSlice(payload["user_ids"]) {
		userIDs[id] = true
	}
	sessions, err := a.embySessionsSnapshot(r.Context(), false)
	if err != nil {
		failWithCode(w, http.StatusBadGateway, ErrEmbyRemoteSessionsFail, "读取 Emby 会话失败，请稍后重试或检查上游 Emby 状态")
		return
	}
	sent := 0
	failedItems := []map[string]any{}
	for _, session := range sessions {
		userID := asString(session["UserId"])
		if len(userIDs) > 0 && !userIDs[userID] {
			continue
		}
		sid := asString(session["Id"])
		if sid == "" {
			continue
		}
		var ignored map[string]any
		err := a.embyPost(r.Context(), "/Sessions/"+urlPathEscape(sid)+"/Message", map[string]any{"Header": header, "Text": text, "TimeoutMs": 10000}, &ignored)
		if err != nil {
			failedItems = append(failedItems, map[string]any{"session_id": sid, "error": "远端会话消息发送失败"})
			continue
		}
		sent++
	}
	a.audit(r, "emby_broadcast", "admin", 0, map[string]any{"sent_count": sent, "failed_count": len(failedItems)})
	ok(w, "broadcast complete", map[string]any{"sent_count": sent, "failed": failedItems})
}

func (a *App) handleEmbyConnectivityTest(w http.ResponseWriter, r *http.Request, _ Params) {
	embyURL := strings.TrimSpace(a.cfg().EmbyURL)
	configuredURL := embyURL != ""
	configuredToken := strings.TrimSpace(a.cfg().EmbyToken) != ""
	configMessage := func(present bool) string {
		if present {
			return "已配置"
		}
		return "未配置"
	}
	tests := []map[string]any{
		{"name": "configuration_url", "label": "Emby 地址配置", "success": configuredURL, "message": configMessage(configuredURL)},
		{"name": "configuration_token", "label": "API Token 配置", "success": configuredToken, "message": configMessage(configuredToken)},
	}
	// overall 判定的是"能不能用"而不是"有没有填"：缺 Token 时需要鉴权的探测无法
	// 进行，整体仍然是失败。但服务器信息探测不依赖 Token，必须照旧执行——否则页面
	// 只看到两个配置项，既验证不了地址有效性，也读不到版本和状态。
	overall := configuredURL && configuredToken
	status := "not_configured"
	var info map[string]any
	if configuredURL {
		// /System/Info/Public 是免鉴权端点，只填了 URL 也能确认地址真的指向一个
		// Emby，并把服务器名称、版本、系统读出来给管理页展示。
		start := time.Now()
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		var err error
		if configuredToken {
			var got map[string]any
			got, err = a.embyHealthDetailed(ctx)
			info = safeEmbyServerInfo(got)
		} else {
			var got map[string]any
			got, err = a.embyHealthAt(ctx, embyURL)
			info = safeEmbyServerInfo(got)
		}
		cancel()
		success := err == nil && info != nil
		overall = overall && success
		message := "OK"
		category := ""
		switch {
		case err != nil:
			zap.L().Warn("admin Emby server info probe failed", zap.String("error", redactSensitiveText(err.Error())))
			failure := classifyEmbyError(err)
			message = failure.Label + "：" + failure.Message
			category = failure.Category
		case info == nil:
			message = "Emby 返回空的服务器信息"
			category = "empty_response"
		}
		if success {
			status = "online"
		} else {
			status = "unreachable"
		}
		tests = append(tests, map[string]any{"name": "backend_server_info", "label": "服务器信息", "success": success, "latency_ms": time.Since(start).Milliseconds(), "message": message, "error_category": category})

		if !configuredToken {
			tests = append(tests, map[string]any{
				"name":           "api_validity",
				"label":          "API 有效性",
				"success":        false,
				"message":        "Emby API Token 未配置，无法验证 API 有效性",
				"error_category": "not_configured",
			})
			for _, skipped := range []struct{ name, label string }{
				{"backend_users", "用户列表"},
				{"backend_libraries", "媒体库列表"},
			} {
				tests = append(tests, map[string]any{
					"name":           skipped.name,
					"label":          skipped.label,
					"success":        false,
					"message":        "Emby API Token 未配置，跳过需要鉴权的探测",
					"error_category": "not_configured",
				})
			}
		} else {
			start := time.Now()
			var authenticatedInfo map[string]any
			ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
			apiErr := a.embyGet(ctx, "/System/Info", &authenticatedInfo)
			cancel()
			apiValid := apiErr == nil && authenticatedInfo != nil && asString(authenticatedInfo["Version"]) != ""
			apiMessage := "OK"
			apiCategory := ""
			if apiErr != nil {
				zap.L().Warn("admin Emby API validity probe failed", zap.String("error", redactSensitiveText(apiErr.Error())))
				failure := classifyEmbyError(apiErr)
				apiMessage = failure.Label + "：" + failure.Message
				apiCategory = failure.Category
			} else if !apiValid {
				apiMessage = "Emby API 未返回有效的服务器信息"
				apiCategory = "empty_response"
			}
			overall = overall && apiValid
			tests = append(tests, map[string]any{"name": "api_validity", "label": "API 有效性", "success": apiValid, "latency_ms": time.Since(start).Milliseconds(), "message": apiMessage, "error_category": apiCategory})

			start = time.Now()
			var users struct {
				Items            []map[string]any `json:"Items"`
				TotalRecordCount int              `json:"TotalRecordCount"`
			}
			ctx, cancel = context.WithTimeout(r.Context(), 8*time.Second)
			usersErr := a.embyGet(ctx, "/Users/Query?EnableTotalRecordCount=true&Limit=1", &users)
			cancel()
			usersOK := usersErr == nil
			overall = overall && usersOK
			usersMessage := "OK"
			usersCategory := ""
			if usersErr != nil {
				zap.L().Warn("admin Emby users probe failed", zap.String("error", redactSensitiveText(usersErr.Error())))
				failure := classifyEmbyError(usersErr)
				usersMessage = failure.Label + "：" + failure.Message
				usersCategory = failure.Category
			}
			userCount := users.TotalRecordCount
			if userCount == 0 {
				userCount = len(users.Items)
			}
			tests = append(tests, map[string]any{"name": "backend_users", "label": "用户列表", "success": usersOK, "latency_ms": time.Since(start).Milliseconds(), "message": usersMessage, "error_category": usersCategory, "count": userCount})

			start = time.Now()
			var libraries []map[string]any
			ctx, cancel = context.WithTimeout(r.Context(), 8*time.Second)
			libraryErr := a.embyGet(ctx, "/Library/VirtualFolders", &libraries)
			cancel()
			libraryOK := libraryErr == nil
			overall = overall && libraryOK
			libraryMessage := "OK"
			libraryCategory := ""
			if libraryErr != nil {
				zap.L().Warn("admin Emby libraries probe failed", zap.String("error", redactSensitiveText(libraryErr.Error())))
				failure := classifyEmbyError(libraryErr)
				libraryMessage = failure.Label + "：" + failure.Message
				libraryCategory = failure.Category
			}
			tests = append(tests, map[string]any{"name": "backend_libraries", "label": "媒体库列表", "success": libraryOK, "latency_ms": time.Since(start).Milliseconds(), "message": libraryMessage, "error_category": libraryCategory, "count": len(libraries)})
		}

		for candidateIndex, candidate := range a.embyBackendLocalProbeCandidates() {
			start = time.Now()
			ctx, cancel = context.WithTimeout(r.Context(), 4*time.Second)
			localInfo, localErr := a.embyHealthAt(ctx, candidate)
			cancel()
			localOK := localErr == nil
			localMessage := "OK"
			localCategory := ""
			if localErr != nil {
				zap.L().Warn("admin Emby local probe failed", zap.Int("candidate", candidateIndex+1), zap.String("error", redactSensitiveText(localErr.Error())))
				failure := classifyEmbyError(localErr)
				localMessage = failure.Label + "：" + failure.Message
				localCategory = failure.Category
			}
			tests = append(tests, map[string]any{
				"name":           fmt.Sprintf("backend_local_%d", candidateIndex+1),
				"label":          fmt.Sprintf("本机候选 #%d", candidateIndex+1),
				"success":        localOK,
				"latency_ms":     time.Since(start).Milliseconds(),
				"message":        localMessage,
				"error_category": localCategory,
				"server":         firstNonEmpty(asString(localInfo["ServerName"]), asString(localInfo["Name"])),
				"version":        asString(localInfo["Version"]),
			})
		}
	}
	ok(w, "OK", map[string]any{
		"success":     overall,
		"tests":       tests,
		"overall":     overall,
		"emby_url":    embyURL,
		"status":      status,
		"server_info": info,
	})
}

func safeEmbyServerInfo(info map[string]any) map[string]any {
	if info == nil {
		return nil
	}
	return map[string]any{
		"name":    firstNonEmpty(asString(info["ServerName"]), asString(info["Name"])),
		"version": asString(info["Version"]),
		"os":      firstNonEmpty(asString(info["OperatingSystemDisplayName"]), asString(info["OperatingSystem"])),
		"id":      asString(info["Id"]),
	}
}

func (a *App) embyBackendLocalProbeCandidates() []string {
	configured := normalizeProbeURL(a.cfg().EmbyURL)
	candidates := []string{"http://127.0.0.1:8096", "http://localhost:8096"}
	out := make([]string, 0, len(candidates))
	seen := map[string]bool{}
	for _, candidate := range candidates {
		normalized := normalizeProbeURL(candidate)
		if normalized == "" || normalized == configured || seen[normalized] {
			continue
		}
		seen[normalized] = true
		out = append(out, normalized)
	}
	return out
}

func (a *App) embyHealthAt(ctx context.Context, base string) (map[string]any, error) {
	target, err := validateEmbyURL(base)
	if err != nil {
		return nil, err
	}
	var info map[string]any
	publicErr := getJSON(ctx, target+"/System/Info/Public", a.embyHeaders(), &info)
	if publicErr == nil && info != nil {
		return info, nil
	}
	info = nil
	infoErr := getJSON(ctx, target+"/System/Info", a.embyHeaders(), &info)
	if infoErr == nil && info != nil {
		return info, nil
	}
	if publicErr != nil && infoErr != nil {
		return nil, publicErr
	}
	if publicErr != nil {
		return nil, publicErr
	}
	if infoErr != nil {
		return nil, infoErr
	}
	return nil, context.Canceled
}

func (a *App) handleEmbyCleanupOrphans(w http.ResponseWriter, r *http.Request, _ Params) {
	if a.requireEmbyConfigured(w) {
		return
	}
	remote, err := a.embyUsers(r.Context())
	if err != nil {
		zap.L().Warn("admin Emby users list failed", zap.String("error", redactSensitiveText(err.Error())))
		failEmbyUpstream(w, http.StatusBadGateway, ErrEmbyRemoteUsersFailed, "读取 Emby 用户列表失败", err)
		return
	}
	remoteIDs := map[string]bool{}
	for _, eu := range remote {
		remoteIDs[asString(eu["Id"])] = true
	}
	cleaned := []map[string]any{}
	for _, u := range a.store().UsersWithEmby() {
		if remoteIDs[u.EmbyID] {
			continue
		}
		oldID := u.EmbyID
		updated, err := a.store().UpdateUser(u.UID, func(u *store.User) error { u.EmbyID = ""; u.EmbyUsername = ""; return nil })
		if err == nil {
			cleaned = append(cleaned, map[string]any{"uid": updated.UID, "username": updated.Username, "old_emby_id": oldID})
		}
	}
	a.audit(r, "emby_cleanup_orphans", "admin", 0, map[string]any{"count": len(cleaned)})
	ok(w, "cleanup complete", map[string]any{"cleaned": cleaned, "count": len(cleaned)})
}

func (a *App) handleEmbyImportUsers(w http.ResponseWriter, r *http.Request, _ Params) {
	if a.requireEmbyConfigured(w) {
		return
	}
	payload := decodeMap(r)
	targetIDs := map[string]bool{}
	for _, id := range stringSlice(payload["emby_ids"]) {
		targetIDs[id] = true
	}
	remote, err := a.embyUsers(r.Context())
	if err != nil {
		zap.L().Warn("admin Emby users list failed", zap.String("error", redactSensitiveText(err.Error())))
		failEmbyUpstream(w, http.StatusBadGateway, ErrEmbyRemoteUsersFailed, "读取 Emby 用户列表失败", err)
		return
	}
	bound := a.store().UsersWithEmby()
	linked := make(map[string]bool, len(bound))
	for _, u := range bound {
		linked[u.EmbyID] = true
	}
	unlinked := []map[string]any{}
	skipped := []map[string]any{}
	for _, eu := range remote {
		id := asString(eu["Id"])
		name := asString(eu["Name"])
		policy := embyPolicy(eu)
		if boolish(policy["IsAdministrator"]) {
			skipped = append(skipped, map[string]any{"emby_id": id, "name": name, "reason": "admin"})
			continue
		}
		if len(targetIDs) > 0 && !targetIDs[id] {
			skipped = append(skipped, map[string]any{"emby_id": id, "name": name, "reason": "filtered"})
			continue
		}
		if linked[id] {
			skipped = append(skipped, map[string]any{"emby_id": id, "name": name, "reason": "linked"})
			continue
		}
		unlinked = append(unlinked, map[string]any{"emby_id": id, "emby_name": name, "is_disabled": boolish(policy["IsDisabled"]), "is_hidden": boolish(policy["IsHidden"])})
	}
	ok(w, "scan complete", map[string]any{"unlinked": unlinked, "skipped": skipped, "unlinked_count": len(unlinked), "skipped_count": len(skipped)})
}

func (a *App) handleEmbyResetBindings(w http.ResponseWriter, r *http.Request, _ Params) {
	if stringValue(decodeMap(r), "confirm") != "RESET_ALL_EMBY" {
		failWithCode(w, http.StatusBadRequest, ErrAdminEmbyResetConfirm, "请输入确认短语 RESET_ALL_EMBY 后再执行")
		return
	}
	// 只取有 Emby 绑定 / 用户名 / 待开通痕迹的用户，避免整份用户切片克隆。
	targets := a.store().UsersMatching(0, func(u store.User) bool {
		return u.EmbyID != "" || u.EmbyUsername != "" || u.PendingEmby
	})
	remoteDisabledByUID := map[int64]bool{}
	for _, u := range targets {
		disabled, proceed := a.disableRemoteEmbyForUnbind(w, r, u.EmbyID)
		if !proceed {
			return
		}
		remoteDisabledByUID[u.UID] = disabled
	}
	count := 0
	remoteDisabled := 0
	failedItems := []map[string]any{}
	for _, target := range targets {
		if remoteDisabledByUID[target.UID] {
			remoteDisabled++
		}
		if _, err := a.store().UpdateUser(target.UID, func(u *store.User) error {
			if target.EmbyID != "" && u.EmbyID != "" && u.EmbyID != target.EmbyID {
				return store.ErrConflict
			}
			u.EmbyID = ""
			u.EmbyUsername = ""
			u.PendingEmby = false
			u.PendingEmbyDays = nil
			return nil
		}); err == nil {
			count++
		} else {
			zap.L().Warn("admin Emby binding reset failed", zap.Int64("uid", target.UID), zap.String("error", redactSensitiveText(err.Error())))
			failedItems = append(failedItems, map[string]any{"uid": target.UID, "username": target.Username, "error": "本地绑定清理失败"})
		}
	}
	a.audit(r, "emby_reset_bindings", "admin", 0, map[string]any{"count": count, "remote_disabled": remoteDisabled, "failed_count": len(failedItems)})
	ok(w, "bindings reset", map[string]any{"count": count, "remote_disabled": remoteDisabled, "failed": failedItems})
}

func (a *App) handleEmbyDeleteUnlinked(w http.ResponseWriter, r *http.Request, _ Params) {
	if a.requireEmbyConfigured(w) {
		return
	}
	dryRun := boolValue(decodeMap(r), "dry_run", false)
	remote, err := a.embyUsers(r.Context())
	if err != nil {
		zap.L().Warn("admin Emby users list failed", zap.String("error", redactSensitiveText(err.Error())))
		failEmbyUpstream(w, http.StatusBadGateway, ErrEmbyRemoteUsersFailed, "读取 Emby 用户列表失败", err)
		return
	}
	bound := a.store().UsersWithEmby()
	linked := make(map[string]bool, len(bound))
	for _, u := range bound {
		linked[u.EmbyID] = true
	}
	candidates := []map[string]any{}
	deleted := []map[string]any{}
	failedItems := []map[string]any{}
	for _, eu := range remote {
		id := asString(eu["Id"])
		name := asString(eu["Name"])
		policy := embyPolicy(eu)
		if id == "" || linked[id] || boolish(policy["IsAdministrator"]) {
			continue
		}
		record := map[string]any{"emby_id": id, "emby_name": name, "is_disabled": boolish(policy["IsDisabled"]), "is_hidden": boolish(policy["IsHidden"])}
		candidates = append(candidates, record)
		if dryRun {
			continue
		}
		if err := a.embyDelete(r.Context(), "/Users/"+urlPathEscape(id)); err != nil {
			failedItems = append(failedItems, map[string]any{"emby_id": id, "emby_name": name, "reason": "远端账号删除失败"})
			continue
		}
		deleted = append(deleted, record)
	}
	if !dryRun {
		a.audit(r, "emby_delete_unlinked", "admin", 0, map[string]any{"candidates": len(candidates), "deleted": len(deleted), "failed_count": len(failedItems)})
	}
	ok(w, "delete complete", map[string]any{"candidates": candidates, "deleted": deleted, "failed": failedItems, "count": len(candidates), "dry_run": dryRun})
}

func (a *App) handleCreateStandaloneEmbyV2(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	username := stringValue(payload, "username")
	password := stringValue(payload, "password")
	if username == "" || len(username) > 64 {
		failWithCode(w, http.StatusBadRequest, ErrEmbyUsernameInvalid, "Emby 用户名不合法，长度需在 1-64 之间")
		return
	}
	if okPass, message := validateStrongPassword(password, "password"); !okPass {
		// 独立账号不会进入本地用户的密码修改链路，因此这里也必须走同一套
		// 后端强度规则，不能只依赖 V1/V2 页面上的 minlength 提示。
		failWithCode(w, http.StatusBadRequest, ErrPasswordWeak, message)
		return
	}
	if a.requireEmbyConfigured(w) {
		return
	}
	var createdUser map[string]any
	if err := a.embyPost(r.Context(), "/Users/New", map[string]any{"Name": username}, &createdUser); err != nil {
		failWithCode(w, http.StatusBadGateway, ErrEmbyCreateFailed, "创建 Emby 用户失败，请稍后重试或检查上游 Emby 状态")
		return
	}
	embyID := asString(createdUser["Id"])
	if embyID == "" {
		failWithCode(w, http.StatusBadGateway, ErrEmbyCreateNoID, "Emby 未返回用户 ID，请检查上游 Emby 状态")
		return
	}
	if err := a.embyUpdatePolicy(r.Context(), embyID, func(policy map[string]any) {}); err != nil {
		_ = a.embyDelete(r.Context(), "/Users/"+urlPathEscape(embyID))
		failWithCode(w, http.StatusBadGateway, ErrEmbyCreateFailed, "设置 Emby 用户权限失败，请稍后重试或检查上游 Emby 状态")
		return
	}
	if err := a.embyPost(r.Context(), "/Users/"+urlPathEscape(embyID)+"/Password", map[string]any{"CurrentPw": "", "NewPw": password}, nil); err != nil {
		_ = a.embyDelete(r.Context(), "/Users/"+urlPathEscape(embyID))
		failWithCode(w, http.StatusBadGateway, ErrEmbySetPasswordFailed, "设置 Emby 用户密码失败，请稍后重试或检查上游 Emby 状态")
		return
	}
	a.audit(r, "emby_create_standalone", "admin", 0, map[string]any{"emby_user_id": embyID})
	ok(w, "Emby user created", map[string]any{"emby_id": embyID, "emby_username": firstNonEmpty(asString(createdUser["Name"]), username)})
}

func (a *App) handleWhitelist(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	username := stringValue(payload, "username")
	if username == "" {
		failWithCode(w, http.StatusBadRequest, ErrAdminWhitelistUsernameEmpty, "请填写用户名")
		return
	}
	password := "Twilight-" + randomCode(14)
	hash, err := security.HashPassword(password)
	if err != nil {
		failWithCode(w, http.StatusInternalServerError, ErrPasswordHashFailed, "密码哈希失败，请稍后重试")
		return
	}
	u, err := a.store().CreateUser(store.User{
		Username: username, Email: stringValue(payload, "email"), TelegramID: int64(intValue(payload, "telegram_id", 0)),
		Role: store.RoleWhitelist, Active: true, ExpiredAt: 253402214400, PasswordHash: hash,
	})
	if statusFromError(w, err) {
		return
	}
	ok(w, "whitelist user created", map[string]any{"username": u.Username, "password": password, "user": publicUser(u)})
}

func (a *App) handleAdminBulkExpire(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	if stringValue(payload, "confirm") != "BULK_EXPIRE_OK" {
		failWithCode(w, http.StatusBadRequest, ErrAdminBulkExpireConfirm, "请输入确认短语 BULK_EXPIRE_OK 后再执行")
		return
	}
	expiredAt := numeric(payload["expired_at"])
	if expiredAt == 0 {
		if _, ok := payload["days"]; !ok {
			failWithCode(w, http.StatusBadRequest, ErrAdminBulkExpireInvalid, "必须提供 expired_at 或 days")
			return
		}
		days := normalizeRegCodeDays(intValue(payload, "days", 0))
		if days > 36500 {
			failWithCode(w, http.StatusBadRequest, ErrAdminBulkExpireDaysTooLarge, "过期天数超出允许范围")
			return
		}
		if days < 0 {
			expiredAt = permanentExpiryUnix
		} else {
			expiredAt = time.Now().AddDate(0, 0, days).Unix()
		}
	}
	if expiryIsPermanent(expiredAt) {
		expiredAt = permanentExpiryUnix
	}
	if expiredAt == 0 || expiredAt < -1 {
		failWithCode(w, http.StatusBadRequest, ErrAdminBulkExpireInvalid, "过期时间不合法")
		return
	}
	includeAdmin := boolValue(payload, "include_admin", false)
	includeWhitelist := boolValue(payload, "include_whitelist", false)
	matched, updated, skipped, affectedUIDs := a.updateFilteredUsers(payload["filter"], func(u store.User) (bool, string) {
		if u.Role == store.RoleAdmin && !includeAdmin {
			return false, "admin"
		}
		if a.configuredAdminMatch(u.UID, u.Username) && !includeAdmin {
			return false, "configured_admin"
		}
		if u.Role == store.RoleWhitelist && !includeWhitelist {
			return false, "whitelist"
		}
		if u.Role == store.RoleUnrecognized {
			return false, "unrecognized"
		}
		if u.UID == current(r).User.UID && !expiryIsPermanent(expiredAt) {
			return false, "current_admin"
		}
		if u.EmbyID == "" || u.PendingEmby {
			return false, "pending_emby"
		}
		return true, ""
	}, func(u *store.User) {
		u.ExpiredAt = expiredAt
	})
	// 若新到期时间已使账号过期，必须同步关停其 Emby 账号——否则会留下「Web 已过期、
	// Emby 仍可登录」的越权窗口（与单用户禁用、调度自动过期口径一致）。到期时间设为
	// 未来/永久时 disableRemoteEmbyForWebState 会自行判定不需要关停，安全空转。
	embyDisabled, embySyncFailed := 0, 0
	if !expiryIsPermanent(expiredAt) && expiredAt < time.Now().Unix() {
		for _, uid := range affectedUIDs {
			target, found := a.store().User(uid)
			if !found {
				continue
			}
			if changed, err := a.disableRemoteEmbyForWebState(r.Context(), target); err != nil {
				embySyncFailed++
			} else if changed {
				embyDisabled++
			}
		}
	}
	resp := map[string]any{
		"matched":              matched,
		"updated":              updated,
		"expired_at":           expiredAt,
		"skipped":              skipped,
		"skipped_admins":       skipped["admin"] + skipped["current_admin"],
		"skipped_whitelist":    skipped["whitelist"],
		"skipped_pending_emby": skipped["pending_emby"],
		"skipped_unrecognized": skipped["unrecognized"],
		"emby_disabled":        embyDisabled,
	}
	if embySyncFailed > 0 {
		resp["emby_sync_failed"] = embySyncFailed
	}
	ok(w, "bulk expire complete", resp)
}

func (a *App) handleAdminBulkEnableDisabled(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	if stringValue(payload, "confirm") != "BULK_ENABLE_DISABLED_OK" {
		failWithCode(w, http.StatusBadRequest, ErrAdminBulkEnableConfirm, "请输入确认短语 BULK_ENABLE_DISABLED_OK 后再执行")
		return
	}
	includeAdmin := boolValue(payload, "include_admin", false)
	includeWhitelist := boolValue(payload, "include_whitelist", false)
	candidates := a.filteredUsers(payload)
	matched := len(candidates)
	eligible := 0
	enabledUsers := []map[string]any{}
	failedItems := []map[string]any{}
	skippedItems := []map[string]any{}
	skippedAdmins := 0
	skippedWhitelist := 0
	skippedUnrecognized := 0
	skippedActive := 0
	for _, u := range candidates {
		if u.Active {
			skippedActive++
			skippedItems = append(skippedItems, map[string]any{"uid": u.UID, "reason": "already_active"})
			continue
		}
		if u.Role == store.RoleAdmin && !includeAdmin {
			skippedAdmins++
			skippedItems = append(skippedItems, map[string]any{"uid": u.UID, "reason": "admin"})
			continue
		}
		if a.configuredAdminMatch(u.UID, u.Username) && !includeAdmin {
			skippedAdmins++
			skippedItems = append(skippedItems, map[string]any{"uid": u.UID, "reason": "configured_admin"})
			continue
		}
		if u.Role == store.RoleWhitelist && !includeWhitelist {
			skippedWhitelist++
			skippedItems = append(skippedItems, map[string]any{"uid": u.UID, "reason": "whitelist"})
			continue
		}
		if u.Role == store.RoleUnrecognized {
			skippedUnrecognized++
			skippedItems = append(skippedItems, map[string]any{"uid": u.UID, "reason": "unrecognized"})
			continue
		}
		eligible++
		updated, err := a.store().UpdateUser(u.UID, func(u *store.User) error { u.Active = true; return nil })
		if err != nil {
			failedItems = append(failedItems, map[string]any{"uid": u.UID, "username": u.Username, "reason": err.Error()})
			continue
		}
		enabledUsers = append(enabledUsers, map[string]any{"uid": updated.UID, "username": updated.Username})
	}
	ok(w, "bulk enable complete", map[string]any{
		"matched":              matched,
		"eligible":             eligible,
		"enabled":              len(enabledUsers),
		"updated":              len(enabledUsers),
		"failed":               failedItems,
		"skipped":              skippedItems,
		"skipped_admins":       skippedAdmins,
		"skipped_whitelist":    skippedWhitelist,
		"skipped_unrecognized": skippedUnrecognized,
		"skipped_active":       skippedActive,
		"enabled_users":        enabledUsers,
	})
}

func (a *App) handleAdminCleanupInvalid(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	minDays := max(1, intValue(payload, "min_days", 7))
	dryRun := boolValue(payload, "dry_run", true)
	if !dryRun && stringValue(payload, "confirm") != confirmCleanupInvalidUsers {
		failWithCode(w, http.StatusBadRequest, ErrBatchConfirmRequired, "missing confirm "+confirmCleanupInvalidUsers)
		return
	}
	threshold := time.Now().Add(-time.Duration(minDays) * 24 * time.Hour).Unix()
	// 只保留命中过滤的用户，避免整份用户切片克隆。
	targets := a.store().UsersMatching(0, func(u store.User) bool {
		if u.Role == store.RoleAdmin || u.Role == store.RoleWhitelist || u.TelegramID != 0 || u.EmbyID != "" {
			return false
		}
		registered := u.RegisterTime
		if registered == 0 {
			registered = u.CreatedAt
		}
		return registered <= threshold
	})
	items := usersSummary(targets)
	deleted := 0
	if !dryRun {
		for _, u := range targets {
			if err := a.deleteLocalUser(context.WithoutCancel(r.Context()), u); err == nil {
				deleted++
			}
		}
	}
	ok(w, "cleanup complete", map[string]any{"users": items, "count": map[bool]int{true: len(targets), false: deleted}[dryRun], "dry_run": dryRun})
}

func (a *App) handleAdminClearStalePendingEmby(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	dryRun := boolValue(payload, "dry_run", true)
	if !dryRun && stringValue(payload, "confirm") != "CLEAR_PENDING_EMBY_OK" {
		failWithCode(w, http.StatusBadRequest, ErrAdminClearPendingEmbyConfirm, "请输入确认短语 CLEAR_PENDING_EMBY_OK 后再执行")
		return
	}
	targets := a.store().UsersMatching(0, func(u store.User) bool { return u.EmbyID == "" && u.PendingEmby })
	cleared := 0
	failedItems := []map[string]any{}
	if !dryRun {
		for _, u := range targets {
			if _, err := a.store().UpdateUser(u.UID, func(u *store.User) error { u.PendingEmby = false; u.PendingEmbyDays = nil; return nil }); err == nil {
				cleared++
			} else {
				failedItems = append(failedItems, map[string]any{"uid": u.UID, "username": u.Username, "error": err.Error()})
			}
		}
	}
	ok(w, "clear pending complete", map[string]any{"users": usersSummary(targets), "count": len(targets), "cleared": cleared, "failed": failedItems, "dry_run": dryRun})
}

func (a *App) handleAdminClearUserEmails(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	dryRun := boolValue(payload, "dry_run", true)
	if !dryRun && stringValue(payload, "confirm") != confirmClearAllEmails {
		failWithCode(w, http.StatusBadRequest, ErrAdminClearEmailsConfirm, adminClearEmailsConfirmMessage)
		return
	}
	totalUsers := a.store().UserCount()
	targets := a.store().UsersMatching(0, func(u store.User) bool { return strings.TrimSpace(u.Email) != "" })
	cleared := 0
	if !dryRun {
		total, count, err := a.store().ClearUserEmails()
		if statusFromError(w, err) {
			return
		}
		cleared = count
		totalUsers = total
	}
	ok(w, adminClearEmailsSuccessMessage, map[string]any{"users": usersSummary(targets), "count": len(targets), "cleared": cleared, "total_users": totalUsers, "dry_run": dryRun})
}

func (a *App) handleAdminKickNoEmby(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	dryRun := boolValue(payload, "dry_run", false)
	if !dryRun && stringValue(payload, "confirm") != "KICK_NO_EMBY_OK" {
		failWithCode(w, http.StatusBadRequest, ErrAdminKickNoEmbyConfirm, "请输入确认短语 KICK_NO_EMBY_OK 后再执行")
		return
	}
	minDays := clamp(intValue(payload, "min_days", 0), 0, 3650)
	threshold := int64(0)
	if minDays > 0 {
		threshold = time.Now().Add(-time.Duration(minDays) * 24 * time.Hour).Unix()
	}
	preservePending := boolValue(payload, "preserve_pending_register", true)
	targets := []store.User{}
	skipped := map[string]int{"admin": 0, "whitelist": 0, "unrecognized": 0, "pending_register": 0, "too_recent": 0}
	for _, u := range a.store().ListUsers() {
		if u.UID == current(r).User.UID || u.Role == store.RoleAdmin {
			skipped["admin"]++
			continue
		}
		if u.Role == store.RoleWhitelist {
			skipped["whitelist"]++
			continue
		}
		if u.Role == store.RoleUnrecognized {
			skipped["unrecognized"]++
			continue
		}
		if u.EmbyID != "" {
			continue
		}
		if preservePending && u.TelegramID != 0 {
			skipped["pending_register"]++
			continue
		}
		registered := u.RegisterTime
		if registered == 0 {
			registered = u.CreatedAt
		}
		if threshold > 0 && registered > threshold {
			skipped["too_recent"]++
			continue
		}
		targets = append(targets, u)
	}
	deleted := 0
	failedItems := []map[string]any{}
	if !dryRun {
		for _, u := range targets {
			if err := a.deleteLocalUser(context.WithoutCancel(r.Context()), u); err == nil {
				deleted++
			} else {
				failedItems = append(failedItems, map[string]any{"uid": u.UID, "username": u.Username, "error": err.Error()})
			}
		}
	}
	ok(w, "kick no Emby complete", map[string]any{"candidates": usersSummary(targets), "candidate_count": len(targets), "deleted_count": deleted, "failed": failedItems, "dry_run": dryRun, "skipped": skipped, "min_days": minDays, "preserve_pending_register": preservePending})
}

func (a *App) handleInviteDetach(w http.ResponseWriter, r *http.Request, params Params) {
	if a.refreshStoreForRequest(w, r) {
		return
	}
	if _, okUser := a.userFromPath(w, params, "uid"); !okUser {
		return
	}
	uid, _ := int64Param(params, "uid")
	rel, hadParent := a.store().ParentOf(uid)
	if err := a.store().DetachInvite(uid); statusFromError(w, err) {
		return
	}
	a.audit(r, "invite_detach", "admin", uid, map[string]any{"changed": hadParent, "parent_uid": rel.ParentUID})
	ok(w, "detached", map[string]any{"uid": uid, "is_root": true, "changed": hadParent})
}

func (a *App) handleListRebindRequests(w http.ResponseWriter, r *http.Request, _ Params) {
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	if status != "" && status != "all" && status != "pending" && status != "approved" && status != "rejected" && status != "revoked" {
		failWithCode(w, http.StatusBadRequest, ErrRebindStatusInvalid, "无效的状态过滤值")
		return
	}
	page := max(1, queryInt(r, "page", 1))
	perPage := clamp(queryInt(r, "per_page", 20), 1, 100)
	requests := a.store().ListRebindRequests(status)
	total := len(requests)
	requests = paginate(requests, page, perPage)
	items := make([]map[string]any, 0, len(requests))
	for _, req := range requests {
		username := req.Username
		if u, okUser := a.store().User(req.UID); okUser && username == "" {
			username = u.Username
		}
		items = append(items, map[string]any{"id": req.ID, "uid": req.UID, "username": username, "old_telegram_id": req.OldTelegramID, "status": req.Status, "reason": req.Reason, "admin_note": req.AdminNote, "reviewer_uid": zeroNil(req.ReviewerUID), "created_at": req.CreatedAt, "reviewed_at": zeroNil(req.ReviewedAt)})
	}
	ok(w, "OK", map[string]any{"requests": items, "total": total, "page": page, "per_page": perPage})
}

func (a *App) handleReviewRebindRequest(w http.ResponseWriter, r *http.Request, params Params) {
	id, _ := int64Param(params, "request_id")
	status := "rejected"
	if strings.HasSuffix(r.URL.Path, "/approve") {
		status = "approved"
	}
	req, err := a.store().ReviewRebindRequest(id, current(r).User.UID, status, truncateString(stringValue(decodeMap(r), "admin_note"), 500))
	if statusFromError(w, err) {
		return
	}
	a.audit(r, "review_telegram_rebind", "admin", req.UID, map[string]any{"request_id": id, "status": status})
	ok(w, "reviewed", req)
}

func (a *App) handleBatchReviewRebindRequests(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	action := strings.ToLower(stringValue(payload, "action"))
	if action != "approve" && action != "reject" {
		failWithCode(w, http.StatusBadRequest, ErrRebindActionInvalid, "操作必须是 approve 或 reject")
		return
	}
	status := map[string]string{"approve": "approved", "reject": "rejected"}[action]
	ids := int64Slice(payload["ids"])
	if len(ids) == 0 || len(ids) > 100 {
		failWithCode(w, http.StatusBadRequest, ErrRebindBatchSizeInvalid, "ids 数量需在 1-100 之间")
		return
	}
	result := map[string]any{"success": 0, "failed": 0, "errors": []map[string]any{}}
	note := truncateString(stringValue(payload, "admin_note"), 500)
	for _, id := range ids {
		if _, err := a.store().ReviewRebindRequest(id, current(r).User.UID, status, note); err == nil {
			result["success"] = result["success"].(int) + 1
		} else {
			result["failed"] = result["failed"].(int) + 1
			errorsList := result["errors"].([]map[string]any)
			result["errors"] = append(errorsList, map[string]any{"id": id, "error": err.Error()})
		}
	}
	a.audit(r, "batch_review_telegram_rebind", "admin", 0, map[string]any{
		"action": action, "requested": len(ids), "success": result["success"], "failed": result["failed"],
	})
	ok(w, "batch review complete", result)
}

// handleRevokeAllRebindApprovals 一键撤销所有"已批准"的换绑许可：策略收紧后用来
// 清理历史遗留的换绑权限——所有人立即变为不可换绑，但仍可重新提交申请。
func (a *App) handleRevokeAllRebindApprovals(w http.ResponseWriter, r *http.Request, _ Params) {
	note := truncateString(stringValue(decodeMap(r), "admin_note"), 500)
	if note == "" {
		note = "管理员批量撤销换绑权限"
	}
	count, err := a.store().RevokeApprovedRebindRequests(current(r).User.UID, note)
	if statusFromError(w, err) {
		return
	}
	a.audit(r, "revoke_telegram_rebind_approvals", "admin", 0, map[string]any{"revoked": count})
	ok(w, "revoked", map[string]any{"revoked": count})
}

func (a *App) handleTelegramRejoinedEnable(w http.ResponseWriter, r *http.Request, _ Params) {
	if stringValue(decodeMap(r), "confirm") != "ENABLE_REJOINED_OK" {
		failWithCode(w, http.StatusBadRequest, ErrAdminEnableRejoinedConfirm, "请输入确认短语 ENABLE_REJOINED_OK 后再执行")
		return
	}
	enabled := []map[string]any{}
	skipped := []map[string]any{}
	now := time.Now().Unix()
	for _, u := range a.store().ListUsers() {
		if u.Active || u.TelegramID == 0 {
			continue
		}
		if u.ExpiredAt > 0 && u.ExpiredAt < now {
			skipped = append(skipped, map[string]any{"uid": u.UID, "username": u.Username, "reason": "expired"})
			continue
		}
		if a.cfg().TelegramRequireMembership {
			missing, err := a.telegramMembershipMissing(r.Context(), u.TelegramID, true)
			if err != nil {
				skipped = append(skipped, map[string]any{"uid": u.UID, "username": u.Username, "reason": "telegram_check_failed", "error": err.Error()})
				continue
			}
			if len(missing) > 0 {
				skipped = append(skipped, map[string]any{"uid": u.UID, "username": u.Username, "reason": "not_in_required_group", "missing_groups": missing})
				continue
			}
		}
		updated, err := a.store().UpdateUser(u.UID, func(u *store.User) error { u.Active = true; return nil })
		if err == nil {
			enabled = append(enabled, map[string]any{"uid": updated.UID, "username": updated.Username, "telegram_id": updated.TelegramID})
		}
	}
	ok(w, "rejoined enable complete", map[string]any{"scanned": len(enabled) + len(skipped), "enabled": len(enabled), "enabled_users": enabled, "failed": []any{}, "skipped": skipped})
}

func (a *App) handleTelegramKickUnbound(w http.ResponseWriter, r *http.Request, _ Params) {
	payload := decodeMap(r)
	dryRun := boolValue(payload, "dry_run", false)
	if !dryRun && stringValue(payload, "confirm") != "KICK_UNBOUND_OK" {
		failWithCode(w, http.StatusBadRequest, ErrAdminKickUnboundConfirm, "请输入确认短语 KICK_UNBOUND_OK 后再执行")
		return
	}
	maxPerRun := clamp(intValue(payload, "max_per_run", 200), 1, 500)
	chats := telegramChatIDs(a.cfg().TelegramGroupIDs)
	if len(chats) == 0 {
		chats = telegramChatIDs(a.cfg().TelegramChannelIDs)
	}
	if len(chats) == 0 {
		ok(w, "telegram group not configured", map[string]any{
			"available": false, "chat_id": "", "roster_size": 0, "bots_in_roster": 0, "preserved_bound": 0,
			"admins_excluded": 0, "excluded_total": 0, "targets": 0, "reason_no_account": 0, "reason_no_emby": 0,
			"reason_disabled": 0, "dry_run": dryRun, "max_per_run": maxPerRun, "kicked": 0, "skipped": 0,
			"failed": 0, "not_in_group": 0, "scanned": 0, "preview_targets": []any{},
		})
		return
	}
	chatID := chats[0]
	plan, err := a.telegramKickPlan(chatID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "读取 Telegram 花名册失败")
		return
	}
	targets := plan.Targets
	skippedByType := plan.Skipped
	preservedBound := plan.PreservedBound
	reasonCounts := map[string]int{"no_account": 0, "no_emby": 0, "disabled": 0}
	for _, target := range targets {
		reasonCounts[target.Reason]++
	}
	preview := []map[string]any{}
	for _, target := range targets {
		if len(preview) >= 200 {
			break
		}
		preview = append(preview, target.dto())
	}
	base := map[string]any{
		"available":         a.telegramAvailable(),
		"chat_id":           chatID,
		"roster_size":       plan.RosterSize,
		"bots_in_roster":    plan.Bots,
		"preserved_bound":   preservedBound,
		"admins_excluded":   skippedByType["admin"],
		"excluded_total":    skippedByType["admin"] + skippedByType["whitelist"] + skippedByType["bound"],
		"targets":           len(targets),
		"reason_no_account": reasonCounts["no_account"],
		"reason_no_emby":    reasonCounts["no_emby"],
		"reason_disabled":   reasonCounts["disabled"],
		"dry_run":           dryRun,
		"max_per_run":       maxPerRun,
		"kicked":            0,
		"skipped":           0,
		"failed":            0,
		"not_in_group":      0,
		"scanned":           0,
		"preview_targets":   preview,
		"known_only":        plan.KnownOnly,
		"skipped_no_tg":     skippedByType["no_telegram"],
		"skipped_whitelist": skippedByType["whitelist"],
		"skipped_bound":     skippedByType["bound"],
		"details":           []any{},
	}
	if dryRun || len(targets) == 0 {
		ok(w, "telegram kick preview complete", base)
		return
	}
	if a.requireTelegramConfigured(w) {
		return
	}
	adminSet := a.telegramAdminSet(r.Context(), chatID)
	base["admins_excluded"] = skippedByType["admin"] + len(adminSet)
	kicked := 0
	skipped := 0
	failedCount := 0
	notInGroup := 0
	scanned := 0
	details := []map[string]any{}
	for _, target := range targets {
		if scanned >= maxPerRun {
			break
		}
		scanned++
		if adminSet[target.TelegramID] {
			skipped++
			continue
		}
		member, err := a.telegramGetChatMember(r.Context(), chatID, target.TelegramID)
		if err != nil {
			msg := strings.ToLower(err.Error())
			if strings.Contains(msg, "not found") || strings.Contains(msg, "participant") {
				notInGroup++
				continue
			}
			failedCount++
			details = append(details, map[string]any{"tg_id": target.TelegramID, "uid": target.UID, "error": err.Error()})
			telegramRateLimitPause(err)
			continue
		}
		if telegramMemberIsGone(member) {
			notInGroup++
			continue
		}
		if telegramMemberIsAdminOrBot(member) {
			skipped++
			continue
		}
		if err := a.telegramKickChatMember(r.Context(), chatID, target.TelegramID); err != nil {
			failedCount++
			details = append(details, map[string]any{"tg_id": target.TelegramID, "uid": target.UID, "error": err.Error()})
			telegramRateLimitPause(err)
			continue
		}
		kicked++
	}
	base["kicked"] = kicked
	base["skipped"] = skipped
	base["failed"] = failedCount
	base["not_in_group"] = notInGroup
	base["scanned"] = scanned
	base["details"] = details
	ok(w, "telegram kick complete", base)
}

func (a *App) updateFilteredUsers(filterValue any, include func(store.User) (bool, string), update func(*store.User)) (matched int, updated int, skipped map[string]int, updatedUIDs []int64) {
	skipped = map[string]int{}
	uids := int64SliceFromAnyMap(filterValue, "uids")
	uidSet := map[int64]bool{}
	for _, uid := range uids {
		uidSet[uid] = true
	}
	filter, _ := filterValue.(map[string]any)
	roleFilter, hasRole := filter["role"]
	activeFilter, hasActive := filter["active"]
	embyFilter := strings.ToLower(asString(filter["emby"]))
	search := strings.ToLower(asString(filter["search"]))
	candidates, matched := a.store().UsersMatchingWithCount(5000, func(u store.User) bool {
		return adminUserMatchesFilter(u, uidSet, roleFilter, hasRole, activeFilter, hasActive, embyFilter, search)
	})
	if matched > len(candidates) {
		skipped["over_limit"] = matched - len(candidates)
	}
	targetUIDs := make([]int64, 0, len(candidates))
	for _, u := range candidates {
		if okInclude, reason := include(u); !okInclude {
			skipped[reason]++
			continue
		}
		targetUIDs = append(targetUIDs, u.UID)
	}
	results, batchErr := a.store().UpdateUsers(targetUIDs, func(user *store.User) error {
		update(user)
		return nil
	})
	if batchErr != nil {
		skipped["update_failed"] = len(targetUIDs)
		return matched, 0, skipped, nil
	}
	updatedUIDs = make([]int64, 0, len(targetUIDs))
	for _, uid := range targetUIDs {
		if err, ok := results[uid]; ok && err == nil {
			updated++
			updatedUIDs = append(updatedUIDs, uid)
		}
	}
	return matched, updated, skipped, updatedUIDs
}

func (a *App) filteredUsers(payload map[string]any) []store.User {
	filter, _ := payload["filter"].(map[string]any)
	uids := int64Slice(payload["uids"])
	uidSet := map[int64]bool{}
	for _, uid := range uids {
		uidSet[uid] = true
	}
	roleFilter, hasRole := filter["role"]
	activeFilter, hasActive := filter["active"]
	embyFilter := strings.ToLower(asString(filter["emby"]))
	search := strings.ToLower(asString(filter["search"]))
	return a.store().UsersMatching(5000, func(u store.User) bool {
		return adminUserMatchesFilter(u, uidSet, roleFilter, hasRole, activeFilter, hasActive, embyFilter, search)
	})
}

func adminUserMatchesFilter(u store.User, uidSet map[int64]bool, roleFilter any, hasRole bool, activeFilter any, hasActive bool, embyFilter string, search string) bool {
	if len(uidSet) > 0 && !uidSet[u.UID] {
		return false
	}
	if hasRole && strconv.Itoa(u.Role) != asString(roleFilter) {
		return false
	}
	if hasActive && u.Active != boolish(activeFilter) {
		return false
	}
	if embyFilter == "bound" && u.EmbyID == "" {
		return false
	}
	if embyFilter == "unbound" && u.EmbyID != "" {
		return false
	}
	if !adminUserMatchesSearch(u, search) {
		return false
	}
	return true
}

func adminUserMatchesSearch(u store.User, search string) bool {
	search = strings.ToLower(strings.TrimSpace(search))
	if search == "" {
		return true
	}
	if strings.Contains(search, " ") {
		return strings.Contains(adminUserFilterHaystack(u), search)
	}
	return adminUserContainsLower(u.Username, search) ||
		adminUserContainsLower(u.Email, search) ||
		adminUserContainsLower(u.EmbyID, search) ||
		strings.Contains(strconv.FormatInt(u.UID, 10), search) ||
		strings.Contains(strconv.FormatInt(u.TelegramID, 10), search)
}

func adminUserContainsLower(value, search string) bool {
	return value != "" && strings.Contains(strings.ToLower(value), search)
}

func adminUserFilterHaystack(u store.User) string {
	var b strings.Builder
	b.Grow(len(u.Username) + len(u.Email) + len(u.EmbyID) + 42)
	b.WriteString(u.Username)
	b.WriteByte(' ')
	b.WriteString(u.Email)
	b.WriteByte(' ')
	b.WriteString(u.EmbyID)
	b.WriteByte(' ')
	b.WriteString(strconv.FormatInt(u.UID, 10))
	b.WriteByte(' ')
	b.WriteString(strconv.FormatInt(u.TelegramID, 10))
	return strings.ToLower(b.String())
}

type adminUserListFilter struct {
	roleFilter        any
	hasRole           bool
	activeFilter      any
	hasActive         bool
	strictQueryActive bool
	embyFilter        string
	embyStatusFilter  string
	emailFilter       string
	search            string
	now               int64
}

func adminUserMatchesListFilters(u store.User, filter adminUserListFilter) bool {
	if filter.hasRole && strconv.Itoa(u.Role) != asString(filter.roleFilter) {
		return false
	}
	if filter.hasActive {
		if filter.strictQueryActive {
			active := asString(filter.activeFilter)
			if active == "true" && !u.Active {
				return false
			}
			if active == "false" && u.Active {
				return false
			}
		} else if u.Active != boolish(filter.activeFilter) {
			return false
		}
	}
	if filter.embyFilter == "bound" && u.EmbyID == "" {
		return false
	}
	if filter.embyFilter == "unbound" && u.EmbyID != "" {
		return false
	}
	if !adminUserMatchesEmbyStatusFilter(u, filter.embyStatusFilter, filter.now) {
		return false
	}
	if !adminUserMatchesEmailStatusFilter(u, filter.emailFilter) {
		return false
	}
	if !adminUserMatchesSearch(u, filter.search) {
		return false
	}
	return true
}

func adminUserMatchesEmbyStatusFilter(u store.User, filter string, now int64) bool {
	switch filter {
	case "active":
		return u.EmbyID != "" && !adminUserEmbyDisabledForFilter(u, now)
	case "disabled":
		return u.EmbyID != "" && adminUserEmbyDisabledForFilter(u, now)
	default:
		return true
	}
}

func adminUserEmbyDisabledForFilter(u store.User, now int64) bool {
	return u.EmbyDisabled || (u.Role == store.RoleNormal && u.ExpiredAt > 0 && u.ExpiredAt < now)
}

func adminUserMatchesEmailStatusFilter(u store.User, filter string) bool {
	emailBound := strings.TrimSpace(u.Email) != ""
	switch filter {
	case "verified":
		return u.EmailVerified
	case "unverified":
		return !u.EmailVerified && emailBound
	case "bound":
		return emailBound
	case "none":
		return !emailBound
	default:
		return true
	}
}

func int64SliceFromAnyMap(value any, key string) []int64 {
	if payload, ok := value.(map[string]any); ok {
		return int64Slice(payload[key])
	}
	return nil
}

func usersSummary(users []store.User) []map[string]any {
	out := make([]map[string]any, 0, len(users))
	for _, u := range users {
		out = append(out, map[string]any{"uid": u.UID, "username": u.Username, "role": u.Role, "active": u.Active, "register_time": u.RegisterTime, "created_at": u.CreatedAt, "telegram_id": nullableInt(u.TelegramID), "emby_id": emptyNil(u.EmbyID), "pending_emby": u.PendingEmby})
	}
	return out
}

func embyPolicy(user map[string]any) map[string]any {
	if policy, ok := user["Policy"].(map[string]any); ok {
		return policy
	}
	return map[string]any{}
}

func boolish(value any) bool {
	switch v := value.(type) {
	case bool:
		return v
	case string:
		return v == "1" || strings.EqualFold(v, "true") || strings.EqualFold(v, "yes")
	case float64:
		return v != 0
	case int:
		return v != 0
	default:
		return false
	}
}
