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

## 安裝公開版

[最新版安裝指南](../deployment/zh-HK/source-deployment.md)提供 Docker、原始碼及資料庫設置的入口。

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
