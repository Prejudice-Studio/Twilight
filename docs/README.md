# Twilight 文档

按任务查阅对应文档。涉及代码现状时，以 Go 后端、`webui/` 与 GitHub Actions 工作流为准；行为变更应同步更新相关文档。

## 开始使用

| 文档 | 内容 |
| ---- | ---- |
| [项目介绍](../README.md) | 适用场景、功能和快速开始 |
| [安装部署](guides/install.md) | Linux + systemd、PostgreSQL、反向代理和升级 |
| [安全加固](guides/security.md) | 生产安全配置与边界 |

## 开发与架构

| 文档 | 内容 |
| ---- | ---- |
| [开发指南](guides/development.md) | 本地开发、验证、代码与提交流程 |
| [模块化架构](guides/modular-architecture.md) | 后端分层、前端边界和渐进式拆分原则 |
| [WebUI 文案约定](guides/webui-copy.md) | 简体中文文案目录与使用方式 |

## API 与运维参考

| 文档 | 内容 |
| ---- | ---- |
| [API 路由索引](reference/api-index.md) | 方法、路径、鉴权与模块索引 |
| [后端 API 详参](reference/backend-api.md) | 请求、响应、错误码和兼容说明 |
| [后端架构与配置](reference/backend.md) | Go 入口、配置、PostgreSQL、调度和运行日志 |
| [API Key](reference/api-key.md) | 外部系统接入与权限范围 |
| [开发者 JS](reference/developer-js.md) | Telegram 自定义 JS 沙箱 |
| [许可证说明](reference/license.md) | AGPL 与归属要求 |

## 功能说明

| 文档 | 内容 |
| ---- | ---- |
| [背景与头像](features/background.md) | 上传、访问控制、缓存和认证页资源 |
| [Emby 管理](features/emby-admin.md) | 账号、设备/IP、活动日志与线路 |
| [邮箱](features/email.md) | 验证、通知与找回密码 |
| [媒体请求](features/media-requests.md) | 搜索、库存与求片流程 |
| [工单](features/tickets.md) | 会话、状态、附件、分页与旧数据兼容 |
| [注册码](features/regcodes.md) | 注册、续期和白名单码 |
| [签到与积分](features/signin.md) | 签到、余额与续期 |
| [Telegram Bot](features/telegram-bot.md) | 绑定、登录、命令和群组功能 |
| [公告](features/announcements.md) | 可见性、确认和安全渲染 |
| [通知](features/notifications.md) | Telegram / 邮件投递偏好 |
| [双重验证](features/two-factor.md) | TOTP、备用码与恢复 |

邀请入口和播放排行榜已经移除，不再作为当前功能列入目录。旧邀请和播放数据如仍存在，只按迁移兼容逻辑保留，不表示对应功能仍可使用。

## 维护规则

- 用户可见文档使用简体中文。
- 路由与 WebUI 调用覆盖由 CI 脚本核对；新增接口时更新 API 索引及必要的详参。
- 不再维护已完成的一次性计划作为产品现状。历史设计和计划留在 `docs/specs/`、`docs/plans/`，应以归档说明标注状态。
- 文档与实现不一致时，以当前代码及接口行为为准，并修正文档。
