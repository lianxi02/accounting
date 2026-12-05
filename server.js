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

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username))`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
      amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      category TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      transaction_date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`ALTER TABLE transactions ADD COLUMN IF NOT EXISTS allocation_bucket TEXT`);
  await pool.query(`ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_type_check`);
  await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_type_check') THEN ALTER TABLE transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('expense', 'income', 'saving')); END IF; END $$`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions (user_id, transaction_date DESC)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS monthly_plans (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      month CHAR(7) NOT NULL,
      saving_amount NUMERIC(12,2) NOT NULL CHECK (saving_amount >= 0),
      living_amount NUMERIC(12,2) NOT NULL CHECK (living_amount >= 0),
      flex_amount NUMERIC(12,2) NOT NULL CHECK (flex_amount >= 0),
      saving_ratio NUMERIC(5,2) NOT NULL,
      living_ratio NUMERIC(5,2) NOT NULL,
      flex_ratio NUMERIC(5,2) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, month)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS budgets (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      month CHAR(7) NOT NULL,
      category TEXT NOT NULL,
      amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, month, category)
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_budgets_user_month ON budgets (user_id, month)`);
}

app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'local-development-only-change-this-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const assistantLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });
const requireAuth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ error: '請先登入' });
const validMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const validAmount = value => Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) <= 1000000000;
const categories = ['飲食', '交通', '購物', '居住', '娛樂', '學習', '醫療', '薪資', '獎金', '儲蓄', '其他'];

app.post('/api/register', authLimiter, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) return res.status(400).json({ error: '帳號需為 3–24 個英數字或底線' });
    if (password.length < 8 || password.length > 72) return res.status(400).json({ error: '密碼長度需為 8–72 個字元' });
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query('INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id', [username, hash]);
    req.session.userId = result.rows[0].id;
    req.session.username = username;
    res.json({ user: { id: result.rows[0].id, username } });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: '這個帳號已經有人使用' });
    console.error(e); res.status(500).json({ error: '註冊失敗，請稍後再試' });
  }
});

app.post('/api/login', authLimiter, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const result = await pool.query('SELECT id, username, password_hash FROM users WHERE LOWER(username) = LOWER($1)', [username]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: '帳號或密碼錯誤' });
    req.session.regenerate(err => {
      if (err) return res.status(500).json({ error: '登入失敗' });
      req.session.userId = user.id; req.session.username = user.username;
      res.json({ user: { id: user.id, username: user.username } });
    });
  } catch (e) { console.error(e); res.status(500).json({ error: '登入失敗' }); }
});

app.post('/api/logout', (req, res) => req.session.destroy(() => res.clearCookie('connect.sid').json({ ok: true })));
app.get('/api/me', (req, res) => req.session.userId ? res.json({ user: { id: req.session.userId, username: req.session.username } }) : res.json({ user: null }));

app.get('/api/transactions', requireAuth, async (req, res) => {
  try {
    const month = String(req.query.month || '');
    const search = String(req.query.search || '').trim().slice(0, 100);
    const type = String(req.query.type || '');
    const category = String(req.query.category || '');
    if (!validMonth(month)) return res.status(400).json({ error: '月份格式錯誤' });
    if (type && !['income', 'expense', 'saving'].includes(type)) return res.status(400).json({ error: '收支類型不正確' });
    const result = await pool.query(
      `SELECT id, type, amount::float8 AS amount, category, note, allocation_bucket,
              TO_CHAR(transaction_date, 'YYYY-MM-DD') AS date
       FROM transactions
       WHERE user_id = $1
         AND transaction_date >= TO_DATE($2 || '-01', 'YYYY-MM-DD')
         AND transaction_date < (TO_DATE($2 || '-01', 'YYYY-MM-DD') + INTERVAL '1 month')
         AND ($3 = '' OR type = $3)
         AND ($4 = '' OR category = $4)
         AND ($5 = '' OR category ILIKE '%' || $5 || '%' OR note ILIKE '%' || $5 || '%')
       ORDER BY transaction_date DESC, id DESC`,
      [req.session.userId, month, type, category, search]
    );
    res.json({ transactions: result.rows });
  } catch (e) { console.error(e); res.status(500).json({ error: '讀取失敗' }); }
});

app.post('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { type, category, note = '', date } = req.body;
    const allocationBucket = req.body.allocationBucket || null;
    if (allocationBucket && !['living', 'flex'].includes(allocationBucket)) return res.status(400).json({ error: '分配項目不正確' });
    if (type !== 'expense' && allocationBucket) return res.status(400).json({ error: '只有支出需要選擇分配項目' });
    if (!['expense', 'income', 'saving'].includes(type)) return res.status(400).json({ error: '類型不正確' });
    if (!validAmount(req.body.amount)) return res.status(400).json({ error: '金額需大於 0' });
    if (typeof category !== 'string' || !categories.includes(category) || (type === 'saving' && category !== '儲蓄') || (type !== 'saving' && category === '儲蓄')) return res.status(400).json({ error: '請選擇有效類別' });
    if (!validDate(date)) return res.status(400).json({ error: '日期格式不正確' });
    if (typeof note !== 'string' || note.length > 120) return res.status(400).json({ error: '備註最多 120 字' });
    const result = await pool.query(
      `INSERT INTO transactions (user_id, type, amount, category, note, transaction_date, allocation_bucket)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [req.session.userId, type, Number(req.body.amount), category, note.trim(), date, allocationBucket]
    );
    res.status(201).json({ id: result.rows[0].id });
  } catch (e) { console.error(e); res.status(500).json({ error: '新增失敗' }); }
});

app.put('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    const id = req.params.id;
    const { type, category, note = '', date } = req.body;
    const allocationBucket = req.body.allocationBucket || null;
    if (!/^\d+$/.test(id)) return res.status(400).json({ error: '紀錄編號錯誤' });
    if (!['income', 'expense', 'saving'].includes(type) || !validAmount(req.body.amount) || !categories.includes(category) || (type === 'saving' && category !== '儲蓄') || (type !== 'saving' && category === '儲蓄') || !validDate(date) || typeof note !== 'string' || note.length > 120 || (allocationBucket && !['living', 'flex'].includes(allocationBucket)) || (type !== 'expense' && allocationBucket))
      return res.status(400).json({ error: '請檢查紀錄內容是否正確' });
    const result = await pool.query(
      `UPDATE transactions SET type=$1, amount=$2, category=$3, note=$4, transaction_date=$5, allocation_bucket=$6
       WHERE id=$7 AND user_id=$8 RETURNING id`,
      [type, Number(req.body.amount), category, note.trim(), date, allocationBucket, id, req.session.userId]
    );
    if (!result.rowCount) return res.status(404).json({ error: '找不到這筆紀錄' });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: '更新失敗' }); }
});

app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: '紀錄編號錯誤' });
    const result = await pool.query('DELETE FROM transactions WHERE id=$1 AND user_id=$2', [req.params.id, req.session.userId]);
    if (!result.rowCount) return res.status(404).json({ error: '找不到這筆紀錄' });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: '刪除失敗' }); }
});

app.get('/api/plans', requireAuth, async (req, res) => {
  try {
    const month = String(req.query.month || '');
    if (!validMonth(month)) return res.status(400).json({ error: '月份格式錯誤' });
    const result = await pool.query(
      `SELECT month, saving_amount::float8 AS saving_amount, living_amount::float8 AS living_amount,
              flex_amount::float8 AS flex_amount, saving_ratio::float8 AS saving_ratio,
              living_ratio::float8 AS living_ratio, flex_ratio::float8 AS flex_ratio
       FROM monthly_plans WHERE user_id=$1 AND month=$2`, [req.session.userId, month]
    );
    res.json({ plan: result.rows[0] || null });
  } catch (e) { console.error(e); res.status(500).json({ error: '讀取理財規劃失敗' }); }
});

app.post('/api/plans', requireAuth, async (req, res) => {
  try {
    const { month, savingAmount, livingAmount, flexAmount, savingRatio, livingRatio, flexRatio } = req.body;
    const amounts = [savingAmount, livingAmount, flexAmount].map(Number);
    const ratios = [savingRatio, livingRatio, flexRatio].map(Number);
    if (!validMonth(month) || amounts.some(v => !Number.isFinite(v) || v < 0 || v > 1000000000) || ratios.some(v => !Number.isFinite(v) || v < 0 || v > 100) || Math.abs(ratios.reduce((a,b)=>a+b,0)-100) > 0.001)
      return res.status(400).json({ error: '理財規劃資料不正確，請確認金額與比例' });
    const result = await pool.query(
      `INSERT INTO monthly_plans (user_id, month, saving_amount, living_amount, flex_amount, saving_ratio, living_ratio, flex_ratio)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (user_id, month) DO UPDATE SET saving_amount=EXCLUDED.saving_amount, living_amount=EXCLUDED.living_amount,
         flex_amount=EXCLUDED.flex_amount, saving_ratio=EXCLUDED.saving_ratio, living_ratio=EXCLUDED.living_ratio,
         flex_ratio=EXCLUDED.flex_ratio, updated_at=CURRENT_TIMESTAMP RETURNING month`,
      [req.session.userId, month, ...amounts, ...ratios]
    );
    res.json({ ok: true, month: result.rows[0].month });
  } catch (e) { console.error(e); res.status(500).json({ error: '套用理財規劃失敗' }); }
});

app.delete('/api/plans/:month', requireAuth, async (req, res) => {
  try {
    if (!validMonth(req.params.month)) return res.status(400).json({ error: '月份格式錯誤' });
    await pool.query('DELETE FROM monthly_plans WHERE user_id=$1 AND month=$2', [req.session.userId, req.params.month]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: '取消套用失敗' }); }
});

app.get('/api/budgets', requireAuth, async (req, res) => {
  try {
    const month = String(req.query.month || '');
    if (!validMonth(month)) return res.status(400).json({ error: '月份格式錯誤' });
    const result = await pool.query('SELECT id, category, amount::float8 AS amount FROM budgets WHERE user_id=$1 AND month=$2 ORDER BY category', [req.session.userId, month]);
    res.json({ budgets: result.rows });
  } catch (e) { console.error(e); res.status(500).json({ error: '讀取預算失敗' }); }
});

app.post('/api/budgets', requireAuth, async (req, res) => {
  try {
    const { month, category } = req.body;
    if (!validMonth(month) || !categories.includes(category) || ['薪資', '獎金'].includes(category) || !validAmount(req.body.amount))
      return res.status(400).json({ error: '請檢查月份、支出類別與預算金額' });
    const result = await pool.query(
      `INSERT INTO budgets (user_id, month, category, amount)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, month, category)
       DO UPDATE SET amount=EXCLUDED.amount, updated_at=CURRENT_TIMESTAMP
       RETURNING id, category, amount::float8 AS amount`,
      [req.session.userId, month, category, Number(req.body.amount)]
    );
    res.json({ budget: result.rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: '儲存預算失敗' }); }
});

app.delete('/api/budgets/:id', requireAuth, async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: '預算編號錯誤' });
    const result = await pool.query('DELETE FROM budgets WHERE id=$1 AND user_id=$2', [req.params.id, req.session.userId]);
    if (!result.rowCount) return res.status(404).json({ error: '找不到這筆預算' });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: '刪除預算失敗' }); }
});

function buildLocalAdvice(summary, question) {
  const lines = [];
  const rate = summary.income > 0 ? summary.expense / summary.income : null;
  if (!summary.count) lines.push('這個月還沒有記帳資料。可以先從每天記錄收入與支出開始，累積幾筆後再觀察趨勢。');
  else {
    lines.push(`本月目前記錄 ${summary.count} 筆，收入 ${Math.round(summary.income)} 元、支出 ${Math.round(summary.expense)} 元、儲蓄 ${Math.round(summary.saving)} 元，扣除支出與儲蓄後餘額 ${Math.round(summary.income-summary.expense-summary.saving)} 元。`);
    if (rate !== null) lines.push(rate > 0.9 ? '目前支出已接近或超過收入，建議先檢視非必要支出與近期預算。' : rate > 0.7 ? '目前支出占收入比例偏高，可以留意接下來的彈性消費。' : '目前支出占收入比例尚有空間，仍建議依照必要支出與目標安排預算。');
    else lines.push('目前尚未記錄收入，因此暫時無法計算支出占收入比例。');
    if (summary.topCategory) lines.push(`目前支出最多的類別是「${summary.topCategory.category}」，合計約 ${Math.round(summary.topCategory.amount)} 元。可以檢查這類支出是否符合自己的需要。`);
    if (summary.overBudgets.length) lines.push(`以下類別已超過設定預算：${summary.overBudgets.join('、')}。可以考慮調整接下來的非必要花費，或重新設定合理的預算。`);
  }
  if (question) lines.push(`針對你的問題「${question}」，建議先從上述數字與每筆紀錄確認，再決定是否調整預算。`);
  lines.push('這是依照記帳資料產生的預算整理，不是投資、借貸或其他金融商品建議。');
  return lines.join('\n\n');
}

app.post('/api/assistant', requireAuth, assistantLimiter, async (req, res) => {
  try {
    const month = String(req.body.month || '');
    const question = String(req.body.question || '').trim().slice(0, 300);
    if (!validMonth(month)) return res.status(400).json({ error: '月份格式錯誤' });
    const [txResult, budgetResult] = await Promise.all([
      pool.query(
        `SELECT type, category, SUM(amount)::float8 AS amount, COUNT(*)::int AS count
         FROM transactions WHERE user_id=$1 AND transaction_date >= TO_DATE($2 || '-01','YYYY-MM-DD')
         AND transaction_date < (TO_DATE($2 || '-01','YYYY-MM-DD') + INTERVAL '1 month')
         GROUP BY type, category`, [req.session.userId, month]),
      pool.query('SELECT category, amount::float8 AS amount FROM budgets WHERE user_id=$1 AND month=$2', [req.session.userId, month])
    ]);
    let income = 0, expense = 0, saving = 0, count = 0;
    const spending = {};
    for (const row of txResult.rows) {
      count += row.count;
      if (row.type === 'income') income += row.amount;
      else if (row.type === 'saving') saving += row.amount;
      else { expense += row.amount; spending[row.category] = (spending[row.category] || 0) + row.amount; }
    }
    const topCategory = Object.entries(spending).map(([category, amount]) => ({category, amount})).sort((a,b)=>b.amount-a.amount)[0] || null;
    const budgets = budgetResult.rows;
    const overBudgets = budgets.filter(b => (spending[b.category] || 0) > b.amount).map(b => b.category);
    const summary = { month, income, expense, saving, count, topCategory, overBudgets, categories: spending, budgets };

    // 免費本機規則分析：不呼叫外部 AI API，也不會產生模型使用費。
    return res.json({ answer: buildLocalAdvice(summary, question), mode: 'basic' });
  } catch (e) { console.error(e); res.status(500).json({ error: '小幫手暫時無法回覆，請稍後再試' }); }
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

initializeDatabase().then(() => app.listen(PORT, () => console.log(`Pink Money running on port ${PORT}`))).catch(err => {
  console.error('Database initialization failed:', err); process.exit(1);
});
process.on('SIGTERM', async () => { await pool.end(); process.exit(0); });
