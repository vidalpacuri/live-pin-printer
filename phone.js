'use strict';
// Phone / tablet / iPad app: does the laptop server's work inside the page, so no laptop is needed.
// Only active in the phone build (window.PHONE_APP is set there); on the laptop it does nothing.
//  - /api/... requests are answered here (Google Sheet reading and writing, license, feedback).
//  - The page's link to the laptop app (/ws) is replaced by a direct link to TikTok through Euler Stream.
// Keep the sheet code in step with server.js.
(() => {
  if (!window.PHONE_APP) return;

  const realFetch = window.fetch.bind(window);
  const RealWebSocket = window.WebSocket;
  const SELLER = window.PHONE_SELLER || { supportContact: '', feedbackUrl: '', version: '' };

  const J = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const timeout = (ms) => (AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
  const SHEET_ID = /^[a-zA-Z0-9_-]{20,100}$/;
  const SCRIPT_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  const BAD_LINK = () => J({ error: 'That does not look like a Google Sheets link.' }, 400);

  /* ---------- license (same keys as the laptop app, checked on the phone) ---------- */

  const LICENSE_SPKI = 'MCowBQYDK2VwAyEAW9/X0D4hjoyHI2BvTSsIYsoOjxjB6Q09Hp0FAm/NoXU=';
  const LICENSE_STORE = 'livepin_phone_license';
  const b64urlBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)), (c) => c.charCodeAt(0));

  async function readLicenseKey(key) {
    const parts = String(key ?? '').trim().replace(/\s+/g, '').split('.');
    if (parts.length !== 3 || parts[0] !== 'LP1') return null;
    try {
      const pub = await crypto.subtle.importKey('spki', b64urlBytes(LICENSE_SPKI.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')), { name: 'Ed25519' }, false, ['verify']);
      const ok = await crypto.subtle.verify({ name: 'Ed25519' }, pub, b64urlBytes(parts[2]), new TextEncoder().encode(parts[1]));
      if (!ok) return null;
      const data = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
      return { id: String(data.id), name: String(data.n), issued: String(data.t), updatesUntil: String(data.u) };
    } catch (err) {
      if (err?.name === 'NotSupportedError') throw new Error('This browser is too old to check the license. Update Chrome or Safari, then try again.');
      return null;
    }
  }

  let license = null;
  const licenseReady = (async () => {
    try {
      const key = JSON.parse(localStorage.getItem(LICENSE_STORE) || 'null')?.key;
      const found = key && await readLicenseKey(key);
      license = found ? { ...found, key } : null;
    } catch { license = null; }
  })();
  const publicLicense = () => (license ? { active: true, id: license.id, name: license.name, updatesUntil: license.updatesUntil } : { active: false });

  /* ---------- Google Sheet ---------- */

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

  async function readTab(id, tab) {
    const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
    const response = await realFetch(url, { signal: timeout(20000) });
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('csv')) return null;
    return parseCsv(await response.text());
  }

  const dpColumn = (header) => header.findIndex((name) => /\bDP\b|DOWN\s*-?\s*PAY/.test(name));
  const monthTabsOf = (q, max = 31) => [...new Set(String(q ?? '').split(',').filter((t) => /^\d{4}$/.test(t)))].slice(0, max);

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

  function rowReader(header, all) {
    const col = (name) => header.indexOf(name);
    const dpC = dpColumn(header);
    const cell = (r, n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
    const num = (r, n) => Number(cell(r, n).replace(/[^\d.-]/g, '')) || 0;
    const toRow = (r) => ({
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
    });
    return { col, cell, num, toRow, all };
  }

  function summaryRows(all) {
    const header = (all?.[0] ?? []).map((name) => name.trim().toUpperCase());
    const { col, cell, toRow } = rowReader(header, all);
    if (!all?.length || col('DATE') < 0 || col('USERNAME') < 0 || col('AMOUNT') < 0) return null;
    const rows = all.slice(1).filter((r) => cell(r, 'DATE') && (cell(r, 'USERNAME') || cell(r, 'SOLD TO'))).map(toRow);
    return { rows, hasCapital: col('CAPITAL') >= 0 };
  }

  function dailyTabRows(all, tab) {
    if (!all?.length) return null;
    const header = all[0].map((name) => name.trim().toUpperCase());
    const { col, cell, toRow } = rowReader(header, all);
    if (col('USERNAME') < 0 || col('AMOUNT') < 0) return null;
    const body = all.slice(1).filter((r) => cell(r, 'USERNAME') || cell(r, 'SOLD TO'));
    const day = body.map((r) => cell(r, 'DATE')).find(Boolean)?.match(/\b(\d{1,2})\b/)?.[1];
    if (day && Number(day) !== Number(tab.slice(0, 2))) return null;
    return { rows: body.map(toRow), hasCapital: col('CAPITAL') >= 0 };
  }

  function namesFromCombinedTab(csv) {
    const [header, ...rows] = csv;
    const tables = findTables(header ?? []);
    const jjTable = tables.find((t) => !('AMOUNT' in t.columns) && !('ORDER ID' in t.columns));
    const rtsTable = tables.find((t) => 'AMOUNT' in t.columns && !('ORDER ID' in t.columns));
    if (!jjTable || !rtsTable) return null;
    return { jj: collectNames(rows, jjTable), rts: collectNames(rows, rtsTable) };
  }

  function namesFromOwnTab(csv) {
    if (!csv?.length) return null;
    const header = csv[0].map((name) => name.trim().toUpperCase());
    if (header.includes('USERNAME')) {
      const columns = {};
      header.forEach((name, column) => { if (name && !(name in columns)) columns[name] = column; });
      if ('ORDER ID' in columns || 'SOLD TO' in columns) return null;
      return collectNames(csv.slice(1), { columns });
    }
    if (!/^\d{4}-\d{1,2}-\d{1,2}|^\d{1,2}\/\d{1,2}\/\d{2,4}/.test((csv[0][0] ?? '').trim())) return null;
    return collectNames(csv, { columns: { DATE: 0, NAME: 1, USERNAME: 2 } });
  }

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

  /** Sends a request to the seller's sheet script (Apps Script web app). Plain text, so the browser allows it. */
  async function postScript(url, body, ms = 30000) {
    const response = await realFetch(String(url).trim(), {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: timeout(ms),
    });
    return response.text();
  }
  const sheetIdFrom = (value) => {
    const id = String(value ?? '').trim();
    if (!id) return '';
    return SHEET_ID.test(id) ? id : null;
  };

  /* ---------- the routes the page calls ---------- */

  const routes = {
    'GET /api/license': async () => { await licenseReady; return J(publicLicense()); },

    'POST /api/license': async ({ body }) => {
      await licenseReady;
      const key = String(body?.key ?? '').trim().replace(/\s+/g, '');
      let found;
      try { found = await readLicenseKey(key); } catch (err) { return J({ ...publicLicense(), error: err.message }); }
      if (!found) return J({ ...publicLicense(), error: 'That license key is not valid. Copy the whole key, starting with LP1.' });
      try { localStorage.setItem(LICENSE_STORE, JSON.stringify({ key, activated: new Date().toISOString() })); } catch { /* kept for this visit */ }
      license = { ...found, key };
      return J(publicLicense());
    },

    'GET /api/seller': () => J({ supportContact: String(SELLER.supportContact || ''), feedback: SCRIPT_URL.test(String(SELLER.feedbackUrl || '').trim()), version: SELLER.version || '' }),

    'POST /api/feedback': async ({ body: b = {} }) => {
      if (!SCRIPT_URL.test(String(SELLER.feedbackUrl || '').trim())) return J({ ok: false, error: 'not_set' });
      await licenseReady;
      try {
        const text = await postScript(SELLER.feedbackUrl, {
          stars: Number(b.stars) || 0,
          liked: String(b.liked ?? '').slice(0, 2000),
          problems: String(b.problems ?? '').slice(0, 2000),
          ideas: String(b.ideas ?? '').slice(0, 2000),
          contact: String(b.contact ?? '').slice(0, 200),
          printer: String(b.printer ?? '').slice(0, 30),
          labels: Number(b.labels) || 0,
          shop: license?.name ?? '',
          licenseId: license?.id ?? '',
          version: SELLER.version || '',
          os: `phone ${navigator.userAgent.match(/Android|iPhone|iPad|Macintosh|Windows/)?.[0] || ''}`.trim(),
        }, 20000);
        const result = JSON.parse(text);
        return J(result.ok ? { ok: true } : { ok: false, error: result.error || 'Google did not accept it.' });
      } catch {
        return J({ ok: false, error: 'Could not reach Google. Check the internet connection and try again.' });
      }
    },

    'GET /api/sheet/orders': async ({ query }) => {
      const id = query.get('id') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      const tabs = String(query.get('tabs') ?? '').split(',').filter((t) => /^[\w -]{1,30}$/.test(t)).slice(0, 20);
      const results = await Promise.all(tabs.map(async (tab) => {
        try { const rows = await readTab(id, tab); return rows ? { tab, rows } : null; } catch { return null; }
      }));
      const orders = {};
      const tabsRead = [];
      for (const result of results) {
        if (!result) continue;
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
          const name = (row[nameColumn] ?? '').trim();
          const order = orders[orderId] ?? (orders[orderId] = { username, name, tab: result.tab, users: [] });
          if (!order.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) order.users.push({ username, name });
        }
      }
      if (!tabsRead.length) return J({ error: 'Could not read the sales tabs. Check the sheet link and that anyone with the link can view it.' }, 502);
      return J({ orders, tabsRead });
    },

    'GET /api/sheet/unpaid': async ({ query }) => {
      const id = query.get('id') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      const tabs = monthTabsOf(query.get('tabs'));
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
          const rowDp = dpC >= 0 ? Number(String(r[dpC] ?? '').replace(/[^\d.]/g, '')) || 0 : 0;
          const who = { tab: result.tab, date: dateC >= 0 ? (r[dateC] ?? '').trim() : '', username: (r[userC] ?? '').trim().replace(/^@+/, '') };
          if (rowDp > 0) dp.push({ ...who, amount: rowDp });
          if (dpC < 0 && /\bDP\b|DOWN\s*PAY/i.test(r[orderC] ?? '') && amount > 0) { dp.push({ ...who, amount }); continue; }
          if ((r[paidC] ?? '').trim() || ((r[orderC] ?? '').trim() && !/^PF$/i.test((r[orderC] ?? '').trim()))) continue;
          if (amount <= 0) continue;
          const items = Math.max(1, Number(r[itemsC]) || 1);
          const deduction = dedC >= 0 ? Number(String(r[dedC] ?? '').replace(/[^\d.]/g, '')) || 0 : 0;
          rows.push({ ...who, name: nameC >= 0 ? (r[nameC] ?? '').trim() : '', items, dp: rowDp, price: Math.round((Math.max(0, amount - deduction) / items) * 100) / 100 });
        }
      }
      if (!tabsRead.length) return J({ error: 'Could not read the daily tabs. Check the sheet link and that anyone with the link can view it.' }, 502);
      return J({ rows, dp, tabsRead });
    },

    'GET /api/sheet/month': async ({ query }) => {
      const id = query.get('id') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      const tabs = monthTabsOf(query.get('tabs'));
      if (tabs.length) {
        const results = await Promise.all(tabs.map(async (tab) => {
          try { return { tab, data: dailyTabRows(await readTab(id, tab), tab) }; } catch { return { tab, data: null, failed: true }; }
        }));
        const read = results.filter((r) => r.data);
        const failed = results.filter((r) => r.failed).map((r) => r.tab);
        const rows = read.flatMap((r) => r.data.rows.map((row) => ({ ...row, date: row.date || r.tab, tab: r.tab })));
        let summary = null;
        try { summary = summaryRows(await readTab(id, 'Summary')); } catch { /* no Summary tab */ }
        const covered = new Set(rows.map((r) => r.date));
        const extra = (summary?.rows ?? []).filter((r) => !covered.has(r.date));
        if (!read.length && !extra.length) return J({ found: false, rows: [], failed, error: 'Could not read the daily tabs of this month. Check the sheet link and that anyone with the link can view it.' });
        const dayOf = (r) => Number(String(r.date).match(/\b(\d{1,2})\b/)?.[1]) || 0;
        return J({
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
        if (!summary) return J({ found: false, rows: [], error: 'No Summary tab with DATE, USERNAME and AMOUNT columns in this sheet.' });
        return J({ found: true, rows: summary.rows, hasCapital: summary.hasCapital });
      } catch {
        return J({ error: 'Could not reach Google Sheets.' }, 502);
      }
    },

    'GET /api/sheet/bales': async ({ query }) => {
      const id = query.get('id') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      try {
        const [settings, overall] = await Promise.all([readTab(id, 'BALE SETTINGS'), readTab(id, 'OVERALL')]);
        const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
        const table = (all, need) => {
          if (!all?.length) return null;
          const h = all.slice(0, 6).findIndex((r) => need.every((n) => r.map((x) => x.trim().toUpperCase()).includes(n)));
          if (h < 0) return null;
          const head = all[h].map((x) => x.trim().toUpperCase());
          return { cell: (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : ''), rows: all.slice(h + 1) };
        };
        const s = table(settings, ['BALE CODE', 'TOTAL PCS']);
        const o = table(overall, ['ITEM CODE', 'PAID']);
        if (!s && !o) return J({ error: 'Could not read the BALE SETTINGS and OVERALL tabs. Check the workbook link and that anyone with the link can view it.' }, 502);
        const bales = s ? s.rows.map((r) => ({
          code: s.cell(r, 'BALE CODE'), pcs: num(s.cell(r, 'TOTAL PCS')), cost: num(s.cell(r, 'BALE COST')),
          cap: num(s.cell(r, 'CAPITAL PER PC')), status: s.cell(r, 'STATUS').toUpperCase(),
        })).filter((b) => b.code) : [];
        const sales = o ? o.rows.filter((r) => o.cell(r, 'ITEM CODE')).map((r) => ({
          date: o.cell(r, 'DATE'), code: o.cell(r, 'ITEM CODE'), qty: num(o.cell(r, 'TOTAL ITEM/S')),
          amount: num(o.cell(r, 'AMOUNT')), deduction: num(o.cell(r, 'DEDUCTION')), paid: o.cell(r, 'PAID').toUpperCase(),
          buyer: o.cell(r, 'SOLD TO'), user: o.cell(r, 'USERNAME'), order: o.cell(r, 'ORDER ID'), mop: o.cell(r, 'MOP').toUpperCase(), source: o.cell(r, 'SOURCE OF SALES'),
        })) : [];
        return J({ bales, sales, hasSettings: Boolean(s), hasOverall: Boolean(o) });
      } catch {
        return J({ error: 'Could not reach Google Sheets.' }, 502);
      }
    },

    'GET /api/sheet/expenses': async ({ query }) => {
      const id = query.get('id') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      try {
        const all = await readTab(id, 'EXPENSES');
        const h = (all ?? []).slice(0, 6).findIndex((r) => ['DATE', 'AMOUNT'].every((n) => r.map((x) => x.trim().toUpperCase()).includes(n)));
        if (h < 0) return J({ error: 'No EXPENSES tab with DATE and AMOUNT columns in the LIVE SELLING SALES workbook.' }, 404);
        const head = all[h].map((x) => x.trim().toUpperCase());
        const cell = (r, n) => (head.indexOf(n) >= 0 ? String(r[head.indexOf(n)] ?? '').trim() : '');
        const rows = all.slice(h + 1).map((r) => ({
          date: cell(r, 'DATE'), item: cell(r, 'ITEMS') || cell(r, 'ITEM'), amount: Number(cell(r, 'AMOUNT').replace(/[^\d.-]/g, '')) || 0,
        })).filter((r) => r.amount);
        return J({ rows });
      } catch {
        return J({ error: 'Could not reach Google Sheets.' }, 502);
      }
    },

    'GET /api/sheet/day': async ({ query }) => {
      const id = query.get('id') ?? '';
      const tab = query.get('tab') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      if (!/^\d{4}$/.test(tab)) return J({ error: 'That is not a daily tab name.' }, 400);
      try {
        const all = await readTab(id, tab);
        if (!all?.length) return J({ error: 'Could not read the daily tab.' }, 502);
        const header = all[0].map((name) => name.trim().toUpperCase());
        const { col, cell, toRow } = rowReader(header, all);
        if (col('USERNAME') < 0 || col('AMOUNT') < 0) return J({ tab, found: false, rows: [] });
        const body = all.slice(1).filter((r) => cell(r, 'USERNAME') || cell(r, 'SOLD TO'));
        const day = body.map((r) => cell(r, 'DATE')).find(Boolean)?.match(/\b(\d{1,2})\b/)?.[1];
        if (day && Number(day) !== Number(tab.slice(0, 2))) return J({ tab, found: false, rows: [] });
        const rows = body.map((r) => {
          const { date, bale, ...row } = toRow(r); // eslint-disable-line no-unused-vars
          return row;
        });
        let capitalRows = null;
        let capitalSource = col('CAPITAL') >= 0 ? 'daily tab' : '';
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
          } catch { /* No Summary tab: totals without capital. */ }
        }
        return J({ tab, found: true, rows, hasDp: dpColumn(header) >= 0, capitalRows, capitalSource });
      } catch {
        return J({ error: 'Could not reach Google Sheets.' }, 502);
      }
    },

    'GET /api/sheet/daycounts': async ({ query }) => {
      const id = query.get('id') ?? '';
      const tab = query.get('tab') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      if (!/^[\w -]{1,30}$/.test(tab)) return J({ error: 'That is not a tab name.' }, 400);
      try {
        const rows = await readTab(id, tab);
        if (!rows) return J({ error: 'Could not read today\'s tab.' }, 502);
        const header = (rows[0] ?? []).map((name) => name.trim().toUpperCase());
        const userColumn = header.indexOf('USERNAME');
        if (userColumn < 0 || !header.includes('SOLD TO')) return J({ tab, counts: {}, found: false });
        const counts = {};
        for (const row of rows.slice(1)) {
          const key = (row[userColumn] ?? '').trim().replace(/^@+/, '').toLowerCase();
          if (key) counts[key] = (counts[key] ?? 0) + 1;
        }
        return J({ tab, counts, found: true });
      } catch {
        return J({ error: 'Could not reach Google Sheets.' }, 502);
      }
    },

    'GET /api/sheet/watchlists': async ({ query }) => {
      const id = query.get('id') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      const tabs = monthTabsOf(query.get('tabs'));
      try {
        const [[combined, jjTab, rtsTab], daily] = await Promise.all([
          Promise.all(['JJ RTS', 'JJ', 'RTS'].map((tab) => readTab(id, tab).catch(() => null))),
          dailyWatchNames(id, tabs),
        ]);
        if (!combined && !jjTab && !rtsTab && !daily.jj.length && !daily.rts.length) {
          return J({ error: 'Could not open the sheet. Check the link, and that anyone with the link can view it.' }, 502);
        }
        let lists = combined && namesFromCombinedTab(combined);
        if (!lists) {
          const jj = namesFromOwnTab(jjTab);
          const rts = namesFromOwnTab(rtsTab);
          if (!jj && !rts && !daily.jj.length && !daily.rts.length) return J({ error: 'Could not find the JJ and RTS tabs (or a JJ RTS tab), so the lists were left as they are.' }, 502);
          lists = { jj: jj ?? [], rts: rts ?? [] };
        }
        const fromTabs = { jj: lists.jj.length, rts: lists.rts.length };
        lists = { jj: mergeNames(lists.jj, daily.jj), rts: mergeNames(lists.rts, daily.rts) };
        if (!lists.jj.length && !lists.rts.length) return J({ error: 'The JJ and RTS lists came back empty, so they were left as they are.' }, 502);
        return J({ ...lists, fromTabs, fromDaily: { jj: daily.jj.length, rts: daily.rts.length, tabs: daily.tabs } });
      } catch {
        return J({ error: 'Could not reach Google Sheets. Check the internet connection.' }, 502);
      }
    },

    'GET /api/sheet/tabs': async ({ query }) => {
      const id = query.get('id') ?? '';
      if (!SHEET_ID.test(id)) return BAD_LINK();
      try {
        const html = await (await realFetch(`https://docs.google.com/spreadsheets/d/${id}/htmlview`, { signal: timeout(15000) })).text();
        const unescapeJs = (text) => text
          .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\(.)/g, '$1');
        const tabs = [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)",[^}]*?gid: "(\d+)"/g)].map(([, name, gid]) => ({ name: unescapeJs(name), gid }));
        return J({ tabs });
      } catch {
        return J({ tabs: [] });
      }
    },

    'POST /api/sheet/proof': async ({ body }) => {
      const { url, name, image } = body ?? {};
      if (!SCRIPT_URL.test(String(url).trim())) return J({ ok: false, error: 'The Daily tab script link in Settings is missing or not an /exec link.' });
      if (typeof image !== 'string' || !/^[A-Za-z0-9+/=]{100,4000000}$/.test(image)) return J({ ok: false, error: 'No picture to save.' });
      try {
        const text = await postScript(url, { action: 'proof', name: String(name || 'proof.jpg').slice(0, 120), image });
        let result;
        try { result = JSON.parse(text); } catch { return J({ ok: false, error: 'Google did not accept the picture. Check the script is deployed with access set to Anyone.' }); }
        if (!result.ok && /Missing tab/i.test(result.error || '')) result.error = 'The sheet script must be updated to version 5 (google-sheet-script/Code.gs) to save screenshots.';
        return J(result);
      } catch {
        return J({ ok: false, error: 'Could not reach Google. Check the internet connection.' });
      }
    },

    'POST /api/sheet/append': async ({ body }) => {
      const { url, id, tab, name, username } = body ?? {};
      const mop = /^[\w ]{1,20}$/.test(String(body?.mop ?? '')) ? String(body.mop) : '';
      const deduction = Math.max(0, Math.min(1000000, Number(body?.deduction) || 0));
      const amount = Math.max(0, Math.min(1000000, Number(body?.amount) || 0));
      if (!SCRIPT_URL.test(String(url).trim())) return J({ ok: false, error: 'That is not a Google Apps Script web app link. It should end in /exec.' });
      const sheet = sheetIdFrom(body?.sheet);
      if (sheet === null) return J({ ok: false, error: 'The Google Sheet link in Settings does not look right.' });
      try {
        const text = await postScript(url, { id, tab, name, username, amount, mop, deduction, sheet });
        try { return J(JSON.parse(text)); } catch { return J({ ok: false, error: 'Google did not accept the request. Check the script is deployed with access set to Anyone.' }); }
      } catch {
        return J({ ok: false, error: 'Could not reach Google. Check the internet connection.' });
      }
    },

    'POST /api/sheet/notes': async ({ body }) => {
      const { url, tabs } = body ?? {};
      if (!SCRIPT_URL.test(String(url).trim())) return J({ ok: false, error: 'That is not a Google Apps Script web app link.' });
      const sheet = sheetIdFrom(body?.sheet);
      if (sheet === null) return J({ ok: false, error: 'The Google Sheet link in Settings does not look right.' });
      try {
        const result = JSON.parse(await postScript(url, { action: 'notes', sheet, tabs: Array.isArray(tabs) ? tabs.slice(0, 20).map(String) : [] }));
        if (!result.notes) return J({ ok: false, error: 'The Google script needs updating to read notes.' });
        return J(result);
      } catch {
        return J({ ok: false, error: 'Could not read the notes from Google.' });
      }
    },

    // Windows printing lives on the laptop only.
    'GET /api/printers': () => J({ printers: [] }),
    'GET /api/printer-default': () => J({ error: 'Not available on the phone app' }, 404),
    'GET /api/printer-paper': () => J({ error: 'Not available on the phone app' }, 404),
    'GET /api/printer-status': () => J({ error: 'Not available on the phone app' }, 404),
  };

  window.fetch = async (input, init = {}) => {
    const raw = typeof input === 'string' ? input : input?.url ?? String(input);
    const url = new URL(raw, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    const method = String(init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    const route = routes[`${method} ${url.pathname}`];
    if (!route) return J({ ok: false, error: 'This part of the app only works on the laptop.' }, 404);
    let body = null;
    if (typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = null; } }
    try {
      return await route({ query: url.searchParams, body });
    } catch (err) {
      console.error(err);
      return J({ ok: false, error: err?.message || 'Something went wrong.' }, 500);
    }
  };

  /* ---------- TikTok LIVE, straight from the phone through Euler Stream ---------- */

  const EULER_WS_URL = 'wss://ws.eulerstream.com';
  const MAX_RETRIES = 10;
  const CLOSE = { STREAM_END: 4005, NO_MESSAGES: 4006, INVALID_OPTIONS: 4400, INVALID_AUTH: 4401, NO_PERMISSION: 4403, NOT_LIVE: 4404, TOO_MANY: 4429 };
  const tiktok = { connection: null, username: null, wanted: false, retries: 0, timer: null, apiKey: '', status: { platform: 'tiktok', state: 'disconnected' } };
  let page = null; // The page's stand-in socket.
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const send = (message) => page?.deliver(message);

  function setTikTok(state, error = null) {
    tiktok.status = { platform: 'tiktok', state, username: tiktok.username, error };
    send({ type: 'status', ...tiktok.status });
  }

  function normalizeUsername(input) {
    const text = String(input ?? '').trim();
    const fromUrl = text.match(/tiktok\.com\/@([^/?#\s]+)/i);
    return (fromUrl ? fromUrl[1] : text).replace(/^@+/, '');
  }

  function describeClose(code, reason) {
    switch (code) {
      case CLOSE.STREAM_END: return { text: 'The live has ended.', retry: false };
      case CLOSE.NOT_LIVE: return { text: `@${tiktok.username} is not live right now.`, retry: false };
      case CLOSE.INVALID_AUTH:
      case CLOSE.NO_PERMISSION:
        return { text: 'The Euler Stream API key was not accepted. Check it in Settings → Live Connection.', retry: false };
      case CLOSE.INVALID_OPTIONS: return { text: `Could not connect to @${tiktok.username}. Check the username.`, retry: false };
      case CLOSE.TOO_MANY: return { text: 'Too many TikTok connections at once on this Euler Stream key. Wait a minute, then try again.', retry: false };
      default: return { text: reason || 'Connection dropped. Check the phone\'s internet.', retry: true };
    }
  }

  function closeTikTok() {
    clearTimeout(tiktok.timer);
    const old = tiktok.connection;
    tiktok.connection = null;
    if (old) {
      old.onmessage = null; old.onclose = null; old.onerror = null;
      try { old.close(1000); } catch { /* already closed */ }
    }
  }

  function retryTikTok(reason) {
    if (!tiktok.wanted) return;
    if (++tiktok.retries > MAX_RETRIES) {
      tiktok.wanted = false;
      setTikTok('disconnected', `Gave up reconnecting. ${reason}`);
      return;
    }
    setTikTok('connecting', `Reconnecting, attempt ${tiktok.retries} of ${MAX_RETRIES}. ${reason}`);
    tiktok.timer = setTimeout(openTikTok, Math.min(5000 * 2 ** (tiktok.retries - 1), 60000));
  }

  function tiktokUser(user) {
    const handle = user?.uniqueId || user?.displayId;
    const id = user?.userId || user?.id;
    return { username: handle ? `@${handle}` : '', displayName: user?.nickname ?? '', platformUserId: id ? String(id) : undefined };
  }
  const commentText = (data) => data?.comment || data?.content || '';
  const eventKind = (type) => String(type ?? '').replace(/^Webcast/i, '').replace(/Message$/i, '').toLowerCase();
  const isStreamEnd = (data) => [3, '3', 'STREAM_ENDED', 'CONTROL_ACTION_STREAM_ENDED'].includes(data?.action);

  function handleTikTokEvent(type, data) {
    const kind = eventKind(type);
    if (kind === 'chat') {
      const message = commentText(data);
      if (!message) return;
      send({ type: 'chat', platform: 'tiktok', id: data.common?.msgId ? String(data.common.msgId) : newId(), ...tiktokUser(data.user), message });
    } else if (kind === 'roompin') {
      const chat = data.chatMessage;
      const message = commentText(chat);
      if (!message || Number(data.action) === 2) return;
      send({
        type: 'pin', platform: 'tiktok', id: String(data.pinId || chat.common?.msgId || newId()),
        msgId: chat.common?.msgId ? String(chat.common.msgId) : '', ...tiktokUser(chat.user), message,
      });
    } else if (kind === 'member' && data?.user) {
      send({ type: 'join', platform: 'tiktok', id: newId(), ...tiktokUser(data.user) });
    } else if (kind === 'control' && isStreamEnd(data)) {
      tiktok.wanted = false;
      closeTikTok();
      setTikTok('disconnected', 'The live has ended.');
    }
  }

  function openTikTok() {
    closeTikTok();
    if (!tiktok.apiKey) {
      tiktok.wanted = false;
      setTikTok('disconnected', 'Add your free Euler Stream API key in Settings → Live Connection. Get one at eulerstream.com.');
      return;
    }
    const params = new URLSearchParams({ uniqueId: tiktok.username, apiKey: tiktok.apiKey, 'features.rawMessages': 'false', 'features.bundleEvents': 'true' });
    const conn = new RealWebSocket(`${EULER_WS_URL}?${params}`);
    tiktok.connection = conn;
    const isCurrent = () => tiktok.connection === conn;
    let gotMessage = false;
    const firstAttempt = tiktok.retries === 0;
    if (firstAttempt) setTikTok('connecting');

    conn.onmessage = ({ data: raw }) => {
      if (!isCurrent() || typeof raw !== 'string') return;
      let frame;
      try { frame = JSON.parse(raw); } catch { return; }
      if (!gotMessage) {
        gotMessage = true;
        tiktok.retries = 0;
        setTikTok('connected');
      }
      const events = Array.isArray(frame?.messages) ? frame.messages : [frame];
      for (const event of events) {
        if (!isCurrent()) return;
        const type = event?.type ?? event?.method;
        const data = event?.data ?? event?.message ?? event;
        if (type && data) handleTikTokEvent(type, data);
      }
    };
    conn.onclose = ({ code, reason }) => {
      if (!isCurrent()) return;
      tiktok.connection = null;
      // A browser hides the HTTP answer of a refused connection (code 1006), so a first failure is explained here.
      const described = code === 1006 && !gotMessage && firstAttempt
        ? { text: `Could not connect to @${tiktok.username}. Check that you are live, the username and the Euler Stream key.`, retry: false }
        : describeClose(code, reason);
      if (!described.retry || (firstAttempt && !gotMessage)) {
        tiktok.wanted = false;
        setTikTok('disconnected', described.text);
      } else {
        retryTikTok(described.text);
      }
    };
  }

  // A phone that sleeps or loses signal drops the link; reconnect as soon as it is back.
  const wakeUp = () => {
    if (tiktok.wanted && !tiktok.connection && document.visibilityState === 'visible') {
      clearTimeout(tiktok.timer);
      openTikTok();
    }
  };
  window.addEventListener('online', wakeUp);
  document.addEventListener('visibilitychange', wakeUp);

  async function fromPage(message) {
    switch (message?.type) {
      case 'connect':
        tiktok.username = normalizeUsername(message.username);
        tiktok.apiKey = String(message.apiKey ?? '').trim();
        if (!tiktok.username) return setTikTok('disconnected', 'Enter a TikTok username.');
        await licenseReady;
        if (!license) return setTikTok('disconnected', 'Activate your license in Settings → License to connect to a live. Demo mode works without one.');
        tiktok.wanted = true;
        tiktok.retries = 0;
        openTikTok();
        break;
      case 'disconnect':
        tiktok.wanted = false;
        closeTikTok();
        setTikTok('disconnected');
        break;
      default:
    }
    return undefined;
  }

  /** Stands in for the page's link to the laptop app. */
  class PhoneLink extends EventTarget {
    constructor() {
      super();
      this.readyState = 0;
      this.onmessage = null; this.onopen = null; this.onclose = null; this.onerror = null;
      page = this;
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.(new Event('open'));
        this.deliver({ type: 'status', ...tiktok.status });
      }, 0);
    }
    deliver(message) {
      if (this.readyState !== 1) return;
      const event = new MessageEvent('message', { data: JSON.stringify(message) });
      this.onmessage?.(event);
      this.dispatchEvent(event);
    }
    send(text) {
      let message;
      try { message = JSON.parse(text); } catch { return; }
      fromPage(message);
    }
    close() { this.readyState = 3; }
  }

  function PhoneWebSocket(url, protocols) {
    const target = new URL(url, location.href);
    if (target.host === location.host && target.pathname === '/ws') return new PhoneLink();
    return new RealWebSocket(url, protocols);
  }
  for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) PhoneWebSocket[k] = RealWebSocket[k];
  PhoneWebSocket.prototype = RealWebSocket.prototype;
  window.WebSocket = PhoneWebSocket;

  document.documentElement.classList.add('phoneApp');
})();
