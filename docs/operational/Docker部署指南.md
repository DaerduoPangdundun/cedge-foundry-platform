# Foundry Platform Docker 部署

这份配置�?Foundry 风格前端、Node API �?PostgreSQL 一起放�?Docker Compose 部署�?

## 拓扑

- `foundry-platform-app`: Node API，同时服务已经构建好的前端静态文件�?
- `postgres`: PostgreSQL 16，用于平台持久化、登录会话、项目、文件、Logic 草稿、本体覆盖层和审计记录�?
- 前端入口: `http://<host>:8790/`
- API 入口: `http://<host>:8790/api`
- 应用状态卷: `foundry_platform_state` 挂载�?`/app/.platform`
- 数据库卷: `foundry_platform_postgres_data` 挂载�?`/var/lib/postgresql/data`
- 可选数据集挂载: 宿主�?`ai_dataset` 只读挂载�?`/data/ai_dataset`

默认部署里前端不是独立容器。`apps/foundry-web/dist` 的生产构建由 API 进程�?`/` 路径下服务�?

## 首次配置

复制示例环境文件:

```powershell
cd D:\foundry_platform
Copy-Item .env.docker.example .env.docker
Copy-Item compose.env.example compose.env
```

编辑 `compose.env`，设置宿主机相关参数:

```text
PLATFORM_HOST_PORT=8790
PLATFORM_CONTAINER_PORT=8790
PLATFORM_HOST_DATASET_DIR=D:/windchill/foundry_seed/ai_dataset
PLATFORM_WINDCHILL_HOST_IP=192.168.200.131
PLATFORM_POSTGRES_DB=foundry_platform
PLATFORM_POSTGRES_USER=foundry_platform
PLATFORM_POSTGRES_PASSWORD=<change-this-password>
PLATFORM_POSTGRES_HOST_PORT=5432
```

编辑 `.env.docker`，设置应用密钥和外部系统配置:

```text
PLATFORM_WINDCHILL_BASE_URL=http://plm.ptc.com/Windchill
PLATFORM_WINDCHILL_USERNAME=wcadmin
PLATFORM_WINDCHILL_PASSWORD=<windchill password>
PLATFORM_APPROVAL_SECRET=<random approval secret>
PLATFORM_ENABLE_REAL_WRITES=false
```

生产登录建议�?UI 初始化第一个管理员。也可以在首次启动前临时设置一个管理员密码:

```text
PLATFORM_AUTH_REQUIRED=true
PLATFORM_AUTH_DEV_ADMIN_USERNAME=admin
PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME=Platform Admin
PLATFORM_AUTH_DEV_ADMIN_PASSWORD=<temporary strong password>
```

第一个管理员创建完成后，删除或轮换这个临�?bootstrap 密码�?

## 构建和启�?

```powershell
docker compose --env-file compose.env up -d --build
docker compose --env-file compose.env ps
```

打开:

```text
http://127.0.0.1:8790
```

健康检�?

```powershell
curl http://127.0.0.1:8790/api/health
```

`/api/runtime/persistence` 是登录后的持久化诊断接口；开�?`PLATFORM_AUTH_REQUIRED=true` 时，未登录访问会返回 401�?

`foundry-platform-app` 启动时会自动运行 PostgreSQL 过渡。Compose 会等�?`postgres` 健康检查通过后再启动应用容器�?

## 仅运行时部署

在构建机器上导出镜像:

```powershell
npm run docker:bundle
```

在目标服务器�?

```bash
docker load -i foundry-platform-app-local.tar
docker compose --env-file compose.env -f compose.runtime.yaml up -d
docker compose --env-file compose.env -f compose.runtime.yaml ps
```

目标服务器仍需�?

- Docker Engine �?Compose�?
- `compose.runtime.yaml`、`compose.env` �?`.env.docker`�?
- 如果启用实时 Windchill 工具，需要能访问 Windchill�?
- 如果需要离线数据集功能，需要挂�?`ai_dataset` 目录�?

Linux 主机使用 Linux 路径:

```text
PLATFORM_HOST_DATASET_DIR=/opt/foundry_platform/ai_dataset
```

## 外部 PostgreSQL

默认 Compose 会启动内�?`postgres` 服务。如果要连接外部数据库，�?`compose.env` 设置:

```text
PLATFORM_DATABASE_URL=postgresql://foundry_platform:<password>@<db-host>:5432/foundry_platform
```

如果不想启动内置数据库，需要在你的部署 compose 文件里移除或禁用 `postgres` 服务�?

## 运维

查看日志:

```bash
docker compose --env-file compose.env logs -f foundry-platform-app
docker compose --env-file compose.env logs -f postgres
```

重启应用:

```bash
docker compose --env-file compose.env restart foundry-platform-app
```

代码变更后升�?

```bash
docker compose --env-file compose.env up -d --build
```

停止但保留数�?

```bash
docker compose --env-file compose.env down
```

仅在明确要重置部署时删除数据库数�?

```bash
docker volume rm foundry_platform_foundry_platform_postgres_data
```

仅在明确要重置本地缓存、审计文件、proposals 和运行时产物时删除应用状�?

```bash
docker volume rm foundry_platform_foundry_platform_state
```

## 备份

PostgreSQL 备份:

```bash
docker exec foundry-platform-postgres pg_dump -U foundry_platform -d foundry_platform > foundry-platform-postgres-backup.sql
```

恢复到一个新的数据库:

```bash
cat foundry-platform-postgres-backup.sql | docker exec -i foundry-platform-postgres psql -U foundry_platform -d foundry_platform
```

同时备份宿主机挂载的数据集，以及用于管理 `.env.docker` �?`compose.env` 的外部密钥系统�?

## 安全注意事项

- 不要提交 `.env.docker` �?`compose.env`；它们已经被 git 忽略�?
- 部署前必须修�?`PLATFORM_POSTGRES_PASSWORD`�?
- 目标 Windchill 写入流程确认前，保持 `PLATFORM_ENABLE_REAL_WRITES=false`�?
- 非本机部署时，在 `8790` 前面�?HTTPS 或反向代理�?
- 通过 HTTPS 服务时，设置 `PLATFORM_AUTH_COOKIE_SECURE=true`�?