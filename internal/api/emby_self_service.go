package api

import (
	"net/http"
	"strings"
	"time"

	"github.com/prejudice-studio/twilight/internal/store"
	"github.com/prejudice-studio/twilight/internal/validate"
)

func (a *App) handleV2UpdateEmbyUsername(w http.ResponseWriter, r *http.Request, _ Params) {
	p := current(r)
	if a.requireNonEmbyAdmin(w, r, p.User) {
		return
	}
	if strings.TrimSpace(p.User.EmbyID) == "" {
		failWithCode(w, http.StatusBadRequest, ErrEmbyAccountUnlinked, "当前账号未关联 Emby")
		return
	}
	if !a.allowRate(r.Context(), rateKey("emby-username:", p.User.UID), 5, 10*time.Minute) {
		failWithCode(w, http.StatusTooManyRequests, ErrRateLimited, "尝试次数过多，请稍后再试")
		return
	}
	payload := decodeMap(r)
	newName := strings.TrimSpace(stringValue(payload, "new_username"))
	password := stringValue(payload, "emby_password")
	if err := validate.ValidateUsername(newName); err != nil {
		failWithCode(w, http.StatusBadRequest, ErrEmbyUsernameInvalid, err.Error())
		return
	}
	if password == "" {
		failWithCode(w, http.StatusBadRequest, ErrAuthCredentialsEmpty, "请输入当前 Emby 密码")
		return
	}

	ctx := r.Context()
	remote, found, err := a.embyUserByID(ctx, p.User.EmbyID)
	if err != nil {
		failWithCode(w, http.StatusBadGateway, ErrEmbyUserLookupFailed, "无法读取当前 Emby 账号")
		return
	}
	if !found {
		failWithCode(w, http.StatusNotFound, ErrEmbyUserNotFound, "当前绑定的 Emby 账号不存在")
		return
	}
	currentName := strings.TrimSpace(asString(remote["Name"]))
	if currentName == "" {
		failWithCode(w, http.StatusBadGateway, ErrEmbyUserLookupFailed, "当前 Emby 账号资料不完整")
		return
	}
	authenticated, authOK, err := a.embyAuthenticateByName(ctx, currentName, password)
	if err != nil {
		failWithCode(w, http.StatusBadGateway, ErrEmbyAuthFailed, "Emby 密码验证暂不可用")
		return
	}
	if !authOK || !strings.EqualFold(embyRemoteID(authenticated), p.User.EmbyID) {
		failWithCode(w, http.StatusForbidden, ErrEmbyAuthFailed, "Emby 密码不正确")
		return
	}

	if currentName != newName {
		duplicate, exists, lookupErr := a.embyUserByName(ctx, newName)
		if lookupErr != nil {
			failWithCode(w, http.StatusBadGateway, ErrEmbyUsernameLookupFailed, "无法确认 Emby 用户名是否可用")
			return
		}
		if exists && !strings.EqualFold(embyRemoteID(duplicate), p.User.EmbyID) {
			failWithCode(w, http.StatusConflict, ErrEmbyUsernameTaken, "Emby 用户名已被使用")
			return
		}
		remote["Name"] = newName
		if err := a.embyPost(ctx, "/Users/"+urlPathEscape(p.User.EmbyID), remote, nil); err != nil {
			failWithCode(w, http.StatusBadGateway, ErrEmbyUsernameUpdateFailed, "Emby 用户名更新失败")
			return
		}
		verified, exists, verifyErr := a.embyUserByID(ctx, p.User.EmbyID)
		if verifyErr != nil || !exists || !strings.EqualFold(strings.TrimSpace(asString(verified["Name"])), newName) {
			failWithCode(w, http.StatusBadGateway, ErrEmbyUsernameUpdateFailed, "Emby 未确认新的用户名，请刷新后检查")
			return
		}
	}

	updated, err := a.store().UpdateUser(p.User.UID, func(user *store.User) error {
		if user.EmbyID != p.User.EmbyID {
			return store.ErrConflict
		}
		user.EmbyUsername = newName
		return nil
	})
	if statusFromError(w, err) {
		return
	}
	a.audit(r, "update_emby_username", "user", updated.UID, map[string]any{"username": auditFromTo(currentName, newName), "emby_id": updated.EmbyID})
	ok(w, "Emby 用户名已更新", map[string]any{"emby_username": updated.EmbyUsername})
}
