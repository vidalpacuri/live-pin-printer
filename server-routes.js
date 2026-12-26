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
    (person.dates ||= []).push((row[table.columns.DATE] ?? '').trim()); // every row's date ('' = none), for "when was the JJ"
    person.amount += Number(row[table.columns.AMOUNT]) || 0;
    (person.listDays ||= []).push([(row[table.columns.DATE] ?? '').trim(), Number(row[table.columns.ITEMS]) || 1]); // pieces per line, for the JJ alert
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
      const rows = await readTab(id, tab);
      return rows ? { tab, rows } : null;
    } catch {
      return null;
    }
  }));
  const orders = {};
  const rtsRows = []; // RTS rows with no order number, such as ORDER ID = "RTS"
  const tabsRead = [];
  for (const result of results) {
    if (!result) continue;
    // A missing tab can come back as a different tab, so only a sales layout counts.
    const header = (result.rows[0] ?? []).map((name) => name.trim().toUpperCase());
    const orderColumn = header.indexOf('ORDER ID');
    const userColumn = header.indexOf('USERNAME');
    const nameColumn = header.indexOf('SOLD TO');
    const mopColumn = header.indexOf('MOP');
    const paidColumn = header.indexOf('PAID');
    const itemsColumn = header.indexOf('TOTAL ITEM/S');
    if (orderColumn < 0 || userColumn < 0) continue;
    tabsRead.push(result.tab);
    for (const row of result.rows.slice(1)) {
      const orderId = (row[orderColumn] ?? '').trim();
      const username = (row[userColumn] ?? '').trim().replace(/^@+/, '');
      const name = (row[nameColumn] ?? '').trim();
      // A row marked RTS in ORDER ID, MOP or PAID is a returned order (the Income Report lists every one).
      const paid = paidColumn >= 0 ? String(row[paidColumn] ?? '').trim().toUpperCase() : '';
      const isRts = /\bRTS\b/i.test([orderId, mopColumn >= 0 ? row[mopColumn] : '', paid].join(' '));
      if (!/^\d{15,20}$/.test(orderId) || !username) {
        if (isRts && username && !/\bCANCELL?ED\b/i.test(orderId)) rtsRows.push({ tab: result.tab, username, name });
        continue;
      }
      // One checkout can cover buyers who mined under different usernames, so keep every one.
      const order = orders[orderId] ?? (orders[orderId] = { username, name, tab: result.tab, users: [] });
      if (!order.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) order.users.push({ username, name });
      // How many items go in the parcel, free ones too, per tab (OVERALL has the same rows as the daily tabs). For the shipping labels.
      if (!/\b(JJ|CANCELL?ED)\b/i.test(`${mopColumn >= 0 ? row[mopColumn] : ''} ${paid}`)) (order.items ??= {})[result.tab] = (order.items?.[result.tab] ?? 0) + (Number(itemsColumn >= 0 ? row[itemsColumn] : '') || 1);
      if (isRts) order.rts = true;
      else if (paid === 'YES') order.kept = true; // some items of the order were kept
    }
  }
  if (!tabsRead.length) return res.status(502).json({ error: 'Could not read the sales tabs. Check the sheet link and that anyone with the link can view it.' });
  res.json({ orders, rts: rtsRows, tabsRead });
});

/** Rows per username in one daily tab, so the app knows how many times a buyer was already pinned today. */
/** Invoice: GCASH payments (date, username and amount only), for "Balance from last payment (<date>)". */
app.get('/api/sheet/gcash', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    // The whole tab first: a filter on in the sheet hides rows from the usual address.
    const all = (await readWholeTab(id, 'GCASH')) ?? (await readTab(id, 'GCASH')) ?? [];
    res.json({ rows: gcashPayments(all), all: gcashEvery(all) });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});
/** Every dated row of a GCASH tab, also with no username: for Needs checking in the To Ship check. */
function gcashEvery(all) {
  const head = (all[0] || []).map((n) => String(n).trim().toUpperCase());
  const col = (n) => head.findIndex((h) => h.startsWith(n));
  const [dateC, timeC, userC, amountC, refC, noteC] = ['DATE', 'TIME', 'USERNAME', 'AMOUNT', 'REF', 'NOTES'].map(col);
  const nameC = userC - 1; // the TikTok name is beside the username
  if (dateC < 0 || userC < 0 || amountC < 0 || timeC < 0 || refC < 0) return [];
  const rows = [];
  all.slice(1).forEach((r, n) => {
    const at = (c) => (c >= 0 ? String(r[c] ?? '').trim() : '');
    const m = at(dateC).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), amount = Number(at(amountC).replace(/[^\d.-]/g, '')) || 0;
    if (m && amount > 0) rows.push({ row: n + 2, date: `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`, time: at(timeC), name: at(nameC), user: at(userC).replace(/^@+/, ''), amount, ref: at(refC), note: at(noteC) });
  });
  return rows;
}
/** The dated payments of a GCASH tab with a known username. A blank USERNAME uses NOTES only when it is exactly one username. */
function gcashPayments(all) {
  const head = (all[0] || []).map((n) => String(n).trim().toUpperCase());
  const col = (n) => head.findIndex((h) => h.startsWith(n));
  const [dateC, userC, amountC, noteC] = [col('DATE'), col('USERNAME'), col('AMOUNT'), col('NOTES')];
  // TIME and REF # are only in the GCASH tab: a missing tab comes back as another tab.
  if (dateC < 0 || userC < 0 || amountC < 0 || col('TIME') < 0 || col('REF') < 0) return [];
  const timeC = col('TIME'), rows = [];
  for (const r of all.slice(1)) {
    const m = String(r[dateC] || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const amount = Number(String(r[amountC] || '').replace(/[^\d.-]/g, '')) || 0;
    let user = String(r[userC] || '').trim().replace(/^@+/, '');
    const note = noteC >= 0 ? String(r[noteC] || '').trim() : '';
    if (!user && /^@?[a-z0-9._]{4,}$/.test(note)) user = note.replace(/^@/, '');
    if (m && user && amount > 0) rows.push({ date: m[3] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0'), username: user, amount: amount, time: String(r[timeC] || '').trim() });
  }
  return rows;
}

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
    const day = firstDate?.match(/\b(\d{1,2})\b/)?.[1];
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
      // PAID still empty, and ORDER ID empty, PF (a reservation) or a real order number (checked out, not paid yet).
      const checkedOut = /^\d{6,}$/.test((r[orderC] ?? '').replace(/\s/g, ''));
      if ((r[paidC] ?? '').trim() || (!checkedOut && (r[orderC] ?? '').trim() && !/^PF$/i.test((r[orderC] ?? '').trim()))) continue;
      // A checked-out COD order is paid to the courier; JJ, CANCELLED, RTS, FREE and PERSONAL orders are not billed either.
      if (checkedOut && (/\b(COD|JJ|CANCELL?ED|RTS|FREE)\b/i.test(r[col('MOP')] ?? '') || /\bPERSONAL\b/i.test(r[col('SOURCE OF SALES')] ?? ''))) continue;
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
        price: Math.round((Math.max(0, amount - (checkedOut ? 0 : deduction)) / items) * 100) / 100,
        // The DEDUCTION per item, and whether it is a PF less already taken off the price above (not COD, not checked out).
        ded: Math.round((deduction / items) * 100) / 100,
        dedPf: deduction > 0 && deduction < amount && !checkedOut && !/\bCOD\b/i.test(r[col('MOP')] ?? ''),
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
    // Only the daily tabs count (the seller edits in one place). The Summary tab is no longer read here: in a file
    // without one, Google answers with the first tab instead (such as "Daily Sales Dashboard"), and its rows
    // were added as extra days or counted twice.
    const summary = null;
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
  // A month with no daily tabs yet has no sales (the Summary tab is not read for it either).
  if ('tabs' in req.query) return res.json({ found: false, rows: [], failed: [], error: 'No daily tabs for this month yet.' });
  try {
    const summary = summaryRows(await readTab(id, 'Summary'));
    if (!summary) return res.json({ found: false, rows: [], error: 'No Summary tab with DATE, USERNAME and AMOUNT columns in this sheet.' });
    res.json({ found: true, rows: summary.rows, hasCapital: summary.hasCapital });
  } catch {
    res.status(502).json({ error: 'Could not reach Google Sheets.' });
  }
});

/**
 * Handpick report: every item of the HANDPICK tab of the LIVE SELLING SALES workbook (code, category, capital)
 * and every HP- sale of the daily tabs of every month (and the sales history).
 * HANDPICK has side-by-side tables: "<CATEGORY> CODE" then AMOUNT (the capital), e.g. DRESS CODE | AMOUNT | SOLD | INCOME.
 */
async function readHandpickTab(id) {
  const ok = (rows) => rows?.[0]?.some((name) => /\bCODE$/.test(name.trim().toUpperCase())) ? rows : null;
  const gid = (await tabGids(id)).get('HANDPICK');
  if (gid) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 500 * attempt));
      try {
        const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`, { signal: AbortSignal.timeout(20000) });
        if (response.ok && (response.headers.get('content-type') ?? '').includes('csv')) return ok(parseCsv(await response.text()));
        if (response.status !== 429 && response.status < 500) break;
      } catch { /* tried again */ }
    }
  }
  try {
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&sheet=HANDPICK`, { signal: AbortSignal.timeout(20000) });
    if (response.ok && (response.headers.get('content-type') ?? '').includes('csv')) return ok(parseCsv(await response.text()));
  } catch { /* not readable */ }
  return null;
}

function handpickItems(all) {
  const head = all[0].map((x) => String(x ?? '').trim().toUpperCase());
  const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
  const items = [];
  const seen = new Set();
  head.forEach((name, c) => {
    const m = name.match(/^(.+?)\s+CODE$/);
    if (!m || head[c + 1] !== 'AMOUNT') return;
    const category = m[1].replace(/\s+/g, ' ').trim();
    for (const r of all.slice(1)) {
      const code = String(r[c] ?? '').trim().toUpperCase().replace(/\s+/g, '');
      // Codes made ahead with no AMOUNT yet are not stock yet.
      if (!/^HP-/.test(code) || seen.has(code) || !String(r[c + 1] ?? '').trim()) continue;
      seen.add(code);
      items.push({ code, category, capital: num(r[c + 1]) });
    }
  });
  return items;
}

app.get('/api/sheet/handpick', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  try {
    const [tab, overall] = await Promise.all([readHandpickTab(id), readTab(id, 'OVERALL')]);
    if (!tab) return res.status(502).json({ error: 'Could not read the HANDPICK tab. Check the workbook link (Bale list) and that anyone with the link can view it.' });
    const items = handpickItems(tab);
    const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
    const head = (overall?.[0] || []).map((x) => String(x ?? '').trim().toUpperCase());
    const cell = (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : '');
    const sales = head.includes('ITEM CODE') ? overall.slice(1).filter((r) => /^HP-/i.test(cell(r, 'ITEM CODE'))).map((r) => ({
      date: cell(r, 'DATE'), code: cell(r, 'ITEM CODE').toUpperCase().replace(/\s+/g, ''), qty: num(cell(r, 'TOTAL ITEM/S')) || 1,
      amount: num(cell(r, 'AMOUNT')), deduction: num(cell(r, 'DEDUCTION')), paid: cell(r, 'PAID').toUpperCase(),
      buyer: cell(r, 'SOLD TO'), user: cell(r, 'USERNAME'), order: cell(r, 'ORDER ID'), mop: cell(r, 'MOP').toUpperCase(), source: cell(r, 'SOURCE OF SALES'),
    })) : [];
    res.json({ items, sales, fromDaily: { days: 0, months: [], failed: 0 }, overall: head.includes('ITEM CODE') });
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

/**
 * The gid of each tab of a sheet, from its tab list; kept 2 minutes (a failed read is not kept).
 */
const GID_CACHE = new Map();
function tabGids(id) {
  const hit = GID_CACHE.get(id);
  if (hit && Date.now() - hit.at < 120e3) return hit.gids;
  const gids = (async () => {
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/htmlview`, { signal: AbortSignal.timeout(15000) });
    const html = response.ok ? await response.text() : '';
    return new Map([...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)",[^}]*?gid: "(\d+)"/g)].map(([, name, gid]) => [unescapeJs(name).trim(), gid]));
  })().catch(() => new Map());
  GID_CACHE.set(id, { at: Date.now(), gids });
  gids.then((map) => { if (!map.size && GID_CACHE.get(id)?.gids === gids) GID_CACHE.delete(id); });
  return gids;
}

/**
 * Every row of a sales tab, also the rows a filter hides in the sheet: the gviz address leaves those out, the CSV
 * export does not. Null when it cannot be read this way (the caller then uses gviz).
 */
async function readWholeTab(id, tab) {
  const gid = (await tabGids(id)).get(tab);
  if (!gid) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 500 * attempt));
    try {
      const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`, { signal: AbortSignal.timeout(20000) });
      if (response.ok && (response.headers.get('content-type') ?? '').includes('csv')) {
        const rows = parseCsv(await response.text());
        while (rows.length && rows.at(-1).every((cell) => !cell.trim())) rows.pop();
        // The names must be in the first row, as the readers expect.
        return rows[0]?.some((name) => ['USERNAME', 'BALE CODE', 'ITEM CODE'].includes(name.trim().toUpperCase())) ? rows : null;
      }
      if (response.status !== 429 && response.status < 500) break;
    } catch { /* tried again */ }
  }
  console.warn(`Tab ${tab}: the full export could not be read, so rows hidden by a filter may be missing.`);
  return null;
}

/** One tab as CSV rows, or null. A missing tab comes back as the first tab, so callers check the layout. */
async function readTab(id, tab) {
  // Daily tabs and OVERALL: all rows, even with a filter on in the sheet.
  if (/^(\d{4}|OVERALL)$/.test(tab)) {
    const whole = await readWholeTab(id, tab);
    if (whole) return whole;
  }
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
      (person.dates ||= []).push(r.date || result.tab); // the live tab (DDMM) when the row has no date
      (person.dailyDays ||= []).push([r.date || result.tab, r.items]); // pieces per row, for the JJ alert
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
    // Dates from both lists, without the same day twice (a JJ copied from a daily tab to the JJ tab).
    if (p.dates?.length) had.dates = [...(had.dates || []), ...p.dates];
    if (p.dailyDays) had.dailyDays = p.dailyDays;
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
  if (typeof globalThis.LIVEPIN_PLAN_LEVEL === 'function' && globalThis.LIVEPIN_PLAN_LEVEL() < 2) {
    return res.json({ ok: false, error: 'Writing to the Google Sheet is in the Standard plan and up. See Settings → License.' });
  }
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

/** Every buyer row of the daily tabs with its row number in the sheet, for matching To Ship orders. Whole-tab reads only, so the row numbers are right. */
app.get('/api/sheet/orderrows', async (req, res) => {
  const id = String(req.query.id ?? '');
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(id)) return res.status(400).json({ error: 'That does not look like a Google Sheets link.' });
  const wanted = [...new Set(String(req.query.tabs ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, 62);
  const gids = await tabGids(id);
  if (!gids.size) return res.status(502).json({ error: 'Could not read the sheet. Check the internet, and that anyone with the link can view it.' });
  const tabs = wanted.filter((t) => gids.has(t)); // days with no live have no tab
  const out = [], failed = [];
  for (let i = 0; i < tabs.length; i += 6) {
    await Promise.all(tabs.slice(i, i + 6).map(async (tab) => {
      const rows = await readWholeTab(id, tab).catch(() => null);
      const head = (rows?.[0] ?? []).map((h) => String(h).trim().toUpperCase());
      const col = (n) => head.indexOf(n);
      if (['USERNAME', 'ORDER ID', 'AMOUNT'].some((n) => col(n) < 0)) { failed.push(tab); return; }
      const at = (r, c) => (c >= 0 ? String(r[c] ?? '').trim() : '');
      const dp = head.findIndex((h) => /\bDP\b|DOWN\s*-?\s*PAY/.test(h));
      rows.slice(1).forEach((r, n) => {
        const cell = (name) => at(r, col(name));
        if (!cell('USERNAME')) return;
        const order = cell('ORDER ID');
        out.push({ tab, row: n + 2, name: cell('SOLD TO'), username: cell('USERNAME'), order: /^[\d\s]+$/.test(order) ? order.replace(/\s/g, '') : order,
          source: cell('SOURCE OF SALES'), amount: cell('AMOUNT'), mop: cell('MOP'), paid: cell('PAID'), dp: at(r, dp), ded: cell('DEDUCTION'), done: cell('DONE CO') });
      });
    }));
  }
  res.json({ rows: out, failed, version: 17 }); // the same number as TOSHIP_SERVER in public/toship.js
});

/** Marks rows fully paid in the GCASH tab: GCASH in MOP and YES in PAID, through the sheet script. Each row is checked there again. */
app.post('/api/sheet/gcashpaid', express.json({ limit: '256kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) return res.json({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
  const sheet = sheetIdFrom(req.body?.sheet);
  const changes = (Array.isArray(req.body?.changes) ? req.body.changes : []).slice(0, 300)
    .filter((c) => /^\d{4}$/.test(String(c?.tab)) && Number.isInteger(c?.row) && c.row >= 2 && String(c?.who ?? '').trim() && Number(c?.amount) > 0)
    .map((c) => ({ tab: String(c.tab), row: c.row, who: String(c.who), amount: Number(c.amount), ded: Number(c.ded) || 0 }));
  if (!sheet || !changes.length) return res.json({ ok: false, error: 'Nothing to change.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'gcashpaid', sheet, changes }),
      signal: AbortSignal.timeout(120000),
    });
    res.json(JSON.parse(await response.text()));
  } catch {
    res.json({ ok: false, error: 'Google did not accept the change.' });
  }
});

/** The PF less of a live in DEDUCTION of its PF items, or taken off a COD checkout, through the sheet script. Each row is checked there again. */
app.post('/api/sheet/pfless', express.json({ limit: '256kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) return res.json({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
  const sheet = sheetIdFrom(req.body?.sheet);
  const changes = (Array.isArray(req.body?.changes) ? req.body.changes : []).slice(0, 300)
    .filter((c) => /^\d{4}$/.test(String(c?.tab)) && Number.isInteger(c?.row) && c.row >= 2 && String(c?.who ?? '').trim() && Number(c?.amount) > 0 && Number(c?.less ?? 0) >= 0)
    .map((c) => ({ tab: String(c.tab), row: c.row, who: String(c.who), amount: Number(c.amount), ded: Number(c.ded) || 0, less: Number(c.less) || 0, pay: c.pay === true, clear: c.clear === true }));
  if (!sheet || !changes.length) return res.json({ ok: false, error: 'Nothing to change.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'pfless', sheet, changes }),
      signal: AbortSignal.timeout(120000),
    });
    res.json(JSON.parse(await response.text()));
  } catch {
    res.json({ ok: false, error: 'Google did not accept the change.' });
  }
});

/** Marks the items of new miners who did not check out as JJ, or takes it back, through the sheet script. Each row is checked there again. */
app.post('/api/sheet/jj', express.json({ limit: '256kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) return res.json({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
  const sheet = sheetIdFrom(req.body?.sheet);
  const changes = (Array.isArray(req.body?.changes) ? req.body.changes : []).slice(0, 300)
    .filter((c) => /^\d{4}$/.test(String(c?.tab)) && Number.isInteger(c?.row) && c.row >= 2 && String(c?.who ?? '').trim())
    .map((c) => ({ tab: String(c.tab), row: c.row, who: String(c.who), amount: Number(c.amount) || 0, mop: String(c.mop ?? '').slice(0, 20) }));
  if (!sheet || !changes.length) return res.json({ ok: false, error: 'Nothing to change.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'jj', sheet, undo: req.body?.undo === true, changes }),
      signal: AbortSignal.timeout(120000),
    });
    res.json(JSON.parse(await response.text()));
  } catch {
    res.json({ ok: false, error: 'Google did not accept the change.' });
  }
});

/** Writes TikTok Order IDs in blank ORDER ID cells, through the sheet script. Each row is checked there by its buyer and amount. */
app.post('/api/sheet/orderids', express.json({ limit: '256kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) return res.json({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
  const sheet = sheetIdFrom(req.body?.sheet);
  const changes = (Array.isArray(req.body?.changes) ? req.body.changes : []).slice(0, 300)
    .filter((c) => /^\d{4}$/.test(String(c?.tab)) && Number.isInteger(c?.row) && c.row >= 2 && /^\d{15,20}$/.test(String(c?.order)) && String(c?.who ?? '').trim())
    .map((c) => ({ tab: String(c.tab), row: c.row, who: String(c.who), amount: Number(c.amount) || 0, order: String(c.order), cod: c.cod === true, gcash: c.gcash === true, same: c.same === true, done: c.done === true }));
  if (!sheet || !changes.length) return res.json({ ok: false, error: 'Nothing to change.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: req.body?.gcash === true ? 'ordergcash' : 'orderids', sheet, changes }),
      signal: AbortSignal.timeout(120000),
    });
    res.json(JSON.parse(await response.text()));
  } catch {
    res.json({ ok: false, error: 'Google did not accept the change.' });
  }
});

/** Remarks on ORDER ID cells about checkouts that need a look, through the sheet script. No cell value is changed. */
app.post('/api/sheet/ordernotes', express.json({ limit: '512kb' }), async (req, res) => {
  if (![`http://localhost:${PORT}`, `http://${HOST}:${PORT}`].includes(req.get('origin'))) return res.status(403).end();
  const { url } = req.body ?? {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url).trim())) return res.json({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
  const sheet = sheetIdFrom(req.body?.sheet);
  const list = (v) => (Array.isArray(v) ? v : []);
  const tabs = [...new Set(list(req.body?.tabs).map(String).filter((t) => /^\d{4}$/.test(t)))].slice(0, 62);
  const orders = list(req.body?.orders).map(String).filter((o) => /^\d{15,20}$/.test(o)).slice(0, 5000);
  const notes = list(req.body?.notes).slice(0, 300)
    .filter((n) => /^\d{4}$/.test(String(n?.tab)) && Number.isInteger(n?.row) && n.row >= 2 && String(n?.who ?? '').trim() && String(n?.text ?? '').trim())
    .map((n) => ({ tab: String(n.tab), row: n.row, who: String(n.who), amount: Number(n.amount) || 0, text: String(n.text).slice(0, 1500) }));
  if (!sheet || !tabs.length) return res.json({ ok: false, error: 'Nothing to change.' });
  try {
    const response = await fetch(String(url).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'ordernotes', sheet, tabs, orders, notes }),
      signal: AbortSignal.timeout(120000),
    });
    res.json(JSON.parse(await response.text()));
  } catch {
    res.json({ ok: false, error: 'Google did not accept the change' });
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
      body: JSON.stringify({ action: 'notes', sheet, tabs: Array.isArray(tabs) ? tabs.slice(0, 20).map(String) : [], open: req.body?.open === true }),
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
// The live log and the likes, shares and gifts per viewer. Its files are kept in the phone's own storage (fs is phone.js's stand-in).
window.PHONE_LIVE = function phoneLive({ app, fs, path, DATA_DIR, WebSocket, page, setInterval, tiktokUser }) {
/* ---------- Live activity log, for the Live Stats box and the Trends page ---------- */
// One file per live in %APPDATA%\LivePinPrinter\live-log\ (JSON lines): when the live started and ended, and for
// every minute the most viewers, comments, miner comments (a price or code such as "180", "L180", "mine", "lock",
// "grab"), people who joined, likes and pinned comments. Only counts are kept, no names or comment text.
const LIVE_LOG_DIR = path.join(DATA_DIR, 'live-log');
const liveLog = { file: '', minute: '', row: null, started: 0, timer: null };
// Running totals of the live now. A live that starts again within 15 minutes carries on with the same totals.
const LIVE_RESUME_MS = 15 * 60000;
let liveNow = null;
const minerComment = (text) => /(^|\s)(mine|mina|lock|lak|grab|auto\s*lock)\b|^\s*(code\s*)?[lmga]?\s*\d{1,4}\s*[lmg]?\s*(pf)?\s*$/i.test(String(text || ''));
function liveLogWrite(line) {
  if (!liveLog.file) return;
  try { fs.appendFileSync(liveLog.file, `${JSON.stringify(line)}\n`); } catch { /* the log is optional */ }
}
function liveLogFlush() {
  if (liveLog.row) liveLogWrite(liveLog.row);
  liveLog.row = null;
  liveLog.minute = '';
}
function liveLogNewMinute(key) {
  const viewers = liveLog.row?.viewers || 0;
  liveLogFlush();
  liveLog.minute = key;
  liveLog.row = { type: 'minute', at: key, viewers, chats: 0, miners: 0, joins: 0, likes: 0, pins: 0 };
}
/** After the app restarts during a live, carry on with the live's real start time and totals from its last log file. */
function liveNowFromLastLog() {
  try {
    const files = fs.readdirSync(LIVE_LOG_DIR).filter((f) => f.endsWith('.jsonl')).sort();
    const last = files[files.length - 1];
    if (!last) return null;
    const file = path.join(LIVE_LOG_DIR, last);
    if (Date.now() - fs.statSync(file).mtimeMs > LIVE_RESUME_MS) return null;
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const start = lines.find((l) => l.type === 'start');
    if (!start) return null;
    const now = { started: Date.parse(start.at) || Date.now(), ended: 0, viewers: 0, peak: 0, chats: 0, miners: 0, joins: 0, likes: 0, pins: 0, likesTotal: 0 };
    if (Number.isFinite(start.startedAt)) now.started = start.startedAt; // An earlier restart kept the first start.
    for (const m of lines.filter((l) => l.type === 'minute')) {
      now.peak = Math.max(now.peak, m.viewers || 0);
      for (const f of ['chats', 'miners', 'joins', 'likes', 'pins']) now[f] += m[f] || 0;
    }
    return now;
  } catch { return null; }
}
function liveLogStart(account) {
  if (liveLog.file) return; // Still the same live (a reconnect).
  try { fs.mkdirSync(LIVE_LOG_DIR, { recursive: true }); } catch { return; }
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}`;
  liveLog.file = path.join(LIVE_LOG_DIR, `${stamp}.jsonl`);
  liveLog.started = Date.now();
  if (!liveNow) liveNow = liveNowFromLastLog();
  if (!liveNow || (liveNow.ended && Date.now() - liveNow.ended > LIVE_RESUME_MS)) {
    liveNow = { started: Date.now(), ended: 0, viewers: 0, peak: 0, chats: 0, miners: 0, joins: 0, likes: 0, pins: 0, likesTotal: 0 };
  }
  liveNow.ended = 0;
  liveNow.account = String(account || '');
  liveLogWrite({ type: 'start', at: now.toISOString(), account: String(account || ''), startedAt: liveNow.started });
  liveLogNewMinute(new Date().toISOString().slice(0, 16));
  clearInterval(liveLog.timer);
  liveLog.timer = setInterval(() => {
    // A minute with nothing new still keeps the last viewer count.
    const key = new Date().toISOString().slice(0, 16);
    if (liveLog.minute && liveLog.minute !== key) liveLogNewMinute(key);
  }, 20000);
}
function liveLogCount(field, n = 1) {
  if (!liveLog.file) return;
  const key = new Date().toISOString().slice(0, 16);
  if (liveLog.minute !== key) liveLogNewMinute(key);
  if (field === 'viewers') liveLog.row.viewers = Math.max(n, 0);
  else if (field === 'likesTotal') liveLog.row.likesTotal = Math.max(liveLog.row.likesTotal || 0, n);
  else liveLog.row[field] += n;
  if (liveNow) {
    if (field === 'viewers') { liveNow.viewers = Math.max(n, 0); liveNow.peak = Math.max(liveNow.peak, liveNow.viewers); }
    else if (field === 'likesTotal') liveNow.likesTotal = Math.max(liveNow.likesTotal || 0, n);
    else liveNow[field] += n;
  }
}
function liveLogEnd(reason) {
  if (!liveLog.file) return;
  liveLogFlush();
  liveLogWrite({ type: 'end', at: new Date().toISOString(), minutes: Math.round((Date.now() - liveLog.started) / 60000), reason });
  clearInterval(liveLog.timer);
  liveLog.file = '';
  if (liveNow) { liveNow.ended = Date.now(); liveNow.viewers = 0; }
}
/** Every logged live, with its minutes, for the Trends page. */
app.get('/api/live-log', (_req, res) => {
  try {
    const files = fs.existsSync(LIVE_LOG_DIR) ? fs.readdirSync(LIVE_LOG_DIR).filter((f) => f.endsWith('.jsonl')).sort() : [];
    res.json({ lives: files.map((f) => ({ file: f, lines: fs.readFileSync(path.join(LIVE_LOG_DIR, f), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) })) });
  } catch {
    res.json({ lives: [] });
  }
});
/** The live now (or the last one), for the Live Stats box. */
app.get('/api/live-now', (_req, res) => {
  res.json({ live: Boolean(liveLog.file), now: Date.now(), ...(liveNow || {}) });
});

/* ---------- Taptap (likes), shares and reposts per viewer, for the Live Pin Dashboard ---------- */
// One small file per live day: { users: { handle: [likes, shares, reposts, coins, { gift: count }] }, kinds: { … } }
// (the last two only for viewers who gave a gift). Kept in memory and written
// at most every 15 seconds. The page gets one small message every 2 seconds with only the viewers whose count changed,
// so a flood of likes cannot slow the comments or printing.
// TikTok does not send every like on a busy live, so the likes of one viewer are "at least this many".
const ENGAGE_DIR = path.join(DATA_DIR, 'engage');
const engage = { day: '', users: {}, kinds: {}, ids: new Map(), seen: new Set(), dirty: false, writing: false, hour: 6, changed: new Set(), reset: false, combos: new Map(), names: {}, named: new Set() }; // names: TikTok name per handle, named: new ones the page does not have yet
const engageDay = () => {
  const d = new Date();
  if (d.getHours() < engage.hour) d.setDate(d.getDate() - 1); // a live past midnight stays on its live day, like the sheet tab
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const engageFile = (day) => path.join(ENGAGE_DIR, `${day}.json`);
const engageText = () => JSON.stringify({ users: engage.users, kinds: engage.kinds, names: engage.names });
/** Opens today's record. After a restart in the middle of a live it carries on from the file. */
function engageOpen() {
  const day = engageDay();
  if (engage.day === day) return;
  if (engage.day && engage.dirty) {
    try { fs.mkdirSync(ENGAGE_DIR, { recursive: true }); fs.writeFileSync(engageFile(engage.day), engageText()); } catch { /* the record is optional */ }
  }
  Object.assign(engage, { day, users: Object.create(null), kinds: {}, names: Object.create(null), dirty: false, reset: true });
  engage.ids.clear();
  engage.changed.clear();
  engage.combos.clear();
  engage.named.clear();
  try {
    const old = JSON.parse(fs.readFileSync(engageFile(day), 'utf8'));
    Object.assign(engage.users, old.users);
    Object.assign(engage.kinds, old.kinds);
    Object.assign(engage.names, old.names);
  } catch { /* nothing recorded yet today */ }
}
/** The viewer's key. Likes that came with only a user ID are kept under "#id" and join the username once it is known. */
function engageKey(rawUser) {
  const user = tiktokUser(rawUser);
  const handle = user.username.replace(/^@+/, '').toLowerCase();
  const id = user.platformUserId;
  if (!handle) return id ? engage.ids.get(id) || `#${id}` : '';
  const name = String(user.displayName || '').trim().slice(0, 60);
  if (name && engage.names[handle] !== name) {
    engage.names[handle] = name;
    engage.named.add(handle);
    engage.dirty = true;
  }
  if (id && engage.ids.get(id) !== handle) {
    engage.ids.set(id, handle);
    const early = engage.users[`#${id}`];
    if (early) {
      const now = (engage.users[handle] ||= [0, 0, 0]);
      for (const i of [0, 1, 2]) now[i] += early[i];
      if (early[4]) {
        now[3] = (now[3] || 0) + early[3];
        now[4] ||= {};
        for (const [name, n] of Object.entries(early[4])) now[4][name] = (now[4][name] || 0) + n;
      }
      delete engage.users[`#${id}`];
      engage.changed.add(handle);
      engage.dirty = true;
    }
  }
  return handle;
}
/** Someone commented: remember their username, for likes that carry only the user ID. */
function engageSeen(rawUser) {
  try { engageOpen(); engageKey(rawUser); } catch { /* the record is optional */ }
}
/** field: 0 = likes, 1 = shares, 2 = reposts. */
function engageAdd(data, field, n) {
  try {
    const msgId = String(data?.common?.msgId || '');
    if (msgId && msgId !== '0') {
      if (engage.seen.has(msgId)) return; // the same event again after a reconnect
      engage.seen.add(msgId);
      if (engage.seen.size > 5000) engage.seen.delete(engage.seen.values().next().value);
    }
    engageOpen();
    const key = engageKey(data?.user);
    if (!key) return;
    (engage.users[key] ||= [0, 0, 0])[field] += n;
    engage.changed.add(key);
    engage.dirty = true;
  } catch { /* the record is optional, it must never stop the live */ }
}
/** A gift. A combo comes as many events with a growing repeatCount and one more at its end, all with the same groupId,
    so only the growth is added: a combo counts once, even when its end event never arrives. */
function engageGift(data) {
  try {
    const msgId = String(data?.common?.msgId || '');
    if (msgId && msgId !== '0') {
      if (engage.seen.has(msgId)) return;
      engage.seen.add(msgId);
      if (engage.seen.size > 5000) engage.seen.delete(engage.seen.values().next().value);
    }
    engageOpen();
    const key = engageKey(data?.user);
    if (!key) return;
    const gift = data.gift ?? data.giftDetails ?? {};
    const id = String(data.giftId || gift.id || '');
    const name = String(gift.name || gift.giftName || (id ? `Gift ${id}` : 'Gift')).slice(0, 40);
    const type = Number(gift.type ?? gift.giftType) || 0;
    const count = Math.max(1, Number(data.repeatCount) || 1);
    const ended = Boolean(Number(data.repeatEnd));
    const group = String(data.groupId || '');
    let add = count;
    if (type === 1 || gift.combo === true) {
      if (group && group !== '0') {
        const combo = `${key}|${id}|${group}`;
        const before = engage.combos.get(combo) || 0;
        add = count - before;
        if (add > 0) engage.combos.set(combo, count);
        if (engage.combos.size > 2000) engage.combos.delete(engage.combos.keys().next().value);
      } else if (!ended) add = 0; // no combo ID: only its end event says the total
    }
    const kind = `gift ${name} | type ${type} | coins ${Number(gift.diamondCount) || 0} | group ${group ? 'yes' : 'no'} | end ${ended}`.slice(0, 120);
    if (engage.kinds[kind] || Object.keys(engage.kinds).length < 80) engage.kinds[kind] = (engage.kinds[kind] || 0) + 1;
    engage.dirty = true;
    if (add <= 0) return;
    const row = (engage.users[key] ||= [0, 0, 0]);
    row[3] = (row[3] || 0) + add * (Number(gift.diamondCount) || 0);
    row[4] ||= {};
    row[4][name] = (row[4][name] || 0) + add;
    engage.changed.add(key);
  } catch { /* the record is optional */ }
}
/** A share, repost or follow. The kinds are counted too, to see what TikTok really sends. */
function engageSocial(data) {
  try {
    const key = String(data?.common?.displayText?.key || '');
    const action = String(data?.action ?? '');
    engageOpen();
    const kind = `${key || 'no key'} | action ${action} | type ${data?.shareType ?? ''} | target ${data?.shareTarget ?? ''}`.slice(0, 120);
    if (engage.kinds[kind] || Object.keys(engage.kinds).length < 40) engage.kinds[kind] = (engage.kinds[kind] || 0) + 1;
    engage.dirty = true;
    if (/repost/i.test(`${key} ${data?.shareType ?? ''} ${data?.shareTarget ?? ''}`)) engageAdd(data, 2, 1);
    else if (/follow/i.test(key)) return;
    else if (/share/i.test(key) || action === '3') engageAdd(data, 1, 1);
  } catch { /* the record is optional */ }
}
setInterval(async () => {
  if (!engage.dirty || engage.writing || !engage.day) return;
  engage.dirty = false;
  engage.writing = true;
  const file = engageFile(engage.day);
  try {
    await fs.promises.mkdir(ENGAGE_DIR, { recursive: true });
    await fs.promises.writeFile(`${file}.tmp`, engageText());
    await fs.promises.rename(`${file}.tmp`, file);
  } catch { engage.dirty = true; }
  engage.writing = false;
}, 15000).unref();
// To the page: only who changed. Nothing is kept for a closed page, it reads the whole record when it opens.
setInterval(() => {
  if (!engage.changed.size && !engage.named.size && !engage.reset) return;
  const users = {}, names = {};
  for (const key of engage.named) names[key] = engage.names[key];
  for (const key of engage.changed) if (engage.users[key] && !key.startsWith('#')) users[key] = engage.users[key];
  const reset = engage.reset;
  engage.changed.clear();
  engage.named.clear();
  engage.reset = false;
  if (page?.readyState === WebSocket.OPEN) page.send(JSON.stringify({ type: 'engage', reset, users: reset ? engage.users : users, names: reset ? engage.names : names }));
}, 2000).unref();
/** One live day's record, by daily tab name (2212 = the newest Dec 22). */
app.get('/api/engage', (req, res) => {
  const m = String(req.query.tab || '').match(/^(\d{2})(\d{2})$/);
  const hour = Number(req.query.hour);
  if (Number.isInteger(hour) && hour >= 0 && hour <= 12) engage.hour = hour;
  if (!m) return res.json({ found: false, users: {} });
  const end = `-${m[2]}-${m[1]}`;
  engageOpen();
  if (engage.day.endsWith(end)) return res.json({ found: Object.keys(engage.users).length > 0, users: engage.users, names: engage.names });
  try {
    const file = fs.readdirSync(ENGAGE_DIR).filter((f) => f.endsWith(`${end}.json`)).sort().pop();
    if (file) return res.json({ found: true, users: JSON.parse(fs.readFileSync(path.join(ENGAGE_DIR, file), 'utf8')).users || {} });
  } catch { /* none recorded */ }
  res.json({ found: false, users: {} });
});


  return { liveLogStart, liveLogCount, liveLogEnd, minerComment, engageSeen, engageAdd, engageGift, engageSocial };
};
