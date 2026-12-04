const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new sqlite3.Database(path.join(DATA_DIR, 'pink-money.sqlite'));

db.serialize(() => {
  db.run('PRAGMA foreign_keys = ON');
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('expense','income')),
    amount REAL NOT NULL CHECK(amount > 0),
    category TEXT NOT NULL,
    note TEXT DEFAULT '',
    transaction_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, transaction_date)');
});

const run = (sql, params = []) => new Promise((resolve, reject) =>
  db.run(sql, params, function(err) { if (err) reject(err); else resolve({ id: this.lastID, changes: this.changes }); })
);
const get = (sql, params = []) => new Promise((resolve, reject) =>
  db.get(sql, params, (err, row) => err ? reject(err) : resolve(row))
);
const all = (sql, params = []) => new Promise((resolve, reject) =>
  db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows))
);

app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  store: new SQLiteStore({ db: 'sessions.sqlite', dir: DATA_DIR, concurrentDB: true }),
  secret: process.env.SESSION_SECRET || 'development-only-change-this-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const requireAuth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ error: '請先登入' });

app.post('/api/register', authLimiter, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username))
      return res.status(400).json({ error: '帳號需為 3–24 個英數字或底線' });
    if (password.length < 8 || password.length > 72)
      return res.status(400).json({ error: '密碼長度需為 8–72 個字元' });
    const hash = await bcrypt.hash(password, 12);
    const result = await run('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, hash]);
    req.session.userId = result.id;
    req.session.username = username;
    res.json({ user: { id: result.id, username } });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: '這個帳號已經有人使用' });
    console.error(e); res.status(500).json({ error: '註冊失敗，請稍後再試' });
  }
});

app.post('/api/login', authLimiter, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const user = await get('SELECT * FROM users WHERE username = ?', [username]);
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: '帳號或密碼錯誤' });
    req.session.regenerate(err => {
      if (err) return res.status(500).json({ error: '登入失敗' });
      req.session.userId = user.id;
      req.session.username = user.username;
      res.json({ user: { id: user.id, username: user.username } });
    });
  } catch (e) { console.error(e); res.status(500).json({ error: '登入失敗' }); }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.clearCookie('connect.sid').json({ ok: true }));
});
app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  res.json({ user: { id: req.session.userId, username: req.session.username } });
});

app.get('/api/transactions', requireAuth, async (req, res) => {
  try {
    const month = String(req.query.month || '');
    if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: '月份格式錯誤' });
    const rows = await all(
      `SELECT id, type, amount, category, note, transaction_date AS date
       FROM transactions WHERE user_id = ? AND transaction_date LIKE ?
       ORDER BY transaction_date DESC, id DESC`,
      [req.session.userId, `${month}-%`]
    );
    res.json({ transactions: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: '讀取失敗' }); }
});

app.post('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { type, category, note = '', date } = req.body;
    const amount = Number(req.body.amount);
    if (!['expense', 'income'].includes(type)) return res.status(400).json({ error: '類型不正確' });
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) return res.status(400).json({ error: '金額需大於 0' });
    if (typeof category !== 'string' || !category.trim() || category.length > 30) return res.status(400).json({ error: '請選擇類別' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return res.status(400).json({ error: '日期格式不正確' });
    if (typeof note !== 'string' || note.length > 120) return res.status(400).json({ error: '備註最多 120 字' });
    const result = await run(
      `INSERT INTO transactions (user_id, type, amount, category, note, transaction_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.session.userId, type, amount, category.trim(), note.trim(), date]
    );
    res.status(201).json({ id: result.id });
  } catch (e) { console.error(e); res.status(500).json({ error: '新增失敗' }); }
});

app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: '紀錄編號錯誤' });
    const result = await run('DELETE FROM transactions WHERE id = ? AND user_id = ?', [id, req.session.userId]);
    if (!result.changes) return res.status(404).json({ error: '找不到這筆紀錄' });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: '刪除失敗' }); }
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`Pink Money running on port ${PORT}`));
