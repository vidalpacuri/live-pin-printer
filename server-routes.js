// Made by phone/build.mjs from server.js: do not edit here.
window.PHONE_SERVER = function phoneServer({ app, express, PORT, HOST, fetch, HISTORY_ID, historyBook, historyTab, historyTabNames, historyMonth }) {
/* ---------- JJ and RTS names from the Google Sheet ---------- */

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** The tab holds side-by-side tables, each starting with a "#" column. */
function findTables(header) {
  const tables = [];
  header.forEach((name, column) => {
    const label = name.trim().toUpperCase();
    if (label === '#') tables.push({ columns: {}, start: column });
    else if (tables.length && label) {
      const table = tables.at(-1);
      if (!(label in table.columns)) table.columns[label] = column;
    }
  });
  return tables.filter((t) => 'USERNAME' in t.columns);
}

function collectNames(rows, table) {
  const people = new Map();
  for (const row of rows) {
    const username = (row[table.columns.USERNAME] ?? '').trim().replace(/^@+/, '');
    if (!username || username.startsWith('#')) continue;
    const key = username.toLowerCase();
    const person = people.get(key) ?? { username, name: '', count: 0, amount: 0, date: '' };
    person.count += 1;
    person.name = (row[table.columns.NAME] ?? '').trim() || person.name;
    person.date = (row[table.columns.DATE] ?? '').trim() || person.date;
    person.amount += Number(row[table.columns.AMOUNT]) || 0;
    people.set(key, person);
  }
  return [...people.values()];
}

/** Order ID to username, read from the tabs that hold sales rows. Later tabs win over earlier ones. */
app.get('/api/sheet/orders', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  const tabs = String(req.query.tabs ?? '').split(',').filter((t) => /^[\w -]{1,30}$/.test(t)).slice(0, 20);
  const results = await Promise.all(tabs.map(async (tab) => {
    try {
      const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok || !(response.headers.get('content-type') ?? '').includes('csv')) return null;
      return { tab, rows: parseCsv(await response.text()) };
    } catch {
      return null;
    }
  }));
  const orders = {};
  const tabsRead = [];
  for (const result of results) {
    if (!result) continue;
    // A missing tab can come back as a different tab, so only a sales layout counts.
    const header = (result.rows[0] ?? []).map((name) => name.trim().toUpperCase());
    const orderColumn = header.indexOf('ORDER ID');
    const userColumn = header.indexOf('USERNAME');
    const nameColumn = header.indexOf('SOLD TO');
    if (orderColumn < 0 || userColumn < 0) continue;
    tabsRead.push(result.tab);
    for (const row of result.rows.slice(1)) {
      const orderId = (row[orderColumn] ?? '').trim();
      const username = (row[userColumn] ?? '').trim().replace(/^@+/, '');
      if (!/^\d{15,20}$/.test(orderId) || !username) continue;
      // One checkout can cover buyers who mined under different usernames, so keep every one.
      const name = (row[nameColumn] ?? '').trim();
      const order = orders[orderId] ?? (orders[orderId] = { username, name, tab: result.tab, users: [] });
      if (!order.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) order.users.push({ username, name });
    }
  }
  if (!tabsRead.length) return res.status(502).json({ error: 'Could not read the sales tabs. Check the sheet link and that anyone with the link can view it.' });
  res.json({ orders, tabsRead });
});

/** Rows per username in one daily tab, so the app knows how many times a buyer was already pinned today. */
/** Unpaid items for the invoice: rows in the daily tabs whose PAID and ORDER ID are still empty. */
app.get('/api/sheet/unpaid', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  const tabs = [...new Set(String(req.query.tabs ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, 31);
  const results = await Promise.all(tabs.map(async (tab) => {
    try { return { tab, rows: await readTab(id, tab) }; } catch { return null; }
  }));
  const rows = [];
  const dp = [];
  const tabsRead = [];
  const seen = new Set();
  for (const result of results) {
    if (!result?.rows?.length) continue;
    const header = result.rows[0].map((name) => name.trim().toUpperCase());
    const col = (name) => header.indexOf(name);
    const [dateC, nameC, userC, orderC, itemsC, amountC, paidC, dedC] = ['DATE', 'SOLD TO', 'USERNAME', 'ORDER ID', 'TOTAL ITEM/S', 'AMOUNT', 'PAID', 'DEDUCTION'].map(col);
    if (userC < 0 || orderC < 0 || amountC < 0 || paidC < 0) continue;
    const dpC = dpColumn(header);
    // A missing tab comes back as another tab: skip it when its dates are a different day, or it repeats a tab already read.
    const body = result.rows.slice(1).filter((r) => (r[userC] ?? '').trim());
    const firstDate = dateC >= 0 ? body.map((r) => (r[dateC] ?? '').trim()).find(Boolean) : '';
    const day = firstDate.match(/\b(\d{1,2})\b/)?.[1];
    if (day && Number(day) !== Number(result.tab.slice(0, 2))) continue;
    const signature = JSON.stringify(body.slice(0, 5));
    if (seen.has(signature)) continue;
    seen.add(signature);
    tabsRead.push(result.tab);
    for (const r of body) {
      const amount = Number(String(r[amountC] ?? '').replace(/[^\d.]/g, '')) || 0;
      // DP column: downpayment already paid on this row's item.
      const rowDp = dpC >= 0 ? Number(String(r[dpC] ?? '').replace(/[^\d.]/g, '')) || 0 : 0;
      if (rowDp > 0) dp.push({ tab: result.tab, date: dateC >= 0 ? (r[dateC] ?? '').trim() : '', username: (r[userC] ?? '').trim().replace(/^@+/, ''), amount: rowDp });
      // Downpayment rows: ORDER ID says DP (or DOWN...), already paid. Taken off the invoice total.
      // (Only when the tab has no DP column; with one, the column is the downpayment.)
      if (dpC < 0 && /\bDP\b|DOWN\s*PAY/i.test(r[orderC] ?? '') && amount > 0) {
        dp.push({ tab: result.tab, date: dateC >= 0 ? (r[dateC] ?? '').trim() : '', username: (r[userC] ?? '').trim().replace(/^@+/, ''), amount });
        continue;
      }
      // Not checked out yet: ORDER ID empty, or PF (a reservation) with PAID still empty.
      if ((r[paidC] ?? '').trim() || ((r[orderC] ?? '').trim() && !/^PF$/i.test((r[orderC] ?? '').trim()))) continue;
      if (amount <= 0) continue;
      const items = Math.max(1, Number(r[itemsC]) || 1);
      // A PF row keeps the regular price in AMOUNT and the PF discount in DEDUCTION.
      const deduction = dedC >= 0 ? Number(String(r[dedC] ?? '').replace(/[^\d.]/g, '')) || 0 : 0;
      rows.push({
        tab: result.tab,
        date: dateC >= 0 ? (r[dateC] ?? '').trim() : '',
        name: nameC >= 0 ? (r[nameC] ?? '').trim() : '',
        username: (r[userC] ?? '').trim().replace(/^@+/, ''),
        items,
        dp: rowDp,
        price: Math.round((Math.max(0, amount - deduction) / items) * 100) / 100,
      });
    }
  }
  if (!tabsRead.length) return res.status(502).json({ error: 'Could not read the daily tabs. Check the sheet link and that anyone with the link can view it.' });
  res.json({ rows, dp, tabsRead });
});

/** Month view of the Live Dashboard: every row of the Summary tab (all days of the sheet's month). */
app.get('/api/sheet/month', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  // The month's daily tabs (01MM … today), the source of truth the seller keeps up to date.
  // Without tabs (an older app page), the Summary tab is read as before.
  const tabs = [...new Set(String(req.query.tabs ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, 31);
  if (tabs.length) {
    const results = await Promise.all(tabs.map(async (tab) => {
      try { return { tab, data: dailyTabRows(await readTab(id, tab), tab) }; } catch { return { tab, data: null, failed: true }; }
    }));
    const read = results.filter((r) => r.data);
    const failed = results.filter((r) => r.failed).map((r) => r.tab);
    const rows = read.flatMap((r) => r.data.rows.map((row) => ({ ...row, date: row.date || r.tab, tab: r.tab })));
    // Days with no daily tab (for example typed straight into Summary) still come from the Summary tab.
    let summary = null;
    try { summary = summaryRows(await readTab(id, 'Summary')); } catch { /* no Summary tab */ }
    const covered = new Set(rows.map((r) => r.date));
    const extra = (summary?.rows ?? []).filter((r) => !covered.has(r.date));
    if (!read.length && !extra.length) return res.json({ found: false, rows: [], failed, error: 'Could not read the daily tabs of this month. Check the sheet link and that anyone with the link can view it.' });
    const dayOf = (r) => Number(String(r.date).match(/\b(\d{1,2})\b/)?.[1]) || 0;
    return res.json({
      found: true,
      rows: [...extra, ...rows].sort((a, b) => dayOf(a) - dayOf(b)),
      hasCapital: read.some((r) => r.data.hasCapital) || Boolean(extra.length && summary?.hasCapital),
      tabsRead: read.map((r) => r.tab),
      summaryDays: [...new Set(extra.map((r) => r.date))],
      failed,
    });
  }
  try {
    const summary = summaryRows(await readTab(id, 'Summary'));
    if (!summary) return res.json({ found: false, rows: [], error: 'No Summary tab with DATE, USERNAME and AMOUNT columns in this sheet.' });
    res.json({ found: true, rows: summary.rows, hasCapital: summary.hasCapital });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Bales window: the BALE SETTINGS and OVERALL tabs of the LIVE SELLING SALES workbook. */
app.get('/api/sheet/bales', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    const [settings, overall] = await Promise.all([readTab(id, 'BALE SETTINGS'), readTab(id, 'OVERALL')]);
    const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
    // The header row holding all the needed names (a missing tab comes back as another tab, so it is not found).
    const table = (all, need) => {
      if (!all?.length) return null;
      const h = all.slice(0, 6).findIndex((r) => need.every((n) => r.map((x) => x.trim().toUpperCase()).includes(n)));
      if (h < 0) return null;
      const head = all[h].map((x) => x.trim().toUpperCase());
      return { cell: (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : ''), rows: all.slice(h + 1) };
    };
    const s = table(settings, ['BALE CODE', 'TOTAL PCS']);
    const o = table(overall, ['ITEM CODE', 'PAID']);
    if (!s && !o) return res.status(502).json({ error: 'Could not read the BALE SETTINGS and OVERALL tabs. Check the workbook link and that anyone with the link can view it.' });
    const bales = s ? s.rows.map((r) => ({
      code: s.cell(r, 'BALE CODE'), pcs: num(s.cell(r, 'TOTAL PCS')), cost: num(s.cell(r, 'BALE COST')),
      cap: num(s.cell(r, 'CAPITAL PER PC')), status: s.cell(r, 'STATUS').toUpperCase(),
    })).filter((b) => b.code) : [];
    const sales = o ? o.rows.filter((r) => o.cell(r, 'ITEM CODE')).map((r) => ({
      date: o.cell(r, 'DATE'), code: o.cell(r, 'ITEM CODE'), qty: num(o.cell(r, 'TOTAL ITEM/S')),
      amount: num(o.cell(r, 'AMOUNT')), deduction: num(o.cell(r, 'DEDUCTION')), paid: o.cell(r, 'PAID').toUpperCase(),
      buyer: o.cell(r, 'SOLD TO'), user: o.cell(r, 'USERNAME'), order: o.cell(r, 'ORDER ID'), mop: o.cell(r, 'MOP').toUpperCase(), source: o.cell(r, 'SOURCE OF SALES'),
    })) : [];
    res.json({ bales, sales, hasSettings: Boolean(s), hasOverall: Boolean(o) });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Dashboards: the EXPENSES tab of the LIVE SELLING SALES workbook (DATE, ITEMS, AMOUNT). */
app.get('/api/sheet/expenses', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    const all = await readTab(id, 'EXPENSES');
    const h = (all ?? []).slice(0, 6).findIndex((r) => ['DATE', 'AMOUNT'].every((n) => r.map((x) => x.trim().toUpperCase()).includes(n)));
    if (h < 0) return res.status(404).json({ error: 'No EXPENSES tab with DATE and AMOUNT columns in the LIVE SELLING SALES workbook.' });
    const head = all[h].map((x) => x.trim().toUpperCase());
    const cell = (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : '');
    const rows = all.slice(h + 1).map((r) => ({
      date: cell(r, 'DATE'), item: cell(r, 'ITEMS') || cell(r, 'ITEM'), amount: Number(cell(r, 'AMOUNT').replace(/[^\d.-]/g, '')) || 0,
    })).filter((r) => r.amount);
    res.json({ rows });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Live Dashboard: every row of one daily tab, with the columns the dashboard adds up. */
app.get('/api/sheet/day', async (req, res) => {
  const id = String(req.query.id ?? '');
  const tab = String(req.query.tab ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  if (!/^\d{4}$/.test(tab)) return res.status(400).json({ error: 'That is not a daily tab name.' });
  try {
    const all = await readTab(id, tab);
    if (!all?.length) return res.status(502).json({ error: 'Could not read the daily tab.' });
    const header = all[0].map((name) => name.trim().toUpperCase());
    const col = (name) => header.indexOf(name);
    const C = Object.fromEntries(['DATE', 'SOLD TO', 'USERNAME', 'ORDER ID', 'SOURCE OF SALES', 'TOTAL ITEM/S', 'AMOUNT', 'EARNING', 'DEDUCTION', 'TOTAL', 'MOP', 'PAID', 'DONE CO', 'ADMIN FEE', 'CAPITAL'].map((n) => [n, col(n)]));
    if (C.USERNAME < 0 || C.AMOUNT < 0) return res.json({ tab, found: false, rows: [] });
    // Downpayment already paid for the row: its own DP column, so DEDUCTION stays for fees and PF discount.
    C.DP = dpColumn(header);
    const cell = (r, n) => (C[n] >= 0 ? String(r[C[n]] ?? '').trim() : '');
    const num = (r, n) => Number(cell(r, n).replace(/[^\d.-]/g, '')) || 0;
    const body = all.slice(1).filter((r) => cell(r, 'USERNAME') || cell(r, 'SOLD TO'));
    // A missing tab comes back as another tab: only accept it when its dates are the tab's day.
    const day = body.map((r) => cell(r, 'DATE')).find(Boolean)?.match(/\b(\d{1,2})\b/)?.[1];
    if (day && Number(day) !== Number(tab.slice(0, 2))) return res.json({ tab, found: false, rows: [] });
    const rows = body.map((r) => ({
      name: cell(r, 'SOLD TO'),
      username: cell(r, 'USERNAME').replace(/^@+/, ''),
      order: cell(r, 'ORDER ID'),
      source: cell(r, 'SOURCE OF SALES'),
      items: num(r, 'TOTAL ITEM/S') || 1,
      amount: num(r, 'AMOUNT'),
      earning: num(r, 'EARNING'),
      deduction: num(r, 'DEDUCTION'),
      dp: num(r, 'DP'),
      total: C.TOTAL >= 0 && cell(r, 'TOTAL') !== '' ? num(r, 'TOTAL') : num(r, 'AMOUNT') + num(r, 'EARNING') - num(r, 'DEDUCTION'),
      mop: cell(r, 'MOP').toUpperCase(),
      paid: cell(r, 'PAID').toUpperCase(),
      done: cell(r, 'DONE CO').toUpperCase(),
      adminFee: num(r, 'ADMIN FEE'),
      capital: C.CAPITAL >= 0 ? num(r, 'CAPITAL') : null,
    }));
    // Capital for the net income: a CAPITAL column in the daily tab, or else the Summary tab's rows for the same date.
    let capitalRows = null;
    let capitalSource = C.CAPITAL >= 0 ? 'daily tab' : '';
    if (!capitalSource) {
      try {
        const sum = await readTab(id, 'Summary');
        const h = (sum?.[0] ?? []).map((n) => n.trim().toUpperCase());
        const k = (n) => h.indexOf(n);
        const date = body.map((r) => cell(r, 'DATE')).find(Boolean);
        if (sum && k('CAPITAL') >= 0 && k('DATE') >= 0 && date) {
          const sc = (r, n) => (k(n) >= 0 ? String(r[k(n)] ?? '').trim() : '');
          const sn = (r, n) => Number(sc(r, n).replace(/[^\d.-]/g, '')) || 0;
          capitalRows = sum.slice(1).filter((r) => sc(r, 'DATE') === date && (sc(r, 'USERNAME') || sc(r, 'SOLD TO'))).map((r) => ({
            order: sc(r, 'ORDER ID'), source: sc(r, 'SOURCE OF SALES'), amount: sn(r, 'AMOUNT'), total: sn(r, 'TOTAL'),
            mop: sc(r, 'MOP').toUpperCase(), paid: sc(r, 'PAID').toUpperCase(), capital: sn(r, 'CAPITAL'),
          }));
          capitalSource = 'Summary tab';
        }
      } catch {
        // No Summary tab: the dashboard shows totals without capital.
      }
    }
    res.json({ tab, found: true, rows, hasDp: C.DP >= 0, capitalRows, capitalSource });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

app.get('/api/sheet/daycounts', async (req, res) => {
  const id = String(req.query.id ?? '');
  const tab = String(req.query.tab ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  if (!/^[\w -]{1,30}$/.test(tab)) return res.status(400).json({ error: 'That is not a tab name.' });
  try {
    const rows = await readTab(id, tab);
    if (!rows) return res.status(502).json({ error: 'Could not read today\'s tab.' });
    // A missing tab comes back as a different tab, so only a daily-tab layout counts.
    const header = (rows[0] ?? []).map((name) => name.trim().toUpperCase());
    const userColumn = header.indexOf('USERNAME');
    if (userColumn < 0 || !header.includes('SOLD TO')) return res.json({ tab, counts: {}, found: false });
    const counts = {};
    for (const row of rows.slice(1)) {
      const key = (row[userColumn] ?? '').trim().replace(/^@+/, '').toLowerCase();
      if (key) counts[key] = (counts[key] ?? 0) + 1;
    }
    res.json({ tab, counts, found: true });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/** Rows of the Summary tab (every day of the month), or null when there is no such tab. */
function summaryRows(all) {
  const header = (all?.[0] ?? []).map((name) => name.trim().toUpperCase());
  const col = (name) => header.indexOf(name);
  if (!all?.length || col('DATE') < 0 || col('USERNAME') < 0 || col('AMOUNT') < 0) return null;
  const dpC = dpColumn(header);
  const cell = (r, n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
  const num = (r, n) => Number(cell(r, n).replace(/[^\d.-]/g, '')) || 0;
  const rows = all.slice(1).filter((r) => cell(r, 'DATE') && (cell(r, 'USERNAME') || cell(r, 'SOLD TO'))).map((r) => ({
    date: cell(r, 'DATE'),
    name: cell(r, 'SOLD TO'),
    username: cell(r, 'USERNAME').replace(/^@+/, ''),
    order: cell(r, 'ORDER ID'),
    source: cell(r, 'SOURCE OF SALES'),
    bale: cell(r, 'BALE CODE'),
    items: num(r, 'TOTAL ITEM/S') || 1,
    amount: num(r, 'AMOUNT'),
    earning: num(r, 'EARNING'),
    deduction: num(r, 'DEDUCTION'),
    dp: dpC >= 0 ? Number(String(r[dpC] ?? '').replace(/[^\d.-]/g, '')) || 0 : 0,
    total: col('TOTAL') >= 0 && cell(r, 'TOTAL') !== '' ? num(r, 'TOTAL') : num(r, 'AMOUNT') + num(r, 'EARNING') - num(r, 'DEDUCTION'),
    mop: cell(r, 'MOP').toUpperCase(),
    paid: cell(r, 'PAID').toUpperCase(),
    done: cell(r, 'DONE CO').toUpperCase(),
    adminFee: num(r, 'ADMIN FEE'),
    capital: col('CAPITAL') >= 0 ? num(r, 'CAPITAL') : null,
  }));
  return { rows, hasCapital: col('CAPITAL') >= 0 };
}

/** Rows of one daily tab for the month view, or null when the tab is missing (a missing tab comes back as another tab). */
function dailyTabRows(all, tab) {
  if (!all?.length) return null;
  const header = all[0].map((name) => name.trim().toUpperCase());
  const col = (name) => header.indexOf(name);
  if (col('USERNAME') < 0 || col('AMOUNT') < 0) return null;
  const dpC = dpColumn(header);
  const cell = (r, n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
  const num = (r, n) => Number(cell(r, n).replace(/[^\d.-]/g, '')) || 0;
  const body = all.slice(1).filter((r) => cell(r, 'USERNAME') || cell(r, 'SOLD TO'));
  const day = body.map((r) => cell(r, 'DATE')).find(Boolean)?.match(/\b(\d{1,2})\b/)?.[1];
  if (day && Number(day) !== Number(tab.slice(0, 2))) return null;
  const rows = body.map((r) => ({
    date: cell(r, 'DATE'),
    name: cell(r, 'SOLD TO'),
    username: cell(r, 'USERNAME').replace(/^@+/, ''),
    order: cell(r, 'ORDER ID'),
    source: cell(r, 'SOURCE OF SALES'),
    bale: cell(r, 'BALE CODE'),
    items: num(r, 'TOTAL ITEM/S') || 1,
    amount: num(r, 'AMOUNT'),
    earning: num(r, 'EARNING'),
    deduction: num(r, 'DEDUCTION'),
    dp: dpC >= 0 ? Number(String(r[dpC] ?? '').replace(/[^\d.-]/g, '')) || 0 : 0,
    total: col('TOTAL') >= 0 && cell(r, 'TOTAL') !== '' ? num(r, 'TOTAL') : num(r, 'AMOUNT') + num(r, 'EARNING') - num(r, 'DEDUCTION'),
    mop: cell(r, 'MOP').toUpperCase(),
    paid: cell(r, 'PAID').toUpperCase(),
    done: cell(r, 'DONE CO').toUpperCase(),
    adminFee: num(r, 'ADMIN FEE'),
    capital: col('CAPITAL') >= 0 ? num(r, 'CAPITAL') : null,
  }));
  return { rows, hasCapital: col('CAPITAL') >= 0 };
}

/** The DP (downpayment) column of a daily tab header, or -1. */
function dpColumn(header) {
  // Any header with DP as a word or DOWN PAYMENT, such as "DP", "DP AMOUNT" or "DOWNPAYMENT (DP)".
  return header.findIndex((name) => /\bDP\b|DOWN\s*-?\s*PAY/.test(name));
}

/** One tab as CSV rows, or null. A missing tab comes back as the first tab, so callers check the layout. */
async function readTab(id, tab) {
  const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('csv')) return null;
  return parseCsv(await response.text());
}

/** The older layout: one "JJ RTS" tab with side-by-side tables. */
function namesFromCombinedTab(csv) {
  const [header, ...rows] = csv;
  const tables = findTables(header ?? []);
  // JJ is DATE/NAME/USERNAME, RTS adds AMOUNT, and the table with ORDER ID is cancelled orders.
  const jjTable = tables.find((t) => !('AMOUNT' in t.columns) && !('ORDER ID' in t.columns));
  const rtsTable = tables.find((t) => 'AMOUNT' in t.columns && !('ORDER ID' in t.columns));
  if (!jjTable || !rtsTable) return null;
  return { jj: collectNames(rows, jjTable), rts: collectNames(rows, rtsTable) };
}

/** JJ and RTS buyers from the daily tabs: rows with JJ or RTS in ORDER ID, MOP or PAID. */
async function dailyWatchNames(id, tabs) {
  const out = { jj: new Map(), rts: new Map(), tabs: [] };
  const results = await Promise.all(tabs.map(async (tab) => {
    try { return { tab, data: dailyTabRows(await readTab(id, tab), tab) }; } catch { return null; }
  }));
  const word = (w) => new RegExp(`\\b${w}\\b`, 'i');
  for (const result of results) {
    if (!result?.data) continue;
    out.tabs.push(result.tab);
    for (const r of result.data.rows) {
      const marks = `${r.order} ${r.mop} ${r.paid}`;
      const list = word('CANCELL?ED').test(marks) ? null : word('RTS').test(marks) ? out.rts : word('JJ').test(marks) ? out.jj : null;
      if (!list || !/^[a-zA-Z0-9._]{2,24}$/.test(r.username)) continue;
      const key = r.username.toLowerCase();
      const person = list.get(key) ?? { username: r.username, name: '', count: 0, amount: 0, date: '' };
      person.count += 1;
      person.amount += r.amount;
      person.name = r.name || person.name;
      person.date = r.date || person.date;
      list.set(key, person);
    }
  }
  return { jj: [...out.jj.values()], rts: [...out.rts.values()], tabs: out.tabs };
}

/** One list from two: the same buyer in both keeps the larger count, so a JJ copied to the JJ tab is not counted twice. */
function mergeNames(a, b) {
  const people = new Map(a.map((p) => [p.username.toLowerCase(), { ...p }]));
  for (const p of b) {
    const key = p.username.toLowerCase();
    const had = people.get(key);
    if (!had) { people.set(key, { ...p }); continue; }
    had.count = Math.max(had.count, p.count);
    had.amount = Math.max(had.amount || 0, p.amount || 0);
    had.name = had.name || p.name;
    had.date = p.date || had.date;
  }
  return [...people.values()];
}

/** The newer layout: a JJ tab and an RTS tab. Either may have no header row, in which case it is DATE, NAME, USERNAME. */
function namesFromOwnTab(csv) {
  if (!csv?.length) return null;
  const header = csv[0].map((name) => name.trim().toUpperCase());
  if (header.includes('USERNAME')) {
    const columns = {};
    header.forEach((name, column) => { if (name && !(name in columns)) columns[name] = column; });
    if ('ORDER ID' in columns || 'SOLD TO' in columns) return null; // a sales tab, not a list
    return collectNames(csv.slice(1), { columns });
  }
  // No header: only trust it when the first column holds dates, so a different tab is not read by mistake.
  if (!/^\d{4}-\d{1,2}-\d{1,2}|^\d{1,2}\/\d{1,2}\/\d{2,4}/.test((csv[0][0] ?? '').trim())) return null;
  return collectNames(csv, { columns: { DATE: 0, NAME: 1, USERNAME: 2 } });
}

app.get('/api/sheet/watchlists', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  // The month's daily tabs too: a row marked JJ or RTS there is remembered without copying it to the JJ / RTS tab.
  const tabs = [...new Set(String(req.query.tabs ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, 31);
  try {
    const [[combined, jjTab, rtsTab], daily] = await Promise.all([
      Promise.all(['JJ RTS', 'JJ', 'RTS'].map((tab) => readTab(id, tab).catch(() => null))),
      dailyWatchNames(id, tabs),
    ]);
    if (!combined && !jjTab && !rtsTab && !daily.jj.length && !daily.rts.length) {
      return res.status(502).json({ error: 'Could not open the sheet. Check the link, and that anyone with the link can view it.' });
    }
    let lists = combined && namesFromCombinedTab(combined);
    if (!lists) {
      const jj = namesFromOwnTab(jjTab);
      const rts = namesFromOwnTab(rtsTab);
      if (!jj && !rts && !daily.jj.length && !daily.rts.length) return res.status(502).json({ error: 'Could not find the JJ and RTS tabs (or a JJ RTS tab), so the lists were left as they are.' });
      lists = { jj: jj ?? [], rts: rts ?? [] };
    }
    const fromTabs = { jj: lists.jj.length, rts: lists.rts.length };
    lists = { jj: mergeNames(lists.jj, daily.jj), rts: mergeNames(lists.rts, daily.rts) };
    if (!lists.jj.length && !lists.rts.length) return res.status(502).json({ error: 'The JJ and RTS lists came back empty, so they were left as they are.' });
    res.json({ ...lists, fromTabs, fromDaily: { jj: daily.jj.length, rts: daily.rts.length, tabs: daily.tabs } });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets. Check the internet connection.' });
  }
});

/* ---------- the sheet's tabs, for the in-app sheet editor ---------- */

/** Undoes the JavaScript string escapes Google uses in the tab names on the htmlview page. */
function unescapeJs(text) {
  return text
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, '$1');
}

/** Each tab's name and gid, so the app can open a tab by name. Works when the sheet is shared "Anyone with the link". */
app.get('/api/sheet/tabs', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/htmlview`, { signal: AbortSignal.timeout(15000) });
    const html = await response.text();
    const tabs = [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)",[^}]*?gid: "(\d+)"/g)]
      .map(([, name, gid]) => ({ name: unescapeJs(name), gid }));
    res.json({ tabs });
  } catch {
    res.json({ tabs: [] });
  }
});

/* ---------- printed labels to the daily tab ---------- */

/** A sheet ID, '' when none was given (the script then uses its own sheet), or null when it is malformed. */
function sheetIdFrom(value) {
  const id = String(value ?? '').trim();
  if (!id) return '';
  return /^[a-zA-Z0-9_-]{20,100}$/.test(id) ? id : null;
}

/** Screenshot proof: the picture goes to the sheet script, which saves it in Google Drive and returns its id. */
app.post('/api/sheet/proof', express.json({ limit: '4mb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url, name, image } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) {
    return res.json({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
  }
  if (typeof image !== 'string' || !/^[A-Za-z0-9+/=]{100,4000000}$/.test(image)) return res.json({ ok: false, error: 'No picture to save.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'proof', name: String(name || 'proof.jpg').slice(0, 120), image }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await response.text();
    let result;
    try { result = JSON.parse(text); } catch { return res.json({ ok: false, error: 'Google did not accept the picture. Check the script is deployed with access set to Anyone.' }); }
    // An older script treats the picture as a buyer row and answers "Missing tab".
    if (!result.ok && /Missing tab/i.test(result.error || '')) result.error = 'The sheet script must be updated to version 5 (google-sheet-script/Code.gs) to save screenshots.';
    res.json(result);
  } catch {
    res.json({ ok: false, error: 'Could not reach Google. Check the internet connection.' });
  }
});

app.post('/api/sheet/append', express.json({ limit: '8kb' }), async (req, res) => {
  // Other websites open in the browser must not be able to write to the sheet.
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url, id, tab, name, username } = req.body ?? {};
  const mop = /^[\w ]{1,20}$/.test(String(req.body?.mop ?? '')) ? String(req.body.mop) : '';
  const deduction = Math.max(0, Math.min(1000000, Number(req.body?.deduction) || 0));
  const amount = Math.max(0, Math.min(1000000, Number(req.body?.amount) || 0));
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) {
    return res.json({ ok: false, error: 'That is not a Google Apps Script web app link. It should end in /exec.' });
  }
  const sheet = sheetIdFrom(req.body?.sheet);
  if (sheet === null) return res.json({ ok: false, error: 'The Google Sheet link in Settings does not look right.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      // The script writes to this sheet, so a new month only needs the new sheet link in Settings.
      body: JSON.stringify({ id, tab, name, username, amount, mop, deduction, sheet }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await response.text();
    try {
      res.json(JSON.parse(text));
    } catch {
      res.json({ ok: false, error: 'Google did not accept the request. Check the script is deployed with access set to Anyone.' });
    }
  } catch {
    res.json({ ok: false, error: 'Could not reach Google. Check the internet connection.' });
  }
});

/** Notes on the USERNAME cells, which hold the other account a buyer checked out with. Read by the sheet's own script. */
app.post('/api/sheet/notes', express.json({ limit: '8kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url, tabs } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) {
    return res.json({ ok: false, error: 'That is not a Google Apps Script web app link.' });
  }
  const sheet = sheetIdFrom(req.body?.sheet);
  if (sheet === null) return res.json({ ok: false, error: 'The Google Sheet link in Settings does not look right.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'notes', sheet, tabs: Array.isArray(tabs) ? tabs.slice(0, 20).map(String) : [] }),
      signal: AbortSignal.timeout(30000),
    });
    const body = JSON.parse(await response.text());
    // An older copy of the script treats this as a row to add and answers with an error instead.
    if (!body.notes) return res.json({ ok: false, error: 'The Google script needs updating to read notes.' });
    res.json(body);
  } catch {
    res.json({ ok: false, error: 'Could not read the notes from Google.' });
  }
});


  return { findFacebookLive: typeof findFacebookLive === 'function' ? findFacebookLive : null };
};
