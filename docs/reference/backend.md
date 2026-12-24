# Go 后端架构与配置

本文记录当前 Go 后端的入口、配置来源、持久化与运维边界。完整部署步骤见[安装部署](../guides/install.md)，安全要求见[安全加固](../guides/security.md)，路由和契约分别见[API 索引](api-index.md)与[API 详参](backend-api.md)。

## 运行结构

入口为 `cmd/twilight`，HTTP 与业务适配器在 `internal/api`，配置在 `internal/config`，PostgreSQL 状态存储在 `internal/store`，密码与安全随机数在 `internal/security`，共享 Redis 客户端在 `internal/redis`。

```text
cmd/twilight
  ├─ api         HTTP API
  ├─ all         API + scheduler + Telegram Bot
  ├─ scheduler   定时任务 worker
  ├─ bot         Telegram Bot
  ├─ migrate-json 一次性导入旧 state.json 到 PostgreSQL
  └─ version
```

生产二进制为 `bin/twilight`。服务由 Linux + systemd 部署脚本管理；API 路由统一注册于 `internal/api/routes.go` 与 `routes_v2.go`，新 WebUI 调用默认走 V2。V1 仅留给显式兼容回退和外部 API Key 客户端。

## 配置

配置加载顺序为代码默认值、`config.toml`、同目录 `config.local.toml`、最后 `TWILIGHT_*` 环境变量。运行期只接受 PostgreSQL；`json` 仅是迁移导出格式，`migrate-json` 只用于一次性导入，不提供 JSON 文件运行后端。

- `TWILIGHT_CONFIG_FILE` 可指定主配置路径；`TWILIGHT_CONFIG_LOCAL_FILE` 可指定 local 覆盖文件。
- `TWILIGHT_DATABASE_URL` / `TWILIGHT_POSTGRES_DSN` 设置 PostgreSQL DSN；否则可配置 host、port、user、password、database 与 sslmode。
- `TWILIGHT_REDIS_URL` 启用跨进程会话与限流共享；Redis 不可用时按运行配置降级到本地实现。
- `TWILIGHT_API_HOST`、`TWILIGHT_API_PORT` 设置监听地址；`TWILIGHT_PPROF_ADDR` 控制独立 pprof 监听。
- `Admin.uids` / `Admin.usernames` 用于指定管理员。首个注册账号不会自动获得管理员权限。

其余字段以 `internal/config/config.go` 和管理端配置 schema 为准。管理端会遮蔽 secret；未修改 secret 的哨兵值代表保留原值。配置编辑通过 revision 防止覆盖并发更新，保存、恢复和热重载使用文件锁协调。

## PostgreSQL 与状态

主要业务对象由 `internal/store.State` 管理，并作为 JSONB 保存在 `twilight_state` 单行中。审计日志、运行日志、会话、Telegram 花名册及运行游标、Bot/Scheduler 服务心跳等高写入或独立生命周期数据使用专表。历史播放数据仅为既有备份的迁移兼容保留，不再由 ActivityLog 同步生成，也没有排行榜或播放历史查询接口。

`Store` 只通过 `store.OpenPostgres` 创建。各 API 请求在鉴权前刷新一次状态版本；Telegram 在非空更新批次边界刷新，调度任务在执行边界刷新。状态更新使用版本守卫防止多进程覆盖彼此修改。不要绕过 Store 直接写业务 JSONB；人工 SQL 更新必须遵守版本机制。

数据库备份包含业务状态及专表中的可归档数据。会话、运行游标等短期运行态按各自生命周期处理。恢复与迁移须先预览、要求确认，并在执行前生成保护性备份。迁移面板默认关闭；详细步骤见[安装部署](../guides/install.md#数据库迁移面板)。

## 外部服务与安全边界

Emby/Jellyfin、Telegram、TMDB、Bangumi 和 SMTP 通过有超时及错误脱敏的客户端访问。Handler 负责 HTTP 参数、鉴权、限流、feature gate、审计和 envelope；可复用的状态转换放在 Store 或业务 helper。状态变更成功后写入审计。响应不得暴露服务器路径、环境变量、上游私有地址或原始进程错误。

Emby ActivityLog 只作为管理员审查记录保存。首页在线人数仅统计 Emby `/Sessions` 中有 `NowPlayingItem` 的会话，不暴露当前观看用户或媒体信息。头像和背景通过受保护资源路由读取，不应把上传目录直接公开。

## 调度与运行日志

Scheduler 使用 PostgreSQL 持久队列，worker 按租约领取任务，支持有界并发、取消请求、历史记录和计划 revision。已完成记录默认每任务最多保留 100 条、保留 90 天，可通过 `[Scheduler].history_max_entries` 和 `history_retention_days` 调整；活动记录和最近一次自动运行水位不清理。取消为协作式操作，不能撤销已经发生的远端副作用。修改任务执行边界时同步更新[开发指南](../guides/development.md)及调度 API 文档。

Go 进程日志通过统一 zap logger 写入标准输出和 `twilight_runtime_logs`。管理端只提供有界的日志查询和实时增量读取，不接受任意路径或文件名来读日志。成功的快速 HTTP 请求不会逐条保存为运行日志。

管理员实时日志页同时展示 Telegram Bot 与 Scheduler 的共享 PostgreSQL 心跳。Bot 每 5 秒、Scheduler 每 5 秒更新一次；超过各自失联阈值后显示离线。Bot 卡片还展示最近成功轮询与最近异常时间，便于区分进程存活和上游轮询异常。

## 验证与 CI

本地常用检查：

```bash
gofmt -w path/to/changed.go
go vet ./...
go test ./...
go build ./...
```

Store/API 数据库测试需要专用 PostgreSQL 测试库，通过 `TWILIGHT_TEST_DSN` 配置；测试会重置数据，严禁使用生产库。由于两个包共享数据库，集成测试需串行运行：

```bash
go test -p 1 ./internal/store ./internal/api -count=1
```

GitHub Actions 另运行 race、路由与文档漂移、前端 Firefox、构建和依赖安全检查。工作流状态以仓库 Actions 页为准。
