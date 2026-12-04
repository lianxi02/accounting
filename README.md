# 🌸 記帳小工具

Node.js + Express + Postgres。帳號密碼登入（不需要 Google），每個人只能看到自己的紀錄。部署在 Render。

## 部署到 Render
1. 把整個資料夾推到 GitHub（`public/`、`server.js`、`package.json`、`render.yaml` 都要在 repo 根目錄）。
2. Render 控制台 → **New → Blueprint** → 選這個 repo → Apply。
   會自動建立 Web Service（`budget-tool`）和 Postgres（`budget-db`），並設定好 `DATABASE_URL` 與 `SESSION_SECRET`。
3. 等部署完成，打開 Render 給的 `https://budget-tool-xxxx.onrender.com`，先註冊一個帳號。

不用 Blueprint 也可以手動建：Postgres → 複製 Internal Database URL；Web Service → Build `npm install`、Start `npm start`，環境變數設 `DATABASE_URL`、`SESSION_SECRET`（隨機長字串）、`NODE_ENV=production`。

## 免費方案要注意
- Web Service 閒置 15 分鐘會休眠，下一個人打開時要等約 1 分鐘。
- **免費 Postgres 建立 30 天後到期**，之後有 14 天寬限期，再不升級資料就會被刪除；也沒有備份。要長期使用請升級資料庫付費方案，或把 `DATABASE_URL` 換成別家的 Postgres（程式不用改）。

## 本機測試
```
npm install
export DATABASE_URL=postgres://帳號:密碼@localhost:5432/budget
npm start      # http://localhost:3000
```
