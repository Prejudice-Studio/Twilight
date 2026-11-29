package api

import (
	"strings"

	"github.com/dop251/goja"

	"github.com/prejudice-studio/twilight/internal/store"
)

// developerJSRegcodesAPI exposes admin-only registration / renewal code generation
// helpers to the Telegram custom-command JS sandbox. Read helpers reuse the same
// masked snapshots as the db.* namespace; the generate helper mirrors the
// validation, collision detection and audit semantics of handleCreateRegcodes.
func (a *App) developerJSRegcodesAPI(vm *goja.Runtime, user *store.User, opts developerJSRunOptions, logs *[]string) map[string]any {
	return map[string]any{
		"list": func(call goja.FunctionCall) goja.Value {
			return vm.ToValue(a.developerJSListRegcodes(user, call.Argument(0).Export(), logs))
		},
		"get": func(call goja.FunctionCall) goja.Value {
			return a.developerJSGetRegcode(vm, user, call.Argument(0).String(), logs)
		},
		"generate": func(call goja.FunctionCall) goja.Value {
			return a.developerJSGenerateRegcode(vm, user, opts, logs, call.Argument(0).Export())
		},
		// quick(days?, count?, type?) 是 generate 的位置参数简化版：少写 options 对象，
		// 直接给天数 / 数量 / 类型即可。未传的参数沿用 generate 的默认值（30 天 / 1 个 / 注册码）。
		"quick": func(call goja.FunctionCall) goja.Value {
			return a.developerJSQuickRegcode(vm, user, opts, logs, call)
		},
	}
}

// developerJSAnnouncementsAPI exposes announcement read/create helpers.
func (a *App) developerJSAnnouncementsAPI(vm *goja.Runtime, user *store.User, opts developerJSRunOptions, logs *[]string) map[string]any {
	return map[string]any{
		"list": func(call goja.FunctionCall) goja.Value {
			return vm.ToValue(a.developerJSListAnnouncements(call.Argument(0).Export()))
		},
		"create": func(call goja.FunctionCall) goja.Value {
			return a.developerJSCreateAnnouncement(vm, user, opts, logs, call.Argument(0).Export())
		},
		// post(title, content, level?) 是 create 的位置参数简化版：直接给标题 / 正文 / 级别，
		// 渲染模式默认安全 plain、默认可见，复用 create 的 admin 校验、预览 dry-run 与审计。
		"post": func(call goja.FunctionCall) goja.Value {
			return a.developerJSQuickAnnouncement(vm, user, opts, logs, call)
		},
	}
}

// developerJSGetRegcode returns a single masked registration code snapshot. Admin-only.
func (a *App) developerJSGetRegcode(vm *goja.Runtime, user *store.User, code string, logs *[]string) goja.Value {
	if !developerJSAdminUser(user, logs, "regcodes.get") {
		return goja.Null()
	}
	code = strings.TrimSpace(code)
	if code == "" {
		return goja.Null()
	}
	reg, ok := a.store().RegCode(code)
	if !ok {
		return goja.Null()
	}
	return vm.ToValue(developerJSRegcodeSnapshot(reg))
}

// developerJSGenerateRegcode mirrors handleCreateRegcodes: admin-gated, validated,
// collision-checked, preview-aware (dry-run) and audited. Returns a result map.
func (a *App) developerJSGenerateRegcode(vm *goja.Runtime, actor *store.User, opts developerJSRunOptions, logs *[]string, options any) goja.Value {
	result := map[string]any{"ok": false}
	if !developerJSAdminUser(actor, logs, "regcodes.generate") {
		result["error"] = "admin_required"
		return vm.ToValue(result)
	}
	// 卡码写入依赖 store 与配置一致的单一状态文档；运行态与配置不一致时拒绝写入，
	// 与 HTTP 侧 rejectRegcodeWriteIfStorageMismatch 的保护口径保持一致。
	if a.runtimeDatabaseMismatch() {
		result["error"] = "storage_mismatch"
		return vm.ToValue(result)
	}
	values, _ := options.(map[string]any)
	if values == nil {
		values = map[string]any{}
	}

	count := developerJSOptionInt(values, 1, "count")
	if count < 1 {
		count = 1
	}
	if count > 100 {
		count = 100
	}

	days := normalizeRegCodeDays(developerJSOptionInt(values, 30, "days"))
	if days > 36500 {
		result["error"] = "days_out_of_range"
		return vm.ToValue(result)
	}

	codeType := developerJSOptionInt(values, 1, "type")
	if codeType < 1 || codeType > 3 {
		result["error"] = "invalid_type"
		return vm.ToValue(result)
	}

	validity := int64(developerJSOptionInt(values, -1, "validity_time", "validity"))
	if validity == 0 {
		validity = -1
	}
	if validity < -1 {
		result["error"] = "invalid_validity_time"
		return vm.ToValue(result)
	}
	if validity > maxRegCodeValidityHours {
		result["error"] = "invalid_validity_time"
		return vm.ToValue(result)
	}

	useLimit := developerJSOptionInt(values, 1, "use_count_limit", "use_limit")
	if useLimit == 0 {
		useLimit = 1
	}
	if useLimit < -1 {
		result["error"] = "invalid_use_count_limit"
		return vm.ToValue(result)
	}

	note := truncateString(developerJSOptionString(values, "note"), 120)
	decoy, _ := developerJSBoolOption(values, "decoy")
	format := a.regCodeFormatForType(codeType, developerJSOptionString(values, "format"))
	algorithm := firstNonEmpty(developerJSOptionString(values, "random_algorithm", "algorithm"), a.cfg().RegCodeRandomAlgorithm, "base32-20")

	targetUsername := strings.TrimSpace(developerJSOptionString(values, "target_username"))
	if targetUsername != "" && !validRegcodeTargetUsername(targetUsername) {
		result["error"] = "invalid_target_username"
		return vm.ToValue(result)
	}

	result["count"] = count
	result["type"] = codeType
	result["type_name"] = regcodeTypeName(codeType)
	result["days"] = days
	result["validity_time"] = validity
	result["use_count_limit"] = useLimit
	result["decoy"] = decoy
	if targetUsername != "" {
		result["target_username"] = targetUsername
	}

	if opts.Preview {
		result["dry_run"] = true
		result["ok"] = true
		return vm.ToValue(result)
	}

	seen := map[string]bool{}
	existingCodes := map[string]bool{}
	for _, c := range a.store().ListRegCodes() {
		existingCodes[c.Code] = true
	}
	maxAttempts := 10
	if strings.Contains(algorithm, "16") {
		maxAttempts = 20
	}
	if algorithm == "digits-12" || algorithm == "hex10" {
		maxAttempts = 30
	}

	codes := make([]string, 0, count)
	for i := 0; i < count; i++ {
		code := ""
		for attempt := 0; attempt < maxAttempts; attempt++ {
			candidate := generateRegCode(format, codeType, algorithm, days, i+1, validity, useLimit)
			if seen[candidate] || existingCodes[candidate] {
				continue
			}
			code = candidate
			break
		}
		if code == "" {
			result["error"] = "generation_conflict"
			result["codes"] = codes
			return vm.ToValue(result)
		}
		seen[code] = true
		if err := a.store().UpsertRegCode(store.RegCode{
			Code:           code,
			Type:           codeType,
			ValidityTime:   validity,
			UseCountLimit:  useLimit,
			Days:           days,
			Note:           note,
			IsDecoy:        decoy,
			TargetUsername: targetUsername,
			Active:         true,
			Source:         "telegram_js",
			CreatorUID:     actor.UID,
		}); err != nil {
			result["error"] = err.Error()
			result["codes"] = codes
			return vm.ToValue(result)
		}
		codes = append(codes, code)
	}

	result["ok"] = true
	result["codes"] = codes
	if logs != nil && len(*logs) < 8 {
		*logs = append(*logs, "regcodes.generate created codes")
	}
	a.auditEntryIP("telegram", actor.UID, actor.Username, "telegram_js_regcode_generate", "admin", 0, map[string]any{
		"count":        len(codes),
		"type":         codeType,
		"days":         days,
		"codes":        codes,
		"decoy":        decoy,
		"script_api":   "regcodes.generate",
		"private_chat": opts.PrivateChat,
	})
	return vm.ToValue(result)
}

// developerJSCreateAnnouncement mirrors handleCreateAnnouncement: admin-gated,
// preview-aware and audited. Render mode is normalized to the safe subset.
func (a *App) developerJSCreateAnnouncement(vm *goja.Runtime, actor *store.User, opts developerJSRunOptions, logs *[]string, options any) goja.Value {
	result := map[string]any{"ok": false}
	if !developerJSAdminUser(actor, logs, "announcements.create") {
		result["error"] = "admin_required"
		return vm.ToValue(result)
	}
	values, _ := options.(map[string]any)
	if values == nil {
		values = map[string]any{}
	}

	title := firstNonEmpty(strings.TrimSpace(developerJSOptionString(values, "title")), "公告")
	content := developerJSOptionString(values, "content")
	level := firstNonEmpty(strings.TrimSpace(developerJSOptionString(values, "level")), "info")
	renderMode := safeAnnouncementRenderMode(developerJSOptionString(values, "render_mode"))
	visible, hasVisible := developerJSBoolOption(values, "visible")
	if !hasVisible {
		visible = true
	}
	pinned, _ := developerJSBoolOption(values, "pinned")
	expiresAt := int64(developerJSOptionInt(values, 0, "expires_at", "expired_at"))

	result["title"] = title
	result["level"] = level
	result["render_mode"] = renderMode
	result["visible"] = visible
	result["pinned"] = pinned

	if opts.Preview {
		result["dry_run"] = true
		result["ok"] = true
		return vm.ToValue(result)
	}

	ann, err := a.store().UpsertAnnouncement(store.Announcement{
		Title:        title,
		Content:      content,
		Visible:      visible,
		Level:        level,
		RenderMode:   renderMode,
		Pinned:       pinned,
		CreatedByUID: actor.UID,
		ExpiredAt:    expiresAt,
	})
	if err != nil {
		result["error"] = err.Error()
		return vm.ToValue(result)
	}

	result["ok"] = true
	result["announcement"] = developerJSAnnouncementSnapshot(ann)
	if logs != nil && len(*logs) < 8 {
		*logs = append(*logs, "announcements.create created announcement")
	}
	a.auditEntryIP("telegram", actor.UID, actor.Username, "telegram_js_announcement_create", "admin", 0, map[string]any{
		"id":           ann.ID,
		"title":        title,
		"script_api":   "announcements.create",
		"private_chat": opts.PrivateChat,
	})
	return vm.ToValue(result)
}

// developerJSQuickRegcode adapts the positional quick(days?, count?, type?) form
// to the options-object developerJSGenerateRegcode, so scripts can omit the options
// object for the common case. All validation, collision and audit semantics are reused.
func (a *App) developerJSQuickRegcode(vm *goja.Runtime, actor *store.User, opts developerJSRunOptions, logs *[]string, call goja.FunctionCall) goja.Value {
	values := map[string]any{}
	if v := call.Argument(0); !goja.IsUndefined(v) && !goja.IsNull(v) {
		values["days"] = v.ToInteger()
	}
	if v := call.Argument(1); !goja.IsUndefined(v) && !goja.IsNull(v) {
		values["count"] = v.ToInteger()
	}
	if v := call.Argument(2); !goja.IsUndefined(v) && !goja.IsNull(v) {
		values["type"] = v.ToInteger()
	}
	return a.developerJSGenerateRegcode(vm, actor, opts, logs, values)
}

// developerJSQuickAnnouncement adapts the positional post(title, content, level?)
// form to developerJSCreateAnnouncement.
func (a *App) developerJSQuickAnnouncement(vm *goja.Runtime, actor *store.User, opts developerJSRunOptions, logs *[]string, call goja.FunctionCall) goja.Value {
	values := map[string]any{}
	if v := call.Argument(0); !goja.IsUndefined(v) && !goja.IsNull(v) {
		values["title"] = v.String()
	}
	if v := call.Argument(1); !goja.IsUndefined(v) && !goja.IsNull(v) {
		values["content"] = v.String()
	}
	if v := call.Argument(2); !goja.IsUndefined(v) && !goja.IsNull(v) {
		values["level"] = v.String()
	}
	return a.developerJSCreateAnnouncement(vm, actor, opts, logs, values)
}

// developerJSOptionInt reads the first matching key from an exported JS options
// object as an int, falling back to the supplied default when absent.
func developerJSOptionInt(values map[string]any, fallback int, keys ...string) int {
	for _, key := range keys {
		if raw, ok := values[key]; ok {
			return int(numeric(raw))
		}
	}
	return fallback
}

// developerJSOptionString reads the first matching key as a trimmed-free string
// (no trim, callers trim where needed), returning "" when none are present.
func developerJSOptionString(values map[string]any, keys ...string) string {
	for _, key := range keys {
		if raw, ok := values[key]; ok {
			if s, isStr := raw.(string); isStr {
				return s
			}
		}
	}
	return ""
}
