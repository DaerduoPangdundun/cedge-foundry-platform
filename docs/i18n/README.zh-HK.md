![Cedge Foundry Platform](../brand/cedge-foundry-platform-card.svg)

<p align="center">
  <a href="https://www.cedge.co">立即試用</a> ·
  <a href="../getting-started/zh-HK/README.md">入門教學</a> ·
  <a href="#最快開始使用完整-docker-環境">Docker 部署</a> ·
  <a href="../deployment/zh-HK/source-deployment.md">源碼部署</a> ·
  <a href="#項目結構">項目結構</a> ·
  <a href="#授權條款">授權條款</a> ·
  <a href="https://www.linkedin.com/company/cedgeco">LinkedIn</a> ·
  <a href="mailto:info@cedge.co">聯絡我們</a>
</p>

<p align="center"><strong>源碼可供使用</strong> · Docker-first · 受管治的本體 · AI 營運</p>

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文（中国大陆）</a> ·
  <strong>繁體中文（香港）</strong> ·
  <a href="README.de-DE.md">Deutsch</a> ·
  <a href="README.fr-FR.md">Français</a>
</p>

Cedge Foundry Platform 是一個受管治的數據及營運平台，採用 Node.js、TypeScript、
React、PostgreSQL、Redis、Milvus 及支援 MapLibre 的服務。瀏覽器應用程式與
API 共用同一套身份、租戶、本體及儲存規格。

此公開版本不包括私有 `client` 目錄、客戶部署操作手冊，以及私有工程造價
測試資料。

## 平台能力概覽

- **本體驅動的營運**——將物件、關係、動作及受管治的工作流程整合成統一營運層。
- **互聯數據基礎**——透過受控連接器及清晰的回寫政策，連接並同步企業數據來源。
- **生產級 AI**——統一編排 AI 代理、模型、檢索、評估、審批及可觀測性。
- **統一平台規格**——瀏覽器、API、自動化及日後的流動應用程式，共用身份、
  租戶、授權及持久儲存。

## 項目結構

```text
apps/api             API 及正式環境網站主機
apps/foundry-web     React/Vite 瀏覽器應用程式
apps/connectors      受管治的連接器運行環境
packages             共用規格、SDK 及運行時軟件包
tools                構建、質素、資料庫及營運工具
```

## 系統要求

- Git
- Node.js `22.12+` 或 `24+`（建議使用 Node.js 24）
- npm `11.x`
- Docker Desktop，或支援 Compose v2 的 Docker Engine
- Windows 本機開發建議使用 PowerShell 7

切勿提交 `.env`、`.env.docker`、`compose.env`、`.secrets/`、資料庫備份或
服務供應商憑證。初始化指令會產生本機專用的機密資料，而這些檔案已由 Git 忽略。

## 最快開始使用：完整 Docker 環境

想先試用 Cedge，可直接前往 **[www.cedge.co](https://www.cedge.co)**。
如要在本機運行完整平台，請使用以下 Docker 流程。

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
docker compose --env-file compose.env up -d --build
npm run docker:status
```

前往 <http://127.0.0.1:8790/foundry>。API 健康檢查位於
<http://127.0.0.1:8790/api/health>。預設環境會啟動應用程式、PostgreSQL、
Redis、Milvus 及物件儲存服務。首次下載映像檔和構建平台或需數分鐘。此儲存庫
不包括地圖部署資源；如啟用 `maps` Compose profile，須自行在
`.local/map-tiles` 提供所需檔案，或設定相應的 `PLATFORM_*` 路徑變數。

停止服務但保留資料：

```powershell
docker compose --env-file compose.env down
```

除非確定要刪除本機資料庫及所有持久資料，否則不要加入 `--volumes`。

## 建議的開發模式

日常開發建議在本機運行 API 及 Vite 網頁伺服器，並由 Docker 運行
PostgreSQL、Redis 及 Milvus。這種模式既方便前端即時更新和 API 除錯，
亦可確保 Docker 內的資料庫是唯一的權威數據來源。

```powershell
npm ci
npm run docker:init
npm run runtime:dev:start
npm run runtime:dev:status
```

- Web/Vite：<http://127.0.0.1:5174/foundry?section=overview>
- API：<http://127.0.0.1:8790>
- Readiness：<http://127.0.0.1:8790/api/ready>

運行環境管理器會先停止容器內的應用程式，再啟動本機 API，確保連接埠
`8790` 不會同時被多個服務佔用。日誌及狀態位於 `.platform/development-runtime/`。

```powershell
npm run runtime:dev:restart
npm run runtime:dev:stop
```

非 Windows 系統請依照範本建立 `compose.env`、`.env` 及 `.env.docker`，替換
全部 `change-this-*` 值，再分別啟動基礎設施、API 及 Vite：

```bash
docker compose --env-file compose.env up -d postgres redis milvus-etcd milvus-minio milvus-standalone
npm --prefix apps/api run build
npm start
```

```bash
npm run foundry:dev
```

## 從源碼構建及運行

如要設定資料庫角色、外部 PostgreSQL、Redis/Milvus，以及可選的
Martin/PostGIS/Nominatim 地圖服務，請參閱完整的
[源碼部署指南](../deployment/zh-HK/source-deployment.md)。

啟動基礎設施並完成本機環境設定後：

```powershell
npm ci
npm run build
npm run db:schema:status
npm start
```

`npm run build` 會構建共用軟件包、瀏覽器應用程式、Node 運行時及 API，
並執行 TypeScript 檢查。`npm start` 會透過 <http://127.0.0.1:8790> 提供已
編譯的 API 及網站資源。

只可對確定要遷移的資料庫執行 `npm run db:schema:apply`。如沒有已驗證的
備份及明確授權，切勿對持久資料執行結構重建指令。

## 建立首個平台管理員

初始化指令只讀取環境變數，不會自動載入 `.env`：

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

共享或正式環境應使用機密資料管理服務；執行遷移時，亦應使用權限受限的專用帳戶。

## 驗證

```powershell
npm run check
npm run build
npm run foundry:unit
npm run healthcheck
```

`healthcheck` 需要運行中的 API。部分連接器、瀏覽器、PostgreSQL、地圖及
外部供應商測試需要相應服務；靜態構建成功不代表這些整合測試已通過。

## 設定及保安

- 模型及連接器密鑰只可存放在伺服器端，切勿放入瀏覽器程式碼。
- 連接器及審批政策完成測試前，必須禁止寫入真實資料。
- 除非遙距存取已有 TLS 及防火牆保護，否則本機連接埠只可綁定至 loopback 地址。
- 屬於租戶的持久資料必須同時設定機構及空間範圍。
- 如政策要求，儲存敏感的模型憑證前，必須先啟用高強度身份驗證。

設定範本包括 `.env.example`、`.env.docker.example` 及
`compose.env.example`。通用容器操作見 [`docs/docker.md`](../docker.md)。

## 授權條款

Cedge Foundry Platform 按
[Cedge Foundry Platform Modified Apache License 2.0](../../LICENSE) 以源碼可供使用的形式
發佈。它並非未經修改的 Apache License 2.0，亦不是 OSI 核准的開源授權。

- 集團年度綜合收入不超過 1,000 萬美元的個人及機構，可按社群授權條款使用及修改。
- 超過門檻的機構、多租戶平台營運者、白標使用者、轉售商及託管平台服務商，
  必須取得[商業授權](../legal/COMMERCIAL-LICENSE.md)。
- 社群授權不允許移除或修改 Cedge 標誌及前端版權資料，詳見
  [TRADEMARKS.md](../legal/TRADEMARKS.md)。

> [!NOTE]
> 如有商業授權、企業級部署、白標使用、商務合作或其他商業需要，請聯絡
> **[info@cedge.co](mailto:info@cedge.co)**，或透過
> **[CedgeCo LinkedIn](https://www.linkedin.com/company/cedgeco)** 與我們聯絡。

第三方組件仍受各自的授權及聲明約束。
