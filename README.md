# Pink Money｜Neon PostgreSQL 版本 1.3.0

此版本保留原本粉色介面、會員登入及 Neon PostgreSQL 資料架構，並新增可自行調整的理財規劃比例設定，並更新真正 AI 模型的預設設定。

## 新增內容

- 理財規劃比例可自行輸入：儲蓄／投資預留、生活支出、彈性預留；預設仍為 30／60／10。
- 三項比例必須各自介於 0–100%，加總剛好 100% 才能計算；可一鍵恢復預設比例。
- 每週建議生活費依生活支出比例計算（生活支出 ÷ 4）。
- 6% 現金流試算以生活支出作為每月目標金額；6% 僅為假設，不代表保證報酬。
- 理財小幫手支援 OpenAI Responses API；未設定金鑰時仍使用基本分析。

## Render 環境變數

必要：

- `DATABASE_URL`：Neon PostgreSQL 連線字串。
- `SESSION_SECRET`：長且隨機的 Session 密鑰。
- `NODE_ENV`：`production`。

真正 AI 模式（選用）：


OpenAI API 與 ChatGPT 訂閱分開計費，API 會依模型、輸入與輸出 token 用量計費。請先由家長／監護人同意並協助管理 API 帳戶及付款設定，再啟用對外服務。可在 OpenAI 官方 API Pricing 頁查看最新費率。

## AI 資料範圍與安全

- AI 只接收選定月份的收入／支出總額、各類別加總、預算彙總與使用者輸入的問題。
- 不會傳送帳號名稱、密碼或逐筆交易備註。
- `store: false`，不要求 Responses API 儲存此回應。
- 前端已提醒使用者不要在問題中輸入姓名、聯絡方式、銀行帳號等個資。
- AI 僅協助一般、適齡的預算整理，不提供投資標的、報酬承諾、借貸或金融商品建議；AI 回答仍可能不準確。
- API 金鑰只存在伺服器端環境變數，絕不可放在前端 JavaScript。
- API 呼叫設有速率限制及 30 秒逾時。

## 部署

Build Command：`npm install`

Start Command：`npm start`

覆蓋 GitHub 專案後執行 `git add .`、`git commit`、`git push origin main`，Render 的 Auto-Deploy On Commit 會自動部署。

此版本不需要新增 Neon 資料表，不會刪除既有 users、transactions、budgets 或 user_sessions 資料。

## AI 小幫手

目前使用免費的本機規則分析，不會呼叫 OpenAI API，也不需要 API Key，因此不會產生模型 API 使用費。
