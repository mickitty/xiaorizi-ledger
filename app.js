'use strict';
/* 小日子記帳 — 手機 App。資料透過 Apps Script 存在 Google 試算表。 */

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n === null || n === undefined || isNaN(n)) ? '—' : Math.round(n).toLocaleString('zh-TW');
const pct = n => (n === null || n === undefined) ? '—' : (n * 100).toFixed(1) + '%';
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const ymLabel = ym => `${ym.slice(0, 4)} 年 ${Number(ym.slice(5, 7))} 月`;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));

// ---------- 設定與資料 ----------
const store = {
  get cfg() { return JSON.parse(localStorage.getItem('cfg') || '{}'); },
  set cfg(v) { localStorage.setItem('cfg', JSON.stringify(v)); },
  get queue() { return JSON.parse(localStorage.getItem('queue') || '[]'); },
  set queue(v) { localStorage.setItem('queue', JSON.stringify(v)); },
  get cache() { return JSON.parse(localStorage.getItem('cache') || '{}'); },
  set cache(v) { localStorage.setItem('cache', JSON.stringify(v)); },
};
const state = { type: '支出', category: '', media: false, fund: '', editing: null, monthYm: null, closeYm: null, expr: '' };

async function api(action, payload = {}) {
  const { url, token } = store.cfg;
  if (url === 'demo') return window.mockApi(action, payload);
  if (!url) throw new Error('尚未設定');
  const res = await fetch(url, { method: 'POST', body: JSON.stringify({ action, token, ...payload }) });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || '發生錯誤');
  return j.data;
}

function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

function setSync() {
  const n = store.queue.length, el = $('#sync');
  el.hidden = !n; el.textContent = `${n} 筆待上傳`;
}

async function flushQueue() {
  const q = store.queue;
  if (!q.length || !navigator.onLine) { setSync(); return; }
  try {
    await api('addMany', { entries: q });
    const sent = new Set(q.map(e => e.id));
    store.queue = store.queue.filter(e => !sent.has(e.id));
  } catch (e) { /* 保留在佇列，稍後再試 */ }
  setSync();
}

async function loadInit(force) {
  const c = store.cache;
  if (c.init && !force) return c.init;
  const data = await api('init');
  store.cache = { ...store.cache, init: data };
  return data;
}

// ---------- 路由 ----------
const VIEWS = { add: viewAdd, month: viewMonth, close: viewClose, funds: viewFunds, media: viewMedia, more: viewMore, setup: viewSetup };

function route() {
  let name = location.hash.slice(1) || 'add';
  if (!store.cfg.url && name !== 'setup') name = 'setup';
  if (!VIEWS[name]) name = 'add';
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === name));
  $('.tabs').style.display = name === 'setup' && !store.cfg.url ? 'none' : '';
  $('#view').innerHTML = '';
  VIEWS[name]($('#view')).catch(err => {
    $('#view').innerHTML = `<div class="card"><p>讀取失敗：${esc(err.message)}</p><button class="btn ghost" onclick="route()">重試</button></div>`;
  });
}
window.addEventListener('hashchange', route);
window.addEventListener('online', flushQueue);

// ---------- 記一筆 ----------
async function viewAdd(root) {
  const cached = store.cache.init;
  root.innerHTML = `
    <div class="card">
      <div class="seg" id="typeSeg"><button data-t="支出">支出</button><button data-t="收入">收入</button></div>
      <div id="cats"></div>
    </div>
    <div class="card">
      <div class="field"><label>項目</label><input id="note" placeholder="例：全聯、午餐" autocomplete="off"></div>
      <div class="field"><label>日期</label><input type="date" id="date"></div>
      <div class="field"><label>標記</label><div class="chips" id="flags"></div></div>
    </div>
    <div class="keypad" id="keypad">
      <div class="kp-disp"><span id="kpCat"></span><span id="kpAmt">0</span></div>
      <button data-k="7">7</button><button data-k="8">8</button><button data-k="9">9</button><button data-k="/" class="op">÷</button>
      <button data-k="4">4</button><button data-k="5">5</button><button data-k="6">6</button><button data-k="*" class="op">×</button>
      <button data-k="1">1</button><button data-k="2">2</button><button data-k="3">3</button><button data-k="-" class="op">−</button>
      <button data-k="0">0</button><button data-k=".">.</button><button data-k="back" class="op">⌫</button><button data-k="+" class="op">＋</button>
      <button data-k="C" class="op">C</button><button data-k="=" class="op">＝</button><button id="save" class="save">記一筆</button>
    </div>
    <button class="link" id="cancelEdit" hidden>取消修改</button>
    <div id="due"></div>
    <div class="card"><h2>最近紀錄</h2><div class="list" id="recent"><div class="empty">讀取中…</div></div></div>`;
  $('#date').value = todayStr();
  const draw = init => {
    drawType(); drawCats(init); drawFlags(init); drawRecent(init); drawDue(init);
  };
  if (cached) draw(cached);
  state.expr = state.expr || '';
  drawAmount();
  $('#keypad').onclick = e => { const k = e.target.dataset.k; if (k) pressKey(k); };
  $('#typeSeg').onclick = e => { const t = e.target.dataset.t; if (!t) return; state.type = t; state.category = ''; draw(store.cache.init || cached || { categories: [] }); };
  $('#save').onclick = saveEntry;
  $('#cancelEdit').onclick = () => { resetForm(); };
  try { const init = await loadInit(true); draw(init); } catch (e) { if (!cached) throw e; toast('離線中，顯示上次資料'); }
  flushQueue();
}

function drawType() {
  document.querySelectorAll('#typeSeg button').forEach(b => b.classList.toggle('on', b.dataset.t === state.type));
  $('#kpAmt').classList.toggle('in', state.type === '收入');
}

// ---------- 計算機 ----------
const OPS = '+-*/';
const SHOW = s => s.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/\+/g, '＋');

/** 計算 "120+85*2" 這類算式（先乘除後加減）。算不出來回傳 null。 */
function calc(s) {
  const t = s.match(/\d+\.?\d*|\.\d+|[-+*/]/g);
  if (!t || t.join('') !== s) return null;
  const nums = [], ops = [];
  let expectNum = true;
  for (const x of t) {
    if (expectNum) { if (OPS.includes(x)) return null; nums.push(parseFloat(x)); expectNum = false; }
    else { ops.push(x); expectNum = true; }
  }
  if (expectNum) ops.pop();
  // 先乘除
  const n2 = [nums[0]], o2 = [];
  ops.forEach((o, i) => {
    const v = nums[i + 1];
    if (v === undefined) return;
    if (o === '*') n2.push(n2.pop() * v);
    else if (o === '/') n2.push(v === 0 ? NaN : n2.pop() / v);
    else { o2.push(o); n2.push(v); }
  });
  let r = n2[0];
  o2.forEach((o, i) => { r = o === '+' ? r + n2[i + 1] : r - n2[i + 1]; });
  return isFinite(r) ? Math.round(r * 100) / 100 : null;
}

function drawAmount() {
  const e = state.expr || '';
  const hasOp = /[-+*/]/.test(e.slice(1));
  const v = calc(e.replace(/[-+*/]$/, ''));
  const fmt = v === null ? '—' : v.toLocaleString('zh-TW', { maximumFractionDigits: 2 }) + (!hasOp && e.endsWith('.') ? '.' : '');
  $('#kpAmt').textContent = (hasOp ? SHOW(e) + ' = ' : '') + (e ? fmt : '0');
  $('#kpCat').textContent = state.category ? state.category.split('-').pop() : '未選分類';
  $('#kpCat').classList.toggle('none', !state.category);
}

function pressKey(k) {
  let e = state.expr || '';
  const fresh = state.justEq; state.justEq = false;
  if (fresh && (k === '.' || /\d/.test(k))) e = '';
  if (k === 'C') e = '';
  else if (k === 'back') e = e.slice(0, -1);
  else if (k === '=') { const v = calc(e.replace(/[-+*/]$/, '')); e = v === null ? '' : String(v); state.justEq = true; }
  else if (OPS.includes(k)) {
    if (!e) return;
    e = OPS.includes(e.slice(-1)) ? e.slice(0, -1) + k : e + k;
  } else if (k === '.') {
    const last = e.split(/[-+*/]/).pop();
    if (last.includes('.')) return;
    e += last ? '.' : '0.';
  } else {
    if (e.length > 30) return;
    e += k;
  }
  state.expr = e;
  drawAmount();
}

function drawCats(init) {
  const cats = (init.categories || []).filter(c => c.type === state.type).sort((a, b) => a.order - b.order);
  const groups = {};
  cats.forEach(c => { const g = c.name.includes('-') ? c.name.split('-')[0] : (state.type === '收入' ? '收入' : '其他'); (groups[g] = groups[g] || []).push(c.name); });
  $('#cats').innerHTML = Object.keys(groups).map(g => `<div class="cat-row">
    <span class="group-label">${esc(g)}</span>
    <div class="chips">${groups[g].map(n => `<button class="chip ${n === state.category ? 'on' : ''}" data-c="${esc(n)}">${esc(n.includes('-') ? n.split('-').slice(1).join('-') : n)}</button>`).join('')}</div></div>`).join('');
  $('#cats').onclick = e => { const c = e.target.dataset.c; if (!c) return; state.category = c; drawCats(init); drawAmount(); };
}

function drawFlags(init) {
  const funds = init.funds || [];
  $('#flags').innerHTML = `<button class="chip soft ${state.media ? 'on' : ''}" data-f="media">自媒體</button>` +
    funds.map(f => `<button class="chip soft ${state.fund === f ? 'on' : ''}" data-fund="${esc(f)}">${esc(f)}</button>`).join('');
  $('#flags').onclick = e => {
    if (e.target.dataset.f === 'media') state.media = !state.media;
    else if (e.target.dataset.fund !== undefined) state.fund = state.fund === e.target.dataset.fund ? '' : e.target.dataset.fund;
    else return;
    drawFlags(init);
  };
}

function entryRow(e, pending) {
  const sign = e.type === '收入' ? '+' : '';
  const tags = [e.media ? '<span class="tag">自媒體</span>' : '', e.fund ? `<span class="tag">${esc(e.fund)}</span>` : '',
    pending ? '<span class="tag warn">待上傳</span>' : ''].join('');
  return `<div class="item ${pending ? 'pending' : ''}" data-id="${esc(e.id)}">
    <div class="main"><div class="t">${esc(e.note || e.category)}${tags}</div>
    <div class="s">${esc(e.date.slice(5))} · ${esc(e.category)}</div></div>
    <div class="amt ${e.type === '收入' ? 'in' : ''}">${sign}${money(e.amount)}</div></div>`;
}

function drawRecent(init) {
  const q = store.queue;
  const list = q.slice().reverse().map(e => entryRow(e, true)).concat((init.recent || []).filter(e => !q.find(x => x.id === e.id)).map(e => entryRow(e)));
  $('#recent').innerHTML = list.length ? list.join('') : '<div class="empty">還沒有紀錄</div>';
  $('#recent').onclick = e => {
    const it = e.target.closest('.item'); if (!it || it.classList.contains('pending')) return;
    const en = (store.cache.init.recent || []).find(x => x.id === it.dataset.id); if (en) openEntry(en);
  };
}

function drawDue(init) {
  const due = init.annualDue || [];
  $('#due').innerHTML = due.length ? `<div class="banner"><b>這個月的年度支出</b>
    <div class="muted small">預估金額可以改成實際金額；確認後從專款扣除。</div>
    <div class="list">${due.map(d => `<div class="item"><div class="main"><div class="t">${esc(d.name)}</div>
    <div class="s">${d.month} 月 · 預估 ${money(d.amount)}${d.fund ? ' · ' + esc(d.fund) : ''}</div></div>
    <button class="btn small" data-row="${d.row}">記錄</button></div>`).join('')}</div></div>` : '';
  $('#due').onclick = e => {
    const row = e.target.dataset.row; if (!row) return;
    const d = due.find(x => String(x.row) === row);
    modal(`<h3>${esc(d.name)}</h3><div class="card">
      <div class="field"><label>金額</label><input id="mAmt" inputmode="decimal" value="${d.amount}"></div>
      <div class="field"><label>日期</label><input type="date" id="mDate" value="${todayStr()}"></div></div>
      <button class="btn" id="mOk">確認記錄</button>`, async m => {
      $('#mOk', m).onclick = async () => {
        try { await api('annualConfirm', { row: d.row, amount: Number($('#mAmt', m).value), date: $('#mDate', m).value });
          closeModal(); toast('已記錄'); route(); } catch (err) { toast(err.message); }
      };
    });
  };
}

const COIN = `<svg viewBox="0 0 80 80" aria-hidden="true">
  <path d="M40 6 C60 5 75 20 74 41 C73 61 58 75 39 74 C19 73 6 59 6 40 C7 20 21 7 40 6 Z" fill="#F5DF8A" stroke="#4A4A4A" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M40 15 C55 15 65 26 64 41 C63 55 53 65 39 64" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/>
  <path d="M40 56 C30 49 23 43 24 35 C25 29 32 27 36 31 L40 35 L44 31 C48 27 55 29 56 35 C57 43 50 49 40 56 Z" fill="#EE7A68" stroke="#4A4A4A" stroke-width="2" stroke-linejoin="round"/>
</svg>`;

/** 記一筆之後跳出的小卡：錢錢愛你。 */
function loveNote(entry) {
  document.querySelectorAll('.love-back').forEach(x => x.remove());
  const el = document.createElement('div');
  el.className = 'love-back';
  const what = entry.category.includes('-') ? entry.category.split('-').pop() : entry.category;
  el.innerHTML = `<div class="love">${COIN}<p>錢錢愛你，<br>它正在<span class="hl">照顧你的生活</span></p>
    <small>${esc(entry.note || what)}　${entry.type === '收入' ? '+' : ''}${money(entry.amount)}</small></div>`;
  document.body.appendChild(el);
  const close = () => { if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => el.remove(), 350); };
  el.onclick = close;
  setTimeout(close, 2000);
}

function resetForm() {
  state.editing = null; state.category = ''; state.media = false; state.fund = ''; state.expr = '';
  route();
}

async function saveEntry() {
  const amount = calc((state.expr || '').replace(/[-+*/]$/, ''));
  if (!amount || amount < 0) return toast('請輸入金額');
  if (!state.category) return toast('請選分類');
  const entry = { id: state.editing || uuid(), date: $('#date').value || todayStr(), type: state.type, category: state.category,
    amount, note: $('#note').value.trim(), media: state.media, fund: state.fund };
  if (state.editing) {
    try { await api('update', { id: state.editing, entry }); toast('已修改'); resetForm(); }
    catch (e) { toast(e.message); }
    return;
  }
  store.queue = store.queue.concat([entry]);
  setSync();
  state.expr = ''; drawAmount(); $('#note').value = ''; state.media = false; state.fund = '';
  const init = store.cache.init || { categories: [], recent: [] };
  drawFlags(init); drawRecent(init);
  loveNote(entry);
  await flushQueue();
  try { const fresh = await loadInit(true); drawRecent(fresh); } catch (e) { /* 離線 */ }
}

function openEntry(en) {
  modal(`<h3>${esc(en.note || en.category)}</h3>
    <p class="muted">${esc(en.date)} · ${esc(en.category)} · ${money(en.amount)}${en.source && en.source !== '手動' ? '<br>來源：' + esc(en.source) : ''}</p>
    <button class="btn" id="mEdit">修改</button><button class="btn ghost" id="mDel">刪除</button>`, m => {
    $('#mEdit', m).onclick = () => {
      closeModal();
      state.editing = en.id; state.type = en.type; state.category = en.category; state.media = en.media; state.fund = en.fund;
      state.expr = String(en.amount); drawAmount(); $('#date').value = en.date; $('#note').value = en.note || '';
      const init = store.cache.init; drawType(); drawCats(init); drawFlags(init);
      $('#save').textContent = '儲存修改'; $('#cancelEdit').hidden = false; window.scrollTo(0, 0);
    };
    $('#mDel', m).onclick = async () => {
      if (!confirm('確定刪除這筆？')) return;
      try { await api('del', { id: en.id }); closeModal(); toast('已刪除'); route(); } catch (e) { toast(e.message); }
    };
  });
}

// ---------- 本月 ----------
async function viewMonth(root) {
  const ym = state.monthYm || todayStr().slice(0, 7);
  root.innerHTML = `${monthBar(ym, 'monthYm')}<div id="mBody"><div class="empty">計算中…</div></div>`;
  bindMonthBar(root, 'monthYm');
  const [cur, prev] = await Promise.all([api('month', { ym }), api('month', { ym: addMonths(ym, -1) })]);
  const max = Math.max(1, ...cur.categories.map(c => c.amount));
  const diff = cur.spend - prev.spend;
  $('#mBody').innerHTML = `
    <div class="card">
      <div class="muted">真實花費（含共同帳我的份額）</div>
      <div class="big out">${money(cur.spend)}</div>
      <div class="muted small">比上月 ${diff >= 0 ? '多' : '少'} ${money(Math.abs(diff))}・個人 ${money(cur.personal)}・共同帳 ${money(cur.shared)}</div>
    </div>
    <div class="grid2">
      <div class="card stat"><div class="k">收入</div><div class="v in">${money(cur.income)}</div></div>
      <div class="card stat"><div class="k">儲蓄率</div><div class="v">${pct(cur.savingRate)}</div>
        ${cur.temporary ? `<div class="muted small">不含暫時支出 ${pct(cur.savingRateExTemp)}</div>` : ''}</div>
    </div>
    ${cur.housingPrincipal || cur.bPrincipal ? `<div class="card muted small">房貸本金不算花費：A 房 ${money(cur.housingPrincipal)}、B 房 ${money(cur.bPrincipal)} 算作儲蓄。${cur.mortgageKnown ? '' : '（A 房剩餘本金尚未設定，利息為估算）'}</div>` : ''}
    <div class="card"><h2>分類</h2>
      ${cur.categories.length ? cur.categories.map(c => `<div style="margin:8px 0">
        <div class="row between"><span>${esc(c.category)}</span><span class="amt">${money(c.amount)}</span></div>
        <div class="bar ${c.category.startsWith('共同帳') ? 'shared' : ''}"><i style="width:${(c.amount / max * 100).toFixed(1)}%"></i></div></div>`).join('') : '<div class="empty">這個月還沒有支出</div>'}
    </div>`;
}

function monthBar(ym, key) {
  return `<div class="monthbar"><button data-d="-1" data-k="${key}">‹</button><b>${ymLabel(ym)}</b><button data-d="1" data-k="${key}">›</button></div>`;
}
function bindMonthBar(root, key) {
  root.querySelectorAll('.monthbar button').forEach(b => b.onclick = () => {
    const base = state[key] || (key === 'closeYm' ? addMonths(todayStr().slice(0, 7), -1) : todayStr().slice(0, 7));
    state[key] = addMonths(base, Number(b.dataset.d)); route();
  });
}

// ---------- 月初結算 ----------
async function viewClose(root) {
  const ym = state.closeYm || addMonths(todayStr().slice(0, 7), -1);
  root.innerHTML = `${monthBar(ym, 'closeYm')}<p class="muted small" style="text-align:center;margin:0">填 ${ymLabel(ym)}底（下個月初）的帳戶餘額</p><div id="cBody"><div class="empty">讀取中…</div></div>`;
  bindMonthBar(root, 'closeYm');
  const d = await api('closeGet', { ym });
  drawClose(d);
}

const signed = n => n === null || n === undefined ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + money(Math.abs(n));

function closeSummaryHtml(d) {
  const s = d.summary, nw = d.netWorth;
  if (!s || !nw) return '';
  const st = (k, v, cls = '') => `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${v}</div></div>`;
  const tone = n => n > 0 ? 'in' : n < 0 ? 'out' : '';
  return `<div class="card"><h2>${Number(d.ym.slice(5, 7))} 月結算結果</h2>
    <div class="muted">金融資產</div><div class="big">${money(nw.financial)}</div>
    <div class="muted small">比上個月 ${signed(s.financialChange)}・含房產淨資產 ${nw.total === null ? '（需先設定 A 房剩餘本金）' : money(nw.total)}</div>
    <div class="sumgrid">
      ${st('現金變化', signed(s.cashChange), tone(s.cashChange))}
      ${st('投資損益（扣掉轉入）', signed(s.investGain), tone(s.investGain))}
      ${st('當月真實花費', money(s.spend))}
      ${st('儲蓄率', pct(s.savingRate))}
    </div></div>`;
}

/** 資產走勢：一條線（金融資產），點一下或滑過看數字。 */
function trendHtml(hist, curYm) {
  if (!hist || hist.length < 2) return '';
  const mIdx = ym => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
  const W = 340, H = 168, L = 40, R = 14, T = 26, B = 24;
  const x0 = mIdx(hist[0].ym), x1 = mIdx(hist[hist.length - 1].ym);
  const vals = hist.map(h => h.financial);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const step = [10000, 50000, 100000, 200000, 500000, 1000000, 2000000].find(st => (hi - lo) / st <= 4) || 5000000;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step; if (hi === lo) hi = lo + step;
  const X = ym => L + (W - L - R) * (x1 === x0 ? .5 : (mIdx(ym) - x0) / (x1 - x0));
  const Y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const wan = v => (v / 10000).toLocaleString('zh-TW', { maximumFractionDigits: 0 }) + '萬';
  let grid = '';
  for (let v = lo; v <= hi + 1; v += step)
    grid += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#ECE6DC" stroke-width="1" stroke-dasharray="3 4"/>
      <text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="10" fill="#8A8580">${wan(v)}</text>`;
  const every = hist.length > 12 ? 3 : hist.length > 7 ? 2 : 1;
  const xl = hist.map((h, i) => (i % every && i !== hist.length - 1) ? '' :
    `<text x="${X(h.ym)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="#8A8580">${Number(h.ym.slice(5, 7)) === 1 || i === 0 ? h.ym.slice(2, 4) + '/' : ''}${Number(h.ym.slice(5, 7))}月</text>`).join('');
  const pts = hist.map(h => [X(h.ym), Y(h.financial)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${H - B} L${pts[0][0].toFixed(1)} ${H - B} Z`;
  const last = hist[hist.length - 1];
  const dots = hist.map((h, i) => `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="${h.ym === curYm ? 5 : 4}" fill="${h.ym === curYm ? '#F5DF8A' : '#5E9BC8'}" stroke="${h.ym === curYm ? '#4A4A4A' : '#fff'}" stroke-width="${h.ym === curYm ? 1.5 : 2}"/>`).join('');
  return `<div class="card"><h2>資產走勢</h2><div class="muted small">金融資產（各帳戶加總），單位：萬</div>
    <div class="trend" id="trend" data-pts='${JSON.stringify(hist.map((h, i) => [pts[i][0], pts[i][1], h.ym, h.financial]))}'>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="金融資產走勢，最新 ${money(last.financial)}">
        ${grid}${xl}
        <path d="${area}" fill="#EEF6FA"/>
        <path d="${line}" fill="none" stroke="#5E9BC8" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
        <line id="tLine" y1="${T - 4}" y2="${H - B}" stroke="#4A4A4A" stroke-width="1" stroke-dasharray="2 3" visibility="hidden"/>
        ${dots}
        <text x="${pts[pts.length - 1][0]}" y="${pts[pts.length - 1][1] - 10}" text-anchor="end" font-size="11" fill="#4A4A4A">${wan(last.financial)}</text>
      </svg><div class="tip" id="tTip" hidden></div></div>
    <table class="mini" style="margin-top:8px"><tr><th>月份</th><th>金融資產</th><th>變化</th></tr>
      ${hist.slice().reverse().slice(0, 6).map((h, i, a) => `<tr><td>${h.ym.replace('-', '/')}</td><td>${money(h.financial)}</td><td>${a[i + 1] ? signed(h.financial - a[i + 1].financial) : ''}</td></tr>`).join('')}
    </table></div>`;
}

function bindTrend() {
  const box = $('#trend'); if (!box) return;
  const pts = JSON.parse(box.dataset.pts), svg = box.querySelector('svg'), tip = $('#tTip'), ln = $('#tLine');
  const show = ev => {
    const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) * 340 / r.width;
    const p = pts.reduce((a, b) => Math.abs(b[0] - sx) < Math.abs(a[0] - sx) ? b : a);
    ln.setAttribute('x1', p[0]); ln.setAttribute('x2', p[0]); ln.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.textContent = `${p[2].replace('-', '/')}　${money(p[3])}`;
    const px = p[0] * r.width / 340;
    tip.style.left = Math.min(Math.max(px, 60), r.width - 60) + 'px';
  };
  svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; ln.setAttribute('visibility', 'hidden'); });
}

function drawClose(d) {
  const groups = {};
  d.accounts.forEach(a => (groups[a.group] = groups[a.group] || []).push(a));
  const nw = d.saved ? null : d.netWorth;
  $('#cBody').innerHTML = `
    ${closeSummaryHtml(d)}
    ${trendHtml(d.history, d.ym)}
    ${nw ? `<div class="card"><div class="muted">金融資產</div><div class="big">${money(nw.financial)}</div>
      <div class="muted small">含房產淨資產 ${nw.total === null ? '（需先設定 A 房剩餘本金）' : money(nw.total)}・B 房出資 ${money(nw.bAsset)}</div></div>` : ''}
    ${Object.keys(groups).map(g => `<div class="card"><h2>${esc(g)}</h2>${groups[g].map(a => `
      <div class="acct"><div class="n">${esc(a.name)}<span class="p">上次 ${a.prev === null ? '—' : money(a.prev)}</span></div>
      <input inputmode="decimal" data-a="${esc(a.name)}" value="${a.value !== null ? a.value : (a.prev !== null ? a.prev : '')}"></div>`).join('')}</div>`).join('')}
    <div class="card"><div class="acct"><div class="n">本月轉入股票<span class="p">每月 10 號，預設 25,000</span></div>
      <input inputmode="decimal" id="cTransfer" value="${d.transfer}"></div></div>
    <button class="btn" id="cSave">${d.saved ? '更新' : '儲存'}結算</button>
    <p class="muted small">欄位預先帶入上次的數字，只改有變動的就好。</p>`;
  bindTrend();
  $('#cBody').querySelectorAll('input[data-a]').forEach(i => i.addEventListener('focus', () => i.select()));
  $('#cSave').onclick = async () => {
    const values = {};
    $('#cBody').querySelectorAll('input[data-a]').forEach(i => { if (i.value !== '') values[i.dataset.a] = Number(i.value.replace(/,/g, '')); });
    $('#cSave').disabled = true;
    try { const r = await api('closeSave', { ym: d.ym, values, transfer: Number($('#cTransfer').value || 0) }); toast('已儲存'); drawClose(r); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e) { toast(e.message); $('#cSave').disabled = false; }
  };
}

// ---------- 專款 ----------
async function viewFunds(root) {
  root.innerHTML = '<div class="empty">讀取中…</div>';
  const list = await api('funds', { ym: todayStr().slice(0, 7) });
  root.innerHTML = list.map(f => `<div class="card">
    <div class="row between"><b>${esc(f.name)}</b><span class="muted small">每月撥入 ${money(f.monthly)}</span></div>
    <div class="big ${f.balance < 0 ? 'out' : ''}">${money(f.balance)}</div>
    <div class="muted small">本月撥入 ${money(f.allocThis)}・本月動用 ${money(f.spentThis)}</div></div>`).join('') +
    `<p class="muted small">專款是帳面上的分配，錢還在原本的銀行帳戶。記帳時點選專款標記，就會從這裡扣除；每月撥入金額可在試算表「專款」分頁調整。</p>`;
}

// ---------- 自媒體 ----------
async function viewMedia(root) {
  const year = String(new Date().getFullYear());
  root.innerHTML = '<div class="empty">讀取中…</div>';
  const m = await api('media', { year });
  root.innerHTML = `
    <div class="card"><div class="muted">${year} 年自媒體利潤</div><div class="big ${m.profit < 0 ? 'out' : 'in'}">${money(m.profit)}</div>
      <div class="muted small">收入 ${money(m.income)}・支出 ${money(m.expense)}・扣捐款後 ${money(m.profitAfterDonation)}</div></div>
    <div class="grid2">
      <div class="card stat"><div class="k">建議捐款（${Math.round(m.suggested / (m.income || 1) * 100) || 10}%）</div><div class="v">${money(m.suggested)}</div></div>
      <div class="card stat"><div class="k">已捐</div><div class="v">${money(m.donated)}</div>
        <div class="muted small">${m.gap > 0 ? '還可捐 ' + money(m.gap) : '已超過建議 ' + money(-m.gap)}</div></div>
    </div>
    <div class="card"><h2>每月</h2>${m.months.length ? `<table class="mini"><tr><th>月份</th><th>收入</th><th>支出</th><th>捐款</th></tr>
      ${m.months.map(x => `<tr><td>${Number(x.ym.slice(5))} 月</td><td>${money(x.income)}</td><td>${money(x.expense)}</td><td>${money(x.donated)}</td></tr>`).join('')}</table>` : '<div class="empty">今年還沒有自媒體紀錄</div>'}</div>
    <p class="muted small">記帳時點「自媒體」標記，收入、支出、捐款都會彙整到這裡。</p>`;
}

// ---------- 更多 ----------
async function viewMore(root) {
  root.innerHTML = `
    <div class="card"><h2>旅行結算匯入</h2>
      <p class="muted small">旅行結束後貼上該趟旅行表的連結，會讀取我的總消費，並扣掉共同帳已標「旅行預付」的部分。</p>
      <div class="field"><label>連結</label><input id="tripUrl" placeholder="https://docs.google.com/spreadsheets/d/…"></div>
      <button class="btn ghost" id="tripGo">讀取</button><div id="tripOut"></div></div>
    <div class="card"><h2>固定支出</h2><div class="list" id="fixed"><div class="empty">讀取中…</div></div>
      <button class="btn ghost" id="fixedAdd">新增固定支出</button></div>
    <div class="card"><h2>連線</h2><p class="muted small">${store.cfg.url === 'demo' ? '目前是示範模式' : '已連到你的試算表'}</p>
      <button class="btn ghost" id="toSetup">修改連線設定</button>
      <button class="btn ghost" id="refresh">重新整理 App</button></div>`;
  $('#toSetup').onclick = () => { location.hash = 'setup'; };
  $('#refresh').onclick = async () => { const regs = await navigator.serviceWorker?.getRegistrations?.() || []; await Promise.all(regs.map(r => r.update())); location.reload(); };
  $('#tripGo').onclick = async () => {
    const url = $('#tripUrl').value.trim(); if (!url) return toast('請貼上連結');
    $('#tripOut').innerHTML = '<div class="empty">讀取中…</div>';
    try {
      const t = await api('tripPreview', { url });
      $('#tripOut').innerHTML = `<div class="card" style="background:#faf7f2">
        <b>${esc(t.name)}</b>
        <div class="field"><label>總消費</label><input id="tTotal" inputmode="decimal" value="${t.total}"></div>
        <div class="field"><label>已預付</label><input id="tPre" inputmode="decimal" value="${t.prepaid}"></div>
        <div class="field"><label>入帳月</label><input id="tYm" value="${t.ym}"></div>
        <button class="btn" id="tSave">記入（從旅遊專款扣）</button></div>`;
      $('#tSave').onclick = async () => {
        try {
          const r = await api('tripSave', { trip: { ...t, total: Number($('#tTotal').value), prepaid: Number($('#tPre').value), ym: $('#tYm').value } });
          toast('已記入 ' + money(r.amount)); $('#tripOut').innerHTML = '';
        } catch (e) { toast(e.message); }
      };
    } catch (e) { $('#tripOut').innerHTML = `<p class="out small">${esc(e.message)}</p>`; }
  };
  const fixed = await api('fixedList');
  const init = store.cache.init || await loadInit();
  $('#fixed').innerHTML = fixed.map(f => `<div class="item" data-row="${f.row}" style="${f.enabled ? '' : 'opacity:.45'}">
    <div class="main"><div class="t">${esc(f.name)}${f.temporary ? '<span class="tag warn">暫時</span>' : ''}</div>
    <div class="s">${f.cycle === '每年' ? (f.month ? f.month + ' 月' : '月份未定') : '每月 ' + f.day + ' 號'}${f.end ? ' · 到 ' + esc(f.end) : ''}${f.fund ? ' · ' + esc(f.fund) : ''}</div></div>
    <div class="amt">${money(f.amount)}</div></div>`).join('');
  $('#fixed').onclick = e => { const it = e.target.closest('.item'); if (it) editFixed(fixed.find(f => String(f.row) === it.dataset.row), init); };
  $('#fixedAdd').onclick = () => editFixed({ cycle: '每月', type: '支出', enabled: true, day: 1, start: todayStr() }, init);
}

function editFixed(f, init) {
  const cats = (init.categories || []).filter(c => c.type === (f.type || '支出')).map(c => c.name);
  modal(`<h3>${f.row ? '修改' : '新增'}固定支出</h3><div class="card">
    <div class="field"><label>項目</label><input id="fName" value="${esc(f.name || '')}"></div>
    <div class="field"><label>金額</label><input id="fAmt" inputmode="decimal" value="${f.amount || ''}"></div>
    <div class="field"><label>分類</label><select id="fCat">${cats.map(c => `<option ${c === f.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div class="field"><label>週期</label><select id="fCycle"><option ${f.cycle === '每月' ? 'selected' : ''}>每月</option><option ${f.cycle === '每年' ? 'selected' : ''}>每年</option></select></div>
    <div class="field"><label>每月</label><input id="fDay" inputmode="numeric" value="${f.day || ''}" placeholder="幾號（每月項目）"></div>
    <div class="field"><label>每年</label><input id="fMonth" inputmode="numeric" value="${f.month || ''}" placeholder="幾月（每年項目，可空白）"></div>
    <div class="field"><label>開始</label><input type="date" id="fStart" value="${esc(f.start || '')}"></div>
    <div class="field"><label>結束</label><input type="date" id="fEnd" value="${esc(f.end || '')}"></div>
    <div class="field"><label>專款</label><select id="fFund"><option value="">無</option>${(init.funds || []).map(x => `<option ${x === f.fund ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
    <div class="field"><label>啟用</label><input type="checkbox" id="fOn" ${f.enabled !== false ? 'checked' : ''} style="flex:none"></div>
    </div><button class="btn" id="fSave">儲存</button>
    <p class="muted small">每月項目會在扣款日自動記帳；每年項目在該月份提醒你確認實際金額。</p>`, m => {
    $('#fSave', m).onclick = async () => {
      const item = { ...f, name: $('#fName', m).value.trim(), amount: Number($('#fAmt', m).value), category: $('#fCat', m).value,
        cycle: $('#fCycle', m).value, day: $('#fDay', m).value, month: $('#fMonth', m).value, start: $('#fStart', m).value,
        end: $('#fEnd', m).value, fund: $('#fFund', m).value, enabled: $('#fOn', m).checked };
      if (!item.name || !item.amount) return toast('請填項目和金額');
      try { await api('fixedSave', { item }); closeModal(); toast('已儲存'); route(); } catch (e) { toast(e.message); }
    };
  });
}

// ---------- 連線設定 ----------
async function viewSetup(root) {
  const c = store.cfg;
  root.innerHTML = `<div class="card">
    <p>第一次使用：貼上 Apps Script 網址與密鑰（都在設定說明裡）。</p>
    <div class="field"><label>網址</label><input id="sUrl" value="${esc(c.url && c.url !== 'demo' ? c.url : '')}" placeholder="https://script.google.com/macros/s/…/exec"></div>
    <div class="field"><label>密鑰</label><input id="sTok" value="${esc(c.token || '')}" autocomplete="off"></div>
    </div>
    <button class="btn" id="sSave">連線</button>
    <button class="btn ghost" id="sDemo">先用示範資料看看</button>`;
  $('#sSave').onclick = async () => {
    const url = $('#sUrl').value.trim(), token = $('#sTok').value.trim();
    if (!url || !token) return toast('請填網址和密鑰');
    store.cfg = { url, token };
    try { store.cache = {}; await loadInit(true); toast('連線成功'); location.hash = 'add'; route(); }
    catch (e) { store.cfg = c; toast('連線失敗：' + e.message, 4000); }
  };
  $('#sDemo').onclick = () => { store.cfg = { url: 'demo', token: 'demo' }; store.cache = {}; location.hash = 'add'; route(); };
}

// ---------- modal ----------
function modal(html, bind) {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modal-back'; back.id = 'modal';
  back.innerHTML = `<div class="modal">${html}<button class="link" id="mClose" style="display:block;margin:8px auto 0">關閉</button></div>`;
  back.onclick = e => { if (e.target === back) closeModal(); };
  document.body.appendChild(back);
  $('#mClose', back).onclick = closeModal;
  bind && bind(back);
}
function closeModal() { const m = $('#modal'); if (m) m.remove(); }

// ---------- 啟動 ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
setSync();
route();
