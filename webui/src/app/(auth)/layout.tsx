"use client";

import { useEffect, useMemo } from "react";
import { usePathname } from "next/navigation";
import { useSystemStore } from "@/store/system";

// Validate env color against a strict CSS color pattern to prevent injection
// if this value ever migrates from build-time env to runtime config.
const rawAuthTextColor = process.env.NEXT_PUBLIC_AUTH_TEXT_COLOR;
const CSS_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s,.%]+\)|hsla?\([\d\s,.%/]+\)|[a-z]{3,20})$/;
const authTextColor = rawAuthTextColor && CSS_COLOR_RE.test(rawAuthTextColor.trim())
  ? rawAuthTextColor.trim()
  : undefined;

// 背景图叠加层不透明度，默认 0.4（范围 0-1），通过 NEXT_PUBLIC_AUTH_BG_OVERLAY_OPACITY 控制。
const rawOverlay = process.env.NEXT_PUBLIC_AUTH_BG_OVERLAY_OPACITY;
const overlayOpacity = (() => {
  if (!rawOverlay) return 0.4;
  const n = Number(rawOverlay);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.4;
})();

// 右侧面板背景不透明度，默认 0.82（范围 0-1），通过 NEXT_PUBLIC_AUTH_PANEL_OPACITY 控制。
const rawPanel = process.env.NEXT_PUBLIC_AUTH_PANEL_OPACITY;
const panelOpacity = (() => {
  if (!rawPanel) return 0.82;
  const n = Number(rawPanel);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.82;
})();

// 登录页背景图完全由构建期环境变量决定（NEXT_PUBLIC_AUTH_BACKGROUND_URL），
// 不再在运行时请求 /system/info 拉取后端配置，登录页因此少一次阻塞网络往返。
const rawAuthBackgroundUrl = process.env.NEXT_PUBLIC_AUTH_BACKGROUND_URL;

// 轻量校验：只接受 https/http 绝对地址或站内 / 开头的相对路径；拒绝协议相对
// //host、凭据、换行与控制字符，避免 CSS 注入。
function resolveBuildTimeAuthBackground(raw?: string): string | undefined {
  const value = raw?.trim();
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return undefined;
  if (value.startsWith("/")) return value.startsWith("//") ? undefined : value;
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const fetchInfo = useSystemStore((s) => s.fetchInfo);
  const pathname = usePathname();
  const safeBg = useMemo(() => resolveBuildTimeAuthBackground(rawAuthBackgroundUrl), []);

  // 背景/图标已由构建期变量决定，但登录/注册页的功能开关仍需要 features，
  // 所以保留这次 systemInfo 读取。
  useEffect(() => {
    void fetchInfo();
  }, [fetchInfo]);

  const backgroundStyle = safeBg
    ? {
        backgroundImage: `url(${JSON.stringify(safeBg)})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
      }
    : undefined;

  return (
    <>
      {authTextColor && (
        <style>{`
          .auth-custom-color,
          .auth-custom-color h1, .auth-custom-color h2, .auth-custom-color h3,
          .auth-custom-color p, .auth-custom-color span, .auth-custom-color label,
          .auth-custom-color code, .auth-custom-color div, .auth-custom-color li,
          .auth-custom-color [class*="text-foreground"],
          .auth-custom-color [class*="text-muted-foreground"] {
            color: ${authTextColor} !important;
          }
        `}</style>
      )}
      {/* 注入面板 / 叠加层透明度 CSS 变量 */}
      <style>{`
        :root {
          --auth-panel-opacity: ${panelOpacity};
          --auth-panel-opacity-has-bg: ${Math.min(1, panelOpacity + 0.08).toFixed(2)};
        }
      `}</style>
      <div
        className={`relative min-h-dvh bg-background ${safeBg ? "auth-has-bg" : ""}`}
        style={backgroundStyle}
      >
        {!safeBg && (
          <>
            <div className="shell-glow shell-glow-left" />
            <div className="shell-glow shell-glow-right" />
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_10%,hsl(var(--primary)/0.12),transparent_35%),radial-gradient(circle_at_80%_90%,hsl(var(--primary)/0.08),transparent_30%)]" />
          </>
        )}
        {safeBg && (
          <div
            className="pointer-events-none absolute inset-0 z-[1] bg-background backdrop-blur-[2px]"
            style={{ opacity: overlayOpacity }}
          />
        )}
        <main className={`auth-panel auth-card-text ${authTextColor ? "auth-custom-color" : ""}`}>
          {/* 登录/注册/忘记密码之间切换时按 pathname 重放一次淡入。 */}
          <div key={pathname} className="auth-panel-inner route-enter space-y-7">
            {children}
          </div>
        </main>
      </div>
    </>
  );
}
