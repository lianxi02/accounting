const $ = (id) => document.getElementById(id);
let authMode = 'login';
let currentUser = null;
let transactions = [];
let editingId = null;
let calculatedPlan = null;
let activePlan = null;
const money = n => new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 }).format(Number(n) || 0);
const today = new Date();
const localDate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const monthNow = localDate(today).slice(0,7);
const chartColors = ['#e98eac','#f3b6a0','#b9a5d9','#91b9aa','#edc978','#9eb8df','#d5a2c7','#b8b2a5'];
const categories = ['飲食','交通','購物','居住','娛樂','學習','醫療','薪資','獎金','其他'];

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
  $('analytics-month').value = monthNow; $('budget-month').value = monthNow; $('assistant-month').value = monthNow; $('plan-month').value = monthNow;
  loadTransactions();
}

function showAuth() {
  currentUser = null; transactions = []; editingId = null;
  $('app-view').classList.add('hidden'); $('auth-view').classList.remove('hidden');
  $('logout-btn').classList.add('hidden'); $('user-label').textContent = '';
}
document.querySelectorAll('[data-auth]').forEach(btn => btn.addEventListener('click', () => {
  authMode = btn.dataset.auth;
  document.querySelectorAll('[data-auth]').forEach(b=>b.classList.toggle('active',b===btn));
  $('auth-title').textContent = authMode === 'login' ? '歡迎回來 ♡' : '建立你的專屬帳號';
  $('auth-subtitle').textContent = authMode === 'login' ? '登入後繼續管理你的日常收支。' : '設定帳號密碼，開始記錄自己的每一筆收支。';
  $('auth-submit').innerHTML = authMode === 'login' ? '登入 Pink Money <span>→</span>' : '建立帳號並開始使用 <span>→</span>';
  $('password').autocomplete = authMode === 'login' ? 'current-password' : 'new-password'; $('auth-message').textContent = '';
}));
$('auth-form').addEventListener('submit', async e => {
  e.preventDefault(); $('auth-message').textContent = '處理中…';
  try { const data = await api(`/api/${authMode}`, {method:'POST',body:JSON.stringify({username:$('username').value,password:$('password').value})}); $('password').value = ''; showApp(data.user); }
  catch(err) {$('auth-message').textContent = err.message;}
});
$('logout-btn').addEventListener('click', async()=>{try{await api('/api/logout',{method:'POST'});}finally{showAuth();}});

document.querySelectorAll('[data-page]').forEach(btn=>btn.addEventListener('click',()=>{
  document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b===btn));
  document.querySelectorAll('.page').forEach(page=>page.classList.toggle('hidden', page.id !== `${btn.dataset.page}-page`));
  if(btn.dataset.page==='ledger') loadTransactions();
  if(btn.dataset.page==='analytics') loadAnalytics();
  if(btn.dataset.page==='budgets') loadBudgets();
}));

const ratioInputs = ['saving-ratio','living-ratio','flex-ratio'];
function getPlanRatios(){
  const values = ratioInputs.map(id => Number($(id).value));
  const validValues = values.every((v,i) => $(ratioInputs[i]).value.trim() !== '' && Number.isFinite(v) && v >= 0 && v <= 100);
  const total = values.reduce((sum,v)=>sum+v,0);
  return {saving:values[0],living:values[1],flex:values[2],total,valid:validValues && total === 100};
}
function updateRatioTotal(){
  const ratios=getPlanRatios();
  const label=$('ratio-total');
  label.textContent=`目前合計：${ratios.total}%`+(ratios.valid?' ✓':'（需調整至 100%）');
  label.classList.toggle('invalid',!ratios.valid);
}
ratioInputs.forEach(id=>$(id).addEventListener('input',updateRatioTotal));
$('ratio-reset').addEventListener('click',()=>{
  $('saving-ratio').value=30;$('living-ratio').value=60;$('flex-ratio').value=10;
  updateRatioTotal();$('plan-error').textContent='已恢復預設比例。';
});
updateRatioTotal();
$('calculate-btn').addEventListener('click',()=>{
  const amount = Number($('monthly-amount').value);
  const ratios=getPlanRatios();
  if(!Number.isFinite(amount)||amount<=0){$('plan-error').textContent='請輸入大於 0 的金額。';$('plan-results').classList.add('hidden');return;}
  if(!ratios.valid){$('plan-error').textContent='請確認三項比例皆介於 0–100%，且加總剛好為 100%。';$('plan-results').classList.add('hidden');return;}
  $('plan-error').textContent='';
  const saving=amount*ratios.saving/100, living=amount*ratios.living/100, flex=amount*ratios.flex/100;
  $('saving-value').textContent=money(saving);$('living-value').textContent=money(living);$('flex-value').textContent=money(flex);
  $('saving-percent').textContent=ratios.saving;$('living-percent').textContent=ratios.living;$('flex-percent').textContent=ratios.flex;
  $('saving-formula').textContent=`每月金額 × ${ratios.saving}%`;
  $('living-formula').textContent=`每月金額 × ${ratios.living}%`;
  $('flex-formula').textContent=`每月金額 × ${ratios.flex}%`;
  $('weekly-formula').textContent=`生活支出 ÷ 4`;
  $('weekly-value').textContent=money(living/4);
  // This is a hypothetical calculator only: target monthly cash flow is the living-expense allocation.
  $('principal-value').textContent=money(living*12/.06);
  calculatedPlan={savingAmount:saving,livingAmount:living,flexAmount:flex,savingRatio:ratios.saving,livingRatio:ratios.living,flexRatio:ratios.flex};
  $('plan-results').classList.remove('hidden');
  $('apply-plan-message').textContent='';
});

$('apply-plan-btn').addEventListener('click',async()=>{
  if(!calculatedPlan){$('apply-plan-message').textContent='請先完成理財規劃計算。';return;}
  const month=$('plan-month').value||monthNow;
  $('apply-plan-btn').disabled=true;$('apply-plan-message').textContent='套用中…';
  try{
    await api('/api/plans',{method:'POST',body:JSON.stringify({month,...calculatedPlan})});
    $('apply-plan-message').textContent=`已套用至 ${month} 的每日記帳 ♡`;
    if(($('month-filter').value||monthNow)===month) await loadTransactions();
  }catch(e){$('apply-plan-message').textContent=e.message;}
  finally{$('apply-plan-btn').disabled=false;}
});

$('month-filter').addEventListener('change',loadTransactions);
$('record-search').addEventListener('input',renderTransactions);
$('record-type-filter').addEventListener('change',renderTransactions);
$('record-category-filter').addEventListener('change',renderTransactions);

async function loadTransactions(){
  if(!currentUser)return;
  try {
    const month=$('month-filter').value||monthNow;
    const [data,planData]=await Promise.all([
      api(`/api/transactions?month=${encodeURIComponent(month)}`),
      api(`/api/plans?month=${encodeURIComponent(month)}`)
    ]);
    transactions=data.transactions; activePlan=planData.plan; renderTransactions(); renderAppliedPlan(); updateAllocationField();
  }catch(e){$('records-list').textContent=e.message;}
}
function renderAppliedPlan(){
  const panel=$('applied-plan-panel');
  if(!activePlan){panel.classList.add('hidden');return;}
  panel.classList.remove('hidden');
  const usedSaving=transactions.filter(t=>t.type==='saving').reduce((sum,t)=>sum+Number(t.amount),0);
  const usedLiving=transactions.filter(t=>t.type==='expense'&&t.allocation_bucket==='living').reduce((sum,t)=>sum+Number(t.amount),0);
  const usedFlex=transactions.filter(t=>t.type==='expense'&&t.allocation_bucket==='flex').reduce((sum,t)=>sum+Number(t.amount),0);
  const rows=[
    {key:'saving',name:'儲蓄預留',target:Number(activePlan.saving_amount),used:usedSaving},
    {key:'living',name:'生活支出',target:Number(activePlan.living_amount),used:usedLiving},
    {key:'flex',name:'彈性預留',target:Number(activePlan.flex_amount),used:usedFlex}
  ];
  const root=$('applied-plan-progress');root.innerHTML='';
  rows.forEach(item=>{
    const used=item.used||0;const pct=item.target>0?used/item.target*100:(used>0?100:0);
    const wrap=document.createElement('div');wrap.className='plan-progress-item';
    const head=document.createElement('div');head.className='plan-progress-head';
    const name=document.createElement('strong');name.textContent=item.name;
    const figures=document.createElement('span');figures.textContent=`${money(used)} / ${money(item.target)}`;
    head.append(name,figures);
    const track=document.createElement('div');track.className='plan-progress-track';const fill=document.createElement('i');fill.style.width=`${Math.min(100,pct)}%`;if(pct>=100&&item.key!=='saving')fill.classList.add('over');track.append(fill);
    const foot=document.createElement('p');foot.className='tiny';foot.textContent=item.key==='saving'?(pct>=100?`已達成儲蓄目標，超出 ${money(used-item.target)}`:`還差 ${money(Math.max(0,item.target-used))} 達成儲蓄目標`):(pct>=100?`已超出 ${money(used-item.target)}`:`尚可使用 ${money(Math.max(0,item.target-used))}`);
    wrap.append(head,track,foot);root.append(wrap);
  });
}
function updateAllocationField(){
  const selectedType=document.querySelector('input[name="type"]:checked')?.value;
  const isExpense=selectedType==='expense';
  $('category-field').classList.toggle('hidden',selectedType==='saving');
  if(selectedType==='saving')$('entry-category').value='儲蓄';
  else if($('entry-category').value==='儲蓄')$('entry-category').value='其他';
  const entryMonth=($('entry-date').value||'').slice(0,7);
  $('allocation-field').classList.toggle('hidden',!(activePlan&&activePlan.month===entryMonth&&isExpense));
}
document.querySelectorAll('input[name="type"]').forEach(r=>r.addEventListener('change',updateAllocationField));
$('entry-date').addEventListener('change',updateAllocationField);
$('cancel-applied-plan').addEventListener('click',async()=>{
  const month=$('month-filter').value||monthNow;
  if(!confirm(`確定取消 ${month} 的理財規劃套用嗎？原有記帳紀錄不會被刪除。`))return;
  try{await api(`/api/plans/${month}`,{method:'DELETE'});activePlan=null;renderAppliedPlan();updateAllocationField();$('apply-plan-message').textContent=`已取消 ${month} 的套用。`;}catch(e){alert(e.message);}
});

function renderTransactions(){
  const income=transactions.filter(t=>t.type==='income').reduce((s,t)=>s+Number(t.amount),0);
  const expense=transactions.filter(t=>t.type==='expense').reduce((s,t)=>s+Number(t.amount),0);
  const saving=transactions.filter(t=>t.type==='saving').reduce((s,t)=>s+Number(t.amount),0);
  $('income-total').textContent=money(income);$('expense-total').textContent=money(expense);$('balance-total').textContent=money(income-expense-saving);
  const search=($('record-search')?.value||'').trim().toLowerCase();
  const type=$('record-type-filter')?.value||''; const category=$('record-category-filter')?.value||'';
  const visible=transactions.filter(t=>(!type||t.type===type)&&(!category||t.category===category)&&(!search||`${t.category} ${t.note} ${t.amount} ${t.date}`.toLowerCase().includes(search)));
  $('record-count').textContent=`${visible.length} / ${transactions.length} 筆`;
  const list=$('records-list'); list.innerHTML='';
  if(!visible.length){list.innerHTML='<div class="empty-state">沒有符合條件的紀錄。<span>♡</span></div>';return;}
  const icons={'飲食':'☕','交通':'♡','購物':'♢','居住':'⌂','娛樂':'♫','學習':'✎','醫療':'✿','薪資':'＄','獎金':'✧','儲蓄':'♡','其他':'♡'};
  visible.forEach(t=>{
    const row=document.createElement('div');row.className='record';
    const icon=document.createElement('div');icon.className='record-icon';icon.textContent=icons[t.category]||'♡';
    const info=document.createElement('div');const name=document.createElement('div');name.className='record-name';name.textContent=t.category+(t.note?` · ${t.note}`:'');
    const meta=document.createElement('div');meta.className='record-meta';meta.textContent=t.date+(t.allocation_bucket?` · ${t.allocation_bucket==='living'?'生活支出':'彈性預留'}`:'');info.append(name,meta);
    const amount=document.createElement('div');amount.className=`record-amount ${t.type}`;amount.textContent=t.type==='saving'?`存入 ${money(t.amount)}`:`${t.type==='income'?'+':'−'}${money(t.amount)}`;
    const actions=document.createElement('div');actions.className='record-actions';
    const edit=document.createElement('button');edit.className='edit-btn';edit.textContent='編輯';edit.addEventListener('click',()=>beginEdit(t));
    const del=document.createElement('button');del.className='delete-btn';del.textContent='刪除';del.setAttribute('aria-label','刪除這筆紀錄');
    del.addEventListener('click',async()=>{if(!confirm('確定刪除這筆紀錄嗎？'))return;try{await api(`/api/transactions/${t.id}`,{method:'DELETE'});await loadTransactions();}catch(e){alert(e.message);}});
    actions.append(edit,del);row.append(icon,info,amount,actions);list.append(row);
  });
}
function beginEdit(t){
  editingId=t.id;
  document.querySelector(`input[name="type"][value="${t.type}"]`).checked=true;
  $('entry-amount').value=t.amount; $('entry-category').value=t.category; $('entry-date').value=t.date; $('entry-note').value=t.note||''; if(t.allocation_bucket)$('allocation-bucket').value=t.allocation_bucket; updateAllocationField();
  $('entry-submit').textContent='儲存修改　♡'; $('entry-cancel').classList.remove('hidden'); $('entry-message').textContent='正在編輯這筆紀錄。';
  $('transaction-form').scrollIntoView({behavior:'smooth',block:'start'});
}
function resetEntryForm(){editingId=null;$('transaction-form').reset();$('entry-date').value=localDate(today);$('entry-submit').textContent='儲存這筆紀錄　♡';$('entry-cancel').classList.add('hidden');updateAllocationField();}
$('entry-cancel').addEventListener('click',()=>{resetEntryForm();$('entry-message').textContent='已取消編輯。';});
$('transaction-form').addEventListener('submit',async e=>{
  e.preventDefault();$('entry-message').textContent='儲存中…';
  const type= document.querySelector('input[name="type"]:checked').value;
  if(type==='saving')$('entry-category').value='儲蓄';
  const payload={type,amount:Number($('entry-amount').value),category:$('entry-category').value,date:$('entry-date').value,note:$('entry-note').value,allocationBucket:(activePlan&&activePlan.month===($('entry-date').value||'').slice(0,7)&&type==='expense')?$('allocation-bucket').value:null};
  try{
    const wasEditing=Boolean(editingId);
    if(wasEditing) await api(`/api/transactions/${editingId}`,{method:'PUT',body:JSON.stringify(payload)});
    else await api('/api/transactions',{method:'POST',body:JSON.stringify(payload)});
    const targetMonth=payload.date.slice(0,7); $('month-filter').value=targetMonth; resetEntryForm(); $('entry-message').textContent=wasEditing?'已成功更新 ♡':'已成功儲存 ♡';
    await loadTransactions();
  }catch(err){$('entry-message').textContent=err.message;}
});

$('analytics-month').addEventListener('change',loadAnalytics);
async function loadAnalytics(){
  if(!currentUser)return;
  const month=$('analytics-month').value||monthNow;
  try{
    const data=await api(`/api/transactions?month=${encodeURIComponent(month)}`);
    const rows=data.transactions;
    const income=rows.filter(t=>t.type==='income').reduce((s,t)=>s+Number(t.amount),0);
    const expenses=rows.filter(t=>t.type==='expense');
    const expense=expenses.reduce((s,t)=>s+Number(t.amount),0);
    $('chart-income').textContent=money(income);$('chart-expense').textContent=money(expense);$('chart-balance').textContent=money(income-expense);
    const totals={}; expenses.forEach(t=>totals[t.category]=(totals[t.category]||0)+Number(t.amount));
    const items=Object.entries(totals).sort((a,b)=>b[1]-a[1]);
    const total=items.reduce((s,x)=>s+x[1],0);
    const donut=$('category-donut'); const legend=$('category-legend'); legend.innerHTML='';
    if(!total){donut.style.background='conic-gradient(#f7e7ed 0 100%)';donut.innerHTML='<span>尚無支出</span>';}
    else{
      let angle=0;const stops=[];
      items.forEach(([name,value],i)=>{const end=angle+value/total*360;stops.push(`${chartColors[i%chartColors.length]} ${angle}deg ${end}deg`);angle=end;
        const line=document.createElement('div');line.className='legend-item';const dot=document.createElement('i');dot.style.background=chartColors[i%chartColors.length];const label=document.createElement('span');label.textContent=name;const val=document.createElement('strong');val.textContent=`${Math.round(value/total*100)}%`;line.append(dot,label,val);legend.append(line);});
      donut.style.background=`conic-gradient(${stops.join(',')})`;donut.innerHTML=`<span>${money(total)}<small>總支出</small></span>`;
    }
    const bars=$('category-bars');bars.innerHTML='';
    if(!items.length)bars.innerHTML='<p class="muted small">目前沒有支出資料。</p>';
    else items.forEach(([name,value],i)=>{const wrap=document.createElement('div');wrap.className='category-bar-row';const top=document.createElement('div');top.className='bar-label';const n=document.createElement('span');n.textContent=name;const v=document.createElement('strong');v.textContent=money(value);top.append(n,v);const track=document.createElement('div');track.className='bar-track';const fill=document.createElement('i');fill.style.width=`${Math.max(3,value/total*100)}%`;fill.style.background=chartColors[i%chartColors.length];track.append(fill);wrap.append(top,track);bars.append(wrap);});
    await renderTrend(month);
  }catch(e){$('category-bars').textContent=e.message;}
}
async function renderTrend(selectedMonth){
  const [year,mon]=selectedMonth.split('-').map(Number);const months=[];
  for(let offset=5;offset>=0;offset--){const d=new Date(year,mon-1-offset,1);months.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);}
  const datasets=await Promise.all(months.map(async m=>{const data=await api(`/api/transactions?month=${m}`);const rows=data.transactions;return {month:m.slice(5)+'月',income:rows.filter(t=>t.type==='income').reduce((s,t)=>s+Number(t.amount),0),expense:rows.filter(t=>t.type==='expense').reduce((s,t)=>s+Number(t.amount),0)};}));
  const max=Math.max(1,...datasets.flatMap(x=>[x.income,x.expense]));const root=$('trend-chart');root.innerHTML='';
  datasets.forEach(d=>{const col=document.createElement('div');col.className='trend-column';const pair=document.createElement('div');pair.className='trend-pair';[['income',d.income],['expense',d.expense]].forEach(([type,val])=>{const bar=document.createElement('i');bar.className=type;bar.style.height=`${Math.max(val?3:0,val/max*112)}px`;bar.title=`${type==='income'?'收入':'支出'} ${money(val)}`;pair.append(bar);});const label=document.createElement('span');label.textContent=d.month;col.append(pair,label);root.append(col);});
}

$('budget-month').addEventListener('change',loadBudgets);
async function loadBudgets(){
  if(!currentUser)return;
  const month=$('budget-month').value||monthNow;
  try{
    const [budgetData,txData]=await Promise.all([api(`/api/budgets?month=${month}`),api(`/api/transactions?month=${month}`)]);
    const spending={};txData.transactions.filter(t=>t.type==='expense').forEach(t=>spending[t.category]=(spending[t.category]||0)+Number(t.amount));
    const root=$('budget-list');root.innerHTML='';$('budget-count').textContent=`${budgetData.budgets.length} 項`;
    if(!budgetData.budgets.length){root.innerHTML='<div class="empty-state">還沒有設定預算。<span>♡</span></div>';return;}
    budgetData.budgets.forEach(b=>{
      const spent=spending[b.category]||0;const pct=spent/Number(b.amount)*100;const wrap=document.createElement('div');wrap.className='budget-item';
      const head=document.createElement('div');head.className='budget-item-head';const name=document.createElement('strong');name.textContent=b.category;const figures=document.createElement('span');figures.textContent=`${money(spent)} / ${money(b.amount)}`;head.append(name,figures);
      const track=document.createElement('div');track.className='budget-track';const fill=document.createElement('i');fill.style.width=`${Math.min(100,pct)}%`;if(pct>=100)fill.classList.add('over');else if(pct>=80)fill.classList.add('near');track.append(fill);
      const foot=document.createElement('div');foot.className='budget-item-foot';const status=document.createElement('span');status.textContent=pct>=100?`已超出 ${money(spent-Number(b.amount))}`:pct>=80?'已使用超過 80%':`尚可使用 ${money(Number(b.amount)-spent)}`;const del=document.createElement('button');del.className='delete-btn';del.textContent='移除';del.addEventListener('click',async()=>{if(!confirm(`確定移除 ${b.category} 的預算嗎？`))return;try{await api(`/api/budgets/${b.id}`,{method:'DELETE'});loadBudgets();}catch(e){alert(e.message);}});foot.append(status,del);wrap.append(head,track,foot);root.append(wrap);
    });
  }catch(e){$('budget-list').textContent=e.message;}
}
$('budget-form').addEventListener('submit',async e=>{
  e.preventDefault();$('budget-message').textContent='儲存中…';
  try{await api('/api/budgets',{method:'POST',body:JSON.stringify({month:$('budget-month').value||monthNow,category:$('budget-category').value,amount:Number($('budget-amount').value)})});$('budget-amount').value='';$('budget-message').textContent='預算已儲存 ♡';await loadBudgets();}
  catch(err){$('budget-message').textContent=err.message;}
});

$('assistant-submit').addEventListener('click',async()=>{
  $('assistant-submit').disabled=true;$('assistant-submit').textContent='分析中…';$('assistant-message').textContent='正在整理你的收支資料…';$('assistant-answer').textContent='請稍候，小幫手正在分析。';
  try{const data=await api('/api/assistant',{method:'POST',body:JSON.stringify({month:$('assistant-month').value||monthNow,question:$('assistant-question').value})});$('assistant-answer').textContent=data.answer;$('assistant-message').textContent='免費智慧分析完成 ♡';}
  catch(e){$('assistant-message').textContent=e.message;$('assistant-answer').textContent='目前無法完成分析，請稍後再試。';}
  finally{$('assistant-submit').disabled=false;$('assistant-submit').textContent='分析我的收支　✧';}
});

(async()=>{try{const data=await api('/api/me');if(data.user)showApp(data.user);else showAuth();}catch(e){showAuth();}})();
