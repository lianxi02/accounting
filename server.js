const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const path = require('path');
const { Pool } = require('pg');

const CATS = ['飲食', '交通', '娛樂', '生活', '其他'];
const DEFAULT_RATIOS = { 飲食: 40, 交通: 10, 娛樂: 30, 生活: 15, 其他: 5 };
const isProd = process.env.NODE_ENV === 'production';

if (!process.env.DATABASE_URL) { console.error('缺少環境變數 DATABASE_URL'); process.exit(1); }
const external = /\.render\.com/.test(process.env.DATABASE_URL); // Render 外部連線需要 SSL
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: external || process.env.PGSSL === '1' ? { rejectUnauthorized: false } : false
});

const app = express();
app.set('trust proxy', 1); // Render 在反向代理後面，secure cookie 需要
app.use(express.json({ limit: '10kb' }));
app.use(session({
  store: new pgSession({ pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'dev-only-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 30 * 24 * 3600 * 1000 }
}));

const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: '嘗試次數太多，請 15 分鐘後再試。' } });
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: '伺服器發生錯誤，請稍後再試。' }); });
const need = (req, res, next) => req.session.uid ? next() : res.status(401).json({ error: '請先登入。' });
const fail = (res, msg, code = 400) => res.status(code).json({ error: msg });
const isInt = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

// ---- 帳號 ----
function startSession(req, res, user) {
  req.session.regenerate(err => {
    if (err) return fail(res, '登入失敗，請再試一次。', 500);
    req.session.uid = user.id;
    res.json({ user: { uid: user.id, username: user.username } });
  });
}
app.post('/api/signup', authLimit, wrap(async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail(res, '帳號需為 3–20 個英文字母、數字或底線。');
  if (password.length < 6 || password.length > 72) return fail(res, '密碼長度需為 6–72 個字元。');
  const hash = await bcrypt.hash(password, 10);
  try {
    const r = await pool.query('INSERT INTO users (username, password_hash, ratios) VALUES ($1,$2,$3) RETURNING id, username',
      [username, hash, DEFAULT_RATIOS]);
    startSession(req, res, r.rows[0]);
  } catch (e) {
    if (e.code === '23505') return fail(res, '這個帳號已經有人用了，換一個吧。', 409);
    throw e;
  }
}));
app.post('/api/login', authLimit, wrap(async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const r = await pool.query('SELECT id, username, password_hash FROM users WHERE username=$1', [username]);
  const u = r.rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali');
  if (!u || !ok) return fail(res, '帳號或密碼錯誤。', 401);
  startSession(req, res, u);
}));
app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get('/api/me', need, wrap(async (req, res) => {
  const r = await pool.query('SELECT id, username FROM users WHERE id=$1', [req.session.uid]);
  if (!r.rows[0]) return fail(res, '請先登入。', 401);
  res.json({ user: { uid: r.rows[0].id, username: r.rows[0].username } });
}));

// ---- 本月規劃 ----
app.get('/api/settings', need, wrap(async (req, res) => {
  const r = await pool.query('SELECT income, save, ratios FROM users WHERE id=$1', [req.session.uid]);
  res.json(r.rows[0]);
}));
app.put('/api/settings', need, wrap(async (req, res) => {
  const { income, save, ratios } = req.body;
  if (!isInt(income, 1e9) || !isInt(save, 1e9)) return fail(res, '金額需為 0 以上的整數。');
  if (save > income) return fail(res, '想存的金額不能比本月金額多。');
  const clean = {};
  let sum = 0;
  for (const c of CATS) {
    const v = ratios && ratios[c];
    if (!isInt(v, 100)) return fail(res, '類別比例需為 0–100 的整數。');
    clean[c] = v; sum += v;
  }
  if (sum !== 100) return fail(res, '類別比例加總需等於 100%。');
  await pool.query('UPDATE users SET income=$1, save=$2, ratios=$3 WHERE id=$4', [income, save, clean, req.session.uid]);
  res.json({ ok: true });
}));

// ---- 每日記帳 ----
app.get('/api/entries', need, wrap(async (req, res) => {
  const m = String(req.query.month || '');
  if (!/^\d{4}-\d{2}$/.test(m)) return fail(res, '月份格式錯誤。');
  const r = await pool.query(
    'SELECT id, date, cat, amt, memo FROM entries WHERE user_id=$1 AND date >= $2 AND date <= $3 ORDER BY date, id',
    [req.session.uid, m + '-01', m + '-31']);
  res.json(r.rows);
}));
app.post('/api/entries', need, wrap(async (req, res) => {
  const { date, cat, amt, memo } = req.body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return fail(res, '日期格式錯誤。');
  if (!CATS.includes(cat)) return fail(res, '類別不正確。');
  if (!Number.isInteger(amt) || amt <= 0 || amt > 1e8) return fail(res, '金額需為大於 0 的整數。');
  const note = String(memo || '').slice(0, 30);
  const r = await pool.query('INSERT INTO entries (user_id, date, cat, amt, memo) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [req.session.uid, date, cat, amt, note]);
  res.json({ id: r.rows[0].id });
}));
app.delete('/api/entries/:id', need, wrap(async (req, res) => {
  await pool.query('DELETE FROM entries WHERE id=$1 AND user_id=$2', [Number(req.params.id) || 0, req.session.uid]);
  res.json({ ok: true });
}));

app.use('/api', (req, res) => fail(res, '找不到這個功能。', 404));
app.use(express.static(path.join(__dirname, 'public')));

async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      income INTEGER NOT NULL DEFAULT 0,
      save INTEGER NOT NULL DEFAULT 0,
      ratios JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS entries (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      cat TEXT NOT NULL,
      amt INTEGER NOT NULL,
      memo TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS entries_user_date ON entries (user_id, date);`);
  app.listen(process.env.PORT || 3000, () => console.log('記帳小工具已啟動'));
}
init().catch(e => { console.error(e); process.exit(1); });
