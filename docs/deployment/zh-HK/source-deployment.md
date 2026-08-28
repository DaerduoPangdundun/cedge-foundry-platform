# 源碼、資料庫及 Martin 地圖部署

[English](../en-US/source-deployment.md) · [简体中文](../zh-CN/source-deployment.md) · **繁體中文（香港）** · [Deutsch](../de-DE/source-deployment.md) · [Français](../fr-FR/source-deployment.md)

本文說明如何從源碼運行 Cedge Foundry Platform、設定主要 PostgreSQL、Redis 及 Milvus，以及接駁可選的 Martin/PostGIS/Nominatim 地圖服務。

## 1. 選擇運行方式

| 方式 | 應用程式/API | PostgreSQL、Redis、Milvus | 地圖 | 適用情況 |
| --- | --- | --- | --- | --- |
| 建議開發模式 | 本機 Node.js + Vite | Docker | 可選本機或外部 | 日常開發及除錯 |
| 完整 Docker | Docker | Docker | 可選 `maps` profile 或外部服務 | 試用及單機部署 |
| 外部基建 | 本機或容器 | 託管服務 | 私有 Martin/Nominatim | 正式環境 |

地圖是獨立功能。即使未有地圖資料包，項目、本體、AIP 及資料功能仍可運行，但 `/api/map/health` 或會顯示 `degraded` 或 `unavailable`。

## 2. 初始化設定

請先安裝 Git、Node.js `22.12+` 或 `24+`、npm `11.x` 及 Docker Compose v2。Windows 建議使用 PowerShell 7。

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
```

`docker:init` 會產生並保護三個不會提交的檔案：`.env` 供本機 API 使用、`.env.docker` 供容器應用程式使用、`compose.env` 供 Compose 的映像、連接埠及資源限制使用。

它亦會分別產生 PostgreSQL 管理密碼、最低權限運行密碼、Redis 及 Milvus/MinIO 憑證與備份加密密鑰。容器密鑰放在已忽略的 `.platform/docker-secrets/`。切勿把上述檔案上載至 Git、Issue 或截圖。

## 3. 建議開發模式

```powershell
npm run runtime:dev:start
npm run runtime:dev:status
```

Docker 會運行 PostgreSQL、Redis 及 Milvus，本機則運行 API 及 Vite：

- 網頁：<http://127.0.0.1:5174/foundry?section=overview>
- API：<http://127.0.0.1:8790>
- 就緒檢查：<http://127.0.0.1:8790/api/ready>
- 健康檢查：<http://127.0.0.1:8790/api/health>

日誌及進程狀態位於 `.platform/development-runtime/`。需要重新啟動本機服務時執行 `npm run runtime:dev:restart`。

## 4. 主要資料庫

預設 `postgres` 服務使用 `127.0.0.1:5432`。關聯資料及控制台狀態保存在 `foundry_platform_postgres_data` 命名卷，重建應用程式映像不會刪除資料。

`compose.env` 的主要設定：

```dotenv
PLATFORM_POSTGRES_DB=foundry_platform
PLATFORM_POSTGRES_USER=foundry_platform
PLATFORM_POSTGRES_APP_USER=foundry_platform_app
PLATFORM_POSTGRES_HOST_PORT=5432
```

密碼由 `docker:init` 產生，切勿沿用 `change-this-*` 範例值。`.env` 內的兩條連線用途不同：

```dotenv
# 只供 schema migration 及受控維護使用。
FOUNDRY_MIGRATION_DATABASE_URL=postgresql://<migrator>:<secret>@127.0.0.1:5432/foundry_platform

# API 日常運行使用，必須維持最低權限。
FOUNDRY_DATABASE_URL=postgresql://foundry_platform_app:<secret>@127.0.0.1:5432/foundry_platform
```

```powershell
docker compose --env-file compose.env ps postgres
npm run db:schema:status -- --json
```

只有確定目標資料庫需要遷移時才執行 `npm run db:schema:apply`。正式資料遷移前必須先建立並驗證可還原的備份。日常更新切勿使用 `docker compose down -v`、`docker volume prune` 或手動刪除資料卷。

### 外部 PostgreSQL

本機源碼模式需在 `.env` 設定獨立的 `FOUNDRY_DATABASE_URL` 及 `FOUNDRY_MIGRATION_DATABASE_URL`。運行戶口只應有最低權限，遷移戶口則另行管控。完整 Docker 預設使用內置 PostgreSQL；接駁外部資料庫必須使用經審核的 Compose override，同時替換運行及遷移連線。

修改 `.env` 後，如要再次初始化其他 Docker 設定，請保留外部資料庫 URL：

```powershell
npm run docker:init -- -KeepHostDatabaseUrl
```

## 5. Redis 及 Milvus

本機開發使用 `127.0.0.1:6379`、`127.0.0.1:19530` 及健康連接埠 `9091`；完整 Docker 則使用 `redis:6379` 及 `milvus-standalone:19530`。本機進程不可誤用容器服務名稱。

## 6. Martin 地圖系統

- **map-postgis**：保存 OSM 幾何、概化資料及 MVT 函數，宿主機預設連接埠 `5433`。
- **Martin**：只發佈受管治的矢量圖磚函數及字型，預設 `3001`。
- **Nominatim**：地理編碼及地點搜尋，預設 `8081`。

### 公開源碼的界線

公開儲存庫不包括地圖 PBF、字型檔案、客戶初始化 SQL 或正式 Martin 設定。啟動 `maps` profile 前需自行準備：

```text
.local/map-tiles/
  fonts/NotoSansSC-Regular.ttf
  martin-config.yaml
  postgis-init/
  data/
    malaysia-singapore-brunei-latest.osm.pbf
```

完整區域底圖一般亦需要香港及蘇門答臘 PBF，並以受控 `osm2pgsql` 流程匯入。部署方須自行處理資料授權、更新安排及儲存容量。

Martin catalog 至少要提供：

```text
gotham_osm_land
gotham_osm_polygon
gotham_osm_lines
gotham_osm_roads
gotham_osm_places
platform_object_set_points
```

前五個為受管治的底圖 MVT 函數；`platform_object_set_points` 從主要平台資料庫按租戶範圍產生物件圖磚。切勿把原始 OSM 資料表自動公開。

### 本機開發地圖

在 `.env` 設定：

```dotenv
PLATFORM_MARTIN_BASE_URL=http://127.0.0.1:3001
PLATFORM_NOMINATIM_BASE_URL=http://127.0.0.1:8081
PLATFORM_NOMINATIM_USER_AGENT=CedgeFoundryMap/1.0
```

```powershell
npm run docker:init
docker compose --env-file compose.env --profile maps up -d map-postgis martin nominatim
npm run runtime:dev:restart
```

### 完整 Docker 地圖

在 `compose.env` 使用容器可連線的服務名稱：

```dotenv
PLATFORM_MARTIN_BASE_URL=http://martin:3000
PLATFORM_NOMINATIM_BASE_URL=http://nominatim:8080
```

```powershell
npm run docker:init
docker compose --env-file compose.env --profile maps up -d --build
```

正式環境建議把佔用較多磁碟及記憶體的地圖服務放在私有地圖主機。設定 API 容器能夠連線的私有 URL，而不是瀏覽器使用的公開 URL；Cedge API 會代理公開圖磚路由並執行來源白名單、租戶範圍及快取政策。

## 7. 驗證地圖

```powershell
curl.exe http://127.0.0.1:3001/health
curl.exe http://127.0.0.1:3001/catalog
curl.exe http://127.0.0.1:8081/status
curl.exe http://127.0.0.1:8790/api/map/health
curl.exe http://127.0.0.1:8790/api/map/gotham_osm_land/10/807/508 --output tile.pbf
```

驗收不能只看 HTTP 200。Catalog 必須包含全部六個來源，圖磚不能是錯誤頁，地圖頁亦應顯示底圖、中文字型及物件圖層。Catalog 空白、圖磚沒有內容或物件圖層未綁定，都不算完成。

## 8. 更新及備份

```powershell
npm run docker:backup
# 只在 maps profile 已啟用，而且 Map PostGIS 健康時執行：
npm run docker:backup:map
```

正常更新只重建應用程式，不會刪除 PostgreSQL、Map PostGIS、Redis、Milvus 或應用程式狀態卷。更換地圖 PostgreSQL/libc 映像系列時，必須以邏輯備份還原至新卷，不可讓新映像直接使用舊資料目錄。

[返回部署指南語言索引](../README.md)
