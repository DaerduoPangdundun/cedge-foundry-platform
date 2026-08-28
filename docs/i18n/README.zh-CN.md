![Cedge Foundry Platform](../brand/cedge-foundry-platform-card.svg)

<p align="center">
  <a href="https://www.cedge.co">在线快速开始</a> ·
  <a href="../getting-started/README.md">基础教程</a> ·
  <a href="#最快启动完整-docker-环境">Docker 部署</a> ·
  <a href="../deployment/zh-CN/source-deployment.md">源码部署</a> ·
  <a href="#项目结构">项目结构</a> ·
  <a href="#许可证">许可证</a> ·
  <a href="https://www.linkedin.com/company/cedgeco">LinkedIn</a> ·
  <a href="mailto:info@cedge.co">联系我们</a>
</p>

<p align="center"><strong>源码可用</strong> · Docker 优先 · 受治理本体 · AI 运营</p>

<p align="center">
  <a href="../../README.md">English</a> ·
  <strong>简体中文（中国大陆）</strong> ·
  <a href="README.zh-HK.md">繁體中文（香港）</a> ·
  <a href="README.de-DE.md">Deutsch</a> ·
  <a href="README.fr-FR.md">Français</a>
</p>

Cedge Foundry Platform 是一个受治理的数据与运营平台，使用 Node.js、TypeScript、
React、PostgreSQL、Redis、Milvus 和兼容 MapLibre 的服务。浏览器应用与 API
共用同一套身份、租户、本体和存储契约。

此公开版本不包含私有 `client` 目录、客户部署操作手册及私有工程造价测试
数据。

## 平台能力概览

- **本体驱动的运营**——将对象、关系、动作和受治理工作流组织为统一运营层。
- **互联数据底座**——通过受控连接器和明确的回写策略接入并同步企业数据源。
- **生产级 AI**——统一编排智能体、模型、检索、评估、审批和可观测性。
- **统一平台契约**——浏览器、API、自动化以及未来移动端共享身份、租户、授权
  和持久化存储。

## 项目结构

```text
apps/api             API 与生产 Web 服务
apps/foundry-web     React/Vite 浏览器应用
apps/connectors      受治理的连接器运行时
packages             共享契约、SDK 与运行时包
tools                构建、质量、数据库和运维工具
```

## 环境要求

- Git
- Node.js `22.12+` 或 `24+`（推荐 Node.js 24）
- npm `11.x`
- Docker Desktop，或支持 Compose v2 的 Docker Engine
- Windows 本地开发推荐使用 PowerShell 7

不要提交 `.env`、`.env.docker`、`compose.env`、`.secrets/`、数据库备份或
供应商凭据。初始化命令会生成本地密钥，这些文件已被 Git 忽略。

## 最快启动：完整 Docker 环境

想先体验 Cedge？请访问 **[www.cedge.co](https://www.cedge.co)**。
如需在本地运行完整平台，请使用下面的 Docker 流程。

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
docker compose --env-file compose.env up -d --build
npm run docker:status
```

打开 <http://127.0.0.1:8790/foundry>。API 健康检查地址为
<http://127.0.0.1:8790/api/health>。默认环境会启动应用、PostgreSQL、Redis、
Milvus 及其对象存储。首次下载镜像和构建可能需要几分钟。此仓库不分发地图
部署资源；可选的 `maps` Compose profile 需要自行在 `.local/map-tiles` 提供文件，
或设置对应的 `PLATFORM_*` 路径变量。

停止服务但保留数据：

```powershell
docker compose --env-file compose.env down
```

除非明确要删除本地数据库及其他命名卷数据，否则不要添加 `--volumes`。

## 推荐的开发模式

日常开发建议在本机运行 API 和 Vite Web 服务，由 Docker 运行 PostgreSQL、
Redis 和 Milvus。这样既能快速热更新和直接调试 API，又能让
Docker 中的数据库保持为唯一权威数据源。

```powershell
npm ci
npm run docker:init
npm run runtime:dev:start
npm run runtime:dev:status
```

- Web/Vite：<http://127.0.0.1:5174/foundry?section=overview>
- API：<http://127.0.0.1:8790>
- Readiness：<http://127.0.0.1:8790/api/ready>

运行时管理器会先停止容器中的应用，再启动本机 API，确保端口 `8790` 只有
一个占用者。日志和状态位于 `.platform/development-runtime/`。

```powershell
npm run runtime:dev:restart
npm run runtime:dev:stop
```

非 Windows 系统请先按模板创建 `compose.env`、`.env` 和 `.env.docker`，替换
全部 `change-this-*` 值，再分别启动基础设施、API 和 Vite：

```bash
docker compose --env-file compose.env up -d postgres redis milvus-etcd milvus-minio milvus-standalone
npm --prefix apps/api run build
npm start
```

```bash
npm run foundry:dev
```

## 从源代码构建和运行

数据库角色、外部 PostgreSQL、Redis/Milvus，以及可选的
Martin/PostGIS/Nominatim 地图栈，请参阅完整的
[源码部署指南](../deployment/zh-CN/source-deployment.md)。

基础设施已启动且本地环境配置完成后：

```powershell
npm ci
npm run build
npm run db:schema:status
npm start
```

`npm run build` 会构建共享包、浏览器应用、Node 运行时和 API，并执行
TypeScript 检查。`npm start` 在 <http://127.0.0.1:8790> 提供编译后的 API
和 Web 资源。

只对确定要迁移的数据库执行 `npm run db:schema:apply`。没有经过验证的备份
和明确授权时，不要对持久数据执行数据库结构重建命令。

## 创建第一个平台管理员

初始化命令只读取环境变量，不会自动加载 `.env`：

```powershell
Get-Content .env | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
    $index = $line.IndexOf("=")
    Set-Item -Path ("Env:" + $line.Substring(0, $index)) -Value $line.Substring($index + 1)
  }
}
$env:PLATFORM_AUTH_ADMIN_PASSWORD = Read-Host "New administrator password"
npm run db:seed-admin
Remove-Item Env:PLATFORM_AUTH_ADMIN_PASSWORD
```

共享或生产环境应使用密钥管理服务和权限受限的迁移身份。

## 验证

```powershell
npm run check
npm run build
npm run foundry:unit
npm run healthcheck
```

`healthcheck` 需要正在运行的 API。部分连接器、浏览器、PostgreSQL、地图和
外部供应商测试需要相应服务；静态构建成功不代表这些集成测试已通过。

## 配置与安全

- 模型和连接器密钥只存放在服务端，不要放入浏览器代码。
- 连接器和审批策略完成测试前，保持真实写入功能关闭。
- 除非远程访问已有 TLS 和防火墙保护，否则本地端口只绑定 loopback。
- 租户持有的持久化数据必须同时设置组织和空间范围。
- 如果策略要求，保存敏感模型凭据前先注册强认证。

配置模板为 `.env.example`、`.env.docker.example` 和
`compose.env.example`。通用容器操作见 [`docs/docker.md`](../docker.md)。

## 许可证

Cedge Foundry Platform 按
[Cedge Foundry Platform Modified Apache License 2.0](../../LICENSE) 以源码可用方式
发布。它不是未经修改的 Apache License 2.0，也不是 OSI 批准的开源许可证。

- 集团年合并营收不超过 1000 万美元的个人和组织，可按社区条款使用和修改。
- 超过门槛的组织、多租户平台运营者、白标用户、转售方和托管平台服务商，
  必须取得[商业授权](../legal/COMMERCIAL-LICENSE.md)。
- 社区授权不允许删除或修改 Cedge Logo 和前端版权信息，详见
  [TRADEMARKS.md](../legal/TRADEMARKS.md)。

> [!NOTE]
> 如有商业授权、企业部署、白标使用、商务合作或其他商业需求，请联系
> **[info@cedge.co](mailto:info@cedge.co)**，或通过
> **[CedgeCo LinkedIn](https://www.linkedin.com/company/cedgeco)** 联系我们。

第三方组件仍受各自的许可证和声明约束。
