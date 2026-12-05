# Pink Money｜Neon PostgreSQL 版本 1.4.0

此版本保留粉色介面、會員登入、Neon PostgreSQL、多使用者資料隔離，以及原有記帳、圖表、分類預算與免費本機規則分析功能。

## 新增與保留功能

- 理財規劃比例可自行輸入：儲蓄預留、生活支出、彈性預留；預設為 30／60／10。
- 三項比例必須各自介於 0–100%，加總剛好 100% 才能計算；可一鍵恢復預設比例。
- 可選擇月份，按「一鍵套用至每日記帳」後，該月份的記帳頁會顯示三項規劃與進度。
- 可取消套用，或重新計算後再次套用；未套用時，原本記帳功能完全不受影響。
- 套用後新增支出可選擇歸屬「生活支出」或「彈性預留」；也可新增「儲蓄」紀錄，分別更新三項進度。
- 原有記帳紀錄不會因套用或取消套用而被修改或刪除。
- 儲蓄以獨立的「儲蓄」紀錄追蹤，不會被計入一般支出；本月結餘會扣除已記錄的儲蓄金額。
- 每週建議生活費依生活支出比例計算（生活支出 ÷ 4）。
- 6% 現金流試算僅為假設，不代表保證報酬。
- 理財小幫手使用免費的本機規則分析，不呼叫 OpenAI API，不需要 API Key。

## Render 環境變數

必要：

- `DATABASE_URL`：Neon PostgreSQL 連線字串。
- `SESSION_SECRET`：長且隨機的 Session 密鑰。
- `NODE_ENV`：`production`。

不需要設定 `OPENAI_API_KEY` 或付費 AI 模型環境變數。

## 部署

Build Command：`npm install`

Start Command：`npm start`

覆蓋 GitHub 專案後執行 `git add .`、`git commit`、`git push origin main`，Render 的 Auto-Deploy On Commit 會自動部署。

部署時會自動建立新的 `monthly_plans` 資料表，並為既有 `transactions` 資料表新增可為空的 `allocation_bucket` 欄位，以及擴充交易類型以支援獨立儲蓄紀錄。這些資料庫變更不會刪除既有 users、transactions、budgets 或 user_sessions 資料。
