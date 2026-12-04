# Pink Money｜Neon PostgreSQL 版本

此版本保留原本粉色介面與會員系統，並新增圖表統計、記帳編輯／搜尋、分類預算與理財小幫手。

## 功能

- 會員註冊、登入、登出；密碼使用 bcrypt 雜湊。
- Neon PostgreSQL 儲存會員、記帳紀錄、分類預算與登入 Session。
- 每筆交易、每筆預算都綁定 `user_id`；讀取、更新、刪除皆以目前登入者 ID 限制。
- 記帳：新增、編輯、刪除、月份切換、關鍵字搜尋、收支與類別篩選。
- 圖表：本月收入／支出／結餘、支出類別占比、類別支出長條圖、近六個月收支趨勢。
- 分類預算：依月份及類別設定預算，顯示使用進度、接近上限及超支狀態。
- 理財小幫手：未設定外部 AI 金鑰時使用本機規則式基本分析；設定 `OPENAI_API_KEY` 後可使用 OpenAI Responses API 產生分析。

## Render 環境變數

必要：

- `DATABASE_URL`：Neon PostgreSQL 連線字串（請使用 Neon 提供的 SSL 連線字串）。
- `SESSION_SECRET`：長且隨機的 Session 密鑰。
- `NODE_ENV`：`production`。

選用（啟用真正的模型生成分析）：

- `OPENAI_API_KEY`：OpenAI API 金鑰。請只放在 Render Environment，不可提交到 GitHub。
- `OPENAI_MODEL`：模型名稱；未設定時程式預設使用 `gpt-5.5`。

未設定 `OPENAI_API_KEY` 時，理財小幫手仍可使用基本分析，不會呼叫外部 AI API。設定 API 金鑰後，系統只會傳送所選月份的分類與收支彙總、預算及使用者問題，不會傳送帳號名稱或逐筆備註。API 使用可能產生費用，請先確認帳戶權限與費用設定。

## Render 設定

Build Command：`npm install`

Start Command：`npm start`

本版本不使用 SQLite 或 Render Persistent Disk。Neon 會在啟動時建立缺少的 `users`、`transactions`、`budgets` 資料表；`connect-pg-simple` 會建立 `user_sessions` 資料表。

## 本機執行

```bash
npm install
```

設定必要環境變數後執行：

```bash
npm start
```

## 重要提醒

- 請勿將資料庫連線字串、Session 密鑰或 AI API 金鑰提交到 GitHub。
- Neon 免費方案不等於永久備份，請定期匯出 PostgreSQL 備份。
- AI 小幫手只協助整理一般預算與消費紀錄，不提供投資標的或報酬承諾。
