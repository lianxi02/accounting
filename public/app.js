const $ = (id) => document.getElementById(id);
let authMode = 'login';
let currentUser = null;
let transactions = [];
const money = n => new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 }).format(n);
const today = new Date();
const localDate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const monthNow = localDate(today).slice(0,7);

async function api(url, options={}) {
  const response = await fetch(url, { credentials:'same-origin', headers:{'Content-Type':'application/json', ...(options.headers||{})}, ...options });
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error || '發生錯誤，請稍後再試');
  return data;
}
function showApp(user) {
  currentUser = user;
  $('auth-view').classList.add('hidden'); $('app-view').classList.remove('hidden');
  $('logout-btn').classList.remove('hidden'); $('user-label').textContent = `Hi, ${user.username} ♡`;
  $('today-label').textContent = new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'long',day:'numeric',weekday:'long'}).format(today);
  $('entry-date').value = localDate(today); $('month-filter').value = monthNow;
  loadTransactions();
}
function showAuth() {
  currentUser = null; $('app-view').classList.add('hidden'); $('auth-view').classList.remove('hidden');
  $('logout-btn').classList.add('hidden'); $('user-label').textContent = '';
}
document.querySelectorAll('[data-auth]').forEach(btn => btn.addEventListener('click', () => {
  authMode = btn.dataset.auth;
  document.querySelectorAll('[data-auth]').forEach(b=>b.classList.toggle('active',b===btn));
  $('auth-title').textContent = authMode === 'login' ? '歡迎回來 ♡' : '建立你的專屬帳號';
  $('auth-subtitle').textContent = authMode === 'login' ? '登入後繼續管理你的日常收支。' : '設定帳號密碼，開始記錄自己的每一筆收支。';
  $('auth-submit').innerHTML = authMode === 'login' ? '登入 Pink Money <span>→</span>' : '建立帳號並開始使用 <span>→</span>';
  $('password').autocomplete = authMode === 'login' ? 'current-password' : 'new-password';
  $('auth-message').textContent = '';
}));
$('auth-form').addEventListener('submit', async e => {
  e.preventDefault(); $('auth-message').textContent = '處理中…';
  try {
    const data = await api(`/api/${authMode}`, {method:'POST',body:JSON.stringify({username:$('username').value,password:$('password').value})});
    $('password').value = ''; showApp(data.user);
  } catch(err) {$('auth-message').textContent = err.message;}
});
$('logout-btn').addEventListener('click', async()=>{try{await api('/api/logout',{method:'POST'});}finally{showAuth();}});
document.querySelectorAll('[data-page]').forEach(btn=>btn.addEventListener('click',()=>{
  document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b===btn));
  $('plan-page').classList.toggle('hidden',btn.dataset.page!=='plan');
  $('ledger-page').classList.toggle('hidden',btn.dataset.page!=='ledger');
  if(btn.dataset.page==='ledger') loadTransactions();
}));
$('calculate-btn').addEventListener('click',()=>{
  const amount = Number($('monthly-amount').value);
  if(!Number.isFinite(amount)||amount<=0){$('plan-error').textContent='請輸入大於 0 的金額。';$('plan-results').classList.add('hidden');return;}
  $('plan-error').textContent='';
  const saving=amount*.3, living=amount*.6, flex=amount*.1;
  $('saving-value').textContent=money(saving);$('living-value').textContent=money(living);$('flex-value').textContent=money(flex);
  $('weekly-value').textContent=money(living/4);
  $('principal-value').textContent=money(amount*12/.06);
  $('plan-results').classList.remove('hidden');
});
$('month-filter').addEventListener('change',loadTransactions);
async function loadTransactions(){
  if(!currentUser)return;
  try {
    const month=$('month-filter').value||monthNow;
    const data=await api(`/api/transactions?month=${encodeURIComponent(month)}`);
    transactions=data.transactions; renderTransactions();
  }catch(e){$('records-list').textContent=e.message;}
}
function renderTransactions(){
  const income=transactions.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
  const expense=transactions.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);
  $('income-total').textContent=money(income);$('expense-total').textContent=money(expense);$('balance-total').textContent=money(income-expense);
  $('record-count').textContent=`${transactions.length} 筆`;
  const list=$('records-list'); list.innerHTML='';
  if(!transactions.length){list.innerHTML='<div class="empty-state">這個月份還沒有紀錄，新增第一筆吧！<span>♡</span></div>';return;}
  const icons={'飲食':'☕','交通':'♡','購物':'♢','居住':'⌂','娛樂':'♫','學習':'✎','醫療':'✿','薪資':'＄','獎金':'✧','其他':'♡'};
  transactions.forEach(t=>{
    const row=document.createElement('div');row.className='record';
    const icon=document.createElement('div');icon.className='record-icon';icon.textContent=icons[t.category]||'♡';
    const info=document.createElement('div');const name=document.createElement('div');name.className='record-name';name.textContent=t.category+(t.note?` · ${t.note}`:'');
    const meta=document.createElement('div');meta.className='record-meta';meta.textContent=t.date;info.append(name,meta);
    const amount=document.createElement('div');amount.className=`record-amount ${t.type}`;amount.textContent=`${t.type==='income'?'+':'−'}${money(t.amount)}`;
    const del=document.createElement('button');del.className='delete-btn';del.textContent='刪除';del.setAttribute('aria-label','刪除這筆紀錄');
    del.addEventListener('click',async()=>{if(!confirm('確定刪除這筆紀錄嗎？'))return;try{await api(`/api/transactions/${t.id}`,{method:'DELETE'});loadTransactions();}catch(e){alert(e.message);}});
    row.append(icon,info,amount,del);list.append(row);
  });
}
$('transaction-form').addEventListener('submit',async e=>{
  e.preventDefault();$('entry-message').textContent='儲存中…';
  const payload={type:document.querySelector('input[name="type"]:checked').value,amount:Number($('entry-amount').value),category:$('entry-category').value,date:$('entry-date').value,note:$('entry-note').value};
  try{
    await api('/api/transactions',{method:'POST',body:JSON.stringify(payload)});
    $('entry-amount').value='';$('entry-note').value='';$('entry-message').textContent='已成功儲存 ♡';
    $('month-filter').value=payload.date.slice(0,7);loadTransactions();
  }catch(err){$('entry-message').textContent=err.message;}
});
(async()=>{try{const data=await api('/api/me');if(data.user)showApp(data.user);else showAuth();}catch(e){showAuth();}})();
