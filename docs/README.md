# Twilight 文档导航

按场景快速定位。文档分为三类：**指南（guides）** 面向部署与开发的操作流程，**参考（reference）** 面向接口与配置的速查，**功能专题（features）** 面向单个业务模块的设计与用法。

## 新手与部署

| 文档 | 适用人群 |
| ---- | -------- |
| [项目概览](../README.md) | 所有用户 |
| [安装部署](./guides/install.md) | Linux / systemd / Nginx / PostgreSQL 部署运维 |

## 指南 guides

| 文档 | 用途 |
| ---- | ---- |
| [安装部署](./guides/install.md) | 后端构建、PostgreSQL、HTTPS 反代、systemd 一键脚本、运行数据与密钥 |
| [开发指南](./guides/development.md) | 目录结构、后端/前端命令、API 与安全规范、Git 分支与发布流程 |
| [模块化架构与解耦指南](./guides/modular-architecture.md) | 后端/前端分层边界、依赖方向、大文件拆分顺序与 review 清单 |
| [前端多语言开发](./guides/i18n.md) | WebUI locale 命名、语言文件、翻译接入与新增语言流程 |
| [安全加固](./guides/security.md) | 生产安全基线：CORS、SSRF、限流、密钥、上传、自动更新检查清单 |

## 参考 reference

| 文档 | 用途 |
| ---- | ---- |
| [Go 后端架构与配置](./reference/backend.md) | 目录结构、配置加载与保存语义、环境变量、Redis、状态存储、迁移、运行日志 |
| [API 路由索引](./reference/api-index.md) | `/api/v1` 与 `/api/v2` 完整路由清单、鉴权级别、模块归属（依据 `routes.go` 与 `routes_v2.go`） |
| [后端 API 详参](./reference/backend-api.md) | REST 接口规范、认证、错误码、请求/响应示例 |
| [API Key 外部接入](./reference/api-key.md) | 第三方系统集成、权限矩阵、调用示例 |
| [开发者 JS 沙箱参考](./reference/developer-js.md) | Telegram Bot 自定义 JS 的运行模型、内置对象、函数、权限边界与示例 |
| [许可证与二次开发](./reference/license.md) | AGPL 商业使用、修改版开源、网络部署源码提供与署名保留要求 |

## 功能专题 features

| 文档 | 用途 |
| ---- | ---- |
| [注册码与卡码](./features/regcodes.md) | 注册码 / 续期码 / 白名单码 / 诱饵码规则、生成格式与随机算法 |
| [签到与积分续期](./features/signin.md) | 每日签到、积分余额、手动续期与两级开关自动续期 |
| [邮箱验证与找回密码](./features/email.md) | SMTP 发信、验证码格式/有效期、强制绑定门、改密二次校验、邮箱找回、域名黑白名单、管理员邮箱管理区 |
| [邀请树](./features/invite.md) | 邀请关系管理、配置、用户/管理员接口、删除与启停级联语义 |
| [邀请历史脏数据修复](./features/invite-data-repair.md) | 防止断开上下级后被旧关系或旧邀请码占用记录恢复 |
| [求片系统](./features/media-requests.md) | 状态流转、活跃队列、管理员审核与外部回调语义 |
| [工单系统](./features/tickets.md) | 双方回复、状态流转、并发限额与类型管理 |
| [公告系统](./features/announcements.md) | 公告渲染模式（plain / markdown / bbcode）与前端安全清洗 |
| [背景与头像](./features/background.md) | 受控上传资源读取、背景 CSS 安全约束 |
| [Telegram Bot 命令](./features/telegram-bot.md) | Bot 命令、权限边界、群聊安全约束与文案配置 |
| [Emby 管理](./features/emby-admin.md) | 账号/设备/IP 审查、活动日志、线路下发与探测、播放数据可见性边界 |
| [播放排行榜](./features/playback-rank.md) | 日榜/周榜的数据源、窗口、缓存、开关与脱敏口径 |
| [通知设置](./features/notifications.md) | 按事件配置 Telegram / 邮件通知、用户级偏好与投递门禁 |
| [双重验证（2FA）](./features/two-factor.md) | TOTP 绑定、备用码、登录二次校验与恢复流程 |

## 其他

- API 文档：服务启动后访问 `/api/v2/docs`（`/api/v1/docs` 仅作兼容入口）

## 说明

- 若文档与代码行为冲突，以 `internal/api/`、`internal/store/`、`internal/config/` 与实际接口返回为准。
- 全部文档已对照 Go 后端源码核对；旧 Python 时代的描述（独立 SQLite 库、`X-Twilight-Client` 写请求校验等）已订正。
- **API 版本**：前端默认调用 `/api/v2/*`，`/api/v1/*` 仅作外部集成与 `NEXT_PUBLIC_USE_V1_COMPAT=true` 回退面。文档中出现接口路径时，默认给 v2、括注 v1 同义路径。
- **两条 CI 门禁保证文档不漂移**：`scripts/check_docs_drift.go` 校验 `routes.go` + `routes_v2.go` 的每个端点都在 `docs/*.md` 出现过；`scripts/check-frontend-v2-coverage.py` 校验前端调用点都能命中已注册的 v2 路由。新增接口请同步更新 [API 路由索引](./reference/api-index.md)。
- 关键架构约定（主要业务状态单文档模型、唯一运行后端 PostgreSQL，以及 `twilight_audit_logs`/`twilight_sessions`/`twilight_runtime_logs`/`twilight_playback_records`/`twilight_telegram_roster`/`twilight_telegram_runtime` 独立表、配置热重载、CORS 与鉴权边界等）见 [开发指南](./guides/development.md) 与 [安全加固](./guides/security.md)。
