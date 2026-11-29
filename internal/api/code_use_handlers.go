package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/prejudice-studio/twilight/internal/store"
)

func (a *App) handleUseCode(w http.ResponseWriter, r *http.Request, _ Params) {
	p := current(r)
	if a.requireEmailVerified(w, p.User) {
		return
	}
	// 限速必须在任何 preview / 消费之前、且对 check_only 同样生效：否则
	// check_only=true 会把 /users/me/use-code 变成一个不消费的"卡码有效性 + 类型 +
	// 天数"预言机，吞吐量是全局 IP 桶（最高 1200/min）而非 regcode-check/invite-check
	// 专用的 10~20/min，等于绕过了那两个端点刻意设置的枚举防护。
	// 双桶：per-IP 挡单机扫描与"多账号并发刷同一码空间"，per-UID 挡单账号轮换 IP。
	if !a.allowRate(r.Context(), rateKey("use-code:ip:", a.clientIP(r)), 10, time.Minute) ||
		!a.allowRate(r.Context(), rateKey("use-code:uid:", strconv.FormatInt(p.User.UID, 10)), 10, time.Minute) {
		failWithCode(w, http.StatusTooManyRequests, ErrRateLimited, "请求过于频繁，请稍后再试")
		return
	}
	payload := decodeMap(r)
	code := firstNonEmpty(stringValue(payload, "reg_code"), stringValue(payload, "code"))
	if code == "" {
		failWithCode(w, http.StatusBadRequest, ErrCodeEmpty, "卡码不能为空")
		return
	}
	if user, ok := a.refreshCurrentUserForRequest(w, r); ok {
		p.User = user
	} else {
		return
	}
	preview, source, okPreview := a.previewCode(r.Context(), code, p.User)
	if !okPreview {
		failWithCode(w, http.StatusBadRequest, ErrCodeInvalid, "卡码无效或已过期")
		return
	}
	days := 30
	if _, ok := preview["days"]; ok {
		days = int(numeric(preview["days"]))
	}
	codeType := int(numeric(preview["type"]))
	grantsEmby := codeGrantsEmbyRegistration(codeType)
	if source == "regcode" && codeType == 2 && rejectSelfServiceRenewalWithoutEmby(w, p.User) {
		return
	}
	if grantsEmby && p.User.EmbyID != "" {
		failWithCode(w, http.StatusBadRequest, ErrCodeAlreadyEmbyBound, "当前账号已绑定 Emby，请使用续期码")
		return
	}
	if grantsEmby && p.User.EmbyID == "" && !p.User.PendingEmby && a.userHasEmbyGrantHistory(p.User) {
		failWithCode(w, http.StatusBadRequest, ErrCodeRegistrationGrantAlreadyUsed, "当前账号已经使用过 Emby 注册资格，不能重复使用注册码")
		return
	}
	if boolValue(payload, "check_only", false) {
		ok(w, "OK", preview)
		return
	}
	if source == "regcode" && a.rejectRegcodeWriteIfStorageMismatch(w) {
		return
	}
	replacesPendingEntitlement := p.User.EmbyID == "" && p.User.PendingEmby && codeGrantsEmbyRegistration(codeType)
	if grantsEmby && p.User.EmbyID == "" && !replacesPendingEntitlement {
		if reached, current, limit := a.embyCapacityReachedExcluding(p.User.UID, code, ""); reached {
			failWithCode(w, http.StatusConflict, ErrEmbyCapacityReached, "Emby 用户数量已达上限 "+strconv.Itoa(current)+"/"+strconv.Itoa(limit))
			return
		}
	}

	var expiredBefore int64
	updateUser := func(u *store.User, reg store.RegCode) error {
		expiredBefore = u.ExpiredAt
		if source == "regcode" && reg.Type == 2 {
			if err := validateSelfServiceRenewalTarget(*u); err != nil {
				return err
			}
		}
		currentReplacesPendingEntitlement := u.EmbyID == "" && u.PendingEmby && codeGrantsEmbyRegistration(codeType)
		if grantsEmby && u.EmbyID != "" {
			return store.ErrConflict
		}
		if grantsEmby && u.EmbyID == "" && u.EmbyGrantLocked && !u.PendingEmby {
			return store.ErrGrantLocked
		}
		// 锁内复核 Emby 名额（锁外预检与消费之间有 TOCTOU，无限次码尤甚）。
		// 替换已有待开通资格的不新增占用，跳过。
		if grantsEmby && u.EmbyID == "" && !u.PendingEmby {
			if err := a.embyCapacityExceededHeldLock(u.UID, reg.Code); err != nil {
				return err
			}
		}
		if currentReplacesPendingEntitlement {
			u.PendingEmby = false
			u.PendingEmbyDays = nil
		}
		if source == "regcode" {
			// 只提升"更低"的角色，不改写管理员（及 type1 下的白名单）：旧实现无条件
			// 改写 Role，未绑 Emby 的唯一管理员兑换一张注册码就被降为普通用户，
			// 绕过 SetUserRoleAtomic 的 last-admin 保护。
			switch reg.Type {
			case 1:
				if u.Role == store.RoleUnrecognized {
					u.Role = store.RoleNormal
				}
				u.PendingEmby = u.EmbyID == ""
				u.PendingEmbyDays = &days
			case 3:
				if u.Role == store.RoleUnrecognized || u.Role == store.RoleNormal {
					u.Role = store.RoleWhitelist
				}
				u.Active = true
				u.ExpiredAt = permanentExpiryUnix
				if u.EmbyID == "" {
					permanentDays := -1
					u.PendingEmby = true
					u.PendingEmbyDays = &permanentDays
				}
			}
		}
		if source == "regcode" && reg.Type == 1 {
			u.EmbyUsername = firstNonEmpty(stringValue(payload, "emby_username"), u.Username)
			if u.EmbyID == "" {
				u.PendingEmby = true
				u.PendingEmbyDays = &days
			}
		}
		if source == "regcode" && (reg.Type == 1 || reg.Type == 3) {
			markRegistrationGrant(u, registrationSourceRegCode, reg.Code)
		}
		if u.Role != store.RoleWhitelist && u.Role != store.RoleAdmin {
			// 管理员保持原到期（通常为永久），不因兑换卡码被改成有限期。
			renewExpiryAndReactivate(u, addDaysToExpiry(u.ExpiredAt, days, time.Now()))
		}
		return nil
	}
	var u store.User
	var err error
	u, _, err = a.store().ConsumeRegCodeAndUpdateUser(code, p.User.UID, p.User.TelegramID, updateUser)
	if errors.Is(err, store.ErrGrantLocked) {
		failWithCode(w, http.StatusBadRequest, ErrCodeRegistrationGrantAlreadyUsed, "当前账号已经使用过 Emby 注册资格，不能重复使用注册码")
		return
	}
	if errors.Is(err, store.ErrEmbyCapacityReached) {
		failWithCode(w, http.StatusConflict, ErrEmbyCapacityReached, "Emby 用户数量已达上限")
		return
	}
	if errors.Is(err, store.ErrRegCodeAlreadyUsedByUser) {
		failWithCode(w, http.StatusConflict, ErrCodeAlreadyUsedByUser, "你已经使用过这张卡码，不能重复使用")
		return
	}
	if errors.Is(err, store.ErrEmbyRequired) {
		failWithCode(w, http.StatusConflict, ErrRenewRequiresEmby, "请先绑定或开通 Emby 账号，再使用续期码")
		return
	}
	if errors.Is(err, store.ErrConflict) && grantsEmby {
		if latest, ok := a.store().User(p.User.UID); ok && latest.EmbyID != "" {
			failWithCode(w, http.StatusBadRequest, ErrCodeAlreadyEmbyBound, "当前账号已绑定 Emby，请使用续期码")
			return
		}
	}
	if statusFromError(w, err) {
		return
	}
	data := preview
	data["pending"] = u.PendingEmby && u.EmbyID == ""
	data["user"] = publicUser(u)
	data["expire_status"] = expireStatus(u.ExpiredAt)
	data["expired_at"] = publicExpiryUnix(u.ExpiredAt)
	data["role"] = u.Role
	data["role_name"] = roleName(u.Role)
	detail := map[string]any{
		"code_hint": regcodeAuditHint(code), "source": source, "type": codeType, "days": days,
		"pending_emby":      u.PendingEmby && u.EmbyID == "",
		"expired_at_before": publicExpiryUnix(expiredBefore), "expired_at_after": publicExpiryUnix(u.ExpiredAt),
	}
	a.audit(r, "use_code", "user", 0, detail)
	ok(w, "使用成功", data)
}

func codeGrantsEmbyRegistration(codeType int) bool {
	return codeType == 1 || codeType == 3
}

func codePreview(source string, codeType int, days int) map[string]any {
	typeName := map[int]string{1: "注册码", 2: "续期码", 3: "白名单码"}[codeType]
	duration := "永久"
	if days > 0 {
		duration = strconv.Itoa(days) + " 天"
	}
	return map[string]any{"source": source, "type": codeType, "type_name": typeName, "days": days, "valid": true, "requires_emby_credentials": codeType == 1 || codeType == 3, "confirm_title": "确认使用" + typeName, "description": "使用后将获得 " + duration + " 权益", "duration_label": duration, "submit_label": "确认使用"}
}

func (a *App) handleRegcodeCheck(w http.ResponseWriter, r *http.Request, _ Params) {
	if !a.allowRate(r.Context(), rateKey("regcode-check:", a.clientIP(r)), 10, time.Minute) {
		failWithCode(w, http.StatusTooManyRequests, ErrRateLimited, "请求过于频繁，请稍后再试")
		return
	}
	code := strings.TrimSpace(firstNonEmpty(r.URL.Query().Get("reg_code"), r.URL.Query().Get("code")))
	if code == "" {
		payload := decodeMap(r)
		code = stringValue(payload, "reg_code")
	}
	if a.refreshStoreForRequest(w, r) {
		return
	}
	if code != "" {
		if reg, okReg := a.store().RegCode(code); okReg {
			if reg.IsDecoy || reg.TargetUsername != "" || reg.TargetTelegramUsername != "" || reg.TargetTelegramID != 0 || reg.TargetUID != 0 {
				failWithCode(w, http.StatusNotFound, ErrRegcodeNotFound, "注册码不存在")
				return
			}
			status := regcodeStatus(reg)
			ok(w, "OK", map[string]any{"type": reg.Type, "type_name": regcodeTypeName(reg.Type), "days": normalizeRegCodeDays(reg.Days), "valid": status == "available"})
			return
		}
	}
	failWithCode(w, http.StatusNotFound, ErrRegcodeNotFound, "注册码不存在")
}
