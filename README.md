# Pink Money｜記帳小工具

粉色系雙頁面個人理財與記帳網站，支援多使用者帳號、獨立收支資料及 Render 部署。

## 功能

- 帳號密碼註冊、登入、登出（不使用 Google OAuth）
- bcrypt 密碼雜湊；登入後以伺服器 Session 維持登入狀態
- 每位使用者只能讀取、刪除自己的交易紀錄
- 理財規劃：30% 儲蓄／投資、60% 生活支出、10% 彈性預留
- 每週生活費建議：每月金額 × 60% ÷ 4
- 6% 年報酬率情境試算：每月目標現金流 × 12 ÷ 0.06
- 每日收入／支出紀錄、月份篩選、收支加總、刪除紀錄

## 本機執行

需要 Node.js 20 或更新版本。

```bash
npm install
# macOS / Linux
SESSION_SECRET="請換成一組長且隨機的字串" npm start
# Windows PowerShell
$env:SESSION_SECRET="請換成一組長且隨機的字串"; npm start
```

瀏覽器開啟 http://localhost:3000 。本機資料預設存在 `data/pink-money.sqlite`。

## 推送到 GitHub

1. 在 GitHub 建立一個新的空 repository。
2. 在本資料夾執行：

```bash
git init
git add .
git commit -m "Initial Pink Money app"
git branch -M main
git remote add origin https://github.com/你的帳號/你的repository.git
git push -u origin main
```

請不要把 `.env`、資料庫檔或密碼提交到 GitHub。

## 部署到 Render

### 建議方式：使用 Blueprint

1. 將專案推送到 GitHub。
2. 登入 Render，選擇 **New → Blueprint**。
3. 選擇這個 GitHub repository，Render 會讀取 `render.yaml`。
4. 確認建立服務。Blueprint 會設定 Node 服務、`/var/data` 持久磁碟，以及自動產生的 `SESSION_SECRET`。
5. 部署完成後，使用 Render 提供的網址註冊帳號測試。

### 注意

- SQLite 需要持久磁碟；本專案的 Render 設定會把資料庫與 Session 資料放在 `/var/data`。
- Render 的持久磁碟通常需要付費方案，請在建立前確認目前方案價格與磁碟支援情況。
- 不要在多個 Render instance 間共用同一個 SQLite 檔案；本專案適合單一 Web Service instance。
- 若未設定 `SESSION_SECRET`，程式會使用僅供本機開發的預設值。正式部署務必使用 Render 環境變數中的隨機值。
- 上線前請先用測試帳號確認註冊、登出、重新登入、跨帳號資料隔離與資料持續保存。

## 理財公式說明

假設輸入金額為每月可運用預算 `M`：

- 儲蓄／投資預留：`M × 0.3`
- 生活支出：`M × 0.6`
- 彈性預留：`M × 0.1`
- 每週生活費：`M × 0.6 ÷ 4`
- 假設年報酬率 6% 的本金試算：`每月目標現金流 × 12 ÷ 0.06`

6% 是使用者輸入的假設情境，並非保證報酬或投資建議。試算以輸入的全部月金額作為每月目標現金流。
