# 源码、数据库与 Martin 地图部署

[English](../en-US/source-deployment.md) · **简体中文** · [繁體中文（香港）](../zh-HK/source-deployment.md) · [Deutsch](../de-DE/source-deployment.md) · [Français](../fr-FR/source-deployment.md)

本文说明如何从源码运行 Cedge Foundry Platform，如何配置主 PostgreSQL、Redis 和 Milvus，以及如何接入可选的 Martin/PostGIS/Nominatim 地图栈。

## 1. 先选择运行方式

| 方式 | 应用/API | PostgreSQL、Redis、Milvus | 地图 | 适用场景 |
| --- | --- | --- | --- | --- |
| 推荐开发模式 | 本机 Node.js + Vite | Docker | 可选，本机或外部 | 日常开发和调试 |
| 完整 Docker | Docker | Docker | 可选 `maps` profile 或外部服务 | 快速体验、单机部署 |
| 外部基础设施 | 本机或容器 | 托管服务 | 私有 Martin/Nominatim | 正式环境 |

地图是独立能力。没有地图数据包时，核心项目、本体、AIP 和数据功能仍可运行，但 `/api/map/health` 可能显示 `degraded` 或 `unavailable`。

## 2. 初始化本地配置

环境要求：Git、Node.js `22.12+` 或 `24+`、npm `11.x`、Docker Compose v2；Windows 推荐 PowerShell 7。

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
```

`docker:init` 会生成并保护三个不应提交的文件：

- `.env`：本机 API、数据库和开发服务使用。
- `.env.docker`：容器内应用使用。
- `compose.env`：Docker Compose、端口、镜像和资源限制使用。

它还会生成独立的 PostgreSQL 管理密码、最小权限运行密码、Redis 密码、Milvus/MinIO 凭据和备份加密密钥，并把容器密钥暂存到忽略的 `.platform/docker-secrets/`。不要把这些文件复制到 Git、Issue 或截图中。

## 3. 推荐开发模式

```powershell
npm run runtime:dev:start
npm run runtime:dev:status
```

该命令让 Docker 运行 PostgreSQL、Redis 和 Milvus，并在本机运行 API 与 Vite：

- Web：<http://127.0.0.1:5174/foundry?section=overview>
- API：<http://127.0.0.1:8790>
- 就绪检查：<http://127.0.0.1:8790/api/ready>
- 健康检查：<http://127.0.0.1:8790/api/health>

日志和进程状态位于 `.platform/development-runtime/`。修改前端可立即热更新；修改 API 后使用：

```powershell
npm run runtime:dev:restart
```

## 4. 主数据库配置

默认数据库由 `compose.yaml` 中的 `postgres` 服务提供，宿主机端口默认为 `127.0.0.1:5432`。关系数据和控制面状态保存在命名卷 `foundry_platform_postgres_data`，重建应用镜像不会删除它。

`compose.env` 中最重要的变量：

```dotenv
PLATFORM_POSTGRES_DB=foundry_platform
PLATFORM_POSTGRES_USER=foundry_platform
PLATFORM_POSTGRES_APP_USER=foundry_platform_app
PLATFORM_POSTGRES_HOST_PORT=5432
```

密码由 `docker:init` 生成，不要重新使用示例中的 `change-this-*` 值。

`.env` 中有两条用途不同的连接：

```dotenv
# 仅供迁移和受控维护使用，可以拥有架构对象。
FOUNDRY_MIGRATION_DATABASE_URL=postgresql://<migrator>:<secret>@127.0.0.1:5432/foundry_platform

# API 日常运行使用，必须保持最小权限。
FOUNDRY_DATABASE_URL=postgresql://foundry_platform_app:<secret>@127.0.0.1:5432/foundry_platform
```

检查数据库和架构：

```powershell
docker compose --env-file compose.env ps postgres
npm run db:schema:status -- --json
```

只有明确需要迁移目标数据库时才执行：

```powershell
npm run db:schema:apply
```

正式数据迁移前必须先制作并验证可恢复备份；不要用 `docker compose down -v`、`docker volume prune` 或手工删除数据库卷。

### 使用外部 PostgreSQL

本机源码模式下，在 `.env` 设置两条独立连接：运行 URL 使用最小权限账号，迁移 URL 使用受控迁移账号。数据库必须支持仓库架构所需扩展，并允许从 API 主机访问。先执行 `db:schema:status`，确认目标身份后再决定是否迁移。

修改 `.env` 后，如需再次初始化其他 Docker 配置，请保留外部数据库 URL：

```powershell
npm run docker:init -- -KeepHostDatabaseUrl
```

默认完整 Docker Compose 面向内置 PostgreSQL。接入外部数据库时应提供受审查的 Compose override，同时显式替换运行和迁移连接；不要只改运行 URL 却让迁移容器继续连接内置数据库。

## 5. Redis 与 Milvus

`docker:init` 会对齐以下连接：

```dotenv
# 本机开发 .env
PLATFORM_REDIS_URL=redis://:<secret>@127.0.0.1:6379/0
MILVUS_ADDRESS=127.0.0.1:19530
MILVUS_HEALTH_URL=http://127.0.0.1:9091/healthz
```

完整 Docker 模式使用服务名 `redis:6379` 和 `milvus-standalone:19530`。不要把容器内部服务名直接用于本机进程。

## 6. Martin 地图系统

地图栈由三个服务组成：

- **map-postgis**：保存 OSM 几何、地图概化数据和 MVT 函数，默认宿主机端口 `5433`。
- **Martin**：只发布受治理的矢量瓦片函数和字体，默认端口 `3001`。
- **Nominatim**：地理编码和地点搜索，默认端口 `8081`。

### 公开源码包的边界

公开仓库不包含地图 PBF、字体文件、客户地图初始化 SQL 或生产 Martin 配置。启动 `maps` profile 前，必须自行准备：

```text
.local/map-tiles/
  fonts/NotoSansSC-Regular.ttf
  martin-config.yaml
  postgis-init/                 # 创建 PostGIS/hstore 和所需初始化对象
  data/
    malaysia-singapore-brunei-latest.osm.pbf
```

完整区域底图通常还需要香港和苏门答腊 PBF，并通过受控的 `osm2pgsql` 流程导入 Map PostGIS。PBF 许可、更新频率和磁盘容量由部署方负责。

Martin catalog 必须至少发布这些源：

```text
gotham_osm_land
gotham_osm_polygon
gotham_osm_lines
gotham_osm_roads
gotham_osm_places
platform_object_set_points
```

前五个是受治理的底图 MVT 函数；`platform_object_set_points` 从主平台数据库按租户范围生成对象瓦片。不要把原始 OSM 表自动发布到 Martin catalog。

### 本机开发时连接本地地图

在 `.env` 中设置：

```dotenv
PLATFORM_MARTIN_BASE_URL=http://127.0.0.1:3001
PLATFORM_NOMINATIM_BASE_URL=http://127.0.0.1:8081
PLATFORM_NOMINATIM_USER_AGENT=CedgeFoundryMap/1.0
```

准备好资源后启动：

```powershell
npm run docker:init
docker compose --env-file compose.env --profile maps up -d map-postgis martin nominatim
npm run runtime:dev:restart
```

### 完整 Docker 时连接同一 Compose 地图

在 `compose.env` 中使用容器服务名：

```dotenv
PLATFORM_MARTIN_BASE_URL=http://martin:3000
PLATFORM_NOMINATIM_BASE_URL=http://nominatim:8080
```

然后执行：

```powershell
npm run docker:init
docker compose --env-file compose.env --profile maps up -d --build
```

### 使用外部 Martin/Nominatim

正式环境推荐把占用大量磁盘和内存的地图栈部署在私有地图主机。将 `PLATFORM_MARTIN_BASE_URL` 和 `PLATFORM_NOMINATIM_BASE_URL` 设置为 API 容器可访问的私有地址，而不是浏览器地址；公网入口由 Cedge API 代理并执行源白名单、租户范围和缓存策略。

## 7. 地图验证

不能只检查端口或 `/health`。依次验证：

```powershell
curl.exe http://127.0.0.1:3001/health
curl.exe http://127.0.0.1:3001/catalog
curl.exe http://127.0.0.1:8081/status
curl.exe http://127.0.0.1:8790/api/map/health
curl.exe http://127.0.0.1:8790/api/map/gotham_osm_land/10/807/508 --output tile.pbf
```

验收条件：catalog 包含全部六个受治理源；探测瓦片不是错误页；`/api/map/health` 不再报告缺失源；地图页面能显示底图、中文字体和对象图层。HTTP 200 但 catalog 空、瓦片为空或对象图层未绑定，都不算地图部署完成。

## 8. 完整 Docker 与更新

不启用地图：

```powershell
docker compose --env-file compose.env up -d --build
npm run docker:status
```

更新应用前先备份：

```powershell
npm run docker:backup
# 仅在 maps profile 已启用且 Map PostGIS 健康时执行：
npm run docker:backup:map
```

正常更新只重建应用，不删除 PostgreSQL、Map PostGIS、Redis、Milvus 或应用状态卷。地图数据库从不同 libc/PostgreSQL 镜像迁移时，必须使用逻辑备份与新卷恢复，不能让新镜像直接接管旧数据目录。

[返回部署指南语言索引](../README.md)
