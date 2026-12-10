# 安装 Cedge Foundry Platform 独立公开版

[English](../en-US/source-deployment.md)

已有安装请保留原数据库，并按[公开版数据库迁移指南](../../../apps/api/schema/baseline/README.md)迁移。

## Docker Compose 安装

安装 Git、Node.js 24 和支持 Compose v2 的 Docker。启动 Docker 后执行以下命令。

```sh
git clone https://github.com/DaerduoPangdundun/cedge-foundry-platform.git
cd cedge-foundry-platform
node tools/deployment/init_public_docker.mjs
docker compose --env-file compose.env up -d --build
docker compose --env-file compose.env ps
```

初始化工具会生成本地凭据。默认服务包括带 PostGIS 的 PostgreSQL 18、Redis、Milvus 及其依赖服务。访问 <http://127.0.0.1:8790/api/ready> 确认服务就绪，再打开 <http://127.0.0.1:8790/foundry/> 创建首个管理员。

用 `docker compose --env-file compose.env logs --tail=100` 查看启动日志，用 `docker compose --env-file compose.env down` 停止服务并保留持久卷。

## 从源码安装

准备 Node.js 24、npm 11，以及支持 PostGIS 和 pg_trgm 的空 PostgreSQL 18 数据库。迁移账号需要有初始化数据库结构和给应用账号授权的权限。在仓库根目录执行以下命令。

```sh
npm ci
npm --prefix apps/api ci
npm --prefix apps/foundry-web ci
npm --prefix packages/drawing-document-engine ci
npm run build
```

在当前终端环境或仓库根目录的 `.env` 中配置以下变量。替换占位符，对连接字符串中密码的特殊字符做 URL 编码。

```dotenv
FOUNDRY_MIGRATION_DATABASE_URL=postgresql://migration_owner:<owner-password>@127.0.0.1:5432/foundry_public
PLATFORM_POSTGRES_APP_USER=foundry_public_app
PLATFORM_POSTGRES_APP_PASSWORD=<runtime-password>
FOUNDRY_DATABASE_URL=postgresql://foundry_public_app:<runtime-password>@127.0.0.1:5432/foundry_public
PLATFORM_API_HOST=127.0.0.1
PLATFORM_API_PORT=8790
PLATFORM_PUBLIC_ORIGIN=http://127.0.0.1:8790
PLATFORM_IDENTITY_SESSION_SECRET=<random-session-secret>
PLATFORM_SECRET_MASTER_KEY=<32-random-bytes-in-base64url>
```

使用 `node -p "require('node:crypto').randomBytes(32).toString('base64url')"` 生成主密钥。重启时继续使用同一密钥，以便读取已保存的凭据。然后应用迁移，检查状态，再启动公开版。

```sh
npm run db:schema:apply
npm run db:schema:status
npm start
```

打开 <http://127.0.0.1:8790/foundry/> 创建首个管理员。使用 Redis、Milvus、地图数据或外部模型的功能需配置对应服务。

## 数据源与图纸

在 PostgreSQL 数据源的 **Connection settings** 中测试连接。连接器所在网络需要能解析数据库主机名并访问数据库端口。原生 PDF 处理所需的 Python 依赖见[图纸引擎指南](../../../packages/drawing-document-engine/README.md)。需要专用转换器的 DWG 功能依赖兼容的独立许可安装。

生成的凭据和数据库备份请保存在 Git 之外。共享部署应启用 HTTPS，并使用密钥管理服务。
