// 用户管理页面的 Dialog 组件集合。
// 从 page.tsx 拆出多个对话框，避免主组件中的 JSX 过长；交互仍通过 props 注入。
import { translate } from "@/lib/i18n";
// 批量到期 / 批量启用 / 删除 / 启停 等），主组件读起来需要在 JSX 内来回滚动。
// 这里按"无副作用 + 通过 props 注入交互"的原则只挪 JSX，主组件依旧持有 state；
// 行为完全保持向后兼容，新人接手时只需读 props 类型就能掌握每个对话框的契约。
import { AlertTriangle, CalendarClock, Link2, Loader2, Send, UserCheck, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, type UserInfo } from "@/lib/api";
import { formatDate } from "@/lib/utils";

export interface EditUserForm {
  role: number;
  emby_id: string;
  active: boolean;
}

/**
 * 编辑用户基本信息对话框：角色 / Emby ID / 启停。
 * - 角色枚举与后端 store.Role 一致（0=管理员 / 1=普通 / 2=白名单）
 * - Emby ID 留空表示"清除绑定"，由后端 update 流程兜底校验
 * - 提交按钮在 isLoading 时禁用，避免双击重复请求
 */
export function EditUserDialog({
  open,
  onOpenChange,
  user,
  form,
  onFormChange,
  onSubmit,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  user: UserInfo | null;
  form: EditUserForm;
  onFormChange: (next: EditUserForm) => void;
  onSubmit: () => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{translate("adminUsers.i18nText.source_215")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_216")}{user?.username} {translate("adminUsers.i18nText.source_217")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{translate("adminUsers.i18nText.source_133")}</Label>
            <Select
              value={form.role.toString()}
              onValueChange={(v) => onFormChange({ ...form, role: parseInt(v) })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">{translate("adminUsers.i18nText.source_135")}</SelectItem>
                <SelectItem value="1">{translate("adminUsers.i18nText.source_137")}</SelectItem>
                <SelectItem value="2">{translate("adminUsers.i18nText.source_136")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>{translate("adminUsers.i18nText.source_218")}</Label>
            <Input
              placeholder={translate("adminUsers.i18nText.source_219")}
              value={form.emby_id}
              onChange={(e) => onFormChange({ ...form, emby_id: e.target.value })}
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="active"
              checked={form.active}
              onChange={(e) => onFormChange({ ...form, active: e.target.checked })}
              className="h-4 w-4 rounded border-gray-300"
            />
            <Label htmlFor="active" className="cursor-pointer">
              {translate("adminUsers.i18nText.source_220")}</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button onClick={onSubmit} disabled={isLoading}>
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_221")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface WebUserCreateForm {
  username: string;
  password: string;
  email: string;
  role: number;
}

export function WebUserCreateDialog({
  open,
  onOpenChange,
  form,
  onFormChange,
  onSubmit,
  isSubmitting,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  form: WebUserCreateForm;
  onFormChange: (next: WebUserCreateForm) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5" />
            {translate("adminUsers.i18nText.source_222")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_223")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="web-user-username">{translate("adminUsers.i18nText.source_224")}</Label>
            <Input
              id="web-user-username"
              value={form.username}
              onChange={(e) => onFormChange({ ...form, username: e.target.value })}
              placeholder={translate("adminUsers.i18nText.source_225")}
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="web-user-password">{translate("adminUsers.i18nText.source_226")}</Label>
            <Input
              id="web-user-password"
              type="password"
              value={form.password}
              onChange={(e) => onFormChange({ ...form, password: e.target.value })}
              placeholder={translate("adminUsers.i18nText.source_227")}
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="web-user-email">{translate("adminUsers.i18nText.source_228")}</Label>
            <Input
              id="web-user-email"
              value={form.email}
              onChange={(e) => onFormChange({ ...form, email: e.target.value })}
              placeholder="user@example.com"
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <Label>{translate("adminUsers.i18nText.source_133")}</Label>
            <Select
              value={String(form.role)}
              onValueChange={(value) => onFormChange({ ...form, role: Number(value) })}
              disabled={isSubmitting}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">{translate("adminUsers.i18nText.source_137")}</SelectItem>
                <SelectItem value="2">{translate("adminUsers.i18nText.source_136")}</SelectItem>
                <SelectItem value="0">{translate("adminUsers.i18nText.source_135")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button onClick={onSubmit} disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_229")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 新建独立 Emby 账号对话框：直接调用 Emby API 创建账号，不写入本地用户表，
 * 不参与到期 / 权限管理。仅做受控输入 + 提交按钮，加载态由父组件控制。
 */
export interface StandaloneEmbyForm {
  name: string;
  pwd: string;
  email: string;
}

export function StandaloneEmbyCreateDialog({
  open,
  onOpenChange,
  form,
  onFormChange,
  onSubmit,
  isSubmitting,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  form: StandaloneEmbyForm;
  onFormChange: (next: StandaloneEmbyForm) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5" />
            {translate("adminUsers.i18nText.source_113")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_230")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="standalone-name">{translate("adminUsers.i18nText.source_231")}</Label>
            <Input
              id="standalone-name"
              value={form.name}
              onChange={(e) => onFormChange({ ...form, name: e.target.value })}
              placeholder={translate("adminUsers.i18nText.source_232")}
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="standalone-pwd">{translate("adminUsers.i18nText.source_233")}</Label>
            <Input
              id="standalone-pwd"
              type="password"
              value={form.pwd}
              onChange={(e) => onFormChange({ ...form, pwd: e.target.value })}
              placeholder={translate("adminUsers.i18nText.source_234")}
              disabled={isSubmitting}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="standalone-email">{translate("adminUsers.i18nText.source_228")}</Label>
            <Input
              id="standalone-email"
              value={form.email}
              onChange={(e) => onFormChange({ ...form, email: e.target.value })}
              placeholder={translate("adminUsers.i18nText.source_235")}
              disabled={isSubmitting}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button onClick={onSubmit} disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_229")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 启停用户对话框：禁用 / 启用 + 邀请树级联深度。
 * - cascadeDepth=1 仅处理本人；=-1 整棵子树；其他正整数表示向下 N 层
 * - 自定义输入框被钳制在 [0, 999]
 * - 仅在禁用场景显示"原因"输入框（启用不需要理由）
 */
export function ToggleActiveDialog({
  open,
  onOpenChange,
  target,
  reason,
  onReasonChange,
  cascadeDepth,
  onCascadeDepthChange,
  onConfirm,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  target: UserInfo | null;
  reason: string;
  onReasonChange: (next: string) => void;
  cascadeDepth: number;
  onCascadeDepthChange: (next: number) => void;
  onConfirm: () => void;
  isLoading: boolean;
}) {
  const isActive = Boolean(target?.active);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isActive ? translate("adminUsers.i18nText.source_052") : translate("adminUsers.i18nText.source_053")}{translate("adminUsers.i18nText.source_126")}{target?.username}
          </DialogTitle>
          <DialogDescription>
            {isActive
              ? translate("adminUsers.i18nText.source_236")
              : translate("adminUsers.i18nText.source_237")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          {isActive && (
            <div className="space-y-1.5">
              <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                {translate("adminUsers.i18nText.source_238")}</Label>
              <Input
                value={reason}
                onChange={(e) => onReasonChange(e.target.value)}
                placeholder={translate("adminUsers.i18nText.source_239")}
                maxLength={200}
              />
            </div>
          )}

          <div className="space-y-2 rounded-md border bg-muted/30 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                {translate("adminUsers.i18nText.source_240")}</Label>
              <span className="text-[10px] text-muted-foreground">
                {translate("adminUsers.i18nText.source_241")}{cascadeDepth === -1 ? translate("adminUsers.i18nText.source_054") : translate("adminUsers.i18nText.dynamic.depth", { count: cascadeDepth })}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 5, -1].map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant={cascadeDepth === preset ? "default" : "outline"}
                  className="h-7 px-2 text-[11px]"
                  onClick={() => onCascadeDepthChange(preset)}
                >
                  {preset === -1 ? translate("adminUsers.i18nText.source_143") : translate("adminUsers.i18nText.dynamic.depth", { count: preset })}
                </Button>
              ))}
            </div>

            <Input
              type="number"
              inputMode="numeric"
              min={-1}
              max={999}
              value={cascadeDepth}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (Number.isNaN(v)) {
                  onCascadeDepthChange(1);
                } else {
                  onCascadeDepthChange(Math.max(-1, Math.min(999, v)));
                }
              }}
              placeholder={translate("adminUsers.i18nText.source_242")}
              className="h-9"
            />

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {cascadeDepth === 1 ? (
                <>{translate("adminUsers.i18nText.source_243")}</>
              ) : cascadeDepth === -1 ? (
                <>
                  {translate("adminUsers.i18nText.source_244")}<span className="font-semibold text-foreground">
                    {isActive ? translate("adminUsers.i18nText.source_052") : translate("adminUsers.i18nText.source_053")}
                  </span>
                  {translate("adminUsers.i18nText.source_245")}</>
              ) : (
                <>
                  {translate("adminUsers.i18nText.source_244")}{isActive ? translate("adminUsers.i18nText.source_052") : translate("adminUsers.i18nText.source_053")}{translate("adminUsers.i18nText.source_246")}{cascadeDepth - 1} {translate("adminUsers.i18nText.source_247")}</>
              )}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button
            variant={isActive ? "destructive" : "default"}
            onClick={onConfirm}
            disabled={isLoading}
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isActive ? translate("adminUsers.i18nText.source_248") : translate("adminUsers.i18nText.source_249")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 续期 / 取消永久 / 设置到期对话框：复用同一表单，由 mode 决定标题和文案。
 * - mode="renew"：叠加式续期，在现有到期时间上 +N 天；支持"永久有效"开关。
 * - mode="cancelPermanent"：把永久号改成「从现在起 N 天后」到期（绝对式覆盖）；
 *   不显示"永久"开关。
 * - mode="setExact"：把任意用户的剩余到期时间直接设为精确值（从现在起 N 天后，
 *   覆盖而非叠加）；支持"永久有效"开关。这是「手动设置剩余到期时间」的入口。
 */
export function RenewUserDialog({
  open,
  onOpenChange,
  user,
  mode,
  days,
  onDaysChange,
  permanent,
  onPermanentChange,
  onSubmit,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  user: UserInfo | null;
  mode: "renew" | "cancelPermanent" | "setExact";
  days: string;
  onDaysChange: (next: string) => void;
  permanent: boolean;
  onPermanentChange: (next: boolean) => void;
  onSubmit: () => void;
  isLoading: boolean;
}) {
  const title =
    mode === "cancelPermanent"
      ? translate("adminUsers.i18nText.source_250")
      : mode === "setExact"
        ? translate("adminUsers.i18nText.source_251")
        : translate("adminUsers.i18nText.source_252");
  const description =
    mode === "cancelPermanent"
      ? translate("adminUsers.i18nText.dynamic.expiryCancelDescription", { username: user?.username })
      : mode === "setExact"
        ? translate("adminUsers.i18nText.dynamic.expirySetDescription", { username: user?.username })
        : translate("adminUsers.i18nText.dynamic.expiryRenewDescription", { username: user?.username });
  const daysLabel =
    mode === "renew" ? translate("adminUsers.i18nText.source_253") : translate("adminUsers.i18nText.source_254");
  const submitLabel =
    mode === "cancelPermanent"
      ? translate("adminUsers.i18nText.source_255")
      : mode === "setExact"
        ? translate("adminUsers.i18nText.source_256")
        : translate("adminUsers.i18nText.source_257");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) onPermanentChange(false);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{daysLabel}</Label>
            <Input
              type="number"
              min={1}
              placeholder={translate("adminUsers.i18nText.source_258")}
              value={days}
              onChange={(e) => onDaysChange(e.target.value)}
              disabled={permanent}
            />
          </div>
          {mode !== "cancelPermanent" && (
            <label className="flex items-center gap-2 rounded-md border bg-muted/30 p-3 text-sm">
              <input
                type="checkbox"
                checked={permanent}
                onChange={(e) => onPermanentChange(e.target.checked)}
                className="h-4 w-4"
              />
              {translate("adminUsers.i18nText.source_259")}</label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button onClick={onSubmit} disabled={isLoading}>
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 一键批量调控到期时间对话框：根据当前筛选条件批量覆盖普通用户的到期时间。
 * - 默认跳过管理员、白名单与未开通 Emby 的账号
 * - 必须输入"确认"二字才能解锁执行按钮
 * - 当前筛选概览由父组件传入 filterSummary 字符串数组
 */
export interface BulkExpireFilterSummary {
  role: string;
  active: string;
  emby: string;
}

export function BulkExpireDialog({
  open,
  onOpenChange,
  mode,
  onModeChange,
  days,
  onDaysChange,
  includeAdmin,
  onIncludeAdminChange,
  includeWhitelist,
  onIncludeWhitelistChange,
  confirmText,
  onConfirmTextChange,
  filterSummary,
  onSubmit,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  mode: "permanent" | "days";
  onModeChange: (next: "permanent" | "days") => void;
  days: string;
  onDaysChange: (next: string) => void;
  includeAdmin: boolean;
  onIncludeAdminChange: (next: boolean) => void;
  includeWhitelist: boolean;
  onIncludeWhitelistChange: (next: boolean) => void;
  confirmText: string;
  onConfirmTextChange: (next: string) => void;
  filterSummary: BulkExpireFilterSummary;
  onSubmit: () => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5" />
            {translate("adminUsers.i18nText.source_260")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_261")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">{translate("adminUsers.i18nText.source_262")}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={mode === "permanent" ? "default" : "outline"}
                onClick={() => onModeChange("permanent")}
              >
                {translate("adminUsers.i18nText.source_084")}</Button>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={mode === "days" ? "default" : "outline"}
                  onClick={() => onModeChange("days")}
                >
                  {translate("adminUsers.i18nText.source_263")}</Button>
                <Input
                  type="number"
                  min={1}
                  value={days}
                  onChange={(e) => {
                    onDaysChange(e.target.value);
                    onModeChange("days");
                  }}
                  placeholder={translate("adminUsers.i18nText.source_264")}
                  className="h-8 w-24"
                />
                <span className="text-xs text-muted-foreground">{translate("adminUsers.i18nText.source_265")}</span>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {mode === "permanent"
                ? translate("adminUsers.i18nText.source_266")
                : translate("adminUsers.i18nText.source_267")}
            </p>
          </div>

          <div className="rounded-md border bg-muted/30 p-3 space-y-2">
            <p className="text-xs font-medium">{translate("adminUsers.i18nText.source_268")}</p>
            <div className="text-xs text-muted-foreground space-y-0.5">
              <p>{translate("adminUsers.i18nText.source_269")}{filterSummary.role}</p>
              <p>{translate("adminUsers.i18nText.source_270")}{filterSummary.active}</p>
              <p>{translate("adminUsers.i18nText.source_271")}{filterSummary.emby}</p>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">{translate("adminUsers.i18nText.source_272")}</Label>
            <div className="space-y-1.5">
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAdmin}
                  onChange={(e) => onIncludeAdminChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded"
                />
                <span>
                  {translate("adminUsers.i18nText.source_273")}<strong>{translate("adminUsers.i18nText.source_274")}</strong>{translate("adminUsers.i18nText.source_275")}</span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeWhitelist}
                  onChange={(e) => onIncludeWhitelistChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded"
                />
                <span>{translate("adminUsers.i18nText.source_276")}</span>
              </label>
              <p className="rounded-md border border-muted-foreground/20 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                {translate("adminUsers.i18nText.source_277")}</p>
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border border-destructive/40 bg-destructive/5 p-3">
            <Label className="text-xs uppercase tracking-wider text-destructive">
              {translate("adminUsers.i18nText.source_278")}</Label>
            <p className="text-xs text-muted-foreground">
              {translate("adminUsers.i18nText.source_279")}<span className="font-mono text-foreground">{translate("adminUsers.i18nText.source_081")}</span> {translate("adminUsers.i18nText.source_280")}</p>
            <Input
              value={confirmText}
              onChange={(e) => onConfirmTextChange(e.target.value)}
              placeholder={translate("adminUsers.i18nText.source_081")}
              className="h-9"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button
            variant="destructive"
            onClick={onSubmit}
            disabled={isLoading || confirmText.trim() !== translate("adminUsers.i18nText.source_081")}
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_281")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 批量启用已禁用账号对话框：按当前筛选查找已禁用账号 + 同步启用 Emby。
 * - 默认跳过管理员 / 白名单
 * - 输入"确认"才能解锁；外部可通过 blocked 标记额外锁定（如未匹配任何账号）
 */
export interface BulkEnableFilterSummary {
  search: string;
  role: string;
  active: string;
  emby: string;
}

export function BulkEnableDialog({
  open,
  onOpenChange,
  includeAdmin,
  onIncludeAdminChange,
  includeWhitelist,
  onIncludeWhitelistChange,
  confirmText,
  onConfirmTextChange,
  filterSummary,
  blocked,
  onSubmit,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  includeAdmin: boolean;
  onIncludeAdminChange: (next: boolean) => void;
  includeWhitelist: boolean;
  onIncludeWhitelistChange: (next: boolean) => void;
  confirmText: string;
  onConfirmTextChange: (next: string) => void;
  filterSummary: BulkEnableFilterSummary;
  blocked: boolean;
  onSubmit: () => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserCheck className="h-5 w-5" />
            {translate("adminUsers.i18nText.source_282")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_283")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="rounded-md border bg-muted/30 p-3 space-y-2">
            <p className="text-xs font-medium">{translate("adminUsers.i18nText.source_268")}</p>
            <div className="text-xs text-muted-foreground space-y-0.5">
              <p>{translate("adminUsers.i18nText.source_284")}{filterSummary.search}</p>
              <p>{translate("adminUsers.i18nText.source_269")}{filterSummary.role}</p>
              <p>{translate("adminUsers.i18nText.source_270")}{filterSummary.active}</p>
              <p>{translate("adminUsers.i18nText.source_271")}{filterSummary.emby}</p>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">{translate("adminUsers.i18nText.source_272")}</Label>
            <div className="space-y-1.5">
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAdmin}
                  onChange={(e) => onIncludeAdminChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded"
                />
                <span>{translate("adminUsers.i18nText.source_285")}</span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeWhitelist}
                  onChange={(e) => onIncludeWhitelistChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded"
                />
                <span>{translate("adminUsers.i18nText.source_286")}</span>
              </label>
              <p className="rounded-md border border-muted-foreground/20 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                {translate("adminUsers.i18nText.source_287")}</p>
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
            <Label className="text-xs uppercase tracking-wider text-amber-700 dark:text-amber-300">
              {translate("adminUsers.i18nText.source_278")}</Label>
            <p className="text-xs text-muted-foreground">
              {translate("adminUsers.i18nText.source_279")}<span className="font-mono text-foreground">{translate("adminUsers.i18nText.source_081")}</span> {translate("adminUsers.i18nText.source_280")}</p>
            <Input
              value={confirmText}
              onChange={(e) => onConfirmTextChange(e.target.value)}
              placeholder={translate("adminUsers.i18nText.source_081")}
              className="h-9"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button
            onClick={onSubmit}
            disabled={isLoading || confirmText.trim() !== translate("adminUsers.i18nText.source_081") || blocked}
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_288")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 删除用户对话框（支持邀请树级联）。
 * - scope: with_emby（含 Emby）/ local_only（仅本地）/ emby_only（仅 Emby）
 *   只有目标已绑定 Emby 时才显示 with_emby / emby_only 选项
 * - cascadeDepth=1 仅本人；=-1 全子树；其他正整数表示向下 N 层
 * - emby_only + cascadeDepth!==1 时给出二次提醒（仅删 Emby，本地保留）
 */
export type DeleteScope = "with_emby" | "local_only" | "emby_only";

export function DeleteUserDialog({
  open,
  onOpenChange,
  target,
  scope,
  onScopeChange,
  cascadeDepth,
  onCascadeDepthChange,
  onConfirm,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  target: UserInfo | null;
  scope: DeleteScope;
  onScopeChange: (next: DeleteScope) => void;
  cascadeDepth: number;
  onCascadeDepthChange: (next: number) => void;
  onConfirm: () => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{translate("adminUsers.i18nText.source_289")}{target?.username}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_290")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">{translate("adminUsers.i18nText.source_291")}</Label>
            <Select
              value={scope}
              onValueChange={(v) => onScopeChange(v as DeleteScope)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {target?.emby_id && (
                  <SelectItem value="with_emby">{translate("adminUsers.i18nText.source_292")}</SelectItem>
                )}
                <SelectItem value="local_only">{translate("adminUsers.i18nText.source_293")}</SelectItem>
                {target?.emby_id && (
                  <SelectItem value="emby_only">{translate("adminUsers.i18nText.source_294")}</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 rounded-md border bg-muted/30 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                {translate("adminUsers.i18nText.source_240")}</Label>
              <span className="text-[10px] text-muted-foreground">
                {translate("adminUsers.i18nText.source_241")}{cascadeDepth === -1 ? translate("adminUsers.i18nText.source_054") : translate("adminUsers.i18nText.dynamic.depth", { count: cascadeDepth })}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 5, -1].map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant={cascadeDepth === preset ? "default" : "outline"}
                  className="h-7 px-2 text-[11px]"
                  onClick={() => onCascadeDepthChange(preset)}
                >
                  {preset === -1 ? translate("adminUsers.i18nText.source_143") : translate("adminUsers.i18nText.dynamic.depth", { count: preset })}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Input
                type="number"
                inputMode="numeric"
                min={-1}
                max={999}
                value={cascadeDepth}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isNaN(v)) {
                    onCascadeDepthChange(1);
                  } else {
                    onCascadeDepthChange(Math.max(-1, Math.min(999, v)));
                  }
                }}
                placeholder={translate("adminUsers.i18nText.source_242")}
                className="h-9"
              />
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {cascadeDepth === 1 ? (
                <>{translate("adminUsers.i18nText.source_295")}</>
              ) : cascadeDepth === -1 ? (
                <>
                  {translate("adminUsers.i18nText.source_296")}<span className="font-semibold text-foreground"> {translate("adminUsers.i18nText.source_297")}</span>
                  （
                  {scope === "with_emby"
                    ? translate("adminUsers.i18nText.source_298")
                    : scope === "local_only"
                      ? translate("adminUsers.i18nText.source_299")
                      : translate("adminUsers.i18nText.source_300")}
                  {translate("adminUsers.i18nText.source_301")}</>
              ) : (
                <>
                  {translate("adminUsers.i18nText.source_302")}{cascadeDepth - 1} {translate("adminUsers.i18nText.source_303")}{scope === "with_emby"
                    ? translate("adminUsers.i18nText.source_304")
                    : scope === "local_only"
                      ? translate("adminUsers.i18nText.source_305")
                      : translate("adminUsers.i18nText.source_306")}
                  ）。
                </>
              )}
            </p>
            {scope === "emby_only" && cascadeDepth !== 1 && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                {translate("adminUsers.i18nText.source_307")}</p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button variant="destructive" onClick={onConfirm} disabled={isLoading}>
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_308")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 强制绑定 Emby 对话框：管理员手动把已存在的 Emby 账号绑到本地账号。
 * - 出现绑定冲突（该 Emby 已属其它账号）时父组件传入 conflict，按钮变为"夺取"
 * - 父组件可以通过 onUsernameChange 回调清掉 conflict 缓存
 */
export interface BindEmbyConflict {
  emby_username: string;
  conflict_username: string;
  conflict_uid: number | string;
}

export function BindEmbyDialog({
  open,
  onOpenChange,
  target,
  embyName,
  onEmbyNameChange,
  conflict,
  onSubmit,
  isSubmitting,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  target: UserInfo | null;
  embyName: string;
  onEmbyNameChange: (next: string) => void;
  conflict: BindEmbyConflict | null;
  onSubmit: (force: boolean) => void;
  isSubmitting: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="h-5 w-5" />
            {translate("adminUsers.i18nText.source_309")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_310")}{target?.username}（UID {target?.uid}）。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-2">
            <Label htmlFor="bind-emby-name">{translate("adminUsers.i18nText.source_231")}</Label>
            <Input
              id="bind-emby-name"
              value={embyName}
              onChange={(e) => onEmbyNameChange(e.target.value)}
              placeholder={translate("adminUsers.i18nText.source_311")}
              disabled={isSubmitting}
            />
            <p className="text-xs text-muted-foreground">
              {translate("adminUsers.i18nText.source_312")}</p>
          </div>

          {conflict && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <div className="mb-1 flex items-center gap-2 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                <span className="font-medium">{translate("adminUsers.i18nText.source_313")}</span>
              </div>
              <p>
                {translate("adminUsers.i18nText.source_314")}<span className="font-mono">{conflict.emby_username}</span> {translate("adminUsers.i18nText.source_315")}<span className="font-mono">{conflict.conflict_username}</span>
                （UID {conflict.conflict_uid}）。
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {translate("adminUsers.i18nText.source_316")}</p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          {conflict ? (
            <Button
              variant="destructive"
              onClick={() => onSubmit(true)}
              disabled={isSubmitting}
            >
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {translate("adminUsers.i18nText.source_317")}</Button>
          ) : (
            <Button onClick={() => onSubmit(false)} disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {translate("adminUsers.i18nText.source_318")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 一键踢出 TG 群里未绑账号成员的对话框。
 * 视图状态：
 *   - 加载中：尚无 preview，骨架占位 + 提示
 *   - 已得 preview：展示候选人统计 + 二次确认输入框 + "踢出 N 人"按钮
 *   - 已收到 result：替换为结果摘要，按钮区只剩"关闭"
 * 类型来源于 api 调用结果，保持与后端响应严格同步。
 */
export type KickPreviewData = NonNullable<
  Awaited<ReturnType<typeof api.kickUnboundGroupMembers>>["data"]
>;
export type KickRosterStats = NonNullable<
  Awaited<ReturnType<typeof api.getTelegramRosterStats>>["data"]
>;

export function KickUnboundDialog({
  open,
  onOpenChange,
  loading,
  roster,
  preview,
  result,
  confirmText,
  onConfirmTextChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  loading: boolean;
  roster: KickRosterStats | null;
  preview: KickPreviewData | null;
  result: KickPreviewData | null;
  confirmText: string;
  onConfirmTextChange: (next: string) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!loading) onOpenChange(v);
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Send className="h-5 w-5" />
            {translate("adminUsers.i18nText.source_319")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_320")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          {roster && (
            <div className="rounded-md border bg-muted/30 p-3 space-y-1 text-xs">
              <p className="font-medium">{translate("adminUsers.i18nText.source_321")}{roster.chat_id || "—"}）</p>
              <p>{translate("adminUsers.i18nText.source_322")}{roster.active ?? 0}　{translate("adminUsers.i18nText.source_323")}{roster.inactive ?? 0}　Bot: {roster.bots ?? 0}</p>
              {roster.first_seen_at && (
                <p className="text-muted-foreground">
                  {translate("adminUsers.i18nText.source_324")}{formatDate(roster.first_seen_at)}
                  　{translate("adminUsers.i18nText.source_325")}{formatDate(roster.last_seen_at || roster.first_seen_at)}
                </p>
              )}
            </div>
          )}

          {loading && !preview ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              <span className="ml-2 text-xs text-muted-foreground">{translate("adminUsers.i18nText.source_326")}</span>
            </div>
          ) : preview ? (
            <div className="rounded-md border p-3 space-y-1 text-xs">
              <p>{translate("adminUsers.i18nText.source_327")}<strong>{preview.roster_size}</strong>{translate("adminUsers.i18nText.source_328")}{preview.bots_in_roster}）</p>
              <p>{translate("adminUsers.i18nText.source_329")}<strong>{preview.preserved_bound}</strong></p>
              <p>{translate("adminUsers.i18nText.source_330")}<strong>{preview.admins_excluded}</strong></p>
              <p>{translate("adminUsers.i18nText.source_331")}<strong>{preview.excluded_total}</strong></p>
              <p className="text-destructive">
                {translate("adminUsers.i18nText.source_332")}<strong>{preview.targets}</strong>
                <span className="ml-2 text-muted-foreground font-normal">
                  {translate("adminUsers.i18nText.source_333")}{preview.reason_no_account} {translate("adminUsers.i18nText.source_334")}{preview.reason_no_emby} {translate("adminUsers.i18nText.source_335")}{preview.reason_disabled}）
                </span>
              </p>
              {preview.preview_targets && preview.preview_targets.length > 0 && (
                <div className="pt-1">
                  <p className="text-muted-foreground">{translate("adminUsers.i18nText.source_336")}{preview.preview_targets.length} {translate("adminUsers.i18nText.source_337")}</p>
                  <p className="break-all text-[10px] text-muted-foreground">
                    {preview.preview_targets
                      .map((t) => `${t.tg_id}(${t.reason})`)
                      .join(", ")}
                  </p>
                </div>
              )}
            </div>
          ) : null}

          {result ? (
            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-1 text-xs">
              <p className="font-medium text-emerald-600 dark:text-emerald-400">{translate("adminUsers.i18nText.source_338")}</p>
              <p>{translate("adminUsers.i18nText.source_339")}{result.kicked}　{translate("adminUsers.i18nText.source_340")}{result.skipped}</p>
              <p>{translate("adminUsers.i18nText.source_341")}{result.not_in_group}　{translate("adminUsers.i18nText.source_342")}{result.failed}</p>
            </div>
          ) : (
            <div className="space-y-1.5 rounded-md border border-destructive/40 bg-destructive/5 p-3">
              <Label className="text-xs uppercase tracking-wider text-destructive">{translate("adminUsers.i18nText.source_278")}</Label>
              <p className="text-xs text-muted-foreground">
                {translate("adminUsers.i18nText.source_279")}<span className="font-mono text-foreground">{translate("adminUsers.i18nText.source_081")}</span> {translate("adminUsers.i18nText.source_343")}</p>
              <Input
                value={confirmText}
                onChange={(e) => onConfirmTextChange(e.target.value)}
                placeholder={translate("adminUsers.i18nText.source_081")}
                className="h-9"
                disabled={loading}
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {translate("adminUsers.i18nText.source_344")}</Button>
          {!result && (
            <Button
              variant="destructive"
              onClick={onConfirm}
              disabled={
                loading ||
                confirmText.trim() !== translate("adminUsers.i18nText.source_081") ||
                !preview ||
                (preview && preview.targets === 0)
              }
            >
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {translate("adminUsers.i18nText.source_345")}{preview ? preview.targets : 0} {translate("adminUsers.i18nText.source_346")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 清理无效用户对话框：删除未绑定 Telegram 且未绑定 Emby 的非管理员 / 白名单用户。
 * 父组件需要提供 preview 数据（轻量字段：uid / username / register_time），
 * 由两个回调驱动：onPreview 拉取候选、onConfirm 真正执行清理。
 */
export interface CleanupCandidate {
  uid: number | string;
  username: string;
  register_time?: number;
}

export function CleanupInvalidUsersDialog({
  open,
  onOpenChange,
  minDays,
  onMinDaysChange,
  preview,
  confirmText,
  onConfirmTextChange,
  onPreview,
  onConfirm,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  minDays: string;
  onMinDaysChange: (next: string) => void;
  preview: CleanupCandidate[] | null;
  confirmText: string;
  onConfirmTextChange: (next: string) => void;
  onPreview: () => void;
  onConfirm: () => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{translate("adminUsers.i18nText.source_122")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_347")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{translate("adminUsers.i18nText.source_348")}</Label>
            <Input
              type="number"
              min={1}
              placeholder={translate("adminUsers.i18nText.source_349")}
              value={minDays}
              onChange={(e) => onMinDaysChange(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {translate("adminUsers.i18nText.source_350")}{minDays || 7} {translate("adminUsers.i18nText.source_351")}</p>
          </div>

          {preview !== null && (
            <div className="space-y-2">
              <Label>{translate("adminUsers.i18nText.source_352")}{preview.length} {translate("adminUsers.i18nText.source_353")}</Label>
              {preview.length > 0 ? (
                <div className="custom-scrollbar max-h-[min(40dvh,12rem)] overflow-auto overscroll-contain rounded-md border">
                  <table className="w-full min-w-[28rem] text-sm">
                    <thead className="sticky top-0 z-10 bg-muted">
                      <tr className="border-b bg-muted/50">
                        <th className="px-3 py-2 text-left">{translate("adminUsers.i18nText.source_224")}</th>
                        <th className="px-3 py-2 text-left">{translate("adminUsers.i18nText.source_354")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((u) => (
                        <tr key={u.uid} className="border-b">
                          <td className="px-3 py-1.5">{u.username}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">
                            {u.register_time
                              ? new Date(u.register_time * 1000).toLocaleDateString()
                              : "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{translate("adminUsers.i18nText.source_355")}</p>
              )}
            </div>
          )}

          {preview !== null && preview.length > 0 && (
            <div className="space-y-2">
              <Label>{translate("adminUsers.i18nText.source_356")}</Label>
              <Input
                value={confirmText}
                onChange={(e) => onConfirmTextChange(e.target.value)}
                placeholder={translate("adminUsers.i18nText.source_081")}
              />
              <p className="text-xs text-muted-foreground">
                {translate("adminUsers.i18nText.source_357")}</p>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button variant="outline" onClick={onPreview} disabled={isLoading}>
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_358")}</Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={isLoading || !preview || preview.length === 0 || confirmText.trim() !== translate("adminUsers.i18nText.source_081")}
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_095")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 一键踢出未绑 Emby 的系统账号对话框。
 * - 必须先「预览」确认范围，再二次确认输入「确认」才能执行
 * - preview / candidates 类型来自 api.kickNoEmbyUsers，最多展示前 200 行
 */
export type NoEmbyPreviewData = {
  candidate_count: number;
  skipped_admins: number;
  skipped_whitelist: number;
  skipped_unrecognized: number;
  skipped_in_queue: number;
  skipped_pending_register: number;
  skipped_too_recent: number;
  candidates: Array<{
    uid: number | string;
    username: string;
    register_time?: number | null;
    pending_emby?: boolean;
  }>;
};

export function NoEmbyKickDialog({
  open,
  onOpenChange,
  minDays,
  onMinDaysChange,
  minDaysParsed,
  preserveDirect,
  onPreserveDirectChange,
  preview,
  confirmText,
  onConfirmTextChange,
  onPreview,
  onConfirm,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  minDays: string;
  onMinDaysChange: (next: string) => void;
  minDaysParsed: number;
  preserveDirect: boolean;
  onPreserveDirectChange: (next: boolean) => void;
  preview: NoEmbyPreviewData | null;
  confirmText: string;
  onConfirmTextChange: (next: string) => void;
  onPreview: () => void;
  onConfirm: () => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{translate("adminUsers.i18nText.source_123")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_359")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="space-y-2">
              <Label>{translate("adminUsers.i18nText.source_348")}</Label>
              <Input
                type="number"
                min={0}
                value={minDays}
                onChange={(e) => onMinDaysChange(e.target.value)}
                placeholder={translate("adminUsers.i18nText.source_360")}
              />
              <p className="text-[11px] text-muted-foreground">
                {minDaysParsed > 0
                  ? translate("adminUsers.i18nText.dynamic.cleanupOlderThan", { days: minDaysParsed })
                  : translate("adminUsers.i18nText.source_361")}
              </p>
            </div>
            <label className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2">
              <input
                type="checkbox"
                checked={preserveDirect}
                onChange={(e) => onPreserveDirectChange(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <span className="text-xs">
                {translate("adminUsers.i18nText.source_362")}<span className="block text-[10px] text-muted-foreground">
                  {translate("adminUsers.i18nText.source_363")}</span>
              </span>
            </label>
          </div>

          <p className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-amber-700 dark:text-amber-300">
            {translate("adminUsers.i18nText.source_364")}</p>

          {preview && (
            <div className="space-y-2">
              <Label>{translate("adminUsers.i18nText.source_352")}{preview.candidate_count} {translate("adminUsers.i18nText.source_365")}</Label>
              <div className="flex flex-wrap gap-1.5 text-[10px]">
                <Badge variant="outline">{translate("adminUsers.i18nText.source_135")}{preview.skipped_admins}</Badge>
                <Badge variant="outline">{translate("adminUsers.i18nText.source_136")}{preview.skipped_whitelist}</Badge>
                <Badge variant="outline">{translate("adminUsers.i18nText.source_366")}{preview.skipped_unrecognized}</Badge>
                <Badge variant="outline">{translate("adminUsers.i18nText.source_367")}{preview.skipped_in_queue}</Badge>
                {preview.skipped_pending_register > 0 && (
                  <Badge variant="outline">{translate("adminUsers.i18nText.source_368")}{preview.skipped_pending_register}</Badge>
                )}
                {preview.skipped_too_recent > 0 && (
                  <Badge variant="outline">{translate("adminUsers.i18nText.source_369")}{preview.skipped_too_recent}</Badge>
                )}
              </div>
              {preview.candidate_count > 0 ? (
                <div className="custom-scrollbar max-h-[min(44dvh,14rem)] overflow-auto overscroll-contain rounded-md border">
                  <table className="w-full min-w-[38rem] text-sm">
                    <thead className="sticky top-0 z-10 bg-muted">
                      <tr className="border-b bg-muted/50">
                        <th className="px-3 py-2 text-left">UID</th>
                        <th className="px-3 py-2 text-left">{translate("adminUsers.i18nText.source_224")}</th>
                        <th className="px-3 py-2 text-left">{translate("adminUsers.i18nText.source_354")}</th>
                        <th className="px-3 py-2 text-left">{translate("adminUsers.i18nText.source_138")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.candidates.slice(0, 200).map((u) => (
                        <tr key={u.uid} className="border-b">
                          <td className="px-3 py-1.5 font-mono text-xs">{u.uid}</td>
                          <td className="px-3 py-1.5">{u.username}</td>
                          <td className="px-3 py-1.5 text-muted-foreground">
                            {u.register_time
                              ? new Date(u.register_time * 1000).toLocaleDateString()
                              : "-"}
                          </td>
                          <td className="px-3 py-1.5 text-xs">
                            {u.pending_emby ? translate("adminUsers.i18nText.source_370") : translate("adminUsers.i18nText.source_199")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.candidates.length > 200 && (
                    <p className="px-3 py-1.5 text-xs text-muted-foreground">
                      {translate("adminUsers.i18nText.source_371")}</p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{translate("adminUsers.i18nText.source_372")}</p>
              )}
            </div>
          )}

          {preview && preview.candidate_count > 0 && (
            <div className="space-y-2">
              <Label>{translate("adminUsers.i18nText.source_356")}</Label>
              <Input
                value={confirmText}
                onChange={(e) => onConfirmTextChange(e.target.value)}
                placeholder={translate("adminUsers.i18nText.source_081")}
              />
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {translate("adminUsers.i18nText.source_209")}</Button>
          <Button variant="outline" onClick={onPreview} disabled={isLoading}>
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_358")}</Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={
              isLoading ||
              !preview ||
              preview.candidate_count === 0 ||
              confirmText.trim() !== translate("adminUsers.i18nText.source_081")
            }
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {translate("adminUsers.i18nText.source_345")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 重置用户密码对话框：支持系统 / Emby / 同时三档。
 * - 已成功执行时切换到结果视图（明文密码 + 复制按钮 + 完成）
 * - emby_bound=false 时仅允许 scope=system
 */
export interface ResetPasswordResult {
  scope: "system" | "emby" | "both";
  new_password: string;
  auto_generated: boolean;
}

export function ResetPasswordDialog({
  open,
  onOpenChange,
  user,
  scope,
  onScopeChange,
  auto,
  onAutoChange,
  custom,
  onCustomChange,
  result,
  onSubmit,
  onCopyPassword,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  user: UserInfo | null;
  scope: "system" | "emby" | "both";
  onScopeChange: (next: "system" | "emby" | "both") => void;
  auto: boolean;
  onAutoChange: (next: boolean) => void;
  custom: string;
  onCustomChange: (next: string) => void;
  result: ResetPasswordResult | null;
  onSubmit: () => void;
  onCopyPassword: (password: string) => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{translate("adminUsers.i18nText.source_373")}{user?.username}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_374")}</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3">
            <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5">
              <p className="text-sm">
                <span className="text-muted-foreground">{translate("adminUsers.i18nText.source_375")}</span>
                <span className="font-medium">
                  {result.scope === "system"
                    ? translate("adminUsers.i18nText.source_376")
                    : result.scope === "emby"
                      ? translate("adminUsers.i18nText.source_377")
                      : translate("adminUsers.i18nText.source_378")}
                </span>
              </p>
              <p className="text-sm text-muted-foreground">
                {result.auto_generated ? translate("adminUsers.i18nText.source_379") : translate("adminUsers.i18nText.source_380")}{translate("adminUsers.i18nText.source_381")}</p>
              <code className="block break-all rounded bg-background px-2 py-1.5 text-base font-mono">
                {result.new_password}
              </code>
              <p className="text-xs text-muted-foreground">
                {translate("adminUsers.i18nText.source_382")}</p>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => onCopyPassword(result.new_password)}>
                {translate("adminUsers.i18nText.source_383")}</Button>
              <Button onClick={() => onOpenChange(false)}>{translate("adminUsers.i18nText.source_384")}</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{translate("adminUsers.i18nText.source_385")}</Label>
              <Select value={scope} onValueChange={(v) => onScopeChange(v as "system" | "emby" | "both")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="both" disabled={!user?.emby_bound}>
                    {translate("adminUsers.i18nText.source_386")}</SelectItem>
                  <SelectItem value="system">{translate("adminUsers.i18nText.source_387")}</SelectItem>
                  <SelectItem value="emby" disabled={!user?.emby_bound}>
                    {translate("adminUsers.i18nText.source_377")}</SelectItem>
                </SelectContent>
              </Select>
              {!user?.emby_bound && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {translate("adminUsers.i18nText.source_388")}</p>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => onAutoChange(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <span>{translate("adminUsers.i18nText.source_389")}</span>
            </label>

            {!auto && (
              <div className="space-y-2">
                <Label>{translate("adminUsers.i18nText.source_390")}</Label>
                <Input
                  type="text"
                  value={custom}
                  onChange={(e) => onCustomChange(e.target.value)}
                  placeholder={translate("adminUsers.i18nText.source_391")}
                  autoComplete="new-password"
                />
                <p className="text-[11px] text-muted-foreground">
                  {translate("adminUsers.i18nText.source_392")}</p>
              </div>
            )}
          </div>
        )}

        {!result && (
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {translate("adminUsers.i18nText.source_209")}</Button>
            <Button onClick={onSubmit} disabled={isLoading}>
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {translate("adminUsers.i18nText.source_393")}</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * 强制重置 Emby 密码对话框（不需要本地账号绑定）。
 * 与 ResetPasswordDialog 同样支持随机 / 自定义 + 结果视图复制按钮。
 */
export interface ForceEmbyPasswordResult {
  emby_username: string;
  linked_local_user: boolean;
  new_password: string;
}

export function ForceEmbyPasswordDialog({
  open,
  onOpenChange,
  embyName,
  onEmbyNameChange,
  newPwd,
  onNewPwdChange,
  auto,
  onAutoChange,
  result,
  onSubmit,
  onCopyPassword,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  embyName: string;
  onEmbyNameChange: (next: string) => void;
  newPwd: string;
  onNewPwdChange: (next: string) => void;
  auto: boolean;
  onAutoChange: (next: boolean) => void;
  result: ForceEmbyPasswordResult | null;
  onSubmit: () => void;
  onCopyPassword: (password: string) => void;
  isLoading: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{translate("adminUsers.i18nText.source_394")}</DialogTitle>
          <DialogDescription>
            {translate("adminUsers.i18nText.source_395")}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="space-y-3">
            <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5">
              <p className="text-sm">
                <span className="text-muted-foreground">{translate("adminUsers.i18nText.source_396")}</span>
                <span className="font-medium break-all">{result.emby_username}</span>
              </p>
              <p className="text-sm">
                <span className="text-muted-foreground">{translate("adminUsers.i18nText.source_397")}</span>
                <span className="font-medium">{result.linked_local_user ? translate("adminUsers.i18nText.source_398") : translate("adminUsers.i18nText.source_399")}</span>
              </p>
              <p className="text-sm">
                <span className="text-muted-foreground">{translate("adminUsers.i18nText.source_400")}</span>
              </p>
              <code className="block break-all rounded bg-background px-2 py-1.5 text-base font-mono">
                {result.new_password}
              </code>
              <p className="text-xs text-muted-foreground">{translate("adminUsers.i18nText.source_401")}</p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onCopyPassword(result.new_password)}>
                {translate("adminUsers.i18nText.source_383")}</Button>
              <Button onClick={() => onOpenChange(false)}>{translate("adminUsers.i18nText.source_384")}</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{translate("adminUsers.i18nText.source_231")}</Label>
              <Input
                placeholder={translate("adminUsers.i18nText.source_402")}
                value={embyName}
                onChange={(e) => onEmbyNameChange(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="forcePwdAuto"
                checked={auto}
                onChange={(e) => onAutoChange(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <Label htmlFor="forcePwdAuto" className="cursor-pointer">
                {translate("adminUsers.i18nText.source_403")}</Label>
            </div>
            {!auto && (
              <div className="space-y-2">
                <Label>{translate("adminUsers.i18nText.source_390")}</Label>
                <Input
                  type="text"
                  value={newPwd}
                  onChange={(e) => onNewPwdChange(e.target.value)}
                  placeholder={translate("adminUsers.i18nText.source_391")}
                  autoComplete="new-password"
                />
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {translate("adminUsers.i18nText.source_209")}</Button>
              <Button onClick={onSubmit} disabled={isLoading}>
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {translate("adminUsers.i18nText.source_404")}</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
