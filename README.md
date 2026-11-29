<div align="center">

![Twilight Logo](Twilight%20Logo.png)

# Twilight 暮光

**Emby / Jellyfin 用户与服务管理面板**

[快速开始](#快速开始) · [功能](#主要功能) · [文档](docs/README.md) · [问题反馈](https://github.com/Prejudice-Studio/Twilight/issues)

</div>

Twilight 提供用户与账号管理、注册码、工单、求片、Telegram Bot 和系统运维功能。项目由 Go API 与 Next.js WebUI 组成，业务状态存储在 PostgreSQL。

## 主要功能

- 用户注册、账号状态、Emby/Jellyfin 绑定与线路管理
- 注册码、续期、签到积分和邮箱验证
- Telegram 绑定、登录、通知与管理员工具
- 工单、公告、媒体搜索与求片
- 设备/IP 审查、操作审计、运行日志、定时任务及数据库备份迁移

邀请系统与播放排行榜已移除；旧邀请和播放数据仅在需要时按现有迁移兼容规则处理。

## 快速开始

生产部署推荐 Linux + systemd。完整步骤、配置与反向代理说明见[安装部署指南](docs/guides/install.md)。

```bash
git clone https://github.com/Prejudice-Studio/Twilight.git
cd Twilight
cp config.production.toml config.toml
# 编辑 config.toml：设置 PostgreSQL、管理员和所需的集成密钥
go build -o bin/twilight ./cmd/twilight
sudo bash deploy/setup-systemd.sh --no-build
```

首次启动前需准备 PostgreSQL，并通过 `Admin.uids` / `Admin.usernames` 指定管理员，或按安装指南启用一次性初始化向导。不要把生产数据库或真实密钥用于测试。

## 开发

要求 Go 版本见 [`go.mod`](go.mod)，前端运行环境和命令见 [`webui/README.md`](webui/README.md)。

```bash
go test ./...
cd webui
pnpm install --frozen-lockfile
pnpm dev
```

`docs/README.md` 是指南、功能说明与 API 参考的目录。API 在线文档由服务提供于 `/api/v2/docs`。

## CI 与发布

GitHub Actions 在 `main` 的提交和面向 `main` 的 Pull Request 上运行 Go、PostgreSQL 集成、前端、依赖安全及文档/路由检查。推送 `v*` 标签会构建发布产物；工作流不会部署生产主机。

## 许可证

项目采用 [GNU AGPL v3](LICENSE)，额外说明见 [NOTICE](NOTICE)。
