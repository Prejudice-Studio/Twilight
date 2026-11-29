# Twilight WebUI

这是 Twilight 唯一随项目发布的前端，基于 Next.js App Router、React、TypeScript 和 Tailwind CSS。产品界面使用简体中文；文案集中在 `src/copy.json`，保留文案访问框架但不提供语言切换。

## 本地开发

需要与仓库 `package.json`、CI 工作流一致的 Node.js 和 pnpm 版本。

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

开发服务器默认运行于 <http://localhost:3000>。本地 API 请求经 `next.config.mjs` 转发；需要独立后端时，可在 `.env.local` 设置 `NEXT_PUBLIC_API_URL`。站点名称、页面标题、描述、图标及登录背景的构建变量见 `src/lib/env.ts` 和 `docs/features/background.md`。

## 检查与构建

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm start
```

Firefox 是响应式界面的基准浏览器。CI 使用 `pnpm test:responsive-firefox` 检查关键页面的窄屏布局；数据库集成验证由仓库根目录的 Go 测试工作流负责。

## 代码边界

- 页面位于 `src/app/`，共享布局与组件位于 `src/components/`。
- 产品 API 调用统一通过 `src/lib/api.ts` 和 `src/lib/api-request.ts`；新增接口优先使用 `/api/v2/*`。
- 文案集中在 `src/copy.json`；不要新增语言选择、浏览器语言检测或额外翻译目录。
- 可取消的数据读取使用 `useAsyncResource` 和 `AbortSignal`，避免过期响应覆盖新状态。
- 桌面、平板、手机及窄 Firefox 视口均需保持控件可操作、文字可换行、长列表在自身区域滚动。

## 发布

生产 WebUI 由 `pnpm build` 生成 Next.js standalone 产物。GitHub Release 工作流将它与后端二进制打包；生产部署步骤见[安装部署指南](../docs/guides/install.md)。

许可证与归属说明见仓库根目录的 [LICENSE](../LICENSE) 和 [NOTICE](../NOTICE)。
