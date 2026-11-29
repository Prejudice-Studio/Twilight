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

首次启动前需准备 PostgreSQL，并通过 `Admin.uids` / `Admin.usernames` 指定管理员，或按安装指南启用一次性初始化向导。

## 开发

```bash
go test ./...
cd webui
pnpm install --frozen-lockfile
pnpm dev
```

## 许可证

项目采用 [GNU AGPL v3](LICENSE)，额外说明见 [NOTICE](NOTICE)。
