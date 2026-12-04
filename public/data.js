// 與後端 API 溝通（帳號密碼登入，資料存在 Render 的 Postgres）
async function api(method, url, body) {
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await r.json(); } catch (e) {}
  if (!r.ok) { const err = new Error((data && data.error) || '請求失敗，請再試一次。'); err.status = r.status; throw err; }
  return data;
}
export const login = (username, password) => api('POST', '/api/login', { username, password });
export const signup = (username, password) => api('POST', '/api/signup', { username, password });
export const logout = async () => { try { await api('POST', '/api/logout'); } catch (e) {} location.replace('login.html'); };

export async function currentUser(redirectIfNone = true) {
  try { return (await api('GET', '/api/me')).user; }
  catch (e) {
    if (e.status !== 401) throw e;
    if (redirectIfNone) { location.replace('login.html'); return new Promise(() => {}); }
    return null;
  }
}
export const errText = e => e instanceof TypeError ? '網路連線失敗，請檢查網路。' : (e.message || '發生錯誤。');

export const getSettings = () => api('GET', '/api/settings');
export const saveSettings = s => api('PUT', '/api/settings', s);
export const getEntries = month => api('GET', '/api/entries?month=' + encodeURIComponent(month));
export const addEntry = async e => (await api('POST', '/api/entries', e)).id;
export const removeEntry = id => api('DELETE', '/api/entries/' + id);
