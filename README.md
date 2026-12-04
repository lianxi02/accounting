# Pink Money｜記帳小工具（Neon PostgreSQL 版本）

本版本將原本的 SQLite 資料庫與 SQLite Session 改為 Neon PostgreSQL。
前端檔案與原本功能保持不變。

## 需要的環境變數

- `DATABASE_URL`：Neon 控制台提供的 PostgreSQL 連線字串（請使用含 SSL/TLS 的連線字串）。
- `SESSION_SECRET`：長且隨機的 Session 密鑰。
- `NODE_ENV`：Render 設為 `production`。

請勿把連線字串、密碼或 `.env` 提交到 GitHub。

## Render 設定

在 Render 的 Web Service → Environment 加入：

| Key | Value |
|---|---|
| `DATABASE_URL` | 從 Neon 複製的連線字串 |
| `SESSION_SECRET` | 自己產生的長隨機字串 |
| `NODE_ENV` | `production` |

Build Command：`npm install`
Start Command：`npm start`

本版本不再使用 `DATA_DIR`、SQLite 檔案或 Render Persistent Disk。

## 資料隔離

- 每筆交易都保存 `user_id`。
- 讀取交易時以登入 Session 的 `user_id` 篩選。
- 刪除交易時同時比對交易 ID 與登入者 ID。
- Session 也儲存在 PostgreSQL 的 `user_sessions` 資料表。
- 使用者名稱以不分大小寫的唯一索引避免重複註冊。

## 重要：舊 SQLite 資料

這個 ZIP 只包含程式碼，不包含舊 SQLite 資料庫檔案。
切換到 Neon 後，Neon 會建立新的空資料表；原本 SQLite 中的會員與記帳資料不會自動搬過去。
如果舊網站已經有重要資料，請先取得 SQLite 資料庫備份並完成匯入，再把 Render 切換到這個版本。
不要先刪除舊服務或舊資料庫。

## 本機執行

```bash
npm install
```

設定 `DATABASE_URL`、`SESSION_SECRET` 後執行：

```bash
npm start
```

## 備份提醒

Neon 免費方案不等於永久備份。請定期使用 PostgreSQL `pg_dump` 匯出資料，並將備份放在安全且不公開的地方。
