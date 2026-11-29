"use client";

import { Fragment } from "react";
import {
  Ban,
  CalendarClock,
  Edit,
  ExternalLink,
  Key,
  Mail,
  MonitorCheck,
  MonitorX,
  MoreHorizontal,
  RefreshCcw,
  RefreshCw,
  Trash2,
  UserPlus,
  UserX,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { UserInfo } from "@/lib/api";
import { translate, type MessageKey, type MessageParams } from "@/lib/copy";
import { formatDate, isPermanentDateValue } from "@/lib/utils";
import { sanitizeImageUrl } from "@/lib/safe-url";
import { API_BASE } from "@/lib/api-request";

type TFunc = (key: MessageKey, params?: MessageParams) => string;

export function renderRoleBadge(role: number, t: TFunc) {
  if (role === 0) return <Badge variant="destructive">{translate("adminUsers.copyText.source_135")}</Badge>;
  if (role === 2) return <Badge variant="secondary">{translate("adminUsers.copyText.source_136")}</Badge>;
  return <Badge variant="outline">{translate("adminUsers.copyText.source_137")}</Badge>;
}

export function renderWebStatusBadge(user: UserInfo) {
  return user.active
    ? <Badge variant="default">{translate("adminUsers.copyText.source_405")}</Badge>
    : <Badge variant="destructive">{translate("adminUsers.copyText.source_406")}</Badge>;
}

export function renderEmbyStatusCell(user: UserInfo) {
  if (!user.emby_id) return <span className="text-xs text-muted-foreground">{translate("adminUsers.copyText.source_199")}</span>;
  const disabled = user.emby_disabled;
  return (
    <div className="space-y-1">
      <span className="text-xs block truncate max-w-[200px]" title={user.emby_username || user.emby_id}>
        {user.emby_username || user.emby_id}
      </span>
      {disabled
        ? <Badge variant="destructive" className="text-[10px]">{translate("adminUsers.copyText.source_148")}</Badge>
        : <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-600">{translate("adminUsers.copyText.source_147")}</Badge>}
    </div>
  );
}

export function renderExpireCell(user: UserInfo, t: TFunc) {
  const raw = user.expired_at;
  if (raw === null || raw === undefined) return <span className="text-xs text-muted-foreground">{translate("adminUsers.copyText.source_186")}</span>;
  if (raw === 0) return <span className="text-xs text-muted-foreground">{translate("adminUsers.copyText.source_186")}</span>;
  if (isPermanentDateValue(raw)) return <Badge variant="default">{translate("adminUsers.copyText.source_084")}</Badge>;
  const date = formatDate(raw);
  const now = Date.now();
  const expired = typeof raw === "string" ? new Date(raw).getTime() < now : raw * 1000 < now;
  return <span className={`text-xs ${expired ? "text-destructive font-medium" : "text-muted-foreground"}`}>{date}</span>;
}

function normalizeAssetUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("http")) return sanitizeImageUrl(trimmed);
  if (trimmed.startsWith("/")) return sanitizeImageUrl(`${API_BASE}${trimmed}`);
  return sanitizeImageUrl(trimmed);
}

export function UserAvatar({ user }: { user: UserInfo }) {
  const src = normalizeAssetUrl(user.avatar);
  return (
    <Avatar className="h-8 w-8 shrink-0 ring-1 ring-border/50">
      <AvatarImage src={src} />
      <AvatarFallback className="bg-primary/10 text-primary text-xs font-bold">
        {user.username.charAt(0).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}

export interface UserActionsMenuHandlers {
  onEdit: (user: UserInfo) => void;
  onRenew: (user: UserInfo) => void;
  onCancelPermanent: (user: UserInfo) => void;
  onSetExpiry: (user: UserInfo) => void;
  onResetPassword: (user: UserInfo) => void;
  onBindEmby: (user: UserInfo) => void;
  onEmbyDisable: (user: UserInfo) => void;
  onEmbyEnable: (user: UserInfo) => void;
  onBindEmail: (user: UserInfo) => void;
  onBindTelegram: (user: UserInfo) => void;
  onSyncBindings: (user: UserInfo) => void;
  onRefreshStatus: (user: UserInfo, scope: "telegram" | "emby") => void;
  onForceUnbind: (user: UserInfo) => void;
  onClearRegistrationQueue: (user: UserInfo) => void;
  onGrantRegistrationEntitlement: (user: UserInfo) => void;
  onToggleActive: (user: UserInfo) => void;
  onDelete: (user: UserInfo) => void;
}

function MenuTitle({ title, desc }: { title: string; desc: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="leading-4 text-sm">{title}</span>
      <span className="max-w-[210px] truncate text-[11px] leading-4 text-muted-foreground">{desc}</span>
    </span>
  );
}

function MenuText({ title, desc }: { title: string; desc?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="leading-4 text-sm">{title}</span>
      {desc && <span className="max-w-[190px] truncate text-[11px] leading-4 text-muted-foreground">{desc}</span>}
    </span>
  );
}

export function UserActionsMenu({
  user,
  handlers,
  t,
}: {
  user: UserInfo;
  handlers: UserActionsMenuHandlers;
  t: TFunc;
}) {
  const actionState = user.admin_action_state;
  const showCancelPermanent = isPermanentDateValue(user.expired_at) && user.role !== 0 && Boolean(user.emby_id);
  const entitlementDisabled = actionState ? !actionState.can_grant_registration_entitlement : Boolean(user.emby_id) || !user.active;
  const entitlementReason = actionState?.reasons?.grant_registration_entitlement || (
    entitlementDisabled
      ? Boolean(user.emby_id) ? translate("adminUsers.copyText.source_407") : translate("adminUsers.copyText.source_408")
      : ""
  );
  const canClearRegistrationQueue = actionState?.can_clear_registration_queue ?? (!user.emby_id && user.active);
  const canEnableEmby = actionState?.can_enable_emby ?? (Boolean(user.emby_id) && user.active);
  const enableEmbyReason = actionState?.reasons?.enable_emby || (user.active ? translate("adminUsers.copyText.source_409") : translate("adminUsers.copyText.source_410"));
  const canDelete = actionState?.can_delete ?? user.role !== 0;
  const deleteReason = actionState?.reasons?.delete || "";
  const showRegistrationActions = canClearRegistrationQueue || !user.emby_id || user.pending_emby;
  const isAdmin = user.role === 0;
  const toggleTitle = user.active ? translate("adminUsers.copyText.source_411") : translate("adminUsers.copyText.source_412");
  const toggleDesc = user.active ? translate("adminUsers.copyText.source_413") : translate("adminUsers.copyText.source_414");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={translate("adminUsers.copyText.dynamic.rowActions", { username: user.username })}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="custom-scrollbar max-h-[min(82dvh,640px)] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain">
        <DropdownMenuItem onClick={() => handlers.onEdit(user)}>
          <Edit className="mr-2 h-4 w-4" />
          <MenuTitle title={translate("adminUsers.copyText.source_415")} desc={translate("adminUsers.copyText.source_416")} />
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handlers.onRenew(user)}>
          <CalendarClock className="mr-2 h-4 w-4" />
          <MenuTitle title={translate("adminUsers.copyText.source_417")} desc={translate("adminUsers.copyText.source_418")} />
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handlers.onResetPassword(user)}>
          <Key className="mr-2 h-4 w-4" />
          <MenuTitle title={translate("adminUsers.copyText.source_393")} desc={translate("adminUsers.copyText.source_419")} />
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Ban className="mr-2 h-4 w-4" />
            <MenuText title={translate("adminUsers.copyText.source_420")} desc={translate("adminUsers.copyText.source_421")} />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-[min(18rem,calc(100vw-1.5rem))]">
            <DropdownMenuItem onClick={() => handlers.onToggleActive(user)} className={user.active ? "text-amber-600 focus:text-amber-600" : ""}>
              <Ban className="mr-2 h-4 w-4" />
              <MenuTitle title={toggleTitle} desc={toggleDesc} />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handlers.onSetExpiry(user)}>
              <CalendarClock className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_422")} desc={translate("adminUsers.copyText.source_423")} />
            </DropdownMenuItem>
            {showCancelPermanent && (
              <DropdownMenuItem onClick={() => handlers.onCancelPermanent(user)}>
                <CalendarClock className="mr-2 h-4 w-4" />
                <MenuTitle title={translate("adminUsers.copyText.source_424")} desc={translate("adminUsers.copyText.source_425")} />
              </DropdownMenuItem>
            )}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <MonitorCheck className="mr-2 h-4 w-4" />
            <MenuText title={translate("adminUsers.copyText.source_178")} desc={translate("adminUsers.copyText.source_426")} />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-[min(18rem,calc(100vw-1.5rem))]">
            <DropdownMenuItem onClick={() => handlers.onBindEmby(user)}>
              <ExternalLink className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_142")} desc={translate("adminUsers.copyText.source_427")} />
            </DropdownMenuItem>
            {user.emby_id && (
              <>
                <DropdownMenuItem onClick={() => handlers.onEmbyDisable(user)}>
                  <MonitorX className="mr-2 h-4 w-4" />
                  <MenuTitle title={translate("adminUsers.copyText.source_069")} desc={translate("adminUsers.copyText.source_428")} />
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handlers.onEmbyEnable(user)} disabled={!canEnableEmby} title={enableEmbyReason}>
                  <MonitorCheck className="mr-2 h-4 w-4" />
                  <MenuTitle title={translate("adminUsers.copyText.source_068")} desc={enableEmbyReason} />
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handlers.onForceUnbind(user)}>
                  <UserX className="mr-2 h-4 w-4" />
                  <MenuTitle title={translate("adminUsers.copyText.source_032")} desc={translate("adminUsers.copyText.source_429")} />
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => handlers.onRefreshStatus(user, "emby")}>
              <RefreshCcw className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_430")} desc={translate("adminUsers.copyText.source_431")} />
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Mail className="mr-2 h-4 w-4" />
            <MenuText title={translate("adminUsers.copyText.source_432")} desc={translate("adminUsers.copyText.source_433")} />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-[min(18rem,calc(100vw-1.5rem))]">
            <DropdownMenuItem onClick={() => handlers.onBindEmail(user)}>
              <Mail className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_434")} desc={translate("adminUsers.copyText.source_435")} />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handlers.onBindTelegram(user)}>
              <ExternalLink className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_436")} desc={translate("adminUsers.copyText.source_437")} />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => handlers.onSyncBindings(user)}>
              <RefreshCw className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_438")} desc={translate("adminUsers.copyText.source_439")} />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handlers.onRefreshStatus(user, "telegram")}>
              <RefreshCcw className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_440")} desc={translate("adminUsers.copyText.source_441")} />
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        {showRegistrationActions && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <UserPlus className="mr-2 h-4 w-4" />
              <MenuText title={translate("adminUsers.copyText.source_442")} desc={translate("adminUsers.copyText.source_443")} />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-[min(18rem,calc(100vw-1.5rem))]">
              <DropdownMenuItem onClick={() => handlers.onClearRegistrationQueue(user)} disabled={!canClearRegistrationQueue}>
                <CalendarClock className="mr-2 h-4 w-4" />
                <MenuTitle title={translate("adminUsers.copyText.source_119")} desc={canClearRegistrationQueue ? translate("adminUsers.copyText.source_444") : translate("adminUsers.copyText.source_445")} />
              </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handlers.onGrantRegistrationEntitlement(user)} disabled={entitlementDisabled} title={entitlementReason}>
              <UserPlus className="mr-2 h-4 w-4" />
              <MenuTitle title={translate("adminUsers.copyText.source_446")} desc={entitlementReason || translate("adminUsers.copyText.source_447")} />
            </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}

        <DropdownMenuSeparator />

        {!isAdmin && (
          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => handlers.onDelete(user)} disabled={!canDelete} title={deleteReason}>
            <Trash2 className="mr-2 h-4 w-4" />
            <MenuTitle title={translate("adminUsers.copyText.source_289")} desc={deleteReason || translate("adminUsers.copyText.source_448")} />
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
