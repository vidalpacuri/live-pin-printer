/* ---------- TikTok income report: upload the Seller Center file, get the money report ---------- */
// Seller Center → Finance → Income → Export gives an .xlsx (or .csv) whose "Order details" sheet has one
// row per settled order and per adjustment (such as withholding tax). The app reads it, keeps every order
// on this laptop (an order uploaded again replaces the old copy, so nothing is counted twice), and:
//   - RTS loss: an order that was refunded and settled below zero (the whole negative settlement)
//   - Extra shipping: the "Seller shipping fee" of the other orders
//   - Tax & adjustments: "Withholding tax" and other adjustment rows
// These replace the hand-typed temporary amounts in the dashboard's deductions. Orders the report does not
// have yet still use the RTS FEE / EXTRA SHIPPING FEE typed in the OVERALL tab. The Google Sheet is not changed.

var INCOME = { data: null, names: {}, namesFor: '', month: '', sheetRts: {} };
const INCOME_KEY = 'mymp_tiktok_income';
// One shop can have several TikTok accounts. Each upload is tagged with its account (picked before uploading),
// so the report shows them one by one or all together (All accounts).
const INC_ACCOUNTS = ['MAIN', 'SECOND', 'THIRD'];
const incAcctName = (a) => (a ? `${a[0]}${a.slice(1).toLowerCase()} account` : 'Account not set');
/** The account a file name points to, such as "MAIN income_….xlsx" or "income 3rd.xlsx". */
function incAccountFromName(name) {
  const n = String(name || '').toUpperCase();
  const has = (w) => new RegExp(`(^|[^A-Z0-9])(${w})(?![A-Z0-9])`).test(n); // "MAIN_income", "income-3rd" too
  if (has('THIRD|3RD|III')) return 'THIRD';
  if (has('SECOND|2ND|II')) return 'SECOND';
  if (has('MAIN|FIRST|1ST')) return 'MAIN';
  return '';
}
/** The report's orders for the account picked in the report window (All accounts: every order). */
function incOrdersView() {
  const all = Object.values(incomeData().orders);
  const a = INCOME.account || '';
  return a ? all.filter((o) => (o.account || '') === (a === 'none' ? '' : a)) : all;
}

function incomeData() {
  if (!INCOME.data) {
    INCOME.data = load(INCOME_KEY, null) || { orders: {}, uploads: [] };
    INCOME.data.orders = INCOME.data.orders || {};
    INCOME.data.uploads = INCOME.data.uploads || [];
  }
  return INCOME.data;
}
function saveIncome() { store(INCOME_KEY, incomeData()); }

/* ---------- reading the file ---------- */

/** The files inside an .xlsx (a zip), read with the browser's own unzip. */
function openZip(buffer) {
  const dv = new DataView(buffer);
  let end = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This is not an Excel file.');
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  const files = new Map();
  const utf8 = new TextDecoder();
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true);
    const note = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    files.set(utf8.decode(new Uint8Array(buffer, p + 46, nameLen)), { method, size, local });
    p += 46 + nameLen + extra + note;
  }
  return {
    has: (name) => files.has(name),
    async text(name) {
      const f = files.get(name);
      if (!f) return null;
      const start = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
      const bytes = new Uint8Array(buffer, start, f.size);
      if (f.method === 0) return utf8.decode(bytes);
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    },
  };
}

const xmlDoc = (text) => new DOMParser().parseFromString(text, 'application/xml');
const byTag = (node, tag) => [...node.getElementsByTagName(tag)];
function colIndex(ref) {
  const letters = String(ref).match(/^[A-Z]+/)?.[0] || 'A';
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

/** Every sheet of an .xlsx as rows of text: { name, rows }. */
async function readXlsx(buffer) {
  const zip = openZip(buffer);
  const shared = [];
  const ss = await zip.text('xl/sharedStrings.xml');
  if (ss) for (const si of byTag(xmlDoc(ss), 'si')) shared.push(byTag(si, 't').map((t) => t.textContent).join(''));
  const book = xmlDoc(await zip.text('xl/workbook.xml'));
  const rels = xmlDoc((await zip.text('xl/_rels/workbook.xml.rels')) || '<Relationships/>');
  const target = {};
  for (const r of byTag(rels, 'Relationship')) target[r.getAttribute('Id')] = r.getAttribute('Target');
  const sheets = [];
  for (const s of byTag(book, 'sheet')) {
    const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let path = target[rid] || '';
    path = path.startsWith('/') ? path.slice(1) : `xl/${path.replace(/^\.\//, '')}`;
    const text = await zip.text(path);
    if (!text) continue;
    const rows = [];
    // The To Ship export writes every cell in its own <row>, with the same row number: those are put back together.
    let out = [], lastRow = null;
    for (const row of byTag(xmlDoc(text), 'row')) {
      const number = row.getAttribute('r');
      const joined = number !== null && number === lastRow;
      if (!joined) out = [];
      lastRow = number;
      for (const c of byTag(row, 'c')) {
        const type = c.getAttribute('t');
        const v = byTag(c, 'v')[0]?.textContent ?? '';
        const value = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? byTag(c, 't').map((t) => t.textContent).join('') : v;
        out[colIndex(c.getAttribute('r'))] = value;
      }
      if (joined) rows.pop();
      rows.push(Array.from(out, (x) => (x === undefined ? '' : String(x))));
    }
    sheets.push({ name: s.getAttribute('name'), rows });
  }
  return sheets;
}

function readCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return [{ name: 'csv', rows }];
}

// TikTok's fee columns (Seller shipping fee is shown on its own, as extra shipping).
const FEE_NAMES = ['TikTok Shop commission fee', 'Transaction fee', 'Shipping service fee', 'Order processing fee', 'Seller growth fee',
  'Affiliate Commission', 'Affiliate partner commission', 'Affiliate Shop Ads commission', 'TikTok Shop Partner commission', 'LIVE Specials service fee',
  'Voucher Xtra service fee', 'Flash Sale service fee', 'SFP service fee', 'Bonus cashback service fee', 'Pre-order service fee', 'Campaign resource fee',
  'EAMS Program service fee', 'TikTok PayLater program fee', 'Credit card installment service fee', 'GST'];
const money2 = (v) => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
const r2i = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** The orders and adjustments of the report's "Order details" sheet. */
function incomeRows(sheets) {
  const sheet = sheets.find((s) => /order details/i.test(s.name) && s.rows.length)
    || sheets.find((s) => s.rows.some((r) => r.includes('Order/Adjustment ID')));
  if (!sheet) throw new Error('No "Order details" in this file. Download it from Seller Center → Finance → Income → Export.');
  const h = sheet.rows.findIndex((r) => r.includes('Order/Adjustment ID'));
  const head = sheet.rows[h].map((x) => String(x).trim());
  const col = (name) => head.indexOf(name);
  const need = ['Order/Adjustment ID', 'Transaction type', 'Total settlement amount'];
  const missing = need.filter((n) => col(n) < 0);
  if (missing.length) throw new Error(`The file has no ${missing.join(', ')} column.`);
  const get = (r, name) => (col(name) >= 0 ? String(r[col(name)] ?? '').trim() : '');
  const out = [];
  for (const r of sheet.rows.slice(h + 1)) {
    const id = get(r, 'Order/Adjustment ID');
    if (!id) continue;
    const totalFees = money2(get(r, 'Total Fees'));
    const sellerShip = money2(get(r, 'Seller shipping fee'));
    out.push({
      id,
      type: get(r, 'Transaction type'),
      created: get(r, 'Order created time').slice(0, 10),
      settled: get(r, 'Order settled time').slice(0, 10),
      settle: money2(get(r, 'Total settlement amount')),
      sales: money2(get(r, 'Subtotal after seller discounts')),
      refund: money2(get(r, 'Refund subtotal after seller discounts')),
      fees: r2i(totalFees - sellerShip), // TikTok fees without the seller shipping fee (shown on its own)
      // Each TikTok fee on its own, for the fee breakdown (only the ones that are not ₱0).
      feeParts: Object.fromEntries(FEE_NAMES.map((n) => [n, money2(get(r, n))]).filter(([, x]) => x)),
      ship: sellerShip,
      actualShip: money2(get(r, 'Actual shipping fee')), // shipped: a full refund after this is a return (RTS)
      returnShip: money2(get(r, 'Actual return shipping fee')),
      adj: money2(get(r, 'Adjustments')),
      reason: get(r, 'Adjustment reason').replace(/^\/$/, ''),
      related: get(r, 'Related order ID').replace(/^\/$/, ''),
    });
  }
  // One order can have two rows in the report (such as a shipping fee charged and then given back the same day).
  // They are added up into one, so the second row does not replace the first.
  const byId = new Map();
  for (const o of out) {
    const was = byId.get(o.id);
    if (!was) { byId.set(o.id, o); continue; }
    for (const k of ['settle', 'sales', 'refund', 'fees', 'ship', 'actualShip', 'returnShip', 'adj']) was[k] = r2i(was[k] + o[k]);
    for (const [n, x] of Object.entries(o.feeParts)) was.feeParts[n] = r2i((was.feeParts[n] || 0) + x);
    if (o.settled > was.settled) was.settled = o.settled;
    was.rows = (was.rows || 1) + 1;
  }
  out.length = 0;
  out.push(...byId.values());
  // The report's own period, such as "2026/11/01 - 2026/12/07".
  const rep = sheets.find((s) => /^reports$/i.test(s.name));
  const period = rep?.rows.find((r) => r.some((x) => /time period/i.test(x)))?.find((x) => /\d{4}\/\d{2}\/\d{2}/.test(x)) || '';
  return { rows: out, period };
}

/** What each row means for the income. */
function incomeKind(o) {
  if (o.type && !/^order$/i.test(o.type)) return /withholding/i.test(o.reason || o.type) ? 'tax' : 'adjustment';
  if (o.refund < 0 && o.settle < 0) return 'rts';
  if (o.refund < 0 && o.settle === 0) return 'cancelled';
  return o.ship < 0 ? 'ship' : 'order';
}
function incomeDate(text) {
  const m = String(text || '').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
const incomeLabelDate = (d) => (d ? d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');

async function uploadIncome(file) {
  const status = $('incStatus');
  status.className = 'dim tiny';
  status.textContent = `Reading ${file.name}…`;
  try {
    const sheets = /\.csv$/i.test(file.name) ? readCsv(await file.text()) : await readXlsx(await file.arrayBuffer());
    // Which TikTok account the file is from: the pick next to Upload, or the file name.
    const account = incAccountFromName(file.name) || $('incAccount')?.value || '';
    if (!account) throw new Error('Pick the account first (Main, Second or Third), then upload again.');
    const { rows, period } = incomeRows(sheets);
    for (const o of rows) o.account = account;
    if (!rows.length) throw new Error('No orders in this file.');
    const data = incomeData();
    let added = 0, updated = 0;
    for (const o of rows) {
      const old = data.orders[o.id];
      if (!old) added++; else if (JSON.stringify(old) !== JSON.stringify(o)) updated++;
      data.orders[o.id] = o;
    }
    data.uploads.unshift({ name: file.name, account, at: Date.now(), period, rows: rows.length, added, updated });
    data.uploads = data.uploads.slice(0, 30);
    saveIncome();
    status.className = 'tiny okText';
    status.textContent = `${incAcctName(account)} · ${file.name}: ${plural(rows.length, 'row')} read${period ? ` (${period})` : ''} · ${added} new, ${updated} updated, ${rows.length - added - updated} already here (not counted twice).`;
    toast('TikTok report uploaded', `${added} new orders and adjustments, ${updated} updated`);
    INCOME.month = '';
    INCOME.namesDone = new Set();
    renderIncome();
    refreshDashWithIncome();
  } catch (err) {
    status.className = 'tiny pinkText';
    status.textContent = `Not read: ${err.message || err}`;
  }
}

/* ---------- deductions for the dashboard ---------- */

/** RTS loss, extra shipping and tax lists for the dashboard: { has, orders, charges, shipping, tax, label }. */
function incomeLists() {
  const data = incomeData();
  const all = Object.values(data.orders);
  const item = (o, amount) => { const d = incomeDate(o.created); return { date: incomeLabelDate(d), d, order: o.related || o.id, amount: r2i(amount), fromReport: true }; };
  const charges = [], shipping = [], tax = [];
  for (const o of all) {
    const kind = incomeKind(o);
    if (kind === 'rts') charges.push(item(o, -o.settle));
    else if (kind === 'ship') shipping.push(item(o, -o.ship));
    else if (kind === 'tax' || kind === 'adjustment') tax.push({ ...item(o, -o.adj || -o.settle), reason: o.reason || o.type });
  }
  const last = data.uploads[0];
  return {
    has: all.length > 0,
    orders: new Set(all.map((o) => String(o.id))),
    charges, shipping, tax,
    label: last ? `TikTok report uploaded ${new Date(last.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${last.period ? `, ${last.period}` : ''}` : '',
  };
}

function refreshDashWithIncome() {
  if (typeof DASH !== 'undefined' && DASH.rts && typeof fillTempFees === 'function') {
    fillTempFees();
    if (typeof renderDash === 'function') renderDash();
  } else if (typeof renderDash === 'function') renderDash();
  // COD orders found in the report are now PAID (settled): redraw the Live Pin Dashboard too.
  if (typeof renderBuyers === 'function') renderBuyers();
}

/* ---------- the report window ---------- */

const ymKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const incMonthKey = (o) => (incomeDate(o.created) ? ymKey(incomeDate(o.created)) : 'unknown');
function incomeMonths() {
  const keys = new Set(incOrdersView().map(incMonthKey));
  return [...keys].filter((k) => k !== 'unknown').sort().reverse();
}
function monthTitle(key) {
  if (key === 'all') { const ms = incomeMonths(); return ms.length > 1 ? `All months (${monthTitle(ms[ms.length - 1])} – ${monthTitle(ms[0])})` : 'All months'; }
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function incomeSummary(key) {
  const list = incOrdersView().filter((o) => (key === 'all' ? incMonthKey(o) !== 'unknown' : incMonthKey(o) === key));
  const of = (k) => list.filter((o) => incomeKind(o) === k);
  const orders = list.filter((o) => /^order$/i.test(o.type || 'order'));
  const sum = (l, f) => r2i(l.reduce((s, o) => s + f(o), 0));
  return {
    list, orders,
    // Sales without the items of cancelled and returned orders: those were never income, so no Refunds line.
    sales: r2i(sum(orders, (o) => o.sales) + sum(orders, (o) => o.refund)),
    refund: 0,
    fees: sum(orders, (o) => o.fees),
    ship: sum(of('ship'), (o) => o.ship),
    rts: sum(of('rts'), (o) => o.settle),
    tax: sum([...of('tax'), ...of('adjustment')], (o) => o.adj || o.settle),
    settle: sum(list, (o) => o.settle),
    shipAll: sum(orders, (o) => o.ship),
    feeParts: orders.reduce((acc, o) => { for (const [n, x] of Object.entries(o.feeParts || {})) acc[n] = r2i((acc[n] || 0) + x); return acc; }, {}),
    rtsList: of('rts'), shipList: of('ship'), taxList: [...of('tax'), ...of('adjustment')], cancelled: of('cancelled'),
  };
}

/** Buyer names for the order IDs, from the daily tabs of that month's sheet (read once per month). */
/** Buyer names for one month, or for All months every month that has an RTS, extra shipping or adjustment. */
async function loadIncomeNames(key) {
  if (key !== 'all') return loadNamesForMonth(key);
  // Every month: an RTS marked in the daily tabs is listed even when TikTok charged nothing.
  const months = incomeMonths();
  let fresh = false;
  for (const k of months) fresh = (await loadNamesForMonth(k, true)) || fresh;
  if (fresh && !$('incomeModal').hidden && INCOME.month === 'all') renderIncome();
}
async function loadNamesForMonth(key, quiet) {
  INCOME.namesDone = INCOME.namesDone || new Set();
  if (INCOME.namesDone.has(key)) return false;
  INCOME.namesDone.add(key);
  const idOf = (k) => { const link = String(S.monthSheets?.[k] || ''); return (link ? link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] : '') || sheetId(); };
  const id = idOf(key);
  if (!id) return;
  const [y, m] = key.split('-').map(Number);
  const two = (n) => String(n).padStart(2, '0');
  // This month's tabs and the first days of the next (orders checked out after the live).
  const days = new Date(y, m, 0).getDate();
  const mm = two(m);
  const tabs = [...Array.from({ length: days }, (_, i) => `${two(i + 1)}${mm}`), ...['01', '02', '03', '04', '05', '06', '07'].map((d) => `${d}${two(m % 12 + 1)}`)];
  const chunks = [];
  for (let i = 0; i < tabs.length; i += 19) chunks.push({ id, part: tabs.slice(i, i + 19) });
  // A buyer can mine at the end of last month and check out this month (such as Nov 30 → Dec 2), so the
  // last 10 days of last month are read too, from last month's sheet. This month's names win when both have one.
  const prev = new Date(y, m - 2, 1);
  const prevKey = `${prev.getFullYear()}-${two(prev.getMonth() + 1)}`;
  const prevDays = new Date(prev.getFullYear(), prev.getMonth() + 1, 0).getDate();
  const prevTabs = Array.from({ length: 10 }, (_, i) => `${two(prevDays - 9 + i)}${two(prev.getMonth() + 1)}`);
  const late = { id: idOf(prevKey), part: prevTabs };
  const found = {};
  const fromPrev = {};
  await Promise.all([...chunks, late].map(async ({ id, part }) => {
    const into = part === prevTabs ? fromPrev : found;
    try {
      const r = await fetch(`/api/sheet/orders?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(part.join(','))}`);
      const data = await r.json();
      for (const [order, info] of Object.entries(data.orders || {})) into[order] = info;
      // RTS rows of the daily tabs, with the date of their tab (DDMM), for the RTS table.
      const when = (tab) => { const dd = Number(tab.slice(0, 2)), mo = Number(tab.slice(2, 4)); return new Date(mo - m > 6 ? y - 1 : m - mo > 6 ? y + 1 : y, mo - 1, dd); };
      for (const [order, info] of Object.entries(data.orders || {})) {
        if (info.rts) INCOME.sheetRts[order] = { order, username: info.username, name: info.name, part: Boolean(info.kept), d: when(info.tab) };
      }
      for (const r of data.rts || []) INCOME.sheetRts[`${r.tab}|${r.username.toLowerCase()}`] = { order: '', username: r.username, name: r.name, d: when(r.tab) };
    } catch { /* names are optional */ }
  }));
  Object.assign(INCOME.names, fromPrev, found);
  if (!quiet && !$('incomeModal').hidden) renderIncome();
  return true;
}

/**
 * Every RTS of the month: the orders TikTok charged (settled below ₱0), the orders TikTok shipped and refunded in
 * full without a charge, and every order marked RTS in the daily tabs (₱0 when TikTok did not charge for it).
 */
function incomeRtsRows(key) {
  const all = incOrdersView();
  const inKey = (d) => Boolean(d) && (key === 'all' || ymKey(d) === key);
  const two = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())}`;
  const byId = new Map(all.filter((o) => /^order$/i.test(o.type || 'order')).map((o) => [String(o.related || o.id), o]));
  const rows = [];
  const seen = new Set();
  for (const o of all) {
    if (!/^order$/i.test(o.type || 'order')) continue;
    const charged = incomeKind(o) === 'rts';
    const free = !charged && o.refund < 0 && o.settle >= 0 && o.sales + o.refund <= 0 && o.actualShip < 0;
    if (!charged && !free) continue;
    const id = String(o.related || o.id);
    seen.add(id);
    if (inKey(incomeDate(o.created))) rows.push({ created: o.created, id, loss: charged ? o.settle : 0, note: charged ? '' : 'not charged' });
  }
  for (const r of Object.values(INCOME.sheetRts || {})) {
    if (r.order && seen.has(r.order)) continue;
    if (INCOME.account && !(r.order && byId.get(r.order))) continue; // account unknown: only under All accounts
    const o = r.order ? byId.get(r.order) : null;
    const d = (o && incomeDate(o.created)) || r.d;
    if (!inKey(d)) continue;
    rows.push({ created: o ? o.created : ymd(d), id: r.order, loss: 0, note: o ? 'not charged' : 'not in TikTok report', part: r.part, sheet: r });
  }
  return rows;
}

function incomeText(key) {
  const s = incomeSummary(key);
  const p = (n) => pesoX(r2i(n));
  const who = (o) => { const b = INCOME.names[o.related || o.id]; return b ? ` @${b.username}` : ''; };
  const lines = [`TIKTOK INCOME REPORT · ${monthTitle(key)} · ${INCOME.account ? incAcctName(INCOME.account === 'none' ? '' : INCOME.account) : 'All accounts'}`, '',
    `Sales (without cancelled and returned): ${p(s.sales)}`, `TikTok fees: ${p(s.fees)}`,
    `Extra shipping (${s.shipList.length} orders): ${p(s.ship)}`, `RTS (${incomeRtsRows(key).length} orders, ${s.rtsList.length} charged): ${p(s.rts)}`,
    `Tax & adjustments: ${p(s.tax)}`, `TOTAL SETTLEMENT FROM TIKTOK: ${p(s.settle)}`];
  const newest = (l) => l.slice().sort((a, b) => String(b.created).localeCompare(String(a.created)));
  const rtsAll = incomeRtsRows(key);
  const whoRts = (x) => who({ id: x.id }) || (x.sheet ? ` @${x.sheet.username}` : '');
  if (rtsAll.length) lines.push('', 'RTS:', ...newest(rtsAll).map((x) => `  ${x.created} ${x.id || '(no order no.)'}${whoRts(x)} ${x.loss ? p(x.loss) : `₱0 (${x.note})`}`));
  if (s.shipList.length) lines.push('', 'Extra shipping:', ...newest(s.shipList).map((o) => `  ${o.created} ${o.id}${who(o)} ${p(o.ship)}`));
  return lines.join('\n');
}

function renderIncome() {
  const months = incomeMonths();
  if (!months.includes(INCOME.month) && !(INCOME.month === 'all' && months.length > 1)) INCOME.month = months[0] || '';
  const pick = $('incMonth');
  pick.replaceChildren(...months.map((k) => el('option', { value: k, text: monthTitle(k) })));
  pick.value = INCOME.month;
  $('incMonths').replaceChildren(...[...(months.length > 1 ? ['all'] : []), ...months].map((k) => el('button', {
    type: 'button', role: 'tab', class: `${k === INCOME.month ? 'active' : ''}${k === 'all' ? ' allTab' : ''}`, 'aria-selected': String(k === INCOME.month), text: k === 'all' ? 'All months' : monthTitle(k),
    onclick: () => { INCOME.month = k; renderIncome(); },
  })));
  const data = incomeData();
  const last = data.uploads[0];
  const lastSettled = Object.values(data.orders).map((o) => String(o.settled || '')).filter((x) => /^\d{4}/.test(x)).sort().pop() || '';
  $('incUploads').textContent = last
    ? `Last upload: ${last.account ? `${incAcctName(last.account)} · ` : ''}${last.name}${last.period ? ` · period ${last.period}` : ''} · ${new Date(last.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${plural(Object.keys(data.orders).length, 'report row')} saved on this laptop${lastSettled ? ` · newest settlement in the report: ${lastSettled} (orders settled after this need a new export)` : ''}`
    : '';
  $('incBody').hidden = !months.length;
  $('incEmpty').hidden = Boolean(months.length);
  if (!months.length) { drawIcons(); return; }
  const key = INCOME.month;
  // Accounts: All accounts (together) or one at a time, and a table of every account for this month.
  {
    const allOrders = Object.values(data.orders);
    const have = [...INC_ACCOUNTS.filter((a) => allOrders.some((o) => o.account === a)), ...(allOrders.some((o) => !o.account) ? ['none'] : [])];
    if (INCOME.account && !have.includes(INCOME.account)) INCOME.account = '';
    const label = (a) => (a === 'none' ? 'Account not set' : `${a[0]}${a.slice(1).toLowerCase()}`);
    $('incAccts')?.replaceChildren(...(have.length > 1 ? ['', ...have] : []).map((a) => el('button', {
      type: 'button', role: 'tab', class: (INCOME.account || '') === a ? 'active' : '', 'aria-selected': String((INCOME.account || '') === a), text: a ? label(a) : 'All accounts',
      onclick: () => { INCOME.account = a; renderIncome(); },
    })));
    const card = $('incAcctCard');
    if (card) {
      card.hidden = !have.some((a) => a !== 'none');
      const keep = INCOME.account;
      const p2 = (n) => pesoX(r2i(n));
      const row = (a) => { INCOME.account = a; const m = incomeSummary(key); INCOME.account = keep; return m; };
      const cells = (name, m, cls = '') => el('tr', { class: cls }, el('td', {}, el('b', { text: name })), el('td', { class: 'num', text: String(m.orders.length) }),
        el('td', { class: 'num', text: p2(m.sales) }), el('td', { class: 'num pinkText', text: p2(m.fees) }), el('td', { class: 'num pinkText', text: p2(m.ship) }),
        el('td', { class: 'num pinkText', text: p2(m.rts) }), el('td', { class: 'num pinkText', text: p2(m.tax) }), el('td', { class: `num ${m.settle < 0 ? 'pinkText' : 'okText'}` }, el('b', { text: p2(m.settle) })));
      $('incByAcct')?.replaceChildren(...have.map((a) => cells(label(a), row(a))), cells('All accounts', row(''), 'incAcctTotal'));
    }
  }
  const s = incomeSummary(key);
  const rtsRows = incomeRtsRows(key);
  const rtsFree = rtsRows.filter((x) => !x.loss).length;
  const p = (n) => pesoX(r2i(n));
  const pct = (n, of) => (of ? `${(Math.abs(n) / of * 100).toFixed(1)}%` : '—');

  // Top: what TikTok paid, and three quick numbers.
  const kpi = (label, value, sub, cls = '') => el('div', { class: `incKpi ${cls}` }, el('span', { text: label }), el('b', { text: value }), sub ? el('small', { text: sub }) : null);
  const takenOff = r2i(s.sales - s.settle);
  $('incHero').replaceChildren(
    kpi(`TikTok paid you · ${monthTitle(key)}`, p(s.settle), s.sales ? `${pct(s.settle, s.sales)} of your sales reached you` : 'total settlement', 'main'),
    kpi('Sales', p(s.sales), 'items sold, without cancelled and returned orders'),
    kpi('TikTok fees', p(s.fees), s.sales ? `${pct(s.fees, s.sales)} of sales · commission, transaction and the other fees` : 'commission, transaction and the other fees', 'neg'),
    kpi('Orders', String(s.orders.length), `${s.cancelled.length} cancelled at ₱0 · ${plural(rtsRows.length, 'RTS')} · ${s.shipList.length} with extra shipping`));
  // One plain sentence first, so the month reads at a glance.
  const parts = [[s.refund, 'refunds'], [s.fees, 'TikTok fees'], [s.shipAll, 'shipping you paid'], [s.tax, 'tax and adjustments']]
    .filter(([v]) => Math.abs(v) >= 0.01).map(([v, w]) => `${p(Math.abs(v))} ${w}`);
  $('incSummary').textContent = `${key === 'all' ? `Across ${plural(months.length, 'month')}` : `In ${monthTitle(key)}`}, you sold ${p(s.sales)} in items (cancelled and returned orders not counted). After ${parts.length ? parts.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'no deductions'}, TikTok paid you ${p(s.settle)}${s.sales ? ` (${pct(s.settle, s.sales)} of sales)` : ''}.`;

  // Where the sales went: each step from sales down to the settlement, as bars.
  const other = r2i(s.settle - (s.sales + s.refund + s.fees + s.shipAll + s.tax));
  const steps = [
    ['Sales', 'items sold, without cancelled and returned orders', s.sales, ''],
    ['TikTok fees', 'commission, transaction and the other fees', s.fees, 'minus'],
    ['Shipping fee you paid', `Seller shipping fee: ${p(Math.abs(s.ship))} extra shipping + ${p(Math.abs(s.shipAll - s.ship))} on RTS orders`, s.shipAll, 'minus'],
    ['Tax & adjustments', 'withholding tax and other adjustments', s.tax, 'minus'],
  ];
  if (Math.abs(other) >= 0.01) steps.push(['Other', 'shipping subsidies and other amounts', other, other < 0 ? 'minus' : '']);
  const top = Math.max(1, s.sales, ...steps.map((x) => Math.abs(x[2])));
  const flow = (label, sub, amount, cls, total) => el('div', { class: `flowRow${total ? ' total' : ''}` },
    el('div', { class: 'lbl' }, label, el('small', { text: sub })),
    el('div', { class: 'flowTrack' }, el('div', { class: `flowFill ${cls}`, style: `width:${Math.max(0.5, Math.abs(amount) / top * 100)}%` })),
    el('div', { class: `amt${amount < 0 && !total ? ' neg' : ''}`, text: p(amount) }));
  $('incFlow').replaceChildren(...steps.map(([l, sub, a, c]) => flow(l, sub, a, c)), flow('TikTok paid you', 'total settlement', s.settle, 'total', true));

  // TikTok fees, one bar each.
  const fees = Object.entries(s.feeParts).filter(([, v]) => Math.abs(v) >= 0.01).sort((a, b) => a[1] - b[1]);
  const feeTop = Math.max(1, ...fees.map(([, v]) => Math.abs(v)));
  $('incFeeNote').textContent = fees.length ? `What TikTok takes from your sales: ${p(s.fees)} in all · ${pct(s.fees, s.sales)} of sales` : 'Upload the report again to see each fee (this copy was saved before the app read them).';
  $('incFees').replaceChildren(...fees.map(([name, v]) => el('div', { class: 'flowRow' },
    el('div', { class: 'lbl' }, name, el('small', { text: `${pct(v, s.sales)} of sales` })),
    el('div', { class: 'flowTrack' }, el('div', { class: 'flowFill minus', style: `width:${Math.abs(v) / feeTop * 100}%` })),
    el('div', { class: `amt${v < 0 ? ' neg' : ''}`, text: p(v) }))));

  // Losses to watch.
  const loss = (label, value, sub, quiet) => el('div', { class: `lossCard${quiet ? ' quiet' : ''}` }, el('span', { text: label }), el('b', { text: value }), el('small', { text: sub }));
  $('incLoss').replaceChildren(
    loss('Extra shipping', p(s.ship), `${plural(s.shipList.length, 'order')} · ${pct(s.ship, s.sales)} of sales`),
    loss('RTS loss', p(s.rts), `${plural(s.rtsList.length, 'order')} charged${rtsFree ? ` · ${rtsFree} more RTS at ₱0` : ''}`),
    loss('Tax & adjustments', p(s.tax), plural(s.taxList.length, 'adjustment')),
    loss('Cancelled orders', String(s.cancelled.length), `refunded at ₱0: no cost to you`, true));

  // Month by month: every month side by side, newest first (shown in All months).
  $('incMonthsCard').hidden = key !== 'all';
  $('incDayCard').hidden = key === 'all';
  if (key === 'all') {
    const rows = months.map((k) => ({ k, s: incomeSummary(k) }));
    const best = Math.max(1, ...rows.map((r) => r.s.settle));
    const cell = (text, cls) => el('td', { class: cls, text });
    const otherOf = (m) => r2i(m.settle - (m.sales + m.refund + m.fees + m.shipAll + m.tax));
    const hasOther = rows.some(({ s: m }) => Math.abs(otherOf(m)) >= 0.01);
    const minus = (v) => cell(p(v), `num ${Math.abs(v) >= 0.01 ? 'pinkText' : 'dim'}`);
    const line = (m) => [cell(String(m.orders.length), 'num'), cell(p(m.sales), 'num'), minus(m.fees), minus(m.shipAll), minus(m.tax),
      ...(hasOther ? [cell(p(otherOf(m)), `num ${otherOf(m) < 0 ? 'pinkText' : 'dim'}`)] : [])];
    $('incByMonthHead').replaceChildren(el('tr', {}, ...['Month', 'Orders', 'Sales', 'TikTok fees', 'Shipping fee', 'Tax & adj.', ...(hasOther ? ['Other'] : []), 'TikTok paid you', 'Of sales']
      .map((t, i) => el('th', { class: i ? 'num' : '', text: t }))));
    $('incByMonth').replaceChildren(...rows.map(({ k, s: m }) => el('tr', { class: 'clickRow', title: `Open ${monthTitle(k)}`, onclick: () => { INCOME.month = k; renderIncome(); } },
      el('td', {}, el('b', { text: monthTitle(k) })), ...line(m),
      el('td', { class: 'num' }, el('b', { class: m.settle < 0 ? 'pinkText' : 'okText', text: p(m.settle) }), el('span', { class: 'mBar' }, el('i', { style: `width:${Math.max(0, m.settle) / best * 100}%` }))),
      cell(m.sales ? pct(m.settle, m.sales) : '—', 'num'))));
    const t = incomeSummary('all');
    const table = $('incByMonth').parentElement;
    table.querySelector('tfoot')?.remove();
    table.append(el('tfoot', {}, el('tr', {}, cell('All months'), ...line(t), cell(p(t.settle), 'num okText'), cell(t.sales ? pct(t.settle, t.sales) : '—', 'num'))));
  }
  // Settlement per order day.
  if (key === 'all') { $('incChart').replaceChildren(); } else {
  const [y, m] = key.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const perDay = Array.from({ length: days }, () => ({ settle: 0, flag: 0, orders: 0 }));
  for (const o of s.list) {
    const d = incomeDate(o.created);
    if (!d) continue;
    const slot = perDay[d.getDate() - 1];
    slot.settle += o.settle;
    if (/^order$/i.test(o.type || 'order')) slot.orders++;
    const k = incomeKind(o);
    if (k === 'rts' || k === 'ship') slot.flag++;
  }
  const dayTop = Math.max(1, ...perDay.map((d) => Math.abs(d.settle)));
  $('incChart').replaceChildren(...perDay.map((d, i) => el('div', {
    class: 'day', title: `${monthTitle(key).split(' ')[0]} ${i + 1}: ${p(d.settle)} · ${plural(d.orders, 'order')}${d.flag ? ` · ${d.flag} with RTS or extra shipping` : ''}`,
  },
  d.flag ? el('span', { class: 'dot' }) : null,
  el('div', { class: `bar${d.settle < 0 ? ' neg' : ''}`, style: `height:${d.settle ? Math.max(2, Math.abs(d.settle) / dayTop * 150) : 0}px` }),
  el('span', { class: 'd', text: String(i + 1) }))));
  }

  // Tables.
  const who = (o) => { const b = INCOME.names[o.related || o.id]; return b ? `@${b.username}${b.name && b.name !== b.username ? ` · ${b.name}` : ''}` : '—'; };
  const newest = (l) => l.slice().sort((a, b) => String(b.created).localeCompare(String(a.created)));
  const body = (id, list, cells, total) => {
    $(id).replaceChildren(...(list.length ? newest(list).map((o) => el('tr', {}, ...cells(o)))
      : [el('tr', {}, el('td', { colspan: '5', class: 'dim tiny', text: 'None this month.' }))]));
    const table = $(id).parentElement;
    table.querySelector('tfoot')?.remove();
    if (list.length && total) table.append(el('tfoot', {}, el('tr', {}, ...total)));
  };
  const td = (text, cls) => el('td', { class: cls, text });
  // Every RTS, also the ones TikTok did not charge (₱0).
  const whoRts = (x) => { const named = who({ id: x.id }); const b = x.sheet; return named !== '—' || !b ? named : `@${b.username}${b.name && b.name !== b.username ? ` · ${b.name}` : ''}`; };
  body('incRts', rtsRows, (x) => [td(x.created), td(x.id || '— no order no.', x.id ? 'mono' : 'dim'), td(`${whoRts(x)}${x.part ? ' · part returned' : ''}`),
    x.loss ? td(p(x.loss), 'num pinkText') : td(`₱0 · ${x.note}`, 'num dim')],
    [td('Total'), td(''), td(`${plural(rtsRows.length, 'order')}${rtsFree ? ` · ${rtsFree} not charged` : ''}`), td(p(s.rts), 'num pinkText')]);
  body('incTax', s.taxList, (o) => [td(o.created), td(o.reason || o.type), td(o.id, 'mono'), td(p(o.adj || o.settle), 'num pinkText')],
    [td('Total'), td(''), td(plural(s.taxList.length, 'item')), td(p(s.tax), 'num pinkText')]);
  body('incShip', s.shipList, (o) => [td(o.created), td(o.id, 'mono'), td(who(o)), td(p(o.ship), 'num pinkText'), td(p(o.settle), `num ${o.settle < 0 ? 'pinkText' : 'dim'}`)],
    [td('Total'), td(''), td(plural(s.shipList.length, 'order')), td(p(s.ship), 'num pinkText'), td('')]);
  $('incNote').textContent = 'Only orders TikTok has settled are in the report. Upload a newer report any time: orders already here are updated, never counted twice. Dates are the order dates.';
  loadIncomeNames(key);
  drawIcons();
}

function openIncome() {
  // Last in the page, so it opens on top of the dashboard it is opened from.
  if ($('incomeModal').nextElementSibling) document.body.append($('incomeModal'));
  $('incomeModal').hidden = false;
  $('incStatus').textContent = '';
  renderIncome();
}

$('incomeOpen')?.addEventListener('click', openIncome);
// Back goes to the dashboard it was opened from (the app's own close shuts every window).
$('incomeModal').querySelector('[data-close]').addEventListener('click', (e) => {
  e.stopPropagation();
  $('incomeModal').hidden = true;
});
$('incFile').addEventListener('change', async (e) => { for (const f of e.target.files) await uploadIncome(f); e.target.value = ''; });
{
  const drop = $('incDrop');
  drop.addEventListener('click', () => $('incFile').click());
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); for (const f of e.dataTransfer.files) await uploadIncome(f); });
}
// Refresh: buyer names read again from the daily tabs, and the dashboard updated. New TikTok numbers need a newer upload.
$('incRefresh')?.addEventListener('click', async () => {
  const btn = $('incRefresh');
  if (btn.disabled) return;
  btn.disabled = true;
  $('incStatus').className = 'dim tiny';
  $('incStatus').textContent = 'Reading the buyer names from your daily tabs again…';
  INCOME.data = null;
  INCOME.namesDone = new Set();
  INCOME.sheetRts = {};
  try { await loadIncomeNames(INCOME.month); } finally {
    btn.disabled = false;
    renderIncome();
    refreshDashWithIncome();
    $('incStatus').className = 'tiny okText';
    $('incStatus').textContent = `Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. For newer TikTok numbers, download a new report in Seller Center and upload it here.`;
  }
});
$('incCopy').addEventListener('click', async () => {
  const text = incomeText(INCOME.month);
  try { await navigator.clipboard.writeText(text); } catch { /* blocked */ }
  toast('Report copied', 'Paste it in a chat or a note.');
});
let incClearArmed = false;
$('incClear').addEventListener('click', () => {
  if (!incClearArmed) {
    incClearArmed = true;
    $('incClear').lastChild.textContent = 'Click again to remove';
    setTimeout(() => { incClearArmed = false; $('incClear').lastChild.textContent = 'Remove uploaded data'; }, 4000);
    return;
  }
  incClearArmed = false;
  INCOME.data = { orders: {}, uploads: [] };
  saveIncome();
  $('incClear').lastChild.textContent = 'Remove uploaded data';
  renderIncome();
  refreshDashWithIncome();
  toast('Uploaded report removed', 'The dashboard is back to the amounts from the sheet.');
});
