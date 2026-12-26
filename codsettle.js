/* ---------- PENDING COD: when TikTok should settle, and who should receive their parcel ---------- */
// Own window (Live Dashboard → Pending COD). Reads the daily tabs of the last 45 days, keeps the checked-out COD
// orders that are not in the uploaded TikTok income reports yet (same rule as the dashboard's COD PENDING box:
// codSettleState(r) === 'pending'), and gives each one an expected settlement date:
//   live day + the usual days from order to settlement, learned from the uploaded reports
//   (orders with ₱100+ items, created → settled; default 9 days, up to 13 when there is too little data).
// Status of each order:
//   NOT YET  : the expected day has not come.
//   EXTRACT  : the expected day has passed but the newest uploaded report is older than it → export a new report.
//   LATE     : the reports already cover the latest expected day and it is still not settled → check if RTS.
// Nothing is written to the sheet.
var CODSET = { rows: [], loading: false, error: '', at: 0, turn: 0 };

const codsDay = 86400000;
const codsYmd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const codsLabel = (d) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const codsPeso = (n) => (typeof pesoX === 'function' ? pesoX(n) : `₱${Math.round(Number(n) || 0).toLocaleString()}`);
const codsPlural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const codsMid = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function codsToday() { return codsMid(new Date()); }
function codsEl(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...kids.filter((k) => k !== '' && k != null));
  return node;
}

/** "1412" → Dec 14 of the right year (a December tab read in January is last year's). */
function codsTabDate(tab) {
  const m = String(tab || '').match(/^(\d{2})(\d{2})$/);
  if (!m) return null;
  const today = codsToday();
  let y = today.getFullYear();
  if (Number(m[2]) - 1 > today.getMonth() + 1) y -= 1;
  return new Date(y, Number(m[2]) - 1, Number(m[1]));
}

/** Days from order to settlement in the uploaded reports: typical (median), early (25%) and late (90%). */
function codsGap() {
  const out = { mid: 9, early: 8, late: 13, n: 0, newest: null, learned: false };
  if (typeof incomeData !== 'function') return out;
  const data = incomeData();
  const P = (s) => { const m = String(s || '').match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; };
  const gaps = [];
  let newest = null;
  for (const o of Object.values(data.orders || {})) {
    const s = P(o.settled);
    if (s && (!newest || s > newest)) newest = s;
    if (o.type && !/^order$/i.test(o.type)) continue;
    if (typeof incomeKind === 'function' && incomeKind(o) !== 'order' && incomeKind(o) !== 'ship') continue;
    const c = P(o.created);
    if (!c || !s || (Number(o.sales) || 0) < 100) continue; // ₱100+ items: real item checkouts, like COD
    const g = Math.round((s - c) / codsDay);
    if (g >= 0 && g <= 60) gaps.push(g);
  }
  out.newest = newest;
  out.n = gaps.length;
  if (gaps.length >= 20) {
    gaps.sort((a, b) => a - b);
    const at = (p) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * p))];
    Object.assign(out, { early: at(0.25), mid: at(0.5), late: at(0.9), learned: true });
  }
  return out;
}

/** The sheet of a month: the month's own link in the main app, else the sheet in Settings. */
function codsSheetFor(key) {
  const link = typeof monthSheetLink === 'function' ? monthSheetLink(key) : '';
  const id = link ? link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] : '';
  if (id && !/^mymp-sales-history/.test(id)) return id;
  return typeof sheetId === 'function' ? sheetId() : '';
}

async function loadCodSettle() {
  const turn = ++CODSET.turn;
  Object.assign(CODSET, { loading: true, error: '' });
  renderCodSettle();
  try {
    const today = codsToday();
    const byMonth = new Map();
    for (let i = 0; i < 45; i++) {
      const d = new Date(today.getTime() - i * codsDay);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const tab = `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key).push(tab);
    }
    const rows = [], failed = [];
    for (const [key, wanted] of byMonth) {
      const id = codsSheetFor(key);
      if (!id) continue;
      let tabs = wanted;
      try {
        const names = ((await (await fetch(`/api/sheet/tabs?id=${encodeURIComponent(id)}`)).json()).tabs || []).map((t) => String(t.name || t).trim());
        if (names.length) tabs = wanted.filter((t) => names.includes(t));
      } catch { /* list unreadable: try every day */ }
      if (!tabs.length) continue;
      try {
        const res = await fetch(`/api/sheet/month?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(tabs.join(','))}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not read the sheet.');
        for (const r of data.found ? data.rows : []) if (r.tab && wanted.includes(r.tab)) rows.push(r);
        if (data.failed?.length) failed.push(...data.failed);
      } catch (err) { failed.push(`${key} (${err.message})`); }
    }
    if (turn !== CODSET.turn) return;
    const pending = rows.filter((r) => typeof codSettleState === 'function' && codSettleState(r) === 'pending');
    // Settled COD orders of the same days: only those really found in an uploaded income report.
    const inc = typeof incomeData === 'function' ? incomeData().orders || {} : {};
    const settled = rows.filter((r) => typeof codSettleState === 'function' && codSettleState(r) === 'settled' && inc[String(r.order || '').replace(/\s/g, '')]);
    Object.assign(CODSET, { rows: pending, settledRows: settled, loading: false, at: Date.now(), failed,
      error: typeof codSettleState !== 'function' ? 'This app has no COD settlement check yet.' : '' });
  } catch (err) {
    if (turn !== CODSET.turn) return;
    Object.assign(CODSET, { loading: false, error: err.message || String(err) });
  }
  renderCodSettle();
}


/* ---------- Delivery: TikTok Orders export (address, shipped and delivered time), kept on this laptop only ---------- */
// Seller Center → Orders → Manage orders → All → Export (pick the last 60 days). Also reads the Finance → Income
// → "On hold" (unsettled) export for the delivery date. Saved in this browser (localStorage), never in the Google Sheet.
const SHIP_KEY = 'mymp_tiktok_ship';
var CODSHIP = null;
function shipData() {
  if (!CODSHIP) { try { CODSHIP = JSON.parse(localStorage.getItem(SHIP_KEY) || 'null'); } catch { CODSHIP = null; } }
  if (!CODSHIP || typeof CODSHIP !== 'object') CODSHIP = { orders: {}, uploads: [] };
  CODSHIP.orders = CODSHIP.orders || {}; CODSHIP.uploads = CODSHIP.uploads || [];
  return CODSHIP;
}
function saveShip() { try { localStorage.setItem(SHIP_KEY, JSON.stringify(shipData())); } catch { /* full */ } }
/** "12/21/2026 3:11:59 PM", "2026/12/22 03:08:10", "2026/12/22" or "/" → a day, or null. */
function shipDate(text) {
  const t = String(text || '').trim();
  let m = t.match(/^(\d{4})\D(\d{1,2})\D(\d{1,2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
  return null;
}
const shipYmd = (t) => { const d = shipDate(t); return d ? codsYmd(d) : ''; };
const shipClean = (v) => { const t = String(v ?? '').trim(); return /^\**$/.test(t) ? '' : t; }; // masked "*****" = unknown
function shipParse(sheets) {
  const out = [];
  let kind = '';
  for (const sh of sheets) {
    const h = sh.rows.findIndex((r) => r.includes('Order ID') && r.includes('Order Status'));
    const h2 = sh.rows.findIndex((r) => r.includes('Order/Adjustment ID') && r.includes('Order delivery date'));
    if (h >= 0) {
      kind = 'orders';
      const head = sh.rows[h].map((x) => String(x).trim());
      const g = (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : '');
      for (const r of sh.rows.slice(h + 1)) {
        const id = g(r, 'Order ID').replace(/\D/g, '');
        if (!/^\d{15,}$/.test(id)) continue; // TikTok puts a description line under the header
        out.push({ id, status: g(r, 'Order Status'), sub: g(r, 'Order Substatus'), cancelType: g(r, 'Cancelation/Return Type'),
          created: shipYmd(g(r, 'Created Time')), shipped: shipYmd(g(r, 'Shipped Time')), delivered: shipYmd(g(r, 'Delivered Time')),
          cancelled: shipYmd(g(r, 'Cancelled Time')), cancelReason: g(r, 'Cancel Reason'), tracking: g(r, 'Tracking ID'), courier: g(r, 'Shipping Provider Name'),
          pay: g(r, 'Payment Method'), region: shipClean(g(r, 'Region')), province: shipClean(g(r, 'Province')), city: shipClean(g(r, 'Municipality')),
          brgy: shipClean(g(r, 'Barangay')), detail: shipClean(g(r, 'Detail Address')), user: shipClean(g(r, 'Buyer Username')) });
      }
    } else if (h2 >= 0) {
      kind = kind || 'onhold';
      const head = sh.rows[h2].map((x) => String(x).trim());
      const g = (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : '');
      for (const r of sh.rows.slice(h2 + 1)) {
        const id = (g(r, 'Related order ID') || g(r, 'Order/Adjustment ID')).replace(/\D/g, '');
        if (!/^\d{15,}$/.test(id) || !/^order$/i.test(g(r, 'Transaction type'))) continue;
        out.push({ id, onhold: true, created: shipYmd(g(r, 'Order created date')), shipped: shipYmd(g(r, 'Order shipment date')),
          delivered: shipYmd(g(r, 'Order delivery date')), holdReason: g(r, 'Unsettled reasons'), estSettle: g(r, 'Estimated settlement time') });
      }
    }
  }
  if (!kind) throw new Error('This is not the TikTok Orders export. Seller Center → Orders → Manage orders → All → Export.');
  return { kind, rows: out };
}
async function uploadShip(file) {
  const st = document.getElementById('codShipStatus');
  st.className = 'dim tiny'; st.textContent = `Reading ${file.name}…`;
  try {
    const sheets = /\.csv$/i.test(file.name) ? readCsv(await file.text()) : await readXlsx(await file.arrayBuffer());
    if (holdSheet(sheets)) {
      const account = (typeof incAccountFromName === 'function' && incAccountFromName(file.name)) || document.getElementById('incAccount')?.value || '';
      if (!account) throw new Error('This is an on-hold export: upload it in the TikTok report window and pick its account there.');
      const n = await uploadHold(file, sheets, account);
      st.className = 'tiny okText'; st.textContent = `${file.name}: on-hold export, ${codsPlural(n, 'order')} with TikTok's own settlement date.`;
      renderCodSettle(); return;
    }
    const { kind, rows } = shipParse(sheets);
    const data = shipData();
    const ids = new Set();
    for (const o of rows) {
      ids.add(o.id);
      const old = data.orders[o.id] || {};
      // Several rows (one per item) of one order: keep what is filled in. An on-hold row never wipes the address.
      const merged = { ...old };
      for (const [k, v] of Object.entries(o)) if (v !== '' && v !== undefined) merged[k] = v;
      merged.at = Date.now();
      data.orders[o.id] = merged;
    }
    data.uploads.unshift({ name: file.name, kind, at: Date.now(), orders: ids.size });
    data.uploads = data.uploads.slice(0, 20);
    saveShip();
    st.className = 'tiny okText';
    st.textContent = `${file.name}: ${codsPlural(ids.size, 'order')} read (${kind === 'orders' ? 'Orders export: address, shipped, delivered' : 'On hold export: shipped, delivered'}). Kept on this laptop only.`;
    renderCodSettle();
  } catch (err) { st.className = 'tiny pinkText'; st.textContent = `Not read: ${err.message || err}`; }
}
/* ---------- On-hold export (Seller Center → Finance → On hold / Unsettled → Export) ----------
   Orders TikTok has not paid yet, with TikTok's own estimated amount and day. Uploaded in the TikTok report window
   (or with "Upload Orders export" here). Saved once, on each order of mymp_tiktok_ship (laptop only): holdAmt,
   estSettle, holdReason, holdAccount, holdAt. NOT money paid: it never goes into the income report orders, never
   marks a COD as settled and never writes to the sheet. An order leaves the on-hold list once an income report has it,
   or when a newer on-hold export of the same account no longer lists it. */
function holdSheet(sheets) { return sheets.find((sh) => sh.rows.some((r) => r.includes('Order/Adjustment ID') && r.includes('Estimated settlement amount'))); }
function holdAmounts(sheets) {
  const sh = holdSheet(sheets); const out = new Map();
  if (!sh) return out;
  const h = sh.rows.findIndex((r) => r.includes('Estimated settlement amount'));
  const head = sh.rows[h].map((x) => String(x).trim());
  const g = (r, n) => String(r[head.indexOf(n)] ?? '').trim();
  for (const r of sh.rows.slice(h + 1)) {
    const id = (g(r, 'Related order ID') || g(r, 'Order/Adjustment ID')).replace(/\D/g, '');
    if (!/^\d{15,}$/.test(id) || !/^order$/i.test(g(r, 'Transaction type'))) continue;
    const amt = Number(g(r, 'Estimated settlement amount').replace(/[^\d.-]/g, '')) || 0;
    out.set(id, Math.round(((out.get(id) || 0) + amt) * 100) / 100); // one row per item: added up
  }
  return out;
}
/** TikTok's estimated settlement day for an order: { date, rule } or null. */
function holdEstimate(sh, deliv) {
  const t = String(sh?.estSettle || '').trim();
  if (!t || !holdActive(sh)) return null;
  const d = shipDate(t), dl = shipDate(sh.delivered);
  // after = how many days after delivery TikTok pays: from its own two dates, or from its "Delivered + N days" text.
  if (d) return { date: d, rule: '', after: dl ? Math.round((d - dl) / codsDay) : null };
  const m = t.match(/delivered\s*\+\s*(\d+)/i);
  const base = dl || (deliv && deliv.date);
  if (!m) return null;
  const n = Number(m[1]);
  return { date: base ? new Date(base.getTime() + n * codsDay) : null, rule: `delivered + ${n} days`, after: n, waiting: !dl };
}
/** Still on hold: listed in the newest on-hold export of its account and not in an uploaded income report. */
function holdActive(o) {
  if (!o || !o.holdAt) return false;
  const inc = typeof incomeData === 'function' ? incomeData().orders || {} : {};
  if (inc[o.id] && inc[o.id].settled) return false;
  const last = (shipData().holdUploads || {})[o.holdAccount || ''] || 0;
  return o.holdAt >= last;
}
async function uploadHold(file, sheets, account) {
  const { rows } = shipParse(sheets);
  const amounts = holdAmounts(sheets);
  const data = shipData(), at = Date.now();
  for (const o of rows) {
    const merged = { ...(data.orders[o.id] || {}) };
    for (const [k, v] of Object.entries(o)) if (v !== '' && v !== undefined && v !== '/') merged[k] = v;
    Object.assign(merged, { holdAmt: amounts.get(o.id) || 0, holdAccount: account, holdAt: at, onhold: true });
    data.orders[o.id] = merged;
  }
  data.holdUploads = { ...(data.holdUploads || {}), [account]: at };
  data.uploads.unshift({ name: file.name, kind: 'onhold', account, at, orders: amounts.size });
  data.uploads = data.uploads.slice(0, 20);
  saveShip();
  return amounts.size;
}
/** ON HOLD · NOT PAID YET card in the TikTok report window. */
const HOLD_OPEN = new Set();
function renderHoldCard() {
  const card = document.getElementById('incHoldCard');
  if (!card) return;
  // Below the month and account picks, the summary line and the number boxes (so "not in the totals above" is true).
  // With no income report yet (report body hidden) it sits under the upload instead.
  const hero = document.getElementById('incHero'), body = document.getElementById('incBody'), empty = document.getElementById('incEmpty');
  if (hero && body && !body.hidden) { if (hero.nextElementSibling !== card) hero.after(card); }
  else if (empty && card.nextElementSibling !== empty) empty.before(card);
  const list = Object.values(shipData().orders).filter(holdActive);
  card.hidden = !list.length;
  if (!list.length) return;
  const mk = codsEl, td = codsTd;
  const short = (d) => (d ? codsLabel(d).replace(/^\w+, /, '') : '');
  const rows = list.map((o) => ({ o, est: holdEstimate(o, null) })).sort((a, b) => (a.est?.date || 9e15) - (b.est?.date || 9e15));
  const daysTxt = (n) => `${codsPlural(n, 'day')} after delivery`;
  const perAcct = [...new Set(list.map((o) => o.holdAccount || ''))].map((a) => {
    const ns = rows.filter((r) => (r.o.holdAccount || '') === a && r.est && r.est.after !== null).map((r) => r.est.after);
    const uniq = [...new Set(ns)].sort((x, y) => x - y);
    return uniq.length ? `${(typeof incAcctName === 'function' ? incAcctName(a) : a).replace(/ account$/, '')}: TikTok pays ${uniq.length === 1 ? codsPlural(uniq[0], 'day') : `${uniq.join(' or ')} days`} after delivery` : '';
  }).filter(Boolean);
  const total = list.reduce((t, o) => t + (o.holdAmt || 0), 0);
  const accts = [...new Set(list.map((o) => o.holdAccount || ''))];
  const acctName = (a) => (typeof incAcctName === 'function' ? incAcctName(a) : a || 'Account not set');
  card.replaceChildren(
    mk('div', { className: 'row between wrap' }, mk('h3', { textContent: 'ON HOLD · NOT PAID YET' }),
      mk('b', { className: 'amberText', textContent: `₱${total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} expected settlement · ${codsPlural(list.length, 'order')}` })),
    perAcct.length ? mk('p', { className: 'tiny', style: 'margin:2px 0', textContent: perAcct.join(' · ') }) : '',
    mk('p', { className: 'dim tiny', textContent: `From the on-hold export (${accts.map(acctName).join(', ')}). TikTok's own estimate: not paid yet, so it is NOT in the totals above, does not mark any COD as settled and is not written to the sheet. An order leaves this list once an income report has it.` }),
    codsGroupTable({ rows, keyOf: (r) => (r.est && r.est.date ? codsYmd(r.est.date) : 'later'), open: HOLD_OPEN, all: false, redraw: renderHoldCard,
      head: ['Expected settlement', 'Orders', 'Amount', 'Days after delivery'], num: [1, 2],
      cells: (k, l) => {
        const ns = [...new Set(l.map((r) => r.est?.after).filter((x) => x !== null && x !== undefined))].sort((x, y) => x - y);
        return [k === 'later' ? 'Not delivered yet' : codsLabel(l[0].est.date), String(l.length),
          `₱${l.reduce((t, r) => t + (r.o.holdAmt || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, ns.length ? `${ns.join(' or ')} days` : '—'];
      },
      detailHead: ['Account', 'Order ID', 'Order date', 'Delivered', 'TikTok will pay', 'Why not paid yet'], detailNum: [4],
      rowOf: ({ o }) => mk('tr', {}, td(acctName(o.holdAccount), 'tiny'), td(o.id, 'mono'), td(short(shipDate(o.created)) || '—', 'nowrap'),
        td(short(shipDate(o.delivered)) || 'not yet', `nowrap ${o.delivered ? '' : 'dim'}`), td(codsPeso(o.holdAmt || 0), 'num okText'), td(o.holdReason || '', 'tiny codsWrap')) }));
}
function holdSetup() {
  const box = document.querySelector('#incomeModal .incUploadInfo');
  if (box && !document.getElementById('incHoldCard')) {
    const card = codsEl('section', { className: 'incCard', id: 'incHoldCard', hidden: true });
    const body = document.getElementById('incEmpty') || document.getElementById('incBody');
    body ? body.before(card) : box.after(card);
  }
  if (typeof uploadIncome === 'function' && !uploadIncome.holdWrapped) {
    const orig = uploadIncome;
    const wrapped = async function (file) {
      const status = document.getElementById('incStatus');
      let sheets = null;
      try { sheets = /\.csv$/i.test(file.name) ? readCsv(await file.text()) : await readXlsx(await file.arrayBuffer()); } catch (e) { return orig(file); }
      if (!holdSheet(sheets)) return orig(file);
      try {
        const account = (typeof incAccountFromName === 'function' && incAccountFromName(file.name)) || document.getElementById('incAccount')?.value || '';
        if (!account) throw new Error('Pick the account first (Main, Second or Third), then upload again.');
        const n = await uploadHold(file, sheets, account);
        status.className = 'tiny okText';
        status.textContent = `${typeof incAcctName === 'function' ? incAcctName(account) : account} · ${file.name}: on-hold export, ${codsPlural(n, 'order')} not paid yet. Shown under ON HOLD · NOT PAID YET (not counted as paid).`;
        renderHoldCard();
        if (!document.getElementById('codSetModal')?.hidden) renderCodSettle();
      } catch (err) { status.className = 'tiny pinkText'; status.textContent = `Not read: ${err.message || err}`; }
    };
    wrapped.holdWrapped = true;
    window.uploadIncome = wrapped;
    try { uploadIncome = wrapped; } catch (e) { /* const-like binding: window copy is used */ }
  }
  if (typeof renderIncome === 'function' && !renderIncome.holdWrapped) {
    const origR = renderIncome;
    const wrappedR = function (...args) { const r = origR.apply(this, args); try { renderHoldCard(); } catch (e) { /* keep the report working */ } return r; };
    wrappedR.holdWrapped = true;
    try { renderIncome = wrappedR; } catch (e) { /* ignore */ }
    window.renderIncome = wrappedR;
  }
  const modal = document.getElementById('incomeModal');
  if (modal) new MutationObserver(() => { if (!modal.hidden) renderHoldCard(); }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  renderHoldCard();
}
/** Middle, 25% and 90% of a list of day counts. */
function shipSpread(list) {
  const a = list.slice().sort((x, y) => x - y);
  const at = (p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
  return a.length ? { n: a.length, mid: at(0.5), early: at(0.25), late: at(0.9), max: a[a.length - 1] } : null;
}
/** Days from shipped to delivered, overall and by region and province (orders the courier delivered). */
function shipStats() {
  const all = [], byRegion = new Map(), byProv = new Map(), toShip = [];
  const add = (m, k, v) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  const regionOf = new Map();
  for (const o of Object.values(shipData().orders)) {
    const s = shipDate(o.shipped), d = shipDate(o.delivered), c = shipDate(o.created);
    if (c && s) { const g = Math.round((s - c) / codsDay); if (g >= 0 && g < 15) toShip.push(g); }
    if (!s || !d) continue;
    const g = Math.round((d - s) / codsDay);
    if (g < 0 || g > 40) continue;
    all.push(g); add(byRegion, o.region, g); add(byProv, o.province, g);
    if (o.province && o.region) regionOf.set(o.province, o.region);
  }
  const rows = (m) => [...m].map(([k, v]) => ({ area: k, region: regionOf.get(k) || '', ...shipSpread(v) })).sort((a, b) => b.mid - a.mid || b.n - a.n);
  return { all: shipSpread(all), toShip: shipSpread(toShip) || { mid: 1, early: 0, late: 2 }, regions: rows(byRegion), provinces: rows(byProv), byRegion, byProv };
}
/** Keep TikTok's real settlement date on each order of the Orders export (from the uploaded income reports), so the
    record stays even if the income data is removed later. Returns how many were added. */
function shipRecordSettled() {
  if (typeof incomeData !== 'function') return 0;
  const inc = incomeData().orders || {};
  const data = shipData();
  let added = 0;
  for (const o of Object.values(data.orders)) {
    const r = inc[o.id];
    if (!r || !r.settled) continue;
    const day = shipYmd(r.settled);
    if (day && o.settled !== day) { o.settled = day; o.settleAmt = r.settle; added++; }
  }
  if (added) saveShip();
  return added;
}
/** Real days by area from the record: shipped → delivered, delivered → settled, checkout → settled. */
function settleStats() {
  const keys = ['shipDel', 'delSet', 'coSet'];
  const all = { shipDel: [], delSet: [], coSet: [] }, byProv = new Map(), byRegion = new Map(), done = [];
  const regionOf = new Map();
  const add = (m, k, key, v) => { if (!k) return; if (!m.has(k)) m.set(k, { shipDel: [], delSet: [], coSet: [] }); m.get(k)[key].push(v); };
  for (const o of Object.values(shipData().orders)) {
    const c = shipDate(o.created), s = shipDate(o.shipped), d = shipDate(o.delivered), t = shipDate(o.settled);
    const g = { shipDel: s && d ? (d - s) / codsDay : null, delSet: d && t ? (t - d) / codsDay : null, coSet: c && t ? (t - c) / codsDay : null };
    for (const k of keys) {
      const v = g[k] === null ? null : Math.round(g[k]);
      if (v === null || v < 0 || v > 45) continue;
      all[k].push(v); add(byProv, o.province, k, v); add(byRegion, o.region, k, v);
    }
    if (o.province && o.region) regionOf.set(o.province, o.region);
    if (t) done.push(o);
  }
  const rows = (m) => [...m].map(([area, v]) => ({ area, region: regionOf.get(area) || '', shipDel: shipSpread(v.shipDel), delSet: shipSpread(v.delSet), coSet: shipSpread(v.coSet) }))
    .filter((r) => r.shipDel || r.delSet || r.coSet).sort((a, b) => (b.coSet?.n || b.shipDel?.n || 0) - (a.coSet?.n || a.shipDel?.n || 0));
  return { all: { shipDel: shipSpread(all.shipDel), delSet: shipSpread(all.delSet), coSet: shipSpread(all.coSet) }, provinces: rows(byProv), regions: rows(byRegion), byProv, byRegion, done };
}
/** Settlement estimate = delivered + 3 days (user's choice, Dec 24; TikTok's own rule). Only the LATE flag gets a grace
    period: the bigger shop often paid 7-8 days after delivery (Oct-Dec 2026), so an order is called late / check RTS
    only after the longer of 8 days or the slowest 10% of recent payouts (settled in the 30 days up to the newest one). */
function codsWait() {
  const list = [];
  let newest = 0;
  for (const o of Object.values(shipData().orders)) { const t = shipDate(o.settled); if (t && t > newest) newest = t; }
  for (const o of Object.values(shipData().orders)) {
    const d = shipDate(o.delivered), t = shipDate(o.settled);
    if (!d || !t || newest - t > 30 * codsDay) continue;
    const g = Math.round((t - d) / codsDay);
    if (g >= 0 && g <= 30) list.push(g);
  }
  const sp = shipSpread(list);
  const grace = Math.max(8, sp && sp.n >= 5 ? sp.late : 0);
  return { mid: 3, early: 3, late: grace, n: sp ? sp.n : 0, recent: sp, from: 'TikTok rule (delivered + 3 days)' };
}
/** Days from delivery to settlement (recent records; area does not matter for this part). */
function delSetFor() { return codsWait(); }
/** Luzon, Visayas or Mindanao from TikTok's Region name. */
function shipIsland(region) {
  const r = String(region || '').toLowerCase();
  if (!r) return '';
  if (/visayas|negros/.test(r)) return 'Visayas';
  if (/mindanao|davao|zamboanga|soccsksargen|caraga|armm|bangsamoro|muslim/.test(r)) return 'Mindanao';
  return 'Luzon';
}
// A safe guess (shipped → delivered days) when an area has too few deliveries of its own.
const SHIP_SAFE = { Luzon: { mid: 3, early: 2, late: 5 }, Visayas: { mid: 5, early: 4, late: 8 }, Mindanao: { mid: 6, early: 4, late: 9 } };
/** Usual delivery days for an order's area: its province (3+ deliveries), else its region (3+), else its island
    group (Luzon / Visayas / Mindanao, 3+), else a safe guess for that island group. Never the all-areas average for a
    far area: most deliveries are in Luzon, so that guess was too fast (Siquijor showed 1 day). few = not its own data. */
function shipAreaSpread(stats, o) {
  const p = o?.province && stats.byProv.get(o.province);
  if (p && p.length >= 3) return { ...shipSpread(p), from: o.province };
  const r = o?.region && stats.byRegion.get(o.region);
  if (r && r.length >= 3) return { ...shipSpread(r), from: o.region };
  const isl = shipIsland(o?.region);
  if (isl) {
    const list = [];
    for (const [reg, v] of stats.byRegion) if (shipIsland(reg) === isl) list.push(...v);
    const safe = SHIP_SAFE[isl];
    if (list.length >= 3) { const sp = shipSpread(list); return { ...sp, mid: Math.max(sp.mid, safe.early), late: Math.max(sp.late, safe.mid), from: `${isl} (few records for this area)`, few: true }; }
    return { ...safe, n: 0, from: `safe guess for ${isl}, few records yet`, few: true };
  }
  return stats.all ? { ...stats.all, from: 'all areas', few: true } : null;
}
const shipBad = (o) => /cancel|return|fail|rts|refund/i.test(`${o.status} ${o.sub} ${o.cancelType} ${o.cancelReason || ''}`);
const shipArea = (o) => [o.city, o.province, o.region].filter(Boolean).join(', ');


/** The day an order was placed, from its ORDER ID: TikTok IDs grow with time, so the nearest known order (in the
    uploaded reports or Orders export) tells the day. A buyer can check out days after the live (wendybel03 mined on
    Nov 22 and checked out on Dec 14), so this beats the live day. */
var CODS_IDS = { key: '', list: [] };
function codsIdDate(id) {
  if (!/^\d{15,}$/.test(id)) return null;
  const inc = typeof incomeData === 'function' ? incomeData().orders || {} : {};
  const sh = shipData().orders;
  const key = `${Object.keys(inc).length}|${Object.keys(sh).length}`;
  if (CODS_IDS.key !== key) {
    const m = new Map();
    for (const o of Object.values(inc)) if (/^\d{15,}$/.test(o.id) && (!o.type || /^order$/i.test(o.type)) && o.created) m.set(o.id, o.created);
    for (const o of Object.values(sh)) if (o.created) m.set(o.id, o.created);
    CODS_IDS = { key, list: [...m].filter(([, c]) => shipDate(c)).sort((a, b) => (a[0].length - b[0].length) || (a[0] < b[0] ? -1 : 1)) };
  }
  const L = CODS_IDS.list;
  if (L.length < 10) return null;
  const less = (a, b) => a.length < b.length || (a.length === b.length && a < b);
  let lo = 0, hi = L.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (less(L[mid][0], id)) lo = mid + 1; else hi = mid; }
  const before = L[lo - 1], after = L[lo];
  if (!before || !after) return null; // newer or older than every known order: no guess
  const a = shipDate(before[1]), b = shipDate(after[1]);
  return a && b && (b - a) / codsDay <= 3 ? a : null;
}

/** One line per ORDER ID: buyer, live day, items, amount, expected settlement, status. */
function codSettleOrders() {
  const gap = codsGap();
  const today = codsToday();
  const map = new Map();
  for (const r of CODSET.rows) {
    const id = String(r.order || '').replace(/\s/g, '');
    const o = map.get(id) || { id, tab: r.tab, live: codsTabDate(r.tab), username: r.username || r.name || '', name: r.name || '', items: 0, amount: 0 };
    o.items += Number(r.items) || 1;
    o.amount += Number(r.amount) || 0;
    if (!o.username && r.username) o.username = r.username;
    const d = codsTabDate(r.tab);
    if (d && (!o.live || d < o.live)) { o.live = d; o.tab = r.tab; }
    map.set(id, o);
  }
  shipRecordSettled();
  const stats = shipStats();
  const ss = settleStats();
  const ships = shipData().orders;
  const plus = (d, n) => new Date(d.getTime() + n * codsDay);
  const list = [...map.values()].filter((o) => o.live).map((o) => {
    // Counted from the checkout day (from the ORDER ID), not the live day, when the buyer checked out later.
    const byId = codsIdDate(o.id);
    const start = byId && byId > o.live ? byId : o.live;
    o.ordered = start;
    let early = plus(start, gap.early), mid = plus(start, gap.mid), late = plus(start, gap.late);
    // With the Orders export: delivery from the courier's own times, and TikTok settles 3 days after delivery.
    const sh = ships[o.id] || null;
    let deliv = null; // { done, date, early, late, from }
    if (sh) {
      const sd = shipDate(sh.shipped), dd = shipDate(sh.delivered), cd = shipDate(sh.created) || start;
      const area = shipAreaSpread(stats, sh);
      if (dd) deliv = { done: true, date: dd };
      else if (area) {
        const base = sd || plus(cd, stats.toShip.mid);
        deliv = { done: false, shipped: Boolean(sd), date: plus(base, area.mid), early: plus(base, area.early), late: plus(base, area.late), from: area.from, few: area.few };
      }
      if (deliv && !shipBad(sh)) {
        const ds = delSetFor(ss, sh);
        deliv.ds = ds;
        mid = plus(deliv.date, ds.mid);
        early = plus(deliv.done ? deliv.date : deliv.early, ds.early);
        late = plus(deliv.done ? deliv.date : deliv.late, ds.late);
      }
      // TikTok's own estimate from the on-hold export wins: a date ("2026/12/27") or a rule ("Delivered + 8 days").
      const tk = holdEstimate(sh, deliv);
      if (tk && tk.date && !shipBad(sh)) { mid = tk.date; early = tk.date; late = plus(tk.date, 3); o.tiktokEst = tk; }
    }
    // LATE: the uploaded reports reach past its latest usual day and it is still not in them.
    // EXTRACT: its usual day has come but the newest report is older than yesterday. Else still waiting.
    const fresh = gap.newest && gap.newest >= new Date(today.getTime() - codsDay);
    let status = gap.newest && gap.newest >= late ? 'late' : today < mid || fresh ? 'wait' : 'extract';
    if (sh && shipBad(sh)) status = 'rts';
    else if (deliv && !deliv.done && today > deliv.late) status = 'slow';
    return { ...o, early, mid, late, days: Math.round((today - start) / codsDay), status, ship: sh, deliv };
  });
  list.sort((a, b) => a.mid - b.mid || a.username.localeCompare(b.username));
  return { list, gap, today };
}

/** When to export the next TikTok report: today if any order is due and not in the reports, else the first expected day. */
function codSettleNext(list, gap, today) {
  if (list.some((o) => o.status === 'extract')) return { date: today, why: 'Some orders should be settled by now but are newer than your last report.' };
  // A day after the newest report at the earliest (orders up to that day are already checked).
  const after = gap.newest ? gap.newest.getTime() + codsDay : 0;
  const next = list.filter((o) => o.status === 'wait').map((o) => new Date(Math.max(o.mid.getTime(), after, today.getTime()))).sort((a, b) => a - b)[0];
  return next ? { date: next, why: 'The first pending orders should be settled by then.' } : null;
}

const CODS_STATUS = { wait: ['NOT YET', 'dim'], extract: ['EXTRACT A NEW REPORT', 'amberText'], late: ['LATE · CHECK IF RTS', 'pinkText'],
  slow: ['DELIVERY LATE · ASK THE COURIER', 'pinkText'], rts: ['CANCELLED / RETURNED · CHECK RTS', 'pinkText'] };

function renderCodSettle() {
  const box = document.getElementById('codSetBody');
  if (!box) return;
  const status = document.getElementById('codSetStatus');
  const mk = codsEl;
  if (CODSET.loading) { status.textContent = 'Reading the daily tabs of the last 45 days…'; return; }
  if (CODSET.error) { status.textContent = CODSET.error; box.replaceChildren(); return; }
  if (!CODSET.at) { status.textContent = ''; box.replaceChildren(); return; }
  const { list, gap, today } = codSettleOrders();
  const reportNote = gap.newest ? `Newest settlement in your uploaded reports: ${codsLabel(gap.newest)}.` : 'No TikTok report uploaded yet.';
  const gapNote = gap.learned
    ? `From your reports (${gap.n} orders): TikTok usually settles ${gap.mid} days after the order (${gap.early}–${gap.late} days for most).`
    : `Usual time used: ${gap.mid} days after the order (${gap.early}–${gap.late} days). Upload more reports to learn your own.`;
  status.textContent = `${gapNote} ${reportNote}${CODSET.failed?.length ? ` Could not read: ${CODSET.failed.join(', ')}.` : ''}`;
  if (!list.length) {
    const none = mk('p', { className: 'okText', textContent: 'No pending COD in the last 45 days. Every checked-out COD is already in your TikTok reports.' });
    box.replaceChildren(...codsViewSwitch(mk, codsTd, mk('div', {}, none), 0)); return;
  }
  const next = codSettleNext(list, gap, today);
  const buyers = new Set(list.map((o) => o.username.toLowerCase())).size;
  const kpi = (label, value, sub, cls = '') => mk('div', { className: `incKpi ${cls}` }, mk('span', { textContent: label }), mk('b', { textContent: value }), sub ? mk('small', { textContent: sub }) : '');
  const sumAmt = list.reduce((t, o) => t + o.amount, 0);
  const count = (s) => list.filter((o) => o.status === s).length;
  const hero = mk('div', { className: 'incHero' },
    kpi('Next TikTok report to extract', next ? (next.date <= today ? 'TODAY' : codsLabel(next.date)) : '—', next ? next.why : '', 'main'),
    kpi('Pending COD', codsPeso(sumAmt), `${codsPlural(list.length, 'order')} · ${codsPlural(buyers, 'buyer')} · ${codsPlural(list.reduce((t, o) => t + o.items, 0), 'item')}`),
    kpi('Waiting', String(count('wait')), 'not settled yet, still on time: watch these buyers for RTS'),
    kpi('Due / late', `${count('extract')} / ${count('late') + count('slow') + count('rts')}`, `${count('extract')} due but newer than your last report (extract a new one) · ${count('late') + count('slow') + count('rts')} late, slow delivery or cancelled: check RTS or the courier`, count('late') + count('slow') + count('rts') ? 'neg' : ''));
  // By expected day: how many orders TikTok should settle each day.
  const days = new Map();
  for (const o of list) { const k = codsYmd(o.mid); const d = days.get(k) || { date: o.mid, orders: 0, amount: 0, names: [] }; d.orders++; d.amount += o.amount; d.names.push(o.username); days.set(k, d); }
  const td = (text, cls = '') => mk('td', { className: cls, textContent: text });
  const short = (d) => codsLabel(d).replace(/^\w+, /, '');
  const byDay = mk('table', { className: 'dashTable incTable codsTable' },
    mk('thead', {}, mk('tr', {}, ...['Expected settlement', 'Orders', 'Amount', 'Buyers', ''].map((h, i) => mk('th', { className: i && i < 4 ? 'num' : '', textContent: h })))),
    mk('tbody', {}, ...[...days.values()].map((d) => {
      // Only the count here; click the day to list its buyers below (filter Expected settlement = that day).
      const tr = mk('tr', { className: 'codsDayRow', title: 'Click to show these buyers in the list below' }, td(codsLabel(d.date), 'nowrap'), td(String(d.orders), 'num'), td(codsPeso(d.amount), 'num'),
        td(String(new Set(d.names.map((x) => x.toLowerCase())).size), 'num'), td('Show buyers ›', 'tiny cyanText'));
      tr.dataset.day = codsYmd(d.date);
      tr.addEventListener('click', () => { const F = CODSET.filter; F.day = F.day === tr.dataset.day ? '' : tr.dataset.day; if (CODSET.view === 'settled') { CODSET.view = 'pending'; renderCodSettle(); } else CODSET.redraw?.(); CODSET.listEl?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      return tr;
    })));
  const delivText = (o) => {
    const sh = o.ship;
    if (!sh) return ['not in the Orders export', 'dim'];
    if (shipBad(sh)) return [`${sh.status}${sh.sub ? ` · ${sh.sub}` : ''}${sh.cancelReason ? ` · ${sh.cancelReason}` : ''}`, 'pinkText'];
    if (o.deliv?.done) return [`Delivered ${short(o.deliv.date)}`, 'okText'];
    const where = sh.shipped ? `Shipped ${short(shipDate(sh.shipped))}` : 'Not shipped yet';
    return [o.deliv ? `${where} · arrives ~${short(o.deliv.date)} (${short(o.deliv.early)}–${short(o.deliv.late)})${o.deliv.few ? ' · few records yet, safe estimate' : ''}` : where, o.status === 'slow' ? 'pinkText' : ''];
  };
  const pOpen = (CODSET.openPend = CODSET.openPend || new Set());
  const drawOrders = (rows) => codsGroupTable({ rows, keyOf: (o) => codsYmd(o.mid), open: pOpen, all: Boolean(F.q) || groups.some(([k]) => F[k]), redraw: () => CODSET.redraw?.(),
    head: ['Expected settlement', 'Orders', 'Amount', 'Buyers'], num: [1, 2, 3],
    cells: (k, l) => [codsLabel(l[0].mid), String(l.length), codsPeso(l.reduce((t, o) => t + o.amount, 0)), String(new Set(l.map((o) => o.username)).size)],
    detailHead: ['Live', 'Buyer', 'Area', 'Order ID', 'Items', 'Amount', 'Delivery', 'Expected settlement', 'Status'], detailNum: [4, 5],
    rowOf: (o) => { const [dt, dc] = delivText(o); return mk('tr', {},
      td(`${o.tab} · ${short(o.live)}${o.ordered > o.live ? ` · checked out ${short(o.ordered)}` : ''}`, 'codsWrap'), td(`@${o.username}${o.name && o.name !== o.username ? ` (${o.name})` : ''}`, 'codsWrap'),
      td(o.ship ? shipArea(o.ship) || '—' : '—', `codsWrap ${o.ship ? '' : 'dim'}`), td(o.id, 'mono'),
      td(String(o.items), 'num'), td(codsPeso(o.amount), 'num'), td(dt, `tiny codsWrap ${dc}`),
      td(o.tiktokEst ? `${short(o.mid)} · TikTok's date${o.tiktokEst.rule ? ` (${o.tiktokEst.rule})` : ''}` : `${short(o.mid)} (${short(o.early)}–${short(o.late)})`, 'nowrap'),
      td(CODS_STATUS[o.status][0], `tiny ${CODS_STATUS[o.status][1]}`)); } });
  // Filters: a search box and buttons (no dropdowns). Each group: tap a chip to show only those, tap again for all.
  const F = (CODSET.filter = CODSET.filter || { q: '', live: '', deliv: '', area: '', day: '', status: '' });
  const delivKind = (o) => (!o.ship ? 'none' : shipBad(o.ship) ? 'problem' : o.deliv?.done ? 'delivered' : o.ship.shipped ? 'onway' : 'notship');
  const DELIV = { delivered: 'Delivered', onway: 'On the way', notship: 'Not shipped yet', none: 'Not in the Orders export', problem: 'Cancelled / returned' };
  const groups = [
    ['live', 'Live', (o) => o.tab, (k) => { const x = list.find((o) => o.tab === k); return x ? `${k} · ${short(x.live)}` : k; }],
    ['deliv', 'Delivery', delivKind, (k) => DELIV[k]],
    ['area', 'Area', (o) => o.ship?.region || o.ship?.province || 'Unknown area', (k) => k],
    ['day', 'Expected settlement', (o) => codsYmd(o.mid), (k) => { const x = list.find((o) => codsYmd(o.mid) === k); return x ? short(x.mid) : k; }],
    ['status', 'Status', (o) => o.status, (k) => CODS_STATUS[k][0]],
  ];
  const tableBox = mk('div', { className: 'dashTableWrap' });
  const countLine = mk('p', { className: 'tiny' });
  const chipRows = mk('div', { className: 'vstack codsFilters' });
  const pass = (o, skip) => {
    if (F.q) { const q = F.q.toLowerCase(); if (![o.username, o.name, o.id, o.ship ? shipArea(o.ship) : '', o.ship?.tracking, o.tab, short(o.live)].some((v) => String(v || '').toLowerCase().includes(q))) return false; }
    return groups.every(([key, , fn]) => key === skip || !F[key] || fn(o) === F[key]);
  };
  const redraw = () => {
    const rows = list.filter((o) => pass(o));
    tableBox.replaceChildren(rows.length ? drawOrders(rows) : mk('p', { className: 'tiny dim', textContent: 'No order matches these filters.' }));
    byDay.querySelectorAll('.codsDayRow').forEach((tr) => tr.classList.toggle('on', tr.dataset.day === F.day));
    const on = Boolean(F.q) || groups.some(([k]) => F[k]);
    countLine.replaceChildren(mk('b', { textContent: `Showing ${codsPlural(rows.length, 'order')} · ${codsPeso(rows.reduce((t, o) => t + o.amount, 0))} · ${codsPlural(rows.reduce((t, o) => t + o.items, 0), 'item')}` }),
      on ? mk('span', { className: 'dim', textContent: ` of ${list.length}` }) : '');
    if (on) { const clear = mk('button', { type: 'button', className: 'chipBtn', textContent: 'Clear filters' }); clear.addEventListener('click', () => { Object.keys(F).forEach((k) => { F[k] = ''; }); search.value = ''; redraw(); }); countLine.append(' ', clear); }
    chipRows.replaceChildren(...groups.filter(([key]) => key === 'deliv' || key === 'status').map(([key, label, fn, name]) => {
      const counts = new Map();
      for (const o of list) if (pass(o, key)) counts.set(fn(o), (counts.get(fn(o)) || 0) + 1);
      const keysIn = [...new Set(list.map(fn))].sort();
      if (keysIn.length < 2 && !F[key]) return '';
      return mk('div', { className: 'row wrap codsChipRow' }, mk('span', { className: 'tiny dim codsChipLabel', textContent: label }),
        ...keysIn.map((k) => { const b = mk('button', { type: 'button', className: `codsChip${F[key] === k ? ' on' : ''}` }, name(k), mk('span', { className: 'codsN', textContent: String(counts.get(k) || 0) }));
          b.addEventListener('click', () => { F[key] = F[key] === k ? '' : k; redraw(); }); return b; }));
    }));
  };
  const search = mk('input', { type: 'search', placeholder: 'Search buyer, Order ID, live, area or tracking…', value: F.q, className: 'codsSearch' });
  search.addEventListener('input', () => { F.q = search.value.trim(); redraw(); });
  redraw();
  CODSET.redraw = redraw;
  const pendBox = mk('div', { className: 'vstack' }, (CODSET.listEl = mk('h4', { textContent: 'EVERY PENDING COD ORDER (buyers who should receive their parcel)' })), search, chipRows, countLine, tableBox);
  const kids = [hero,
    mk('h4', { textContent: 'BY EXPECTED DAY' }), mk('p', { className: 'dim tiny', textContent: 'How much TikTok should pay you on each day. Click a day to see its orders.' }), mk('div', { className: 'dashTableWrap' }, byDay),
    ...codsViewSwitch(mk, td, pendBox, list.length)];
  const missing = list.filter((o) => !o.ship).length;
  if (missing) kids.push(mk('p', { className: 'tiny amberText', textContent: `${codsPlural(missing, 'order')} not in the uploaded Orders export, so no area or delivery date. Export the newest one: Seller Center → Orders → Manage orders → All → Export (last 60 days), then "Upload Orders export" here.` }));
  kids.push(...renderAreaCharts(mk), ...renderBuyerAsk(mk), ...renderSettleLine(mk));
  box.replaceChildren(...kids);
}

const codsTd = (text, cls = '') => codsEl('td', { className: cls, textContent: text });
/** A short summary table (one line per group, closed at first). Click a line to show its orders under it, click again
    to hide. The words are said once: in the summary's own column headings and one hint line above, not on each line.
    open = a Set kept in CODSET; all = open every group (a search or filter is on). */
function codsGroupTable(o) {
  const { rows, keyOf, head, cells, num = [], detailHead, detailNum = [], rowOf, open, all, redraw } = o;
  const groups = new Map();
  for (const r of rows) { const k = keyOf(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const body = [];
  for (const [k, list] of groups) {
    const isOpen = all || open.has(k);
    const vals = cells(k, list);
    const tr = codsEl('tr', { className: `codsGrpRow${isOpen ? ' on' : ''}` }, ...vals.map((v, i) => codsEl('td', { className: `${num.includes(i) ? 'num' : ''}${i === 0 ? ' nowrap' : ''}` },
      i === 0 ? codsEl('span', { className: 'codsArrow', textContent: isOpen ? '▾' : '▸' }) : '', i === 0 ? ` ${v}` : v)));
    tr.addEventListener('click', () => { if (all) return; isOpen ? open.delete(k) : open.add(k); redraw(); });
    body.push(tr);
    if (isOpen) body.push(codsEl('tr', { className: 'codsGrpDetail' }, codsEl('td', { colSpan: vals.length },
      codsEl('div', { className: 'dashTableWrap' }, codsEl('table', { className: 'dashTable incTable codsTable' },
        codsEl('thead', {}, codsEl('tr', {}, ...detailHead.map((h, i) => codsEl('th', { className: detailNum.includes(i) ? 'num' : '', textContent: h })))),
        codsEl('tbody', {}, ...list.map(rowOf)))))));
  }
  return codsEl('div', { className: 'vstack' },
    codsEl('p', { className: 'tiny dim', style: 'margin:0 0 4px', textContent: all ? 'Every matching order is shown (a search or filter is on).' : 'Click a line to show its orders, click it again to hide them.' }),
    codsEl('div', { className: 'dashTableWrap' }, codsEl('table', { className: 'dashTable incTable codsTable codsSumTable' },
      codsEl('thead', {}, codsEl('tr', {}, ...head.map((h, i) => codsEl('th', { className: num.includes(i) ? 'num' : '', textContent: h })))),
      codsEl('tbody', {}, ...body))));
}
/** Pending | Settled buttons over the order list; Settled = COD orders of the same days that TikTok already paid. */
function codsViewSwitch(mk, td, pendBox, pendCount) {
  const view = CODSET.view || 'pending';
  const setBox = renderSettledOrders(mk, td);
  const nSet = CODSET.settledCount || 0;
  const btn = (key, label) => { const b = mk('button', { type: 'button', className: `codsChip codsBig${view === key ? ' on' : ''}`, textContent: label }); b.addEventListener('click', () => { CODSET.view = key; renderCodSettle(); }); return b; };
  pendBox.hidden = view !== 'pending';
  setBox.hidden = view !== 'settled';
  return [mk('div', { className: 'row wrap codsChipRow codsSwitch' }, btn('pending', `Pending ${pendCount}`), btn('settled', `Settled ${nSet}`)), pendBox, setBox];
}
/** SETTLED COD ORDERS (from pending to paid): buyer, live, area, amount, delivered, settled, what TikTok paid. */
function renderSettledOrders(mk, td) {
  const inc = typeof incomeData === 'function' ? incomeData().orders || {} : {};
  const gap = codsGap(), ss = settleStats(), ships = shipData().orders;
  const short = (d) => (d ? codsLabel(d).replace(/^\w+, /, '') : '—');
  const map = new Map();
  for (const r of CODSET.settledRows || []) {
    const id = String(r.order || '').replace(/\s/g, '');
    const o = map.get(id) || { id, tab: r.tab, live: codsTabDate(r.tab), username: r.username || r.name || '', name: r.name || '', items: 0, amount: 0 };
    o.items += Number(r.items) || 1; o.amount += Number(r.amount) || 0;
    const d = codsTabDate(r.tab); if (d && (!o.live || d < o.live)) { o.live = d; o.tab = r.tab; }
    map.set(id, o);
  }
  const list = [...map.values()].filter((o) => o.live).map((o) => {
    const rep = inc[o.id], sh = ships[o.id] || null;
    const ordered = shipDate(rep.created) || codsIdDate(o.id) || o.live;
    const settled = shipDate(rep.settled), delivered = sh ? shipDate(sh.delivered) : null;
    const exp = delivered ? new Date(delivered.getTime() + delSetFor(ss, sh).mid * codsDay) : new Date(ordered.getTime() + gap.mid * codsDay);
    return { ...o, ordered, settled, delivered, ship: sh, paid: Number(rep.settle) || 0, exp, diff: settled ? Math.round((settled - exp) / codsDay) : null, days: settled ? Math.round((settled - ordered) / codsDay) : null };
  }).sort((a, b) => (b.settled || 0) - (a.settled || 0));
  CODSET.settledCount = list.length;
  const wrap = mk('div', { className: 'vstack' }, mk('h4', { textContent: 'SETTLED COD ORDERS (were pending, TikTok has paid)' }));
  if (!list.length) { wrap.append(mk('p', { className: 'tiny dim', textContent: 'No COD order of the last 45 days is in your uploaded TikTok reports yet.' })); return wrap; }
  // Clean layout (user Dec 24): month buttons (newest month first) + one search box; no wall of chips.
  // The table already groups by settled day. A search looks in every month.
  const F = (CODSET.sfilter = CODSET.sfilter || { q: '', month: null });
  const monthOf = (o) => (o.settled ? codsYmd(o.settled).slice(0, 7) : '');
  const months = [...new Set(list.map(monthOf).filter(Boolean))].sort().reverse();
  if (F.month === null || (F.month && !months.includes(F.month))) F.month = months[0] || '';
  const monthName = (k) => new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const groups = [];
  const pass = (o) => {
    if (F.q) { const q = F.q.toLowerCase(); return [o.username, o.name, o.id, o.ship ? shipArea(o.ship) : '', o.tab, short(o.live)].some((v) => String(v || '').toLowerCase().includes(q)); }
    return !F.month || monthOf(o) === F.month;
  };
  const search = mk('input', { type: 'search', placeholder: 'Search buyer, Order ID, live or area…', value: F.q, className: 'codsSearch' });
  const chips = mk('div', { className: 'vstack codsFilters' }), count = mk('p', { className: 'tiny' }), box = mk('div', { className: 'dashTableWrap' });
  const table = (rows) => codsGroupTable({ rows, keyOf: (o) => (o.settled ? codsYmd(o.settled) : ''), open: sOpen, all: Boolean(F.q) || groups.some(([k]) => F[k]), redraw: () => redraw(),
    head: ['Settled on', 'Orders', 'Amount', 'TikTok paid'], num: [1, 2, 3],
    cells: (k, l) => [k ? codsLabel(l[0].settled) : 'No date', String(l.length), codsPeso(l.reduce((t, o) => t + o.amount, 0)), codsPeso(l.reduce((t, o) => t + o.paid, 0))],
    detailHead: ['Live', 'Buyer', 'Area', 'Order ID', 'Items', 'Amount', 'TikTok paid', 'Delivered', 'Settled', 'Days', 'Expected settlement', 'Difference'], detailNum: [4, 5, 6, 9],
    rowOf: (o) => mk('tr', {},
      td(`${o.tab} · ${short(o.live)}${o.ordered > o.live ? ` · checked out ${short(o.ordered)}` : ''}`, 'codsWrap'), td(`@${o.username}`, 'codsWrap'),
      td(o.ship ? shipArea(o.ship) || '—' : '—', `codsWrap ${o.ship ? '' : 'dim'}`), td(o.id, 'mono'), td(String(o.items), 'num'), td(codsPeso(o.amount), 'num'),
      td(codsPeso(o.paid), `num ${o.paid < 0 ? 'pinkText' : 'okText'}`), td(o.delivered ? short(o.delivered) : o.ship ? '—' : 'not in export', `nowrap ${o.delivered ? '' : 'dim'}`),
      td(short(o.settled), 'nowrap'), td(o.days === null ? '—' : String(o.days), 'num'), td(short(o.exp), 'nowrap'),
      td(o.diff === null ? '—' : o.diff === 0 ? 'on the day' : `${o.diff > 0 ? '+' : ''}${o.diff} day${Math.abs(o.diff) === 1 ? '' : 's'}`, o.diff !== null && Math.abs(o.diff) <= 1 ? 'okText' : 'amberText')) });
  const sOpen = (CODSET.openSet = CODSET.openSet || new Set());
  const redraw = () => {
    const rows = list.filter((o) => pass(o));
    box.replaceChildren(rows.length ? table(rows) : mk('p', { className: 'tiny dim', textContent: 'No order matches these filters.' }));
    const amt = rows.reduce((t, o) => t + o.amount, 0), paid = rows.reduce((t, o) => t + o.paid, 0);
    const where = F.q ? `matching "${F.q}" (all months)` : F.month ? `in ${monthName(F.month)}` : 'in all months';
    count.replaceChildren(mk('b', { textContent: `${codsPlural(rows.length, 'order')} settled ${where} · amount ${codsPeso(amt)} · TikTok paid ${codsPeso(paid)} · fees and shipping ${codsPeso(amt - paid)}` }));
    if (F.q) { const c = mk('button', { type: 'button', className: 'chipBtn', textContent: 'Clear search' }); c.addEventListener('click', () => { F.q = ''; search.value = ''; redraw(); }); count.append(' ', c); }
    const mbtn = (k, label, n) => { const b = mk('button', { type: 'button', className: `codsChip codsBig${!F.q && F.month === k ? ' on' : ''}` }, label, mk('span', { className: 'codsN', textContent: String(n) }));
      b.addEventListener('click', () => { F.month = k; F.q = ''; search.value = ''; redraw(); }); return b; };
    chips.replaceChildren(months.length > 1 || F.q ? mk('div', { className: 'row wrap codsChipRow' }, ...months.map((k) => mbtn(k, monthName(k), list.filter((o) => monthOf(o) === k).length)),
      months.length > 1 ? mbtn('', 'All months', list.length) : '') : '');
  };
  search.addEventListener('input', () => { F.q = search.value.trim(); redraw(); });
  redraw();
  wrap.append(search, chips, count, box);
  return wrap;
}

/** Days from CHECKOUT to delivery (TikTok's "Shipped" is only the courier's pick-up scan), by region and province. */
function codsCoDel() {
  const byRegion = new Map(), byProv = new Map(), byIsl = new Map(), regionOf = new Map(), all = [];
  const add = (m, k, v) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const o of Object.values(shipData().orders)) {
    if (o.province && o.region) regionOf.set(o.province, o.region);
    const c = shipDate(o.created), d = shipDate(o.delivered);
    if (!c || !d) continue;
    const g = Math.round((d - c) / codsDay);
    if (g < 0 || g > 40) continue;
    all.push(g); add(byRegion, o.region, g); add(byProv, o.province, g); add(byIsl, shipIsland(o.region) || 'Other', g);
  }
  return { byRegion, byProv, byIsl, regionOf, all: shipSpread(all) };
}
/** DELIVERY AND SETTLEMENT BY AREA (design C, picked by the user Dec 24), kept SHORT: one line each for Luzon, Visayas
    and Mindanao; click a line to open its regions (or provinces). Counted from checkout; TikTok pays delivery + 3 days. */
function renderAreaCharts(mk) {
  const cd = codsCoDel();
  if (!cd.all) return [mk('h4', { textContent: 'DELIVERY AND SETTLEMENT BY AREA' }), mk('p', { className: 'tiny dim', textContent: 'No delivered orders yet. Upload the Orders export (Seller Center → Orders → Manage orders → All → Export) to learn how long each area takes.' })];
  const W = codsWait();
  const by = CODSET.chartBy || 'region';
  const all = !!CODSET.chartAll;
  const open = (CODSET.openIsl = CODSET.openIsl || new Set());
  const t = codsToday();
  const day = (n) => codsLabel(new Date(t.getTime() + n * codsDay)).replace(/^\w+, /, '');
  const dCol = (v) => (v <= 2 ? '#34d399' : v <= 3 ? '#a3e635' : v <= 5 ? '#fbbf24' : '#fb7185');
  const pill = (v, col) => mk('span', { className: 'codsPill', style: `background:${col}`, textContent: codsPlural(v, 'day') });
  const cells = (name, d, cls, extra) => mk('tr', { className: cls },
    mk('td', { className: 'codsWrap' }, ...name),
    mk('td', { className: 'nowrap' }, pill(d.mid, dCol(d.mid)), mk('span', { className: 'dim tiny', textContent: ` ${d.early}–${d.late} for most` })),
    mk('td', { className: 'nowrap' }, `~${day(d.mid)} `, mk('span', { className: 'dim tiny', textContent: `(${day(d.early)}–${day(d.late)})` })),
    mk('td', { className: 'nowrap' }, pill(d.mid + W.mid, dCol(d.mid)), mk('span', { className: 'tiny', textContent: ` ~${day(d.mid + W.mid)}` })),
    mk('td', { className: 'num dim', textContent: `${d.n}${extra || ''}` }));
  const body = [];
  for (const isl of ['Luzon', 'Visayas', 'Mindanao', 'Other']) {
    const v = cd.byIsl.get(isl);
    if (!v) continue;
    const isOpen = open.has(isl);
    const head = cells([mk('b', { textContent: `${isOpen ? '▾' : '▸'} ${isl === 'Other' ? 'Unknown area' : isl}` })], shipSpread(v), 'codsIslRow');
    head.addEventListener('click', () => { isOpen ? open.delete(isl) : open.add(isl); renderCodSettle(); });
    body.push(head);
    if (!isOpen) continue;
    const src = by === 'region' ? cd.byRegion : cd.byProv;
    const kids = [...src].map(([k, list]) => ({ k, d: shipSpread(list), region: by === 'region' ? k : cd.regionOf.get(k) || '' }))
      .filter((r) => (shipIsland(r.region) || 'Other') === isl && (all || r.d.n >= 3)).sort((x, y) => x.d.mid - y.d.mid || y.d.n - x.d.n);
    for (const r of kids) body.push(cells([mk('span', { className: 'codsSub', textContent: r.k }), by === 'province' && r.region ? mk('span', { className: 'dim tiny', textContent: ` · ${r.region}` }) : ''], r.d, r.d.n < 3 ? 'codsFew' : '', r.d.n < 3 ? ' · few' : ''));
  }
  const chip = (label, on, fn) => { const b = mk('button', { type: 'button', className: `codsChip${on ? ' on' : ''}`, textContent: label }); b.addEventListener('click', fn); return b; };
  const a = cd.all;
  return [mk('h4', { textContent: 'DELIVERY AND SETTLEMENT BY AREA' }),
    mk('p', { className: 'tiny', textContent: `Counted from checkout. All areas: the buyer receives usually ${codsPlural(a.mid, 'day')} after checkout (${a.early}–${a.late} for most). TikTok pays an estimated ${codsPlural(W.mid, 'day')} after delivery (late only after ${codsPlural(W.late, 'day')}). Click Luzon, Visayas or Mindanao to see its areas.` }),
    mk('div', { className: 'row wrap codsChipRow' }, mk('span', { className: 'tiny dim codsChipLabel', textContent: 'Open shows' }),
      chip('Regions', by === 'region', () => { CODSET.chartBy = 'region'; renderCodSettle(); }), chip('Provinces', by === 'province', () => { CODSET.chartBy = 'province'; renderCodSettle(); }),
      chip('Include areas with few orders', all, () => { CODSET.chartAll = !all; renderCodSettle(); })),
    mk('div', { className: 'dashTableWrap' }, mk('table', { className: 'dashTable incTable codsTable codsAreaTable' },
      mk('thead', {}, mk('tr', {}, ...['Area', 'Delivery (after checkout)', 'If checked out today, arrives', `TikTok pays (delivery + ${W.mid} days)`, 'Orders'].map((h, i) => mk('th', { className: i === 4 ? 'num' : '', textContent: h })))),
      mk('tbody', {}, ...body)))];
}
/** ESTIMATED DELIVERY FOR A BUYER: type the province, region or Order ID; pick a chip (no dropdown). */
function renderBuyerAsk(mk) {
  const cd = codsCoDel();
  if (!cd.all) return [];
  const stats = shipStats();
  const names = [...[...cd.byProv.keys()].map((k) => ({ k, type: 'province', n: cd.byProv.get(k).length })), ...[...cd.byRegion.keys()].map((k) => ({ k, type: 'region', n: cd.byRegion.get(k).length }))];
  const input = mk('input', { type: 'search', className: 'codsSearch', placeholder: 'Type the buyer\u2019s province, region or Order ID…', value: CODSET.ask || '' });
  const chips = mk('div', { className: 'row wrap codsChipRow' });
  const ans = mk('p', { className: 'tiny' });
  const t = codsToday();
  const lab = (d) => codsLabel(d);
  const sh0 = (d) => lab(d).replace(/^\w+, /, '');
  const sayArea = (k, type) => {
    const src = type === 'province' ? cd.byProv : cd.byRegion;
    let list = src.get(k) || [], from = k;
    if (list.length < 3 && type === 'province') { const reg = cd.regionOf.get(k); if (reg && (cd.byRegion.get(reg) || []).length >= 3) { list = cd.byRegion.get(reg); from = `${reg} (few orders in ${k})`; } }
    if (list.length < 3) { const isl = shipIsland(type === 'region' ? k : cd.regionOf.get(k)); if (isl && cd.byIsl.get(isl)) { list = cd.byIsl.get(isl); from = `${isl} (few orders in ${k})`; } }
    const d = shipSpread(list);
    if (!d) { ans.textContent = 'Not enough delivered orders yet.'; return; }
    const at = (n) => new Date(t.getTime() + n * codsDay);
    ans.className = 'tiny okText';
    ans.textContent = `${k}: if the buyer checks out today, the parcel arrives ${lab(at(d.early))} to ${lab(at(d.late))} (usually ${lab(at(d.mid))}), from ${codsPlural(d.n, 'delivered order')} in ${from}. Message: "Estimated delivery po ng parcel ninyo ay ${sh0(at(d.early))} hanggang ${sh0(at(d.late))}. Salamat po!"`;
  };
  const sayOrder = (id) => {
    const sh = shipData().orders[id];
    if (!sh) { ans.className = 'tiny dim'; ans.textContent = 'That Order ID is not in the uploaded Orders export.'; return; }
    if (sh.delivered) { ans.className = 'tiny okText'; ans.textContent = `Delivered on ${lab(shipDate(sh.delivered))} (${shipArea(sh) || 'area unknown'}).`; return; }
    const sp = shipAreaSpread(stats, sh);
    if (!sp) { ans.textContent = 'Not enough delivered orders yet.'; return; }
    const base = sh.shipped ? shipDate(sh.shipped) : new Date(t.getTime() + stats.toShip.mid * codsDay);
    const at = (n) => new Date(base.getTime() + n * codsDay);
    ans.className = 'tiny okText';
    ans.textContent = `${shipArea(sh) || 'Area unknown'} · ${sh.shipped ? `shipped ${lab(base)}` : 'not shipped yet'}. Estimated delivery: ${lab(at(sp.early))} to ${lab(at(sp.late))} (usually ${lab(at(sp.mid))}). Message: "Estimated delivery po ng parcel ninyo ay ${sh0(at(sp.early))} hanggang ${sh0(at(sp.late))}. Salamat po!"`;
  };
  const update = () => {
    const q = input.value.trim(); CODSET.ask = q;
    const id = q.replace(/\D/g, '');
    chips.replaceChildren(); ans.textContent = '';
    if (/^\d{15,}$/.test(id)) { sayOrder(id); return; }
    if (q.length < 2) { ans.className = 'tiny dim'; ans.textContent = 'Type at least 2 letters, then click the area.'; return; }
    const hits = names.filter((x) => x.k.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.n - a.n).slice(0, 10);
    if (!hits.length) { ans.className = 'tiny dim'; ans.textContent = 'No delivered orders in an area with that name yet.'; return; }
    chips.replaceChildren(...hits.map((x) => { const b = mk('button', { type: 'button', className: 'codsChip' }, x.type === 'province' && cd.regionOf.get(x.k) ? `${x.k} · ${cd.regionOf.get(x.k)}` : x.k, mk('span', { className: 'codsN', textContent: String(x.n) }));
      b.addEventListener('click', () => { chips.querySelectorAll('.codsChip').forEach((c) => c.classList.remove('on')); b.classList.add('on'); sayArea(x.k, x.type); }); return b; }));
    if (hits.length === 1) { chips.firstChild.classList.add('on'); sayArea(hits[0].k, hits[0].type); }
  };
  input.addEventListener('input', update);
  update();
  return [mk('h4', { textContent: 'ESTIMATED DELIVERY FOR A BUYER' }), mk('p', { className: 'dim tiny', textContent: 'For buyers who ask when their parcel will arrive.' }), input, chips, ans];
}
/** One short line about the settlement record (full record stays saved on this laptop). */
function renderSettleLine(mk) {
  const ss = settleStats();
  const rows = ss.done.filter((o) => shipDate(o.delivered));
  if (!rows.length) return [];
  const W = codsWait();
  const diffs = rows.map((o) => Math.round((shipDate(o.settled) - shipDate(o.delivered)) / codsDay) - W.mid);
  const near = diffs.filter((x) => Math.abs(x) <= 1).length, after = diffs.filter((x) => x > 1).length;
  return [mk('p', { className: 'tiny dim', textContent: `Settlement record on this laptop: ${codsPlural(rows.length, 'settled order')} with a delivery date. ${near} were paid within 1 day of delivery + ${W.mid} days, ${after} later than that (TikTok often pays one shop 7–8 days after delivery).` })];
}

/** DELIVERY TIME BY AREA + the estimate to give a buyer who asks "kailan darating?". */
function renderShipReport(mk, td) {
  const stats = shipStats();
  const out = [mk('h4', { textContent: 'DELIVERY TIME BY AREA (from your TikTok Orders export)' })];
  if (!stats.all) {
    out.push(mk('p', { className: 'tiny dim', textContent: 'No delivered orders yet. Upload the Orders export (Seller Center → Orders → Manage orders → All → Export, last 60 days) to learn how long each area takes.' }));
    return out;
  }
  const a = stats.all, t = stats.toShip;
  out.push(mk('p', { className: 'tiny', textContent: `All areas (${a.n} delivered orders): usually ${a.mid} days from shipping to delivery, ${a.early}–${a.late} days for most, longest ${a.max}. Shipped about ${t.mid} day${t.mid === 1 ? '' : 's'} after the order. TikTok settles COD 3 days after delivery.` }));
  const table = (rows, label) => mk('table', { className: 'dashTable incTable codsTable' },
    mk('thead', {}, mk('tr', {}, ...[label, 'Delivered', 'Usual days', 'Most', 'Longest', 'If shipped today, arrives'].map((h, i) => mk('th', { className: i && i < 5 ? 'num' : '', textContent: h })))),
    mk('tbody', {}, ...rows.map((r) => mk('tr', {}, td(`${r.area}${r.region && r.region !== r.area && label === 'Province' ? ` · ${r.region}` : ''}`, 'codsWrap'), td(String(r.n), 'num'), td(String(r.mid), 'num'),
      td(`${r.early}–${r.late}`, 'num'), td(String(r.max), 'num'), td(shipArrive(r), 'nowrap')))));
  out.push(mk('div', { className: 'codsTwo' },
    mk('div', { className: 'dashTableWrap' }, table(stats.regions, 'Region')),
    mk('div', { className: 'dashTableWrap' }, table(stats.provinces.filter((r) => r.n >= 2), 'Province'))));
  // Quick answer for a buyer: pick the area (or type the order ID).
  const pick = mk('select', { id: 'codsAreaPick' }, mk('option', { value: '', textContent: 'Pick the buyer\u2019s province or region…' }),
    ...stats.provinces.map((r) => mk('option', { value: `p:${r.area}`, textContent: `${r.area} (province)` })),
    ...stats.regions.map((r) => mk('option', { value: `r:${r.area}`, textContent: `${r.area} (region)` })));
  const order = mk('input', { id: 'codsOrderAsk', placeholder: 'or paste the Order ID', className: 'mono' });
  const ans = mk('p', { id: 'codsAnswer', className: 'tiny' });
  const answer = () => {
    const id = order.value.replace(/\D/g, '');
    const sh = id && shipData().orders[id];
    let o = sh || (pick.value.startsWith('p:') ? { province: pick.value.slice(2) } : pick.value.startsWith('r:') ? { region: pick.value.slice(2) } : null);
    if (!o) { ans.textContent = id ? 'That Order ID is not in the uploaded Orders export.' : ''; return; }
    if (sh?.delivered) { ans.className = 'tiny okText'; ans.textContent = `Delivered on ${codsLabel(shipDate(sh.delivered))} (${shipArea(sh) || 'area unknown'}).`; return; }
    const sp = shipAreaSpread(stats, o);
    if (!sp) { ans.textContent = 'Not enough delivered orders yet.'; return; }
    const base = sh?.shipped ? shipDate(sh.shipped) : new Date(codsToday().getTime() + (sh ? 0 : stats.toShip.mid) * codsDay);
    const plus = (n) => codsLabel(new Date(base.getTime() + n * codsDay));
    ans.className = 'tiny okText';
    ans.textContent = `${sh ? `${shipArea(sh) || 'Area unknown'} · ${sh.shipped ? `shipped ${codsLabel(base)}` : 'not shipped yet'}. ` : ''}Estimated delivery: ${plus(sp.early)} to ${plus(sp.late)} (usually ${plus(sp.mid)}), ${sp.few ? `, ${sp.from}` : `, from ${sp.n} delivered orders in ${sp.from}`}.`
      + ` Message: "Estimated delivery po ng parcel ninyo ay ${plus(sp.early).replace(/^\w+, /, '')} hanggang ${plus(sp.late).replace(/^\w+, /, '')}. Salamat po!"`;
  };
  pick.addEventListener('change', () => { order.value = ''; answer(); });
  order.addEventListener('input', () => { if (order.value) pick.value = ''; answer(); });
  out.push(mk('h4', { textContent: 'ESTIMATED DELIVERY FOR A BUYER' }), mk('div', { className: 'row wrap' }, pick, order), ans);
  return out;
}
/** SETTLEMENT BY AREA (real days) + EXPECTED VS ACTUAL for settled orders, from the record kept on this laptop. */
function renderSettleRecord(mk, td) {
  const ss = settleStats();
  const out = [mk('h4', { textContent: 'SETTLEMENT BY AREA (real dates from your TikTok reports)' })];
  if (!ss.done.length) {
    out.push(mk('p', { className: 'tiny dim', textContent: 'No settled order of the Orders export yet. Each time you upload an Orders export and an income report, the real shipped, delivered and settled dates of every order are kept here by area, and the expected dates above use them once an area has 3 or more orders.' }));
    return out;
  }
  const a = ss.all;
  const f = (x) => (x ? `${x.mid} days (${x.early}–${x.late}) · ${codsPlural(x.n, 'order')}` : '—');
  out.push(mk('p', { className: 'tiny', textContent: `All areas: shipped → delivered ${f(a.shipDel)}; delivered → settled ${f(a.delSet)}; checkout → settled ${f(a.coSet)}. ${codsPlural(ss.done.length, 'settled order')} recorded on this laptop. An area's own numbers are used once it has 3 or more orders.` }));
  const cell = (x) => (x ? `${x.mid} (${x.early}–${x.late})` : '—');
  const n = (r) => Math.max(r.shipDel?.n || 0, r.delSet?.n || 0, r.coSet?.n || 0);
  const table = (rows, label) => mk('table', { className: 'dashTable incTable codsTable' },
    mk('thead', {}, mk('tr', {}, ...[label, 'Orders', 'Shipped → delivered', 'Delivered → settled', 'Checkout → settled'].map((h, i) => mk('th', { className: i ? 'num' : '', textContent: h })))),
    mk('tbody', {}, ...rows.map((r) => mk('tr', {}, td(`${r.area}${r.region && r.region !== r.area && label === 'Province' ? ` · ${r.region}` : ''}`, 'codsWrap'),
      td(String(n(r)), 'num'), td(cell(r.shipDel), 'num'), td(cell(r.delSet), 'num'), td(cell(r.coSet), 'num')))));
  out.push(mk('div', { className: 'codsTwo' }, mk('div', { className: 'dashTableWrap' }, table(ss.regions, 'Region')), mk('div', { className: 'dashTableWrap' }, table(ss.provinces, 'Province'))));
  // How close the estimate was: what the app would expect from the delivered day vs the real settled day.
  const rows = ss.done.filter((o) => shipDate(o.delivered)).map((o) => {
    const ds = delSetFor(ss, o);
    const exp = new Date(shipDate(o.delivered).getTime() + ds.mid * codsDay);
    const act = shipDate(o.settled);
    return { o, exp, act, diff: Math.round((act - exp) / codsDay) };
  }).sort((x, y) => y.act - x.act);
  if (rows.length) {
    const within = rows.filter((r) => Math.abs(r.diff) <= 1).length;
    const short = (d) => codsLabel(d).replace(/^\w+, /, '');
    out.push(mk('h4', { textContent: 'EXPECTED VS ACTUAL (settled orders)' }),
      mk('p', { className: 'tiny', textContent: `${within} of ${rows.length} settled within 1 day of the expected settlement date (${Math.round(within / rows.length * 100)}%).` }),
      mk('div', { className: 'dashTableWrap codsScroll' }, mk('table', { className: 'dashTable incTable codsTable' },
        mk('thead', {}, mk('tr', {}, ...['Order ID', 'Buyer', 'Area', 'Shipped', 'Delivered', 'Expected settlement', 'Settled', 'Difference'].map((h) => mk('th', { textContent: h })))),
        mk('tbody', {}, ...rows.slice(0, 60).map((r) => mk('tr', {}, td(r.o.id, 'mono'), td(r.o.user || '', 'tiny'), td(shipArea(r.o) || '—', 'codsWrap'),
          td(r.o.shipped ? short(shipDate(r.o.shipped)) : '—', 'nowrap'), td(short(shipDate(r.o.delivered)), 'nowrap'), td(short(r.exp), 'nowrap'), td(short(r.act), 'nowrap'),
          td(r.diff === 0 ? 'on the day' : `${r.diff > 0 ? '+' : ''}${r.diff} day${Math.abs(r.diff) === 1 ? '' : 's'}`, Math.abs(r.diff) <= 1 ? 'okText' : 'amberText')))))));
  }
  return out;
}
/** "Dec 26–Dec 29" for an area if the parcel ships today. */
function shipArrive(r) {
  const t = codsToday();
  const f = (n) => codsLabel(new Date(t.getTime() + n * codsDay)).replace(/^\w+, /, '');
  return `${f(r.early)}–${f(r.late)}`;
}

function codSettleText() {
  const { list, gap, today } = codSettleOrders();
  if (!list.length) return '';
  const next = codSettleNext(list, gap, today);
  const lines = [`PENDING COD REPORT · ${codsLabel(today)}`,
    `Usual settlement: ${gap.mid} days after the order (${gap.early}-${gap.late} days)${gap.learned ? `, from ${gap.n} orders in the TikTok reports` : ''}.`,
    gap.newest ? `Newest settlement in the uploaded reports: ${codsLabel(gap.newest)}.` : '',
    next ? `NEXT TIKTOK REPORT TO EXTRACT: ${next.date <= today ? 'TODAY' : codsLabel(next.date)}` : '',
    `Pending: ${codsPlural(list.length, 'order')}, ${codsPeso(list.reduce((t, o) => t + o.amount, 0))}`, ''];
  let day = '';
  for (const o of list) {
    if (codsYmd(o.mid) !== day) { day = codsYmd(o.mid); lines.push(`Expected ${codsLabel(o.mid)}:`); }
    const dl = !o.ship ? '' : o.deliv?.done ? ` · delivered ${codsLabel(o.deliv.date)}` : o.deliv ? ` · arrives ~${codsLabel(o.deliv.date)}` : '';
    lines.push(`  @${o.username} · ${o.id} · live ${o.tab}${o.ship && shipArea(o.ship) ? ` · ${shipArea(o.ship)}` : ''} · ${codsPlural(o.items, 'item')} · ${codsPeso(o.amount)}${dl} · ${CODS_STATUS[o.status][0]}`);
  }
  const st = shipStats();
  if (st.all) {
    lines.push('', `DELIVERY TIME (shipped to delivered, ${st.all.n} orders): usually ${st.all.mid} days, ${st.all.early}-${st.all.late} for most.`);
    for (const r of st.regions) lines.push(`  ${r.area}: ${r.mid} days (${r.early}-${r.late}), ${codsPlural(r.n, 'order')}`);
  }
  return lines.filter((l, i) => l || i > 4).join('\n');
}

function codSettleCsv() {
  const { list } = codSettleOrders();
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Live tab', 'Live date', 'Username', 'Name', 'Order ID', 'Region', 'Province', 'City', 'Courier', 'Tracking ID', 'Shipped', 'Delivered', 'Estimated delivery', 'Items', 'Amount', 'Days since checkout', 'Expected settlement', 'Earliest', 'Latest', 'Status'];
  const body = list.map((o) => [o.tab, codsYmd(o.live), o.username, o.name, `'${o.id}`, o.ship?.region, o.ship?.province, o.ship?.city, o.ship?.courier, o.ship?.tracking ? `'${o.ship.tracking}` : '', o.ship?.shipped, o.ship?.delivered, o.deliv && !o.deliv.done ? codsYmd(o.deliv.date) : '', o.items, o.amount, o.days, codsYmd(o.mid), codsYmd(o.early), codsYmd(o.late), CODS_STATUS[o.status][0]]);
  return [head, ...body].map((r) => r.map(q).join(',')).join('\r\n');
}

(function setupCodSettle() {
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  on('codSetCheck', () => loadCodSettle());
  // Upload button for the Orders export, and a status line under it (added here, so index.html stays the same).
  const copyBtn = document.getElementById('codSetCopy');
  if (copyBtn && !document.getElementById('codShipBtn')) {
    const input = Object.assign(document.createElement('input'), { type: 'file', id: 'codShipFile', accept: '.xlsx,.csv', multiple: true, hidden: true });
    const btn = codsEl('button', { type: 'button', className: 'chipBtn amber', id: 'codShipBtn', title: 'Seller Center → Orders → Manage orders → All → Export (last 60 days). Address and delivery dates stay on this laptop.' }, 'Upload Orders export');
    btn.prepend(Object.assign(document.createElement('i'), {})); btn.firstChild.setAttribute('data-lucide', 'truck');
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', async (e) => { for (const f of e.target.files) await uploadShip(f); e.target.value = ''; });
    copyBtn.before(btn, input);
    const st = codsEl('p', { id: 'codShipStatus', className: 'dim tiny' });
    const last = shipData().uploads[0];
    if (last) st.textContent = `Last Orders export: ${last.name} · ${new Date(last.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${codsPlural(Object.keys(shipData().orders).length, 'order')} saved on this laptop.`;
    document.getElementById('codSetStatus')?.after(st);
    try { window.lucide?.createIcons({ attrs: { width: 14, height: 14 } }); } catch { /* icons are optional */ }
  }
  if (!document.getElementById('codsStyle')) document.head.append(codsEl('style', { id: 'codsStyle', textContent:
    '#codSetModal{position:static;inset:auto;z-index:auto;display:block;padding:18px 16px 40px;background:none;backdrop-filter:none;overflow:visible}#codSetModal[hidden]{display:none}'
    + '#codSetModal .sheet{width:100%;max-width:1400px;max-height:none;margin:0 auto;overflow:visible}#codSetModal .sheetBody{overflow:visible;gap:16px}#codSetModal .dashTableWrap{max-height:none}'
    + 'body:has(#codSetModal:not([hidden])) main.page,body:has(#codSetModal:not([hidden])) #dashModal{display:none}'
    + '#codSetCard .codsTable{table-layout:auto;width:100%}#codSetCard .codsWrap{white-space:normal;word-break:break-word;min-width:120px}'
    + '#codSetCard .nowrap{white-space:nowrap}#codSetCard .dashTableWrap{max-width:100%;overflow-x:auto}'
    + '#codSetCard .codsTwo{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:12px}'
    + '#codSetCard h4{margin:14px 0 6px}#codSetCard select,#codSetCard input{min-width:240px}'
    + '#codSetCard .codsSearch{width:100%;max-width:420px;margin-bottom:6px}#codSetCard .codsFilters{gap:4px;margin-bottom:6px}'
    + '#codSetCard .codsChipRow{gap:4px;align-items:center}#codSetCard .codsChipLabel{min-width:130px}'
    + '#codSetCard .codsChip{border:1px solid rgba(148,163,184,.35);background:transparent;color:inherit;border-radius:999px;padding:3px 10px;font-size:12px;cursor:pointer}'
    + '#codSetCard .codsChip.on{background:rgba(34,211,238,.18);border-color:rgba(34,211,238,.8);color:#67e8f9;font-weight:600}'
    + '#codSetCard .codsScroll{max-height:420px;overflow-y:auto}#codSetCard .codsDayRow{cursor:pointer}#codSetCard .codsDayRow:hover td{background:rgba(34,211,238,.06)}'
    + '#codSetCard .codsDayRow.on td{background:rgba(34,211,238,.16)}#codSetCard .cyanText{color:#67e8f9}'
    + '#codSetCard .codsN{margin-left:6px;padding:0 6px;border-radius:999px;background:rgba(148,163,184,.18);font-size:11px}#codSetCard .codsChip.on .codsN{background:rgba(34,211,238,.25)}'
    + '#codSetCard .codsPill{display:inline-block;min-width:70px;text-align:center;border-radius:999px;padding:2px 10px;font-weight:700;color:#0b1017}'
    + '#codSetCard .codsAreaTable tr.codsIsl td{background:rgba(148,163,184,.07);font-weight:700;font-size:11px;letter-spacing:.08em;padding-top:7px;padding-bottom:7px}'
    + '#codSetCard .codsAreaTable tr.codsFew{opacity:.5}#codSetCard .codsLegend{display:inline-flex;gap:12px;margin-left:12px;font-size:12px;color:#94a3b8}'
    + '#codSetCard .codsLegend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px}'
    + '#incHoldCard .codsChip{border:1px solid rgba(251,191,36,.45);background:rgba(251,191,36,.08);color:inherit;border-radius:999px;padding:3px 10px;font-size:12px}#incHoldCard .codsN{margin-left:6px;padding:0 6px;border-radius:999px;background:rgba(148,163,184,.18);font-size:11px}#incHoldCard .mono{font-family:ui-monospace,Consolas,monospace}'
    + '#codSetCard tr.codsIslRow{cursor:pointer}#codSetCard tr.codsIslRow td{background:rgba(148,163,184,.06)}#codSetCard tr.codsIslRow:hover td{background:rgba(34,211,238,.08)}#codSetCard .codsSub{padding-left:18px}'
    + '#codSetCard tr.codsGrpRow,#incHoldCard tr.codsGrpRow{cursor:pointer}#codSetCard tr.codsGrpRow td,#incHoldCard tr.codsGrpRow td{background:rgba(148,163,184,.07);padding-top:9px;padding-bottom:9px}#codSetCard tr.codsGrpRow:hover td,#incHoldCard tr.codsGrpRow:hover td{background:rgba(34,211,238,.09)}'
    + '#codSetCard tr.codsGrpRow.on td,#incHoldCard tr.codsGrpRow.on td{background:rgba(34,211,238,.12)}#codSetCard .codsArrow,#incHoldCard .codsArrow{display:inline-block;width:14px;color:#67e8f9}#codSetCard tr.codsGrpDetail>td,#incHoldCard tr.codsGrpDetail>td{padding:4px 0 12px 18px;background:transparent}'
    + '#codSetCard .codsSwitch{margin:14px 0 2px}#codSetCard .codsBig{font-size:14px;padding:6px 18px;font-weight:600}' }));
  on('codSetCopy', async () => {
    const text = codSettleText();
    if (!text) { if (typeof toast === 'function') toast('Nothing to copy', 'Click Check pending COD first.', 'info'); return; }
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard refused */ }
    if (typeof toast === 'function') toast('Copied the pending COD report', 'Paste it anywhere.');
  });
  on('codSetExport', () => {
    if (!CODSET.rows.length) { if (typeof toast === 'function') toast('Nothing to export', 'Click Check pending COD first.', 'info'); return; }
    const blob = new Blob(['\ufeff' + codSettleCsv()], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `pending-cod-${codsYmd(codsToday())}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  // Its own window (button "Pending COD" next to "TikTok report"). Reads by itself each time it opens (at most once
  // every 2 minutes), and redraws after a new income report upload.
  const modal = document.getElementById('codSetModal') || document.getElementById('incomeModal');
  const openBtn = document.getElementById('codSetOpen');
  if (openBtn && modal) {
    openBtn.addEventListener('click', () => {
      if (modal.nextElementSibling) document.body.append(modal); // on top of the dashboard it is opened from
      modal.hidden = false;
    });
    modal.querySelector('[data-close]')?.addEventListener('click', (e) => { e.stopPropagation(); modal.hidden = true; });
  }
  if (modal) new MutationObserver(() => {
    if (!modal.hidden && !CODSET.loading && Date.now() - CODSET.at > 120000) loadCodSettle();
    else if (!modal.hidden) renderCodSettle();
  }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  if (typeof refreshDashWithIncome === 'function') {
    const before = refreshDashWithIncome;
    refreshDashWithIncome = function (...args) { const out = before.apply(this, args); if (CODSET.at) { loadCodSettle(); } return out; };
  }
})();
holdSetup();
