// ================= Хранилище (IndexedDB) =================
const DB = (() => {
  let db;
  const open = () => db ? Promise.resolve(db) : new Promise((res, rej) => {
    const r = indexedDB.open('sortirovshik', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('people', { keyPath: 'id' });
      d.createObjectStore('docs', { keyPath: 'id' });
      d.createObjectStore('blobs');
    };
    r.onsuccess = () => res(db = r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async (store, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store);
      const q = fn(s);
      t.oncomplete = () => res(q && q.result);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    all: s => tx(s, 'readonly', st => st.getAll()),
    get: (s, k) => tx(s, 'readonly', st => st.get(k)),
    put: (s, v, k) => tx(s, 'readwrite', st => k === undefined ? st.put(v) : st.put(v, k)),
    del: (s, k) => tx(s, 'readwrite', st => st.delete(k)),
  };
})();

const $ = id => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(t, ms = 2600) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), ms); }

const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const Plug = n => window.Capacitor?.Plugins?.[n];
const S = JSON.parse(localStorage.getItem('settings') || '{}');
const saveS = () => localStorage.setItem('settings', JSON.stringify(S));

// ================= Навигация =================
const TITLES = { people: 'Люди', person: 'Человек', files: 'Файлы', agent: 'ИИ-агент', settings: 'Настройки', reg: 'Регистрация' };
function show(v) {
  document.querySelectorAll('main>section').forEach(s => s.classList.add('hidden'));
  $('v-' + v).classList.remove('hidden');
  $('title').textContent = TITLES[v];
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'people') renderPeople();
  if (v === 'files') fileTab(window._ftab || 'smgs');
  if (v === 'settings') loadSettings();
}

// ================= Регистрация =================
function register() {
  const e = $('reg-email').value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return toast('Введите корректный Gmail');
  S.email = e; S.userName = $('reg-name').value.trim(); saveS();
  $('nav-hide')?.remove(); document.querySelector('nav').classList.remove('hidden');
  show('settings'); toast('Теперь подключите Google и укажите ключ ИИ');
}

// ================= Поиск людей (нечёткий) =================
const LAT = { a:'а',b:'б',v:'в',g:'г',d:'д',e:'е',z:'з',i:'и',j:'й',k:'к',l:'л',m:'м',n:'н',o:'о',p:'п',r:'р',s:'с',t:'т',u:'у',f:'ф',h:'х',c:'к',y:'ы',x:'кс',w:'в',q:'к' };
function norm(s) {
  s = String(s || '').toLowerCase().replace(/ё/g, 'е');
  s = s.replace(/sh/g, 'ш').replace(/ch/g, 'ч').replace(/zh/g, 'ж').replace(/kh/g, 'х').replace(/ya/g, 'я').replace(/yu/g, 'ю').replace(/ts/g, 'ц');
  return s.replace(/[a-z]/g, c => LAT[c] || c);
}
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function score(p, q) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return 1;
  const nameW = norm(p.name).split(/\s+/);
  const hay = norm([p.name, p.phone, p.city, p.company, p.role, (p.tags || []).join(' '), p.notes].join(' '));
  const digits = String(p.phone || '').replace(/\D/g, '');
  let total = 0;
  for (const t of terms) {
    let s = 0;
    if (nameW.some(w => w === t)) s = 10;
    else if (nameW.some(w => w.startsWith(t))) s = 8;
    else if (t.length >= 4 && nameW.some(w => lev(w.slice(0, t.length + 1), t) <= 1 || lev(w, t) <= 2)) s = 5;
    else if (hay.includes(t)) s = 4;
    else if (/^\d{3,}$/.test(t) && digits.includes(t)) s = 7;
    if (!s) return 0;
    total += s;
  }
  return total;
}
function autoSummary(p) {
  const parts = [];
  if (p.role || p.company) parts.push([p.role, p.company && 'в ' + p.company].filter(Boolean).join(' '));
  if (p.city) parts.push('г. ' + p.city);
  if (p.notes) parts.push(p.notes.length > 160 ? p.notes.slice(0, 160) + '…' : p.notes);
  return parts.join(' · ') || 'Нет описания';
}
async function renderPeople() {
  const q = $('q').value;
  const list = (await DB.all('people')).map(p => [score(p, q), p]).filter(x => x[0] > 0)
    .sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).map(x => x[1]);
  $('people-list').innerHTML = list.length ? list.map(p => `
    <div class="card" onclick="editPerson('${p.id}')">
      <div class="name">${esc(p.name)}</div>
      <div class="mut">${esc([p.phone, p.company, p.city].filter(Boolean).join(' · '))}</div>
      ${(p.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}
      <div class="sum">${esc(p.summary || autoSummary(p))}</div>
    </div>`).join('') + (q ? `<p class="mut">Найдено: ${list.length}</p>` : '')
    : `<p class="mut">${q ? 'Никого не найдено' : 'Пока пусто — добавьте первого человека'}</p>`;
}
async function editPerson(id) {
  const p = id ? await DB.get('people', id) : {};
  $('p-id').value = p.id || '';
  for (const f of ['name', 'phone', 'city', 'company', 'role', 'notes']) $('p-' + f).value = p[f] || '';
  $('p-tags').value = (p.tags || []).join(', ');
  $('p-del').classList.toggle('hidden', !id);
  show('person');
}
async function savePerson() {
  const p = { id: $('p-id').value || uid() };
  for (const f of ['name', 'phone', 'city', 'company', 'role', 'notes']) p[f] = $('p-' + f).value.trim();
  if (!p.name) return toast('Введите имя');
  p.tags = $('p-tags').value.split(',').map(s => s.trim()).filter(Boolean);
  const old = await DB.get('people', p.id);
  p.created = old?.created || new Date().toISOString();
  p.summary = old?.summary || '';
  await DB.put('people', p);
  show('people');
  if (aiReady()) {
    try {
      p.summary = (await AI.text(`Составь краткое описание человека (1–2 предложения, по-русски, без воды), чтобы его можно было отличить от тёзок. Только факты из данных.\n${JSON.stringify(p)}`)).trim();
      await DB.put('people', p); renderPeople();
    } catch (e) { console.warn(e); }
  }
}
async function delPerson() {
  if (!confirm('Удалить человека?')) return;
  await DB.del('people', $('p-id').value); show('people');
}

const aiReady = () => (S.mode || 'bridge') === 'bridge' ? !!S.btoken : !!S.key;
// ================= ИИ: единый адаптер (Claude / GPT по API-ключу) =================
const AI = {
  async call(content, system, json) {
    if ((S.mode || 'bridge') === 'bridge') return this.bridge(content, system, json);
    if (!S.key) throw new Error('Не указан API-ключ ИИ (Настройки)');
    if (S.provider === 'openai') {
      const parts = content.map(c => c.type === 'text' ? { type: 'text', text: c.text }
        : c.mime === 'application/pdf' ? { type: 'file', file: { filename: c.name || 'doc.pdf', file_data: `data:${c.mime};base64,${c.b64}` } }
        : { type: 'image_url', image_url: { url: `data:${c.mime};base64,${c.b64}` } });
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.key },
        body: JSON.stringify({ model: S.model || 'gpt-4o', messages: [{ role: 'system', content: system || 'Ты помощник.' }, { role: 'user', content: parts }], ...(json ? { response_format: { type: 'json_object' } } : {}) })
      });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
      return j.choices[0].message.content;
    }
    const parts = content.map(c => c.type === 'text' ? { type: 'text', text: c.text }
      : { type: c.mime === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: c.mime, data: c.b64 } });
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': S.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: S.model || 'claude-sonnet-4-5', max_tokens: 2000, system: system || 'Ты помощник.', messages: [{ role: 'user', content: parts }] })
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
    return j.content.map(b => b.text || '').join('');
  },
  engines() {
    const on = ['claude', 'codex'].filter(e => S['eng_' + e] !== false);
    return S.first === 'codex' ? on.reverse() : on;
  },
  async bridge(content, system, json) {
    const engines = this.engines();
    if (!engines.length) throw new Error('Включите Claude и/или GPT в Настройках');
    const prompt = content.filter(c => c.type === 'text').map(c => c.text).join('\n') + (json ? '\nОтвет — только JSON, без пояснений и без ```.' : '');
    const files = content.filter(c => c.type !== 'text').map(c => ({ name: c.name, mime: c.mime, b64: c.b64 }));
    let r;
    try {
      r = await fetch((S.burl || 'http://127.0.0.1:8787') + '/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Token': S.btoken || '' },
        body: JSON.stringify({ engines, system, prompt, files })
      });
    } catch (e) { throw new Error('Мост не отвечает — запустите sortbridge в Termux'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Мост: ошибка ' + r.status);
    this.last = j.engine;
    return j.text;
  },
  text(prompt, system) { return this.call([{ type: 'text', text: prompt }], system); },
  async json(content, system) {
    const t = await this.call(content, system, true);
    const m = t.match(/\{[\s\S]*\}/); return JSON.parse(m ? m[0] : t);
  }
};

// ================= Файлы =================
const EXTRACT_PROMPT = `Ты разбираешь логистические документы. Определи тип документа и извлеки данные.
Верни СТРОГО JSON без пояснений:
{"doc_type":"СМГС|CMR|Инвойс|Договор|Коносамент|Акт|Паспорт/ID|Другое",
 "title":"краткое название документа",
 "summary":"1 предложение о документе",
 "smgs":{"number":"","date":"ГГГГ-ММ-ДД","from_station":"","from_country":"","to_station":"","to_country":"","weight_tons":0,"wagons":["номера вагонов"],"logistics_company":"перевозчик/экспедитор/оператор","shipper":"отправитель","consignee":"получатель","cargo":"наименование груза"},
 "people":[{"name":"","company":"","role":""}]}
Поле smgs заполняй только для накладных СМГС (иначе null). Вес переведи в тонны (кг/1000). Если поле не найдено — пустая строка.`;

const fileToB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });

async function uploadFiles() {
  const files = [...$('file').files];
  if (!files.length) return toast('Выберите файл');
  const log = m => $('upl-log').innerHTML += `<div>${esc(m)}</div>`;
  $('upl-log').innerHTML = '';
  for (const f of files) {
    log(`⏳ ${f.name}…`);
    const doc = { id: uid(), name: f.name, mime: f.type || 'application/octet-stream', size: f.size, added: new Date().toISOString(), doc_type: 'Другое' };
    try {
      await DB.put('blobs', f, doc.id);
      const b64 = await fileToB64(f);
      const r = await AI.json([{ type: 'file', mime: doc.mime, b64, name: f.name }, { type: 'text', text: 'Разбери этот документ.' }], EXTRACT_PROMPT);
      Object.assign(doc, { doc_type: r.doc_type || 'Другое', title: r.title, summary: r.summary, smgs: r.smgs || null, people: r.people || [] });
      log(`✅ ${f.name}${AI.last ? ' [' + (AI.last === 'claude' ? 'Claude' : 'GPT') + ']' : ''} → папка «${doc.doc_type}»${doc.smgs ? `, ${doc.smgs.from_station} → ${doc.smgs.to_station}, ${doc.smgs.weight_tons} т` : ''}`);
    } catch (e) { log(`⚠️ ИИ не разобрал ${f.name}: ${e.message}. Сохранён в «Другое».`); }
    await DB.put('docs', doc);
    try { if (G.token) { await G.saveDoc(doc, f); log(`☁️ ${f.name} сохранён на Google Диск`); } else log('☁️ Google не подключён — синхронизирую позже'); }
    catch (e) { log(`⚠️ Google Диск: ${e.message}`); }
  }
  $('file').value = '';
  fileTab(window._ftab || 'smgs');
}

async function fileTab(t) {
  window._ftab = t;
  const docs = (await DB.all('docs')).sort((a, b) => b.added.localeCompare(a.added));
  if (t === 'smgs') {
    const rows = docs.filter(d => d.smgs);
    $('files-body').innerHTML = `<div class="card scroll"><table><tr><th>Дата</th><th>Откуда</th><th>Куда</th><th>Тонн</th><th>Вагон</th><th>Логистика</th><th>Груз</th></tr>
      ${rows.map(d => { const s = d.smgs; return `<tr onclick="openDoc('${d.id}')"><td>${esc(s.date)}</td><td>${esc(s.from_station)}<div class="mut">${esc(s.from_country)}</div></td><td>${esc(s.to_station)}<div class="mut">${esc(s.to_country)}</div></td><td>${esc(s.weight_tons)}</td><td>${esc((s.wagons || []).join(', '))}</td><td>${esc(s.logistics_company)}</td><td>${esc(s.cargo)}</td></tr>`; }).join('')}
      </table>${rows.length ? `<p class="mut">Всего: ${rows.length} накл., ${rows.reduce((a, d) => a + (+d.smgs.weight_tons || 0), 0).toFixed(2)} т</p>` : '<p class="mut">Пока нет СМГС</p>'}
      <button class="btn sec" onclick="exportCSV()">Скачать CSV</button></div>`;
  } else {
    const groups = {};
    docs.forEach(d => (groups[d.doc_type] = groups[d.doc_type] || []).push(d));
    $('files-body').innerHTML = Object.keys(groups).length ? Object.entries(groups).map(([k, v]) => `
      <div class="card"><div class="folder"><span class="name">📁 ${esc(k)}</span><span class="mut">${v.length}</span></div>
      ${v.map(d => `<div style="padding:6px 0;border-top:1px solid var(--line)" onclick="openDoc('${d.id}')">📄 ${esc(d.title || d.name)} ${d.driveId ? '☁️' : ''}<div class="mut">${esc(d.summary || d.name)}</div></div>`).join('')}</div>`).join('')
      : '<p class="mut">Файлов пока нет</p>';
  }
}
async function openDoc(id) {
  const d = await DB.get('docs', id);
  if (d.driveLink) return window.open(d.driveLink, '_blank');
  const b = await DB.get('blobs', id); if (!b) return;
  if (NATIVE) return download(b, d.name);
  window.open(URL.createObjectURL(b), '_blank');
}
async function exportCSV() {
  const rows = (await DB.all('docs')).filter(d => d.smgs);
  const head = ['Дата', 'Номер СМГС', 'Станция отпр.', 'Страна отпр.', 'Станция назн.', 'Страна назн.', 'Вес, т', 'Вагоны', 'Логистическая компания', 'Отправитель', 'Получатель', 'Груз', 'Файл'];
  const csv = [head, ...rows.map(smgsRow)].map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
  download(new Blob(['\ufeff' + csv], { type: 'text/csv' }), 'smgs.csv');
}
const smgsRow = d => { const s = d.smgs; return [s.date, s.number, s.from_station, s.from_country, s.to_station, s.to_country, s.weight_tons, (s.wagons || []).join(', '), s.logistics_company, s.shipper, s.consignee, s.cargo, d.driveLink || d.name]; };
async function download(blob, name) {
  if (NATIVE) {
    try {
      const data = await fileToB64(blob);
      const w = await Plug('Filesystem').writeFile({ path: name, data, directory: 'CACHE' });
      await Plug('Share').share({ title: name, url: w.uri, dialogTitle: 'Сохранить / отправить' });
    } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Не удалось: ' + (e.message || e)); }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }

// ================= Google Диск + Таблицы =================
const G = {
  token: null,
  async req(url, opt = {}) {
    const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + this.token, ...(opt.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { this.token = null; setG(false); throw new Error('Сессия Google истекла — нажмите «Подключить Google»'); }
    if (!r.ok) throw new Error(j.error?.message || r.status); return j;
  },
  async folder(name, parent) {
    const key = 'gf:' + (parent || 'root') + ':' + name;
    if (S[key]) return S[key];
    const q = encodeURIComponent(`name='${name.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false` + (parent ? ` and '${parent}' in parents` : ''));
    const f = await this.req(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`);
    const id = f.files?.[0]?.id || (await this.req('https://www.googleapis.com/drive/v3/files', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) })
    })).id;
    S[key] = id; saveS(); return id;
  },
  async sheet() {
    if (S.sheetId) return S.sheetId;
    const root = await this.folder('Сортировщик');
    const s = await this.req('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ properties: { title: 'Сортировщик — СМГС' }, sheets: [{ properties: { title: 'СМГС' } }] })
    });
    await this.req(`https://www.googleapis.com/drive/v3/files/${s.spreadsheetId}?addParents=${root}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await this.append(s.spreadsheetId, [['Дата', 'Номер СМГС', 'Станция отпр.', 'Страна отпр.', 'Станция назн.', 'Страна назн.', 'Вес, т', 'Вагоны', 'Логистическая компания', 'Отправитель', 'Получатель', 'Груз', 'Ссылка на файл']]);
    S.sheetId = s.spreadsheetId; saveS(); return S.sheetId;
  },
  append(id, rows) {
    return this.req(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent('СМГС!A1')}:append?valueInputOption=USER_ENTERED`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: rows })
    });
  },
  async saveDoc(doc, blob) {
    const root = await this.folder('Сортировщик');
    const fid = await this.folder(doc.doc_type || 'Другое', root);
    const meta = { name: doc.name, parents: [fid], description: doc.summary || '' };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    form.append('file', blob);
    const f = await this.req('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', body: form });
    doc.driveId = f.id; doc.driveLink = f.webViewLink;
    if (doc.smgs && !doc.sheetRow) { await this.append(await this.sheet(), [smgsRow(doc)]); doc.sheetRow = true; }
    await DB.put('docs', doc);
  }
};
function loadGIS() {
  return window.google?.accounts ? Promise.resolve() : new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = () => rej(new Error('Нет интернета')); document.head.appendChild(s);
  });
}
const G_SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/spreadsheets'];
async function onGoogleToken(tok) {
  G.token = tok; S.googleOn = true; saveS(); setG(true);
  try { await G.folder('Сортировщик'); toast('Google Диск подключён'); syncAll(); } catch (e) { toast('Ошибка Диска: ' + e.message); }
}
async function googleConnect() {
  saveSettings(true);
  if (!S.cid) return toast('Укажите Google OAuth Client ID (Web)');
  if (NATIVE) {
    try {
      const SL = Plug('SocialLogin');
      await SL.initialize({ google: { webClientId: S.cid, mode: 'online' } });
      const r = await SL.login({ provider: 'google', options: { scopes: G_SCOPES, style: 'standard' } });
      const tok = r.result?.accessToken?.token;
      if (!tok) throw new Error('Google не выдал доступ к Диску');
      if (r.result?.profile?.email) { S.email = r.result.profile.email; saveS(); }
      return onGoogleToken(tok);
    } catch (e) { return toast('Google: ' + (e.message || e), 5000); }
  }
  await loadGIS();
  google.accounts.oauth2.initTokenClient({
    client_id: S.cid, login_hint: S.email,
    scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets',
    callback: t => t.error ? toast('Google: ' + t.error) : onGoogleToken(t.access_token)
  }).requestAccessToken();
}
function setG(on) { $('gdot').classList.toggle('on', on); $('s-gstatus') && ($('s-gstatus').textContent = on ? 'Подключено: ' + (S.email || '') : 'Не подключено'); }
async function syncAll() {
  if (!G.token) return toast('Сначала подключите Google');
  const docs = (await DB.all('docs')).filter(d => !d.driveId);
  for (const d of docs) { const b = await DB.get('blobs', d.id); if (b) await G.saveDoc(d, b).catch(e => console.warn(e)); }
  if (docs.length) toast(`Синхронизировано: ${docs.length}`);
}

// ================= ИИ-агент =================
const chat = [];
async function askAgent() {
  const q = $('ask').value.trim(); if (!q) return;
  $('ask').value = ''; chat.push(['u', q]); drawChat();
  const people = (await DB.all('people')).map(({ id, created, ...p }) => p);
  const docs = (await DB.all('docs')).map(d => ({ файл: d.name, тип: d.doc_type, описание: d.summary, дата_загрузки: d.added.slice(0, 10), смгс: d.smgs, люди: d.people }));
  const hist = chat.slice(-8).map(([r, t]) => (r === 'u' ? 'Пользователь: ' : 'Агент: ') + t).join('\n');
  chat.push(['a', '…']); drawChat();
  try {
    chat[chat.length - 1][1] = await AI.text(`БАЗА ЛЮДЕЙ:\n${JSON.stringify(people)}\n\nБАЗА ДОКУМЕНТОВ:\n${JSON.stringify(docs)}\n\nДИАЛОГ:\n${hist}`,
      'Ты ИИ-агент приложения «Сортировщик» (люди + логистические документы, накладные СМГС). Отвечай по-русски, кратко, только по данным базы. Считай суммы точно. Если человек с таким именем не один — перечисли всех с отличиями. Если данных нет — так и скажи.');
  } catch (e) { chat[chat.length - 1][1] = '⚠️ ' + e.message; }
  drawChat();
}
function drawChat() {
  $('chat').innerHTML = chat.length ? chat.map(([r, t]) => `<div class="msg ${r}">${esc(t)}</div>`).join('')
    : '<p class="mut">Спросите что угодно о людях и документах: «Кто такой Алексей из Ташкента?», «Сколько тонн ушло в Алматы в ноябре?», «Какие вагоны отправила компания X?»</p>';
  window.scrollTo(0, document.body.scrollHeight);
}

// ================= Настройки =================
const MODELS = { anthropic: 'claude-sonnet-4-5', openai: 'gpt-4o' };
function defModel() { $('s-model').value = MODELS[$('s-provider').value]; }
function modeUI() {
  const b = $('s-mode').value === 'bridge';
  $('m-bridge').classList.toggle('hidden', !b); $('m-api').classList.toggle('hidden', b);
}
async function checkBridge() {
  saveSettings(true);
  const st = $('s-bstatus'); st.textContent = 'Проверяю…';
  try {
    const r = await fetch((S.burl || 'http://127.0.0.1:8787') + '/health', { headers: { 'X-Token': S.btoken || '' } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    const e = j.engines;
    st.textContent = `✅ Мост работает. Claude: ${e.claude.installed ? 'есть' : 'нет'} · GPT (Codex): ${e.codex.installed ? 'есть' : 'нет'}`;
  } catch (e) { st.textContent = '❌ ' + (e.message === 'Failed to fetch' ? 'Мост не отвечает — запустите sortbridge' : e.message); }
}
function loadSettings() {
  $('s-mode').value = S.mode || 'bridge';
  $('s-eng-claude').checked = S.eng_claude !== false; $('s-eng-codex').checked = S.eng_codex !== false;
  $('s-first').value = S.first || 'claude';
  $('s-burl').value = S.burl || 'http://127.0.0.1:8787'; $('s-btoken').value = S.btoken || '';
  modeUI();
  $('s-provider').value = S.provider || 'anthropic'; $('s-key').value = S.key || '';
  $('s-model').value = S.model || MODELS[S.provider || 'anthropic'];
  $('s-email').value = S.email || ''; $('s-cid').value = S.cid || ''; setG(!!G.token);
}
function saveSettings(quiet) {
  S.mode = $('s-mode').value; S.eng_claude = $('s-eng-claude').checked; S.eng_codex = $('s-eng-codex').checked;
  S.first = $('s-first').value; S.burl = $('s-burl').value.trim().replace(/\/+$/, ''); S.btoken = $('s-btoken').value.trim();
  S.provider = $('s-provider').value; S.key = $('s-key').value.trim(); S.model = $('s-model').value.trim();
  S.email = $('s-email').value.trim(); S.cid = $('s-cid').value.trim(); saveS();
  if (!quiet) toast('Сохранено');
}
async function exportAll() {
  const data = { people: await DB.all('people'), docs: await DB.all('docs') };
  download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), 'sortirovshik-backup.json');
}

// ================= Старт =================
if (!NATIVE && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
drawChat();
if (!S.email) { show('reg'); document.querySelector('nav').classList.add('hidden'); } else show('people');
