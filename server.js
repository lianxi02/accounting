const path = require('path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.DATABASE_URL) {
  console.error('Missing DATABASE_URL environment variable.');
  process.exit(1);
}
if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.error('Missing SESSION_SECRET environment variable.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Neon connection strings use TLS. The sslmode=require parameter is
  // normally included in the connection string copied from Neon.
});

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
    ON users (LOWER(username))
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
      amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
      category TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      transaction_date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_transactions_user_date
    ON transactions (user_id, transaction_date DESC)
  `);
}

app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false }));

app.use(session({
  store: new PgSession({
    pool,
    tableName: 'user_sessions',
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET || 'local-development-only-change-this-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});
const requireAuth = (req, res, next) =>
  req.session.userId ? next() : res.status(401).json({ error: '請先登入' });

app.post('/api/register', authLimiter, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username))
      return res.status(400).json({ error: '帳號需為 3–24 個英數字或底線' });
    if (password.length < 8 || password.length > 72)
      return res.status(400).json({ error: '密碼長度需為 8–72 個字元' });

    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id',
      [username, hash]
    );
    req.session.userId = result.rows[0].id;
    req.session.username = username;
    res.json({ user: { id: result.rows[0].id, username } });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: '這個帳號已經有人使用' });
    console.error(e);
    res.status(500).json({ error: '註冊失敗，請稍後再試' });
  }
});

app.post('/api/login', authLimiter, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const result = await pool.query(
      'SELECT id, username, password_hash FROM users WHERE LOWER(username) = LOWER($1)',
      [username]
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: '帳號或密碼錯誤' });

    req.session.regenerate(err => {
      if (err) return res.status(500).json({ error: '登入失敗' });
      req.session.userId = user.id;
      req.session.username = user.username;
      res.json({ user: { id: user.id, username: user.username } });
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '登入失敗' });
  }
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
    if (!/^\d{4}-\d{2}$/.test(month))
      return res.status(400).json({ error: '月份格式錯誤' });

    const result = await pool.query(
      `SELECT id, type, amount, category, note,
              TO_CHAR(transaction_date, 'YYYY-MM-DD') AS date
       FROM transactions
       WHERE user_id = $1
         AND transaction_date >= TO_DATE($2 || '-01', 'YYYY-MM-DD')
         AND transaction_date < (TO_DATE($2 || '-01', 'YYYY-MM-DD') + INTERVAL '1 month')
       ORDER BY transaction_date DESC, id DESC`,
      [req.session.userId, month]
    );
    res.json({ transactions: result.rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '讀取失敗' });
  }
});

app.post('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { type, category, note = '', date } = req.body;
    const amount = Number(req.body.amount);
    if (!['expense', 'income'].includes(type))
      return res.status(400).json({ error: '類型不正確' });
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000)
      return res.status(400).json({ error: '金額需大於 0' });
    if (typeof category !== 'string' || !category.trim() || category.length > 30)
      return res.status(400).json({ error: '請選擇類別' });
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
      return res.status(400).json({ error: '日期格式不正確' });
    if (typeof note !== 'string' || note.length > 120)
      return res.status(400).json({ error: '備註最多 120 字' });

    const result = await pool.query(
      `INSERT INTO transactions
         (user_id, type, amount, category, note, transaction_date)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [req.session.userId, type, amount, category.trim(), note.trim(), date]
    );
    res.status(201).json({ id: result.rows[0].id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '新增失敗' });
  }
});

app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) return res.status(400).json({ error: '紀錄編號錯誤' });
    const result = await pool.query(
      'DELETE FROM transactions WHERE id = $1 AND user_id = $2',
      [id, req.session.userId]
    );
    if (result.rowCount === 0)
      return res.status(404).json({ error: '找不到這筆紀錄' });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '刪除失敗' });
  }
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => console.log(`Pink Money running on port ${PORT}`));
  })
  .catch(err => {
    console.error('Database initialization failed:', err);
    process.exit(1);
  });

process.on('SIGTERM', async () => {
  await pool.end();
  process.exit(0);
});
