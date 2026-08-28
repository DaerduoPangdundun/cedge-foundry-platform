# Cedge Foundry Platform 入門教學

[English](../en-US/README.md) · [简体中文](../README.md) · **繁體中文（香港）** · [Deutsch](../de-DE/README.md) · [Français](../fr-FR/README.md)

這套教學適合首次使用 Cedge Foundry Platform 的系統管理員及建模人員。建議依次完成，全程約需 15 至 25 分鐘。

1. [建立項目](create-project.md)：建立用來管理資料、物件類型、應用程式及權限的工作空間。
2. [建立物件類型](create-object-type.md)：將資料來源對應成具備主鍵、標題及管治邊界的業務物件。
3. [設定語言模型](configure-model.md)：登記模型服務供應商、憑證及對話模型，並測試連線。

> 截圖取自 2026-08-28 的本機簡體中文介面。產品更新後，部分按鈕名稱或位置或會稍有不同，但操作次序不變。截圖內的表格並未作最後提交，因此不會把教學資料寫入示範環境。

## 開始之前

- 已登入 Cedge Foundry Platform。
- 戶口具備相應的機構、項目及控制台權限。
- 如在本機部署，請先依照儲存庫的 [README](../../../README.md) 啟動完整 Docker 環境或建議的開發環境。
- 切勿把密碼、模型密鑰、連線字串或 `.env` 內容放入截圖、Issue 或 Git commit。

如用於正式環境，請先訂明租戶、項目擁有權、資料分級及憑證管理安排，才執行最後的建立或儲存操作。
