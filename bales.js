/* ---------- Bales: the Bale Profit Calculator inside the app ---------- */
// Same layout and math as the Bale Profit Calculator page:
//   My bales (sell the rest at one price) · TikTok fee table · Single item calculator + payout slip · If you sell lower.
// Figures come from the LIVE SELLING SALES workbook (Bales -> workbook link):
//   BALE SETTINGS  which bales are listed (STATUS = ADDED), starting stock (TOTAL PCS), BALE COST and CAPITAL PER PC
//   OVERALL        every sale, the one source of truth for bale sales: ITEM CODE, TOTAL ITEM/S, AMOUNT, DEDUCTION, PAID
// Only PAID = YES counts as sold. Unpaid, JJ and cancelled pieces count as items left.
// The figures follow OVERALL: read again each time the window opens and on Update from Google Sheet.
(() => {
  // Empty until the seller's BALE SETTINGS tab is read. The list then follows its ADDED rows.
  const DEFAULT_LIST = []; // Filled from the seller's own BALE SETTINGS tab.
  const DEFAULT_WORKBOOK = '';
  // From the TikTok income reports: no order processing fee on orders from Nov 1, 2026 (it was ₱5 until Oct 31).
  const DEFAULT_RATES = { comm: 7.3, svc: 5.5, grow: 1.5, txn: 2.24, proc: 0 };
  const DEFAULT_CFG = {
    workbook: DEFAULT_WORKBOOK,
    allprice: 150, bmode: 'cod', bdisc: 10, bpct: 30, ft: '59, 69, 79, 89, 99, 109, 119, 129',
    name: '', mode: 'cod', disc: 10, price: 150, minprofit: 10, step: 10, sold: 80, goal: 50, round: 10, rates: { ...DEFAULT_RATES },
  };
  delete S.bales; // from the first version of this window
  const cfg = S.baleCfg = { ...DEFAULT_CFG, ...(S.baleCfg?.ft ? S.baleCfg : {}) };
  if (!cfg.workbook) cfg.workbook = DEFAULT_WORKBOOK;
  cfg.rates = { ...DEFAULT_RATES, ...(cfg.rates || {}) };
  // Once: a saved ₱5 processing fee becomes ₱0 (TikTok stopped charging it on Nov 1, 2026).
  if (!cfg.procFeeNov2026) { if (Number(cfg.rates.proc) === 5) cfg.rates.proc = 0; cfg.procFeeNov2026 = true; }
  if (!Array.isArray(S.baleList)) S.baleList = DEFAULT_LIST.map((b) => ({ ...b }));
  // A bale added to the built-in list later is added once to a list already saved.
  const LIST_VERSION = 2;
  if ((S.baleListVersion || 1) < LIST_VERSION) {
    for (const b of DEFAULT_LIST) if (!S.baleList.some((x) => String(x.code).toUpperCase() === b.code.toUpperCase())) S.baleList.push({ ...b });
    S.baleListVersion = LIST_VERSION;
  }
  // Last figures read from the sheets, so the window opens with them right away.
  let bales = S.baleList.map((b) => ({ ...b, ...(S.baleFigures?.[b.code] || {}) }));
  let selected = new Set();
  let loading = false;

  const n0 = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  const sym = () => S.currencySymbol || '₱';
  const peso = (v) => `${v < 0 ? '−' : ''}${sym()}${Math.abs(v).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const pesoInt = (v) => { const a = Math.abs(v); return `${v < 0 ? '−' : ''}${sym()}${a.toLocaleString('en-PH', Number.isInteger(r2(a)) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
  const key = (v) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const set = (id, text, cls) => { const node = $(id); if (!node) return; node.textContent = text; if (cls !== undefined) node.className = cls; };
  const td = (text, cls, label) => el('td', { class: cls, text, 'data-label': label });

  /* ---------- fees ---------- */
  function settings(pf, disc, capital) {
    const r = cfg.rates;
    return { capital, comm: n0(r.comm) / 100, svc: n0(r.svc) / 100, grow: n0(r.grow) / 100, txn: n0(r.txn) / 100, procFee: n0(r.proc), pf, disc: Math.max(0, disc) };
  }
  // COD: TikTok fees, 1 piece per order, ₱0 buyer shipping. PF: paid to you, only the PF discount.
  function calc(price, s) {
    if (s.pf) {
      const disc = Math.min(price, s.disc), payout = r2(price - disc), profit = r2(payout - s.capital);
      return { price, pf: true, disc, comm: 0, svc: 0, grow: 0, txn: 0, proc: 0, fees: disc, payout, profit, margin: price > 0 ? profit / price : 0 };
    }
    const comm = r2(price * s.comm), svc = r2(price * s.svc), grow = r2(price * s.grow), txn = r2(price * s.txn), proc = r2(s.procFee);
    const fees = r2(comm + svc + grow + txn + proc), payout = r2(price - fees), profit = r2(payout - s.capital);
    return { price, comm, svc, grow, txn, proc, fees, payout, profit, margin: price > 0 ? profit / price : 0 };
  }
  // Lowest whole-peso price whose profit >= target.
  function lowestPrice(target, s) {
    if (s.pf) return Math.max(0, Math.ceil(r2(s.capital + target + s.disc)));
    const pct = s.comm + s.svc + s.grow + s.txn;
    if (pct >= 1) return null;
    let p = Math.max(0, Math.floor((s.capital + target + s.procFee) / (1 - pct)) - 2);
    for (let i = 0; i < 20; i++, p++) if (calc(p, s).profit >= target) return p;
    return p;
  }
  // Per-piece profit for the rest of a bale under the chosen payment type (COD, PF or a mix).
  function baleCalc(p, cap) {
    const share = cfg.bmode === 'pf' ? 1 : cfg.bmode === 'mix' ? Math.min(100, Math.max(0, n0(cfg.bpct))) / 100 : 0;
    const cod = calc(p, settings(false, 0, cap)), pf = calc(p, settings(true, n0(cfg.bdisc), cap));
    return { profit: r2(cod.profit * (1 - share) + pf.profit * share), cod, pf };
  }

  /* ---------- bale figures ---------- */
  const baleCost = (b) => (n0(b.cost) > 0 ? n0(b.cost) : n0(b.cap) * n0(b.pcs));
  const netOf = (b) => n0(b.gross) - n0(b.fees);
  const recOf = (b) => { const cost = baleCost(b); return cost > 0 ? netOf(b) / cost : 0; };
  /** The bale an item code belongs to: the same code, or else the longest bale code inside it. */
  function baleFor(code, list) {
    const ic = key(code);
    if (!ic || ic.startsWith('HP-')) return null; // handpick items have their own window (Handpick)
    return list.find((b) => key(b.code) === ic) || list.filter((b) => ic.includes(key(b.code))).sort((p, q) => key(q.code).length - key(p.code).length)[0] || null;
  }

  /** The list follows BALE SETTINGS: ADDED bales come in, bales no longer ADDED go out, bales removed in the app stay out. */
  function syncList(rows) {
    const hasStatus = rows.some((x) => x.status);
    const added = rows.filter((x) => !hasStatus || x.status === 'ADDED');
    const inSheet = new Set(rows.map((x) => key(x.code)));
    const active = new Set(added.map((x) => key(x.code)));
    const removed = new Set((S.baleRemoved || []).map(key));
    const seen = new Set();
    S.baleList = [...S.baleList, ...added.map((x) => ({ code: x.code, pcs: x.pcs, cost: x.cost, cap: x.cap }))].filter((b) => {
      const k = key(b.code);
      if (!k || seen.has(k) || removed.has(k) || (inSheet.has(k) && !active.has(k))) return false;
      seen.add(k);
      return true;
    });
  }

  async function update() {
    const note = $('blGsNote');
    const id = String(cfg.workbook).match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
    if (!id) { note.className = 'dim tiny pinkText'; note.textContent = 'Paste the full Google Sheets link of your LIVE SELLING SALES workbook.'; return; }
    loading = true;
    $('blGsBtn').disabled = true;
    note.className = 'dim tiny';
    note.textContent = 'Reading BALE SETTINGS and OVERALL…';
    try {
      const response = await fetch(`/api/sheet/bales?id=${encodeURIComponent(id)}`);
      const book = await response.json();
      if (!response.ok) throw new Error(book.error || 'Could not read the workbook.');
      if (!book.hasOverall) throw new Error('No OVERALL tab with ITEM CODE and PAID columns in that workbook.');
      syncList(book.bales);
      // Starting stock, bale cost and capital per piece from BALE SETTINGS (the ADDED row when a bale is listed twice).
      const list = S.baleList;
      for (const b of list) {
        const rows = book.bales.filter((x) => key(x.code) === key(b.code));
        const row = rows.find((x) => x.status === 'ADDED') || rows[rows.length - 1];
        if (row) Object.assign(b, { code: row.code, pcs: row.pcs, cost: row.cost, cap: row.cap || (row.pcs ? r2(row.cost / row.pcs) : 0) });
      }
      // Paid sales: every PAID = YES row of OVERALL.
      const agg = new Map(list.map((b) => [b.code, { sold: 0, gross: 0, fees: 0 }]));
      const add = (code, qty, amount, deduction) => {
        const b = baleFor(code, list);
        if (!b) return;
        const g = agg.get(b.code);
        g.sold += qty; g.gross += qty * amount; g.fees += deduction;
      };
      let overallRows = 0;
      for (const r of book.sales) {
        if (r.paid !== 'YES') continue;
        add(r.code, r.qty, r.amount, r.deduction);
        overallRows++;
      }
      // The newest date in OVERALL, so it is clear how far the sales go.
      const lastDate = [...book.sales].reverse().find((r) => r.date)?.date || '';
      allSales = book.sales;
      const figures = {};
      for (const b of list) {
        const g = agg.get(b.code), cap = n0(b.pcs) > 0 ? baleCost(b) / n0(b.pcs) : n0(b.cap);
        figures[b.code] = { left: Math.max(0, n0(b.pcs) - g.sold), gross: r2(g.gross), fees: r2(g.fees), earned: r2(g.gross - g.fees - cap * g.sold) };
      }
      S.baleFigures = figures;
      S.baleUpdated = Date.now();
      saveSettings();
      bales = list.map((b) => ({ ...b, ...figures[b.code] }));
      note.className = 'dim tiny okText';
      note.textContent = `Updated ${plural(list.length, 'bale')} · ${new Date().toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${overallRows} paid rows from OVERALL${lastDate ? `, sales up to ${lastDate}` : ''}`;
    } catch (err) {
      note.className = 'dim tiny pinkText';
      note.textContent = oldServerHint(err);
    } finally {
      loading = false;
      $('blGsBtn').disabled = false;
      buildBales();
      syncFromBale();
      render();
      fillReportPicker();
      renderReport();
      if (cfg.tab === 'prices') renderPrices();
    }
  }

  /* ---------- My bales ---------- */
  function buildBales() {
    // Sorted by capital recovered, closest to 100% first. Fully recovered bales get their own table.
    const byRec = bales.map((b, i) => ({ b, i })).sort((x, y) => recOf(y.b) - recOf(x.b) || x.b.code.localeCompare(y.b.code));
    const open = byRec.filter(({ b }) => recOf(b) < 1), done = byRec.filter(({ b }) => recOf(b) >= 1);
    const name = (b, i) => el('td', { class: 'code' }, el('b', { text: b.code }), el('span', { class: 'sub' }, el('button', { class: 'baleLink', type: 'button', data: { use: String(i) }, text: 'Open in calculator' }), ' · ', el('button', { class: 'baleLink', type: 'button', data: { report: b.code }, text: 'Sales report' })));
    $('blRows').replaceChildren(...open.map(({ b, i }) => el('tr', { id: `bl-row-${i}` }, name(b, i),
      ...['sold', 'left', 'be', 'pp', 'rest', 'earn', 'total', 'rec'].map((f) => el('td', { id: `bl-${f}-${i}` })))));
    $('blDoneRows').replaceChildren(...done.map(({ b, i }) => el('tr', { id: `bl-row-${i}` }, name(b, i),
      ...['sold', 'left', 'back', 'above', 'pay', 'cash', 'earn', 'total'].map((f) => el('td', { id: `bl-d-${f}-${i}` })))));
    $('blDoneWrap').hidden = !done.length;
    $('blOpenH').hidden = !done.length;
    $('blOpenWrap').hidden = !open.length;
    const order = bales.map((b, i) => ({ b, i })).sort((x, y) => Math.min(1, recOf(y.b)) - Math.min(1, recOf(x.b)) || recOf(y.b) - recOf(x.b));
    $('blEdit').replaceChildren(...order.map(({ b, i }) => el('tr', {},
      el('td', {}, el('b', { text: b.code })), td(String(n0(b.pcs))), td(peso(n0(b.cap))), td(peso(r2(baleCost(b)))), td(peso(r2(netOf(b)))),
      td(`${Math.round(Math.min(1, recOf(b)) * 100)}%`), td(baleCost(b) - netOf(b) > 0 ? peso(r2(baleCost(b) - netOf(b))) : '—'),
      el('td', {}, el('button', { class: 'baleLink', type: 'button', data: { del: String(i) }, text: 'Remove' })))));
    selected = new Set([...selected].filter((c) => bales.some((b) => b.code === c)));
    drawChips();
    const cur = $('bcName').value || cfg.name;
    $('bcName').replaceChildren(...bales.map((b) => el('option', { value: b.code, text: b.code })));
    if (bales.some((b) => b.code === cur)) $('bcName').value = cur;
  }
  function drawChips() {
    const one = selected.size === 1 ? [...selected][0] : '';
    $('blSel').replaceChildren(el('option', { value: '', text: 'All bales' }),
      ...(selected.size > 1 ? [el('option', { value: '__multi', disabled: '', text: `${selected.size} bales picked below` })] : []),
      ...bales.map((b) => el('option', { value: b.code, text: b.code })));
    $('blSel').value = selected.size > 1 ? '__multi' : one;
    const open = bales.filter((b) => recOf(b) < 1).map((b) => b.code), done = bales.filter((b) => recOf(b) >= 1).map((b) => b.code);
    const same = (list) => list.length > 0 && list.length === selected.size && list.every((c) => selected.has(c));
    const chip = (text, data, on, cls = '') => el('button', { type: 'button', class: `chipBtn ${cls} ${on ? 'activeOn' : ''}`, data, text });
    $('blChips').replaceChildren(el('span', { class: 'dim tiny', text: 'SHOW' }),
      chip('All', { chip: 'all' }, selected.size === 0),
      ...bales.map((b) => chip(b.code, { chip: 'b', code: b.code }, selected.has(b.code))),
      el('span', { class: 'dim', text: '|' }),
      chip('Still recovering', { chip: 'open' }, same(open), 'quiet'),
      chip('Recovered', { chip: 'done' }, same(done), 'quiet'));
  }
  function renderBales() {
    const bm = cfg.bmode;
    $('blDiscF').hidden = bm === 'cod'; $('blPctF').hidden = bm !== 'mix'; $('blFeeF').hidden = bm === 'pf';
    set('blFee', `−${peso(calc(n0(cfg.allprice), settings(false, 0, 0)).fees)}`);
    if (bales.length && !$('bl-row-0')) buildBales();
    const done = { n: 0, back: 0, above: 0, cash: 0, total: 0 };
    const T = { left: 0, pcs: 0, sold: 0, gross: 0, soFar: 0, rest: 0, total: 0, cost: 0, paid: 0, n: 0, beW: 0, beS: 0 };
    bales.forEach((b, i) => {
      const left = Math.max(0, n0(b.left)), cap = n0(b.cap), earned = n0(b.earned), pcs = Math.max(n0(b.pcs), left);
      const c = baleCalc(n0(cfg.allprice), cap);
      let be = Math.max(0, Math.floor(cap));
      while (baleCalc(be, cap).profit < 0 && be < 100000) be++;
      const sold = pcs - left, rest = r2(c.profit * left), total = r2(earned + rest);
      const cost = r2(baleCost(b)), paid = r2(netOf(b)), rec = cost > 0 ? paid / cost : 0;
      const show = selected.size === 0 || selected.has(b.code);
      const tr = $(`bl-row-${i}`);
      if (tr) tr.hidden = !show;
      if (!show) return;
      T.n++; T.beW += be * left; T.beS += be;
      T.left += left; T.pcs += pcs; T.sold += sold; T.gross += n0(b.gross); T.soFar += earned; T.rest += rest; T.total += total; T.cost += cost; T.paid += paid;
      if ($(`bl-d-sold-${i}`)) {
        // Capital is back: what each piece pays out after fees (or the PF discount) is all income now.
        const pay = baleCalc(n0(cfg.allprice), 0).profit, cash = r2(pay * left), above = r2(paid - cost);
        done.n++; done.back += cost; done.above += above; done.cash += cash; done.total += total;
        set(`bl-d-sold-${i}`, String(sold));
        set(`bl-d-left-${i}`, String(left));
        set(`bl-d-back-${i}`, pesoInt(cost), 'okText');
        set(`bl-d-above-${i}`, pesoInt(above), above < 0 ? 'pinkText' : 'okText');
        set(`bl-d-pay-${i}`, peso(pay), pay < 0 ? 'pinkText' : 'okText');
        set(`bl-d-cash-${i}`, pesoInt(cash), cash < 0 ? 'pinkText' : 'okText');
        set(`bl-d-earn-${i}`, pesoInt(earned), earned < 0 ? 'pinkText' : 'okText');
        $(`bl-d-total-${i}`).replaceChildren(el('b', { class: total < 0 ? 'pinkText' : 'okText', text: pesoInt(total) }));
        return;
      }
      set(`bl-sold-${i}`, String(sold));
      set(`bl-left-${i}`, String(left));
      set(`bl-be-${i}`, pesoInt(be));
      set(`bl-pp-${i}`, peso(c.profit), c.profit < 0 ? 'pinkText' : 'okText');
      set(`bl-rest-${i}`, pesoInt(rest), rest < 0 ? 'pinkText' : 'okText');
      set(`bl-earn-${i}`, pesoInt(earned), earned < 0 ? 'pinkText' : 'okText');
      $(`bl-total-${i}`).replaceChildren(el('b', { class: total < 0 ? 'pinkText' : 'okText', text: pesoInt(total) }));
      $(`bl-rec-${i}`).replaceChildren(`${Math.min(100, Math.round(rec * 100))}%`,
        el('span', { class: 'sub', text: rec >= 1 ? 'Recovered' : `${pesoInt(r2(cost - paid))} to go` }),
        el('span', { class: 'baleBar' }, el('i', { class: rec >= 1 ? '' : 'part', style: `width:${Math.max(0, Math.min(100, rec * 100))}%` })));
    });
    $('blFoot').replaceChildren(el('tr', {},
      el('td', {}, el('b', { text: selected.size === 0 ? 'All bales' : selected.size === 1 ? [...selected][0] : `${T.n} bales` })),
      td(String(T.sold)), td(String(T.left)),
      el('td', { title: 'Average break-even, weighted by items left', text: T.n ? `${pesoInt(Math.ceil(T.left > 0 ? T.beW / T.left : T.beS / T.n))} avg` : '' }),
      td(''), td(pesoInt(r2(T.rest))), td(pesoInt(r2(T.soFar))), td(pesoInt(r2(T.total))), td(`${T.cost > 0 ? Math.round(T.paid / T.cost * 100) : 0}%`)));
    $('blDoneWrap').hidden = !done.n;
    $('blOpenH').hidden = !done.n || T.n === done.n;
    set('blDoneSum', done.n ? `${plural(done.n, 'bale')} shown · ${pesoInt(r2(done.back))} capital back · ${pesoInt(r2(done.above))} profit above capital · ${pesoInt(r2(done.cash))} more if the rest sells at ${pesoInt(n0(cfg.allprice))}` : '');
    const getPc = baleCalc(n0(cfg.allprice), 0).profit, netPc = T.left > 0 ? r2(T.rest / T.left) : 0;
    set('blGet', peso(getPc));
    set('blGetL', bm === 'pf' ? 'After discount' : 'After fees');
    set('blNet', peso(netPc), netPc < 0 ? 'pinkText' : 'okText');
    set('blNetL', T.n > 1 ? 'Less capital (avg)' : 'Less capital');
    const kpi = (label, value, sub, cls = '') => el('div', { class: `dashTile ${cls}` }, el('span', { class: 'dashLabel', text: label }), el('b', { text: value }), el('span', { class: 'dashSub', text: sub }));
    $('blKpis').replaceChildren(
      kpi('Capital in bales', pesoInt(r2(T.cost)), `What you paid for the bales · ${T.cost > 0 ? Math.round(Math.min(1, T.paid / T.cost) * 100) : 0}% recovered · ${pesoInt(r2(Math.max(0, T.cost - T.paid)))} to go`),
      kpi('Sold amount (after TikTok fees)', pesoInt(r2(T.paid)), `${pesoInt(r2(T.gross))} sales − ${pesoInt(r2(T.gross - T.paid))} TikTok deductions · ${T.sold} pcs`),
      kpi('Earned so far', pesoInt(r2(T.soFar)), 'Your profit from the pieces already sold'),
      kpi('Total earnings', pesoInt(r2(T.total)), `If all the rest sells: earned so far + ${pesoInt(r2(T.rest))} from ${T.left} items left`, 'info big'));
  }

  /* ---------- TikTok fee table ---------- */
  function renderFeeTable() {
    const prices = [...new Set(String(cfg.ft).split(/[^0-9.]+/).map(parseFloat).filter((v) => Number.isFinite(v) && v > 0))].sort((a, b) => a - b).slice(0, 40);
    const code = $('bcName').value, cap = n0($('bcCap').value);
    set('bfCapH', code ? `Profit / pc · ${code}` : 'Profit / pc');
    $('bfRows').replaceChildren(...(prices.length ? prices.map((p) => {
      const c = calc(p, settings(false, 0, cap));
      return el('tr', {}, el('td', {}, el('b', { text: pesoInt(p) })), td(peso(c.comm)), td(peso(c.svc)), td(peso(c.grow)), td(peso(c.txn)), td(peso(c.proc)),
        el('td', {}, el('b', { text: peso(c.fees) })), el('td', {}, el('b', { text: peso(c.payout) })), td(`${(c.fees / p * 100).toFixed(1)}%`), td(peso(c.profit), c.profit < 0 ? 'pinkText' : 'okText'));
    }) : [el('tr', {}, el('td', { colspan: '10', text: 'Type one or more prices, separated by commas.' }))]));
  }

  /* ---------- Single item calculator + payout slip + If you sell lower ---------- */
  const linked = () => bales.findIndex((b) => key(b.code) === key($('bcName').value));
  /** Bales picked with "Pick several" on (at least the one open now). */
  function pickedBales() {
    if (!cfg.bcMany) return [];
    const codes = new Set((cfg.bcPicked || []).map(key));
    return bales.filter((x) => codes.has(key(x.code)));
  }
  /** Tap a bale card: open that bale, or with "Pick several" on, add it to / take it out of the picked bales. */
  function pickBale(code) {
    if (cfg.bcMany) {
      const list = (cfg.bcPicked || []).filter((c) => bales.some((x) => key(x.code) === key(c)));
      const i = list.findIndex((c) => key(c) === key(code));
      if (i >= 0) { if (list.length > 1) list.splice(i, 1); } else list.push(code);
      cfg.bcPicked = list;
      // The calculator follows the picked bale with the highest capital per piece.
      const top = [...pickedBales()].sort((x, y) => n0(y.cap) - n0(x.cap))[0];
      code = top ? top.code : code;
    } else cfg.bcPicked = [code];
    $('bcName').value = code; cfg.name = code; saveSettings(); syncFromBale(); render();
  }
  function syncFromBale() {
    const i = linked();
    if (i < 0) { set('bcLink', 'No bales yet. Tap Update from Google Sheet.'); return; }
    const b = bales[i], many = pickedBales();
    $('bcCap').value = many.length > 1 ? Math.max(...many.map((x) => n0(x.cap))) : n0(b.cap);
    $('bcStock').value = many.length > 1 ? many.reduce((a, x) => a + Math.max(0, n0(x.left)), 0) : Math.max(0, n0(b.left));
    set('bcLink', 'Pick a bale, then tap or type a price.');
  }
  const LIVE_BOXES = [['priceBase', 'MINE'], ['lockPrice', 'LOCK'], ['grabPrice', 'GRAB'], ['autoPrice', 'AUTO LOCK']];
  function render() {
    const pf = cfg.mode === 'pf';
    const s = settings(pf, n0(cfg.disc), n0($('bcCap').value));
    const cap = s.capital;
    const left = Math.max(0, Math.floor(n0($('bcStock').value)));
    const minProfit = n0(cfg.minprofit), price = n0(cfg.price), c = calc(price, s);
    const sold = Math.min(100, Math.max(10, n0(cfg.sold) || 80)) / 100, goal = Math.max(0, n0(cfg.goal)) / 100;
    const round = Math.max(1, parseInt(cfg.round, 10) || 10);
    const up = (p) => Math.ceil(p / round - 1e-9) * round;
    const pct = (v) => `${(v * 100).toLocaleString('en-PH', { maximumFractionDigits: 2 })}%`;
    const markup = (p) => (cap > 0 ? Math.round((p / cap - 1) * 100) : 0);
    // Key prices: never below (break-even), lowest for mines (no loss if only some pieces sell), best (your profit goal).
    const noLoss = lowestPrice(0, s) ?? 0, floor = lowestPrice(minProfit, s) ?? 0;
    const forPayout = (payout) => up(lowestPrice(r2(payout - cap), s) ?? 0);
    const safe = forPayout(cap / sold), best = forPayout(cap * (1 + goal) / sold);
    const verdict = (profit, mk) => (profit < 0 ? ['loss', 'Loss'] : profit < minProfit ? ['thin', 'Too low'] : mk < 75 ? ['ok', 'Low profit'] : mk <= 200 ? ['good', 'Good'] : ['high', 'Very high']);
    const bi = linked(), b = bi >= 0 ? bales[bi] : null;
    const name = b?.code || 'Item';
    // Bale chips: the bale open now and bales with nothing sold yet (new).
    const isNew = (x) => n0(x.pcs) > 0 && n0(x.left) >= n0(x.pcs);
    // All / Still recovering / Recovered: which bales show as chips (all-time capital back, same rule as the Bale report).
    const isBack = (x) => baleCost(x) > 0 && recOf(x) >= 1 - 1e-9;
    const recPick = ['all', 'going', 'rec'].includes(cfg.bcRec) ? cfg.bcRec : 'going';
    const nBack = bales.filter(isBack).length;
    for (const btn of $$('[data-bcrec]')) {
      const k = btn.dataset.bcrec;
      btn.classList.toggle('active', k === recPick);
      btn.textContent = `${k === 'all' ? 'All' : k === 'rec' ? 'Recovered' : 'Still recovering'} (${k === 'all' ? bales.length : k === 'rec' ? nBack : bales.length - nBack})`;
    }
    const chipList = bales.filter((x) => recPick === 'all' || (recPick === 'rec' ? isBack(x) : !isBack(x)));
    const many = pickedBales(), multi = many.length > 1;
    const isOn = (x) => (cfg.bcMany ? many.includes(x) : x === b);
    // Picked bales stay on screen even when the filter hides their group.
    const cards = [...bales.filter((x) => isOn(x) && !chipList.includes(x)), ...chipList];
    $('bcMany').classList.toggle('on', !!cfg.bcMany);
    $('bcMany').textContent = cfg.bcMany ? `✓ Pick several (${many.length})` : 'Pick several';
    $('bcChips').replaceChildren(...cards.map((x) => {
      const go = r2(baleCost(x) - netOf(x)), r = recOf(x);
      return el('button', { type: 'button', class: `bcCard ${isOn(x) ? 'on' : ''}`, 'data-bc': x.code, title: cfg.bcMany ? 'Tap to add or take out' : `Open ${x.code}` },
        el('div', { class: 'row between' }, el('b', { class: 'bcCardCode', text: `${cfg.bcMany && isOn(x) ? '✓ ' : ''}${x.code}` }), isNew(x) ? el('small', { class: 'bcCardNew', text: 'NEW' }) : null),
        go > 0 ? el('span', { class: 'bcCardGo', text: pesoInt(go) }) : el('span', { class: 'bcCardGo done', text: '✓ Earned back' }),
        el('span', { class: 'dim tiny', text: `${go > 0 ? 'to recover · ' : ''}${peso(n0(x.cap))}/pc · ${Math.max(0, n0(x.left))} left` }),
        el('span', { class: 'baleBar' }, el('i', { class: r >= 1 ? '' : 'part', style: `width:${Math.max(0, Math.min(100, r * 100))}%` })));
    }));
    // Bale facts.
    const fact = (label, value) => el('div', { class: 'bcFact' }, el('span', { text: label }), el('b', { text: value }));
    if (multi) {
      const top = [...many].sort((x, y) => n0(y.cap) - n0(x.cap))[0];
      const toGoAll = many.reduce((a, x) => a + Math.max(0, baleCost(x) - netOf(x)), 0);
      $('bcFacts').replaceChildren(fact('Highest capital per piece', `${peso(cap)} · ${top.code}`), fact('Pieces left', `${left} in ${plural(many.length, 'bale')}`),
        fact('Capital still to earn back', toGoAll > 0 ? pesoInt(r2(toGoAll)) : '✓ All earned back'));
    } else if (b) {
      const toGo = r2(baleCost(b) - netOf(b));
      $('bcFacts').replaceChildren(fact('Capital per piece', peso(cap)), fact('Pieces left', `${left} of ${n0(b.pcs) || left}`),
        fact('Bale capital', toGo > 0 ? `${pesoInt(toGo)} still to earn back` : '✓ Earned back'));
    } else $('bcFacts').replaceChildren();
    // Several bales picked: one price for all of them, a line per bale and the total (no average that hides a loss).
    $('bcMulti').hidden = !multi;
    if (multi) {
      const rows = many.map((x) => {
        const cx = n0(x.cap), lx = Math.max(0, Math.floor(n0(x.left))), rx = calc(price, settings(pf, n0(cfg.disc), cx));
        return { x, cx, lx, rx, all: r2(rx.profit * lx) };
      });
      const tot = rows.reduce((a, r) => ({ pcs: a.pcs + r.lx, all: a.all + r.all }), { pcs: 0, all: 0 });
      const losing = rows.filter((r) => r.rx.profit < 0);
      set('bcMultiSub', `At ${pesoInt(price)} each, ${pf ? 'PF' : 'COD, after TikTok fees'}. ${losing.length ? `Loss on ${losing.map((r) => r.x.code).join(', ')}: sell at ${pesoInt(noLoss)} or more.` : 'No loss on any picked bale.'}`);
      $('bcMultiRows').replaceChildren(...rows.map((r) => el('tr', {},
        el('td', {}, el('b', { text: r.x.code })), td(peso(r.cx)), td(String(r.lx)), td(peso(r.rx.payout)),
        td(`${r.rx.profit < 0 ? '−' : '+'}${peso(Math.abs(r.rx.profit))}`, r.rx.profit < 0 ? 'pinkText' : 'okText'),
        td(`${r.all < 0 ? '−' : '+'}${pesoInt(Math.abs(r.all))}`, r.all < 0 ? 'pinkText' : 'okText'))));
      $('bcMultiFoot').replaceChildren(el('tr', {}, el('td', {}, el('b', { text: `TOTAL · ${plural(rows.length, 'bale')}` })), td(''), td(String(tot.pcs)), td(''), td(''),
        el('td', { class: tot.all < 0 ? 'pinkText' : 'okText' }, el('b', { text: `${tot.all < 0 ? '−' : '+'}${pesoInt(Math.abs(r2(tot.all)))}` }))));
    }
    // Payment type and the price.
    for (const btn of $$('[data-bcmode]')) btn.classList.toggle('on', btn.dataset.bcmode === cfg.mode);
    $('bcDiscF').hidden = !pf;
    $('bcProcF').hidden = pf;
    const mk = markup(price);
    set('bcMk', `${mk >= 0 ? '+' : ''}${mk}% markup`, `bcMk ${c.profit < 0 ? 'neg' : 'pos'}`);
    if (document.activeElement !== $('bcSlide')) $('bcSlide').value = Math.max(0, Math.min(300, mk));
    const quick = [['green', 'Best price', best, 'for regular selling'], ['amber', 'Lowest for mines', safe, 'mine / auto lock'], ['red', 'Never below', noLoss, 'break-even']];
    $('bcQuick').replaceChildren(...quick.map(([k, t, p, sub]) => el('button', { type: 'button', class: `bcQ ${k} ${p === price ? 'on' : ''}`, 'data-bcprice': p },
      el('span', { text: t }), el('b', { text: pesoInt(p) }), el('small', { text: sub }))));
    // PRICE SETUP on the live page: put this price in MINE, LOCK, GRAB or AUTO LOCK (laptop app only).
    const liveOk = typeof changeSetting === 'function' && document.querySelector('[data-setting="priceBase"]');
    $('bcLiveBox').hidden = !liveOk;
    if (liveOk) {
      // Built once, so typing in a box keeps its focus; only the numbers under it change.
      if (!$('bcLive').querySelector('input')) $('bcLive').replaceChildren(...LIVE_BOXES.map(([k, t]) => el('label', { class: 'bcLiveBtn', 'data-live': k },
        el('span', { text: t }),
        el('span', { class: 'bcLiveIn' }, el('i', { text: sym() }), el('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', placeholder: '—', 'data-livein': k })),
        el('small', {}))));
      for (const box of $('bcLive').children) {
        const k = box.dataset.live, inp = box.querySelector('input'), v = Number(S[k]) > 0 ? Number(S[k]) : 0;
        if (document.activeElement !== inp) inp.value = v || '';
        const r = calc(v, s), [vk, vw] = verdict(r.profit, markup(v));
        box.title = v ? `${LIVE_BOXES.find(([x]) => x === k)[1]} ${pesoInt(v)}: you keep ${peso(r.payout)}, income ${peso(r.profit)} per piece (${vw})` : '';
        box.className = `bcLiveBtn ${v ? `v-${vk}` : 'v-none'} ${v && v === price ? 'on' : ''}`;
        box.querySelector('small').textContent = v ? `${r.profit < 0 ? '−' : '+'}${peso(Math.abs(r.profit))} each · ${vw}` : 'not used';
      }
    }
    // Verdict and the split of the price.
    const [vk, vw] = verdict(c.profit, mk);
    $('bcVerdict').className = `bcVerdict ${vk}`;
    $('bcVerdict').replaceChildren(
      el('b', { text: c.profit < 0 ? `${vw}: −${peso(-c.profit)} per piece` : `${vw}: +${peso(c.profit)} per piece` }),
      el('span', { text: c.profit < 0 ? `Sell at ${pesoInt(noLoss)} or more.` : `Profit after ${pf ? 'the PF discount' : 'TikTok fees'} and the ${peso(cap)} capital.` }));
    // What goes to you per piece: the price less TikTok fees (or the PF discount).
    $('bcKeep').replaceChildren(
      el('div', { class: 'kpay' }, el('span', { text: 'Goes to you' }), el('b', { text: peso(c.payout) }), el('small', { text: `${pesoInt(price)} less ${peso(c.fees)} ${pf ? 'PF discount' : 'TikTok fees'}` })),
      el('div', { class: `kinc ${c.profit < 0 ? 'neg' : ''}` }, el('span', { text: c.profit < 0 ? 'Your loss' : 'Your income' }), el('b', { text: `${c.profit < 0 ? '−' : '+'}${peso(Math.abs(c.profit))}` }), el('small', { text: `${peso(c.payout)} less ${peso(cap)} capital` })));
    const whole = Math.max(price, cap + c.fees, 0.01), w = (v) => `width:${Math.max(0, (v / whole) * 100)}%`;
    $('bcSplit').replaceChildren(...(c.profit >= 0
      ? [el('div', { class: 'scap', style: w(cap), text: peso(cap) }), el('div', { class: 'sfee', style: w(c.fees), text: c.fees ? peso(c.fees) : '' }), el('div', { class: 'spro', style: w(c.profit), text: c.profit > 0 ? `+${peso(c.profit)}` : '' })]
      : [el('div', { class: 'scap', style: w(Math.max(0, Math.min(cap, c.payout))), text: 'Capital' }), el('div', { class: 'sloss', style: w(-c.profit), text: `−${peso(-c.profit)} short` }), el('div', { class: 'sfee', style: w(c.fees), text: c.fees ? peso(c.fees) : '' })]));
    set('bcFeeWord', pf ? 'PF discount' : 'TikTok fees');
    set('bcFeeSum', `${pf ? 'PF discount' : 'TikTok fees'}: ${peso(c.fees)} (see details)`);
    const row = (k, v, cls = '', small = '') => el('div', { class: `slipRow ${cls}` }, el('span', {}, k, small ? el('small', { text: ` ${small}` }) : null), el('span', { text: v }));
    $('bcSlip').replaceChildren(...(pf ? [
      row('Selling price', peso(price)), row('PF discount', peso(-c.disc), 'minus'), row('TikTok fees', peso(0), '', 'paid direct'), row('You keep', peso(c.payout), 'sub'),
    ] : [
      row('Selling price', peso(price)),
      row('Commission', peso(-c.comm), 'minus', pct(s.comm)), row('Shipping service fee', peso(-c.svc), 'minus', pct(s.svc)),
      row('Seller growth fee', peso(-c.grow), 'minus', pct(s.grow)), row('Transaction fee', peso(-c.txn), 'minus', pct(s.txn)),
      row('Order processing fee', peso(-c.proc), 'minus', `${sym()}${s.procFee} per order`),
      row('You keep', peso(c.payout), 'sub', `fees ${pct(price > 0 ? c.fees / price : 0)}`),
    ]));
    // Profit on the pieces left: all of them, or only the share that usually sells.
    const sells = Math.round(left * sold), onLeft = r2(c.profit * left), real = r2(left * sold * c.payout - left * cap);
    const stat = (label, value, sub, neg, exact) => el('div', { class: 'bcStat' }, el('span', { text: label }), el('b', { class: neg ? 'pinkText' : 'okText', text: exact ? peso(value) : pesoInt(value) }), el('small', { text: sub }));
    const perSold = sells ? r2(real / sells) : 0;
    $('bcStats').replaceChildren(
      stat('Income per piece', c.profit, `at ${pesoInt(price)}, after fees and capital`, c.profit < 0, true),
      stat(`If all ${left} sell`, onLeft, `${peso(c.profit)} per piece`, onLeft < 0),
      stat(`If ${sells} sell (${Math.round(sold * 100)}%)`, real, `${peso(perSold)} per piece sold`, real < 0));
    $('bcSay').replaceChildren(el('b', { text: name }), `: sell at `, el('b', { text: pesoInt(best) }), '. Mines and auto lock: ', el('b', { text: pesoInt(safe) }), ' or more. Never below ', el('b', { text: pesoInt(noLoss) }), '.');
    // Price list: lower and higher prices, the key prices marked. Click a row to use it.
    let step = parseInt(cfg.step, 10) || 10;
    const lo = Math.max(0, Math.floor((cap * 0.8) / step) * step), hi = Math.max(Math.ceil((cap * 3) / step) * step, price);
    while ((hi - lo) / step > 30) step *= 2;
    const prices = new Set([noLoss, safe, best, price].filter((p) => p > 0));
    for (let p = lo; p <= hi; p += step) if (p > 0) prices.add(p);
    set('bcLadSub', `${name} · click a row to use that price.`);
    set('bcRealH', `Profit if ${sells} sell`);
    const mark = (t, k) => el('span', { class: `bcMark ${k}`, text: t });
    $('bcLadder').replaceChildren(...[...prices].sort((x, y) => x - y).map((p) => {
      const r = calc(p, s), m = markup(p), [k, t] = verdict(r.profit, m), rl = r2(left * sold * r.payout - left * cap);
      return el('tr', { class: p === price ? 'baleCurrent' : '', 'data-bcprice': p, title: 'Use this price' },
        el('td', {}, el('b', { text: pesoInt(p) }), p === noLoss ? mark('never below', 'red') : null, p === safe ? mark('mines', 'amber') : null, p === best ? mark('best', 'green') : null, p === price ? mark('your price', 'cyan') : null),
        td(`${m >= 0 ? '+' : ''}${m}%`), td(peso(r.payout)), td(peso(r.profit), r.profit < 0 ? 'pinkText' : 'okText'), td(pesoInt(rl), rl < 0 ? 'pinkText' : 'okText'),
        el('td', {}, el('span', { class: `bcTag ${k}`, text: t })));
    }));
    renderFeeTable();
    renderBales();
  }

  /* ---------- Bale report: how one bale is selling ---------- */
  // The same OVERALL rows and the same math as My bales (PAID = YES only, income = sales − deductions − capital),
  // so the totals here match the My bales row of the bale.
  let allSales = [];
  let brMetric = 'pcs';
  // Break-even for (PF / COD): one select, shown inside the Break-even price tile of the bale card.
  const brPaySel = $('brPay'), brPayBox = brPaySel.closest('label');
  let brLast = null;
  let brList = 'all'; // Sold items table: all, paid only or not paid yet
  let brItems = null; // the rows of the Sold items table, for Export sold items and Copy table // the last report drawn, for Export to Excel and Copy report
  const brNow = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  /** A day from OVERALL's DATE ("October 30", or a full date). No year: this year, or last year when it would be in the future. */
  function parseDay(text) {
    const t = String(text ?? '').trim();
    if (!t) return null;
    const today = brNow();
    let d = new Date(/\d{4}/.test(t) ? t : `${t}, ${today.getFullYear()}`);
    if (Number.isNaN(d.getTime())) return null;
    if (!/\d{4}/.test(t) && d - today > 7 * 864e5) d.setFullYear(d.getFullYear() - 1);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dayText = (d, year = false) => d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), weekday: year ? undefined : 'short' });
  const pct0 = (v) => `${Math.round(v * 100)}%`;
  /** Which bucket an unpaid row goes in. */
  const notPaidKind = (paid) => (paid === 'JJ' ? 'JJ' : paid === 'CANCELLED' ? 'Cancelled' : paid === 'RTS' ? 'Returned (RTS)' : paid === 'FREE' ? 'Free' : 'Unpaid');
  const titleCase = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  function periodRange(p) {
    const today = brNow();
    if (p === 'month') return [new Date(today.getFullYear(), today.getMonth(), 1), null];
    if (p === 'last') return [new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 1)];
    if (p === '30' || p === '7') return [new Date(today - (Number(p) - 1) * 864e5), null];
    return [null, null];
  }

  function fillReportPicker() {
    const pick = $('brBale');
    const cur = pick.value || cfg.report || (selected.size === 1 ? [...selected][0] : '') || bales[0]?.code || '';
    pick.replaceChildren(...bales.map((b) => el('option', { value: b.code, text: b.code })));
    if (bales.some((b) => b.code === cur)) pick.value = cur;
    $('brPeriod').value = cfg.reportPeriod || 'all';
    brPaySel.value = cfg.reportPay || 'cod';
  }

  /* ---------- Top bales by income (Bale report) ---------- */
  // Every bale ranked by income in the period picked: received (sales − deductions) − capital of the pieces sold,
  // the same Income as the report below. Click a row to open that bale's report.
  let brGoSort = 'new'; // Still recovering table: new (newest first sale first) | left (most left to recover first)
  let brTopAll = false, brTopRec = 'all'; // brTopRec: all | rec (capital 100% back) | going (still recovering)
  function renderTop() {
    const [from, to] = periodRange($('brPeriod').value);
    const inPeriod = (d) => (!from || (d && d >= from)) && (!to || (d && d < to));
    const stats = new Map(bales.map((b, i) => [b.code, { b, i, pcs: 0, gross: 0, ded: 0, netAll: 0, soldAll: 0, first: null }]));
    for (const r of allSales) {
      if (r.paid !== 'YES') continue;
      const b = baleFor(r.code, bales);
      const g = b && stats.get(b.code);
      if (!g) continue;
      const n = r.qty * r.amount - r.deduction;
      g.netAll += n; g.soldAll += r.qty;
      const day = parseDay(r.date);
      if (day && (!g.first || day < g.first)) g.first = day;
      if (!inPeriod(day)) continue;
      g.pcs += r.qty; g.gross += r.qty * r.amount; g.ded += r.deduction;
    }
    const list = [...stats.values()].map((g) => {
      const cost = baleCost(g.b), cap = n0(g.b.pcs) > 0 ? cost / n0(g.b.pcs) : n0(g.b.cap);
      const inc = g.gross - g.ded - cap * g.pcs;
      return { ...g, cost, inc, perPc: g.pcs ? inc / g.pcs : 0, cash: g.netAll - cost, rec: cost > 0 ? g.netAll / cost : 0 };
    }).filter((g) => g.pcs > 0).sort((x, y) => y.inc - x.inc);
    const isRec = (g) => g.rec >= 1 - 1e-9;
    const nRec = list.filter(isRec).length;
    // Still recovering: every bale (all time, any period) whose capital is not back yet, bales with no sales yet too.
    const going = [...stats.values()].map((g) => {
      const cost = baleCost(g.b), pcs = Math.max(n0(g.b.pcs), g.soldAll), left = Math.max(0, pcs - g.soldAll), toGo = r2(cost - g.netAll);
      return { ...g, cost, pcsLeft: left, toGo, rec: cost > 0 ? g.netAll / cost : 0 };
    }).filter((g) => g.cost > 0 && g.toGo > 0);
    const nGo = going.length;
    for (const btn of $$('[data-brtoprec]')) {
      const k = btn.dataset.brtoprec;
      btn.classList.toggle('active', k === brTopRec);
      btn.textContent = `${k === 'all' ? 'All' : k === 'rec' ? 'Recovered' : 'Still recovering'} (${k === 'all' ? list.length : k === 'rec' ? nRec : nGo})`;
    }
    const picked = brTopRec === 'rec' ? list.filter(isRec) : brTopRec === 'going' ? list.filter((g) => !isRec(g)) : list;
    const toGoAll = picked.reduce((a, g) => a + Math.max(0, g.cost - g.netAll), 0);
    const cur = $('brBale').value;
    $('brTopTblWrap').hidden = brTopRec === 'going';
    $('brGoWrap').hidden = brTopRec !== 'going';
    if (brTopRec === 'going') { renderGoing(going, cur); return; }
    const shown = brTopAll ? picked : picked.slice(0, 5);
    const bestPc = picked.length ? [...picked].sort((x, y) => y.perPc - x.perPc)[0] : null;
    set('brTopSub', picked.length
      ? `${plural(picked.length, 'bale')}${brTopRec === 'rec' ? ' with capital back' : brTopRec === 'going' ? ` still recovering · ${pesoInt(r2(toGoAll))} capital left to recover` : ' with sales'} · ${$('brPeriod').selectedOptions[0]?.textContent || 'All time'} · highest income first${bestPc ? ` · best per piece: ${bestPc.b.code} (${peso(r2(bestPc.perPc))})` : ''} · click a bale to open its report`
      : list.length ? (brTopRec === 'rec' ? 'No bale has its capital back yet.' : 'Every bale here has its capital back.') : 'No paid sales in this period.');
    $('brTopRows').replaceChildren(...shown.map((g, i) => el('tr', { class: g.b.code === cur ? 'baleCurrent' : '', 'data-brtop': g.b.code, title: `Open the ${g.b.code} report`, style: 'cursor:pointer' },
      el('td', {}, el('span', { class: 'dim', text: `${picked.indexOf(g) + 1}. ` }), el('b', { text: g.b.code })),
      td(pesoInt(r2(g.inc)), g.inc < 0 ? 'pinkText' : 'okText'), td(String(g.pcs)), td(g.pcs ? peso(r2(g.perPc)) : '—', g.perPc < 0 ? 'pinkText' : ''),
      td(pesoInt(r2(g.gross))), td(pesoInt(r2(g.cash)), g.cash < 0 ? 'pinkText' : 'okText'),
      el('td', {}, `${Math.min(999, Math.round(g.rec * 100))}%`, isRec(g) ? null : el('span', { class: 'dim tiny', text: ` · ${pesoInt(r2(g.cost - g.netAll))} to go` }), el('span', { class: 'baleBar' }, el('i', { class: g.rec >= 1 ? '' : 'part', style: `width:${Math.max(0, Math.min(100, g.rec * 100))}%` }))))));
    $('brTopMore').hidden = picked.length <= 5;
    $('brTopMore').textContent = brTopAll ? 'Show top 5' : `Show all ${picked.length}`;
  }
  /** Still recovering: a plain list of how much capital each bale still has to earn back. */
  function renderGoing(going, cur) {
    const isCod = brPaySel.value === 'cod';
    const payCalc = (pr, c) => calc(pr, settings(!isCod, 0, c));
    const total = going.reduce((a, g) => a + g.toGo, 0), noSales = going.filter((g) => !g.soldAll);
    const list = [...going].sort(brGoSort === 'left' ? (x, y) => y.toGo - x.toGo
      : (x, y) => (!x.first && !y.first ? y.i - x.i : !x.first ? -1 : !y.first ? 1 : y.first - x.first || y.i - x.i));
    set('brTopSub', going.length
      ? `${plural(going.length, 'bale')} still recovering${noSales.length ? ` (${noSales.length} with no sales yet)` : ''} · all time · ${brGoSort === 'left' ? 'most left to recover first' : 'newest first'} · click a bale to open its report`
      : 'Every bale has its capital back.');
    set('brGoTotal', pesoInt(r2(total)));
    set('brGoNote', `capital left to recover on ${plural(going.length, 'bale')}`);
    set('brGoPriceHead', `Price to get capital back (${isCod ? 'COD' : 'PF'})`);
    for (const th of $$('[data-brgosort]')) th.classList.toggle('brSortOn', th.dataset.brgosort === brGoSort);
    $('brTopMore').hidden = true;
    const capAll = going.reduce((a, g) => a + g.cost, 0), backAll = going.reduce((a, g) => a + Math.max(0, g.netAll), 0), leftAll = going.reduce((a, g) => a + g.pcsLeft, 0);
    $('brGoFoot').replaceChildren(going.length ? el('tr', { class: 'brGoTotalRow' },
      el('td', {}, el('b', { text: `TOTAL · ${plural(going.length, 'bale')}` })),
      el('td', { class: 'brGoLeft' }, el('b', { text: pesoInt(r2(total)) })),
      td(pesoInt(r2(capAll))),
      td(`${pesoInt(r2(backAll))} · ${capAll > 0 ? Math.round(backAll / capAll * 100) : 0}%`),
      td(String(leftAll)), td('')) : '');
    $('brGoRows').replaceChildren(...list.map((g) => {
      let price = null;
      if (g.pcsLeft > 0) { const need = g.toGo / g.pcsLeft; price = 0; while (payCalc(price, need).profit < 0 && price < 100000) price++; }
      return el('tr', { class: g.b.code === cur ? 'baleCurrent' : '', 'data-brtop': g.b.code, title: `Open the ${g.b.code} report`, style: 'cursor:pointer' },
        el('td', {}, el('b', { text: g.b.code }), el('div', { class: 'dim tiny', text: g.first ? `first sale ${g.first.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}` : 'no sales yet' })),
        el('td', { class: 'brGoLeft' }, el('b', { text: pesoInt(g.toGo) })),
        td(pesoInt(r2(g.cost))),
        el('td', {}, el('span', { text: `${pesoInt(r2(Math.max(0, g.netAll)))} · ${Math.max(0, Math.round(g.rec * 100))}%` }), el('span', { class: 'baleBar' }, el('i', { class: 'part', style: `width:${Math.max(0, Math.min(100, g.rec * 100))}%` }))),
        td(String(g.pcsLeft)),
        td(price === null ? 'No pieces left' : `${pesoInt(price)} / pc`, price === null ? 'pinkText' : ''));
    }));
  }
  for (const th of $$('[data-brgosort]')) th.addEventListener('click', () => { brGoSort = th.dataset.brgosort; renderTop(); });
  $('brGoRows').addEventListener('click', (e) => {
    const row = e.target.closest('[data-brtop]');
    if (!row) return;
    $('brBale').value = row.dataset.brtop;
    cfg.report = row.dataset.brtop; saveSettings(); renderReport();
  });
  $('brTopRows').addEventListener('click', (e) => {
    const row = e.target.closest('[data-brtop]');
    if (!row) return;
    $('brBale').value = row.dataset.brtop;
    cfg.report = row.dataset.brtop; saveSettings(); renderReport();
  });
  $('brTopMore').addEventListener('click', () => { brTopAll = !brTopAll; renderTop(); });
  for (const btn of $$('[data-brtoprec]')) btn.addEventListener('click', () => { brTopRec = btn.dataset.brtoprec; renderTop(); });

  function renderReport() {
    const code = $('brBale').value;
    const b = bales.find((x) => x.code === code);
    const parts = ['brTop', 'brHero', 'brKpis', 'brChartWrap', 'brMid', 'brDaysWrap', 'brSalesWrap', 'brNote'];
    if (!b || !allSales.length) {
      for (const p of parts) $(p).hidden = true;
      $('brEmpty').hidden = false;
      $('brEmpty').textContent = !bales.length ? 'No bales yet. Tap Update from Google Sheet.' : 'Reading your OVERALL tab… If this stays, tap Update from Google Sheet.';
      return;
    }
    for (const p of parts) $(p).hidden = false;
    $('brEmpty').hidden = true;
    renderTop();
    const cap = n0(b.pcs) > 0 ? baleCost(b) / n0(b.pcs) : n0(b.cap);
    // Every OVERALL row of this bale, with its day.
    const mine = allSales.filter((r) => baleFor(r.code, bales)?.code === b.code).map((r) => ({ ...r, day: parseDay(r.date) }));
    const paidAll = mine.filter((r) => r.paid === 'YES');
    const [from, to] = periodRange($('brPeriod').value);
    const inPeriod = (r) => (!from || (r.day && r.day >= from)) && (!to || (r.day && r.day < to));
    const rows = mine.filter(inPeriod), paid = rows.filter((r) => r.paid === 'YES');
    const sum = (list, f) => list.reduce((a, r) => a + f(r), 0);
    const gross = (r) => r.qty * r.amount, net = (r) => r.qty * r.amount - r.deduction, inc = (r) => net(r) - cap * r.qty;

    // Hero: the bale over all time.
    const soldAll = sum(paidAll, (r) => r.qty), cost = baleCost(b), netAll = sum(paidAll, net), rec = cost > 0 ? netAll / cost : 0;
    const days = paidAll.map((r) => r.day).filter(Boolean).sort((x, y) => x - y);
    const first = days[0], last = days[days.length - 1];
    const liveDays = new Set(days.map(dayKey)).size;
    const pcs = Math.max(n0(b.pcs), soldAll);
    const heroStat = (label, value, sub, cls = '') => el('div', { class: `brHeroStat ${cls}`.trim() }, el('span', { text: label }), el('b', { text: value }), ...(sub ? [el('small', { text: sub })] : []));
    // Break-even: the lowest price per piece with no loss. PF = paid to you, no TikTok fees and no discount. COD = after TikTok fees.
    const isCod = brPaySel.value === 'cod';
    const payType = isCod ? 'COD, after TikTok fees' : 'PF, no TikTok fees';
    const payCalc = (p, c) => calc(p, settings(!isCod, 0, c));
    let bePrice = Math.max(0, Math.floor(cap));
    while (payCalc(bePrice, cap).profit < 0 && bePrice < 100000) bePrice++;
    // Capital back: the lowest price for the pieces left that earns back the rest of the bale capital.
    const leftNow = Math.max(0, pcs - soldAll), toGo = r2(cost - netAll);
    let backPrice = null;
    if (toGo > 0 && leftNow > 0) { const need = toGo / leftNow; backPrice = 0; while (payCalc(backPrice, need).profit < 0 && backPrice < 100000) backPrice++; }
    $('brHero').replaceChildren(
      (() => {
        // Recovered on: the live day the money received (sales − deductions) passed the bale capital.
        const byDay = new Map();
        for (const r of paidAll) { if (!r.day) continue; const k = dayKey(r.day), g = byDay.get(k) || { day: r.day, net: 0 }; g.net += net(r); byDay.set(k, g); }
        let run = 0, recOn = null;
        for (const g of [...byDay.values()].sort((x, y) => x.day - y.day)) { run += g.net; if (!recOn && cost > 0 && run >= cost - 0.005) recOn = g.day; }
        const over = r2(netAll - cost), soldPct = pcs ? soldAll / pcs : 0;
        const bar = (pct, cls) => el('span', { class: 'baleBar brBigBar' }, el('i', { class: cls, style: `width:${Math.max(0, Math.min(100, pct * 100))}%` }));
        const big = (label, value, unit, sub, meter, note) => el('div', { class: 'brBig' },
          el('span', { class: 'brBigLabel', text: label }),
          el('div', { class: 'brBigVal' }, el('b', { text: value }), el('small', { text: unit })),
          meter, el('span', { class: 'brBigSub', text: sub }), note || null);
        const chip = (label, value, cls = '') => el('div', { class: `brChip ${cls}`.trim() }, el('span', { text: label }), el('b', { text: value }));
        return el('div', { class: 'brHeroMain' },
          el('div', { class: 'row wrap brHeroHead' }, el('b', { class: 'brCode', text: b.code }),
            el('span', { class: `tag ${rec >= 1 ? 'green' : 'amber'}`, text: rec >= 1 ? 'Capital recovered' : 'Still recovering' })),
          el('div', { class: 'brBigs' },
            big('SOLD', String(soldAll), `of ${pcs} pcs`, `${pct0(soldPct)} of the bale · ${leftNow} pcs left`, bar(soldPct, 'cyanBar')),
            big('CAPITAL RECOVERED', pesoInt(r2(netAll)), `of ${pesoInt(r2(cost))}`, `${pct0(rec)} of the bale capital is back`, bar(rec, rec >= 1 ? '' : 'part'),
              over >= 0 ? el('span', { class: 'brOver', text: `+${pesoInt(over)} over the capital` }) : el('span', { class: 'brOver amber', text: `${pesoInt(-over)} to go` }))),
          el('div', { class: 'brChips' },
            chip('First sale', first ? dayText(first, true) : '—'),
            chip('Last sale', last ? dayText(last, true) : '—'),
            chip('Live days with sales', String(liveDays)),
            chip('Capital back on', recOn ? dayText(recOn, true) : 'Not yet', recOn ? 'good' : 'amber')));
      })(),
      el('div', { class: 'brHeroSide' },
        heroStat('Pieces left', String(Math.max(0, pcs - soldAll))),
        heroStat('Capital / pc', peso(r2(cap))),
        heroStat('Avg sold / live day', liveDays ? `${(soldAll / liveDays).toFixed(1)} pcs` : '—'),
        heroStat('Bale capital', pesoInt(r2(cost))),
        (() => {
          const t = heroStat('Break-even price', pesoInt(bePrice), isCod ? 'No profit, no loss per piece, after TikTok fees' : 'No profit, no loss per piece', 'brBe');
          // PF | COD buttons in place of a dropdown. They set the hidden select, so every figure that uses it changes too.
          const seg = el('span', { class: 'seg brPaySeg' }, ...[['pf', 'PF'], ['cod', 'COD']].map(([v, label]) => {
            const btn = el('button', { type: 'button', class: brPaySel.value === v ? 'active' : '', text: label, title: v === 'pf' ? 'PF: paid to you, no TikTok fees' : 'COD: after TikTok fees' });
            btn.addEventListener('click', () => { if (brPaySel.value === v) return; brPaySel.value = v; brPaySel.dispatchEvent(new Event('change')); });
            return btn;
          }));
          t.append(seg);
          return t;
        })(),
        heroStat('Capital back at', toGo <= 0 ? 'Recovered' : backPrice === null ? '—' : pesoInt(backPrice),
          toGo <= 0 ? 'Bale capital is fully back' : backPrice === null ? `${pesoInt(toGo)} to go, no pieces left` : `Sell the ${leftNow} left at this to earn back ${pesoInt(toGo)}`, toGo <= 0 ? 'brBe' : '')));

    // The whole bale if the pieces left sell at their capital price.
    const cashNow = netAll - cost, leftValue = leftNow * cap, leftPay = leftNow * payCalc(r2(cap), cap).payout, ifCapital = cashNow + leftPay;
    // KPIs for the period picked.
    const pSold = sum(paid, (r) => r.qty), pGross = sum(paid, gross), pDed = sum(paid, (r) => r.deduction), pNet = pGross - pDed, pCap = cap * pSold, pInc = pNet - pCap;
    // Not paid yet: rows of this bale with PAID still empty (not JJ, cancelled, RTS or FREE). Not in the sales above.
    const openRows = rows.filter((r) => !r.paid && r.amount > 0), openAll = mine.filter((r) => !r.paid && r.amount > 0);
    const openPcs = sum(openRows, (r) => r.qty), openAmt = sum(openRows, gross), openBuyers = new Set(openRows.map((r) => String(r.user || r.buyer || '').toLowerCase())).size;
    const recIfPaid = cost > 0 ? (netAll + sum(openAll, net)) / cost : 0;
    // Income if the not-paid-yet rows get paid: their amount − their deduction − their capital (COD fees not known yet).
    const openInc = sum(openRows, (r) => net(r) - cap * r.qty), incIfPaid = pInc + openInc;
    const kpi = (label, value, sub, cls = '', vcls = '') => el('div', { class: `dashTile ${cls}` }, el('span', { class: 'dashLabel', text: label }), el('b', { class: vcls, text: value }), el('span', { class: 'dashSub', text: sub }));
    $('brKpis').replaceChildren(
      kpi('Pieces sold', `${pSold} pcs`, `${plural(paid.length, 'paid order')}${pcs ? ` · ${pct0(pSold / pcs)} of the bale` : ''}`),
      kpi('Not paid yet', openPcs ? `${openPcs} pcs · ${pesoInt(r2(openAmt))}` : 'None', openPcs ? `${plural(openBuyers, 'buyer')} · PAID still empty, not in sales · if paid: ${pct0(Math.min(9.99, recIfPaid))} of capital back` : 'Every order in this period is paid', '', openPcs ? 'amberText' : 'okText'),
      kpi('Sales', pesoInt(r2(pGross)), pSold ? `Average ${peso(r2(pGross / pSold))} per piece` : 'No sales in this period'),
      kpi('TikTok deductions', pesoInt(r2(-pDed)), pGross ? `${(pDed / pGross * 100).toFixed(1)}% of sales · fees and PF discounts` : '—', '', pDed > 0 ? 'pinkText' : ''),
      kpi('Received', pesoInt(r2(pNet)), 'What reached you: sales − deductions'),
      kpi('Capital of pieces sold', pesoInt(r2(pCap)), `What those pieces cost you · ${pSold} pcs × ${peso(r2(cap))}`),
      kpi('Income', pesoInt(r2(pInc)), pGross ? `${(pInc / pGross * 100).toFixed(1)}% of sales · ${pSold ? peso(r2(pInc / pSold)) : '—'} per piece` : 'Received − capital', `${pInc < 0 ? 'bad' : 'good'} big`),
      ...(openPcs ? [kpi('Income if unpaid gets paid', pesoInt(r2(incIfPaid)), `Income ${pesoInt(r2(pInc))} + ${pesoInt(r2(openAmt))} from ${openPcs} pcs − their capital ${pesoInt(r2(cap * openPcs))} · before COD fees`, `${incIfPaid < 0 ? 'bad' : 'good'} big`)] : []),
      // The whole bale (all time): cash after the whole bale capital, the pieces left at capital, and the income if they sell at capital.
      kpi('Cash income now', pesoInt(r2(cashNow)), cashNow >= 0 ? 'Money left after paying for the whole bale (all time)' : 'The bale has not earned back its cost yet (all time)', '', cashNow < 0 ? 'pinkText' : 'okText'),
      kpi('Items left at capital', pesoInt(r2(leftValue)), `What the unsold pieces cost you · ${leftNow} pcs × ${peso(r2(cap))}`),
      kpi('Income if the rest sells at capital', pesoInt(r2(ifCapital)), `${isCod ? 'COD, after TikTok fees' : 'PF, no TikTok fees'} · cash income + ${pesoInt(r2(leftPay))} from ${leftNow} pcs`, `${ifCapital < 0 ? 'bad' : 'good'} big`));

    // Per live day.
    const byDay = new Map();
    for (const r of paid) {
      if (!r.day) continue;
      const k = dayKey(r.day);
      const g = byDay.get(k) || { day: r.day, pcs: 0, gross: 0, ded: 0, orders: 0 };
      g.pcs += r.qty; g.gross += gross(r); g.ded += r.deduction; g.orders++;
      byDay.set(k, g);
    }
    const dayList = [...byDay.values()].sort((x, y) => x.day - y.day);
    // Recovered so far at the end of each day (all time, not only the period).
    let run = sum(paidAll.filter((r) => r.day && dayList[0] && r.day < dayList[0].day), net);
    for (const g of dayList) { run += g.gross - g.ded; g.rec = cost > 0 ? run / cost : 0; g.inc = g.gross - g.ded - cap * g.pcs; }
    drawChart(dayList);
    const best = dayList.reduce((m, g) => (!m || g.pcs > m.pcs ? g : m), null);
    set('brChartSub', dayList.length ? `${plural(dayList.length, 'live day')} · best day ${dayText(best.day)} with ${best.pcs} pcs (${pesoInt(r2(best.gross))})` : 'No paid sales in this period.');
    $('brDays').replaceChildren(...[...dayList].reverse().map((g) => el('tr', {},
      el('td', {}, el('b', { text: dayText(g.day) })), td(String(g.pcs)), td(String(g.orders)), td(pesoInt(r2(g.gross))), td(pesoInt(r2(-g.ded)), g.ded > 0 ? 'pinkText' : ''),
      td(pesoInt(r2(g.gross - g.ded))), td(pesoInt(r2(g.inc)), g.inc < 0 ? 'pinkText' : 'okText'),
      el('td', {}, `${Math.min(100, Math.round(g.rec * 100))}%`, el('span', { class: 'baleBar' }, el('i', { class: g.rec >= 1 ? '' : 'part', style: `width:${Math.max(0, Math.min(100, g.rec * 100))}%` }))))));
    $('brDaysFoot').replaceChildren(el('tr', {}, el('td', {}, el('b', { text: 'Total' })), td(String(pSold)), td(String(paid.length)), td(pesoInt(r2(pGross))), td(pesoInt(r2(-pDed))), td(pesoInt(r2(pNet))), td(pesoInt(r2(pInc))), td('')));

    // Price points, payment and source, buyers.
    const group = (list, keyOf) => {
      const m = new Map();
      for (const r of list) { const k = keyOf(r); const g = m.get(k) || { k, pcs: 0, gross: 0, orders: 0 }; g.pcs += r.qty; g.gross += gross(r); g.orders++; m.set(k, g); }
      return [...m.values()];
    };
    const share = (v, total) => el('td', { class: 'brShare' }, el('span', { text: pct0(total ? v / total : 0) }), el('span', { class: 'baleBar' }, el('i', { class: 'cyanBar', style: `width:${total ? v / total * 100 : 0}%` })));
    const prices = group(paid, (r) => r.amount).sort((x, y) => y.pcs - x.pcs || y.k - x.k);
    $('brPrices').replaceChildren(...(prices.length ? prices.map((g) => el('tr', {}, el('td', {}, el('b', { text: pesoInt(g.k) })), td(String(g.pcs)), td(pesoInt(r2(g.gross))), share(g.pcs, pSold)))
      : [el('tr', {}, el('td', { colspan: '4', class: 'dim', text: 'No paid sales in this period.' }))]));
    const mops = group(paid, (r) => r.mop || 'Not set').sort((x, y) => y.pcs - x.pcs);
    $('brMop').replaceChildren(...mops.map((g) => el('tr', {}, el('td', {}, el('b', { text: g.k })), td(String(g.pcs)), td(pesoInt(r2(g.gross))), share(g.pcs, pSold))));
    const srcs = group(paid, (r) => titleCase(r.source) || 'Not set').sort((x, y) => y.pcs - x.pcs);
    $('brSrc').replaceChildren(...srcs.map((g) => el('tr', {}, el('td', {}, el('b', { text: g.k })), td(String(g.pcs)), td(pesoInt(r2(g.gross))), share(g.pcs, pSold))));
    const buyers = group(paid, (r) => r.user || r.buyer || '—').sort((x, y) => y.pcs - x.pcs || y.gross - x.gross).slice(0, 10);
    $('brBuyers').replaceChildren(...(buyers.length ? buyers.map((g, i) => el('tr', {}, el('td', {}, el('span', { class: 'dim', text: `${i + 1}. ` }), el('b', { text: g.k.startsWith('@') || g.k === '—' ? g.k : `@${g.k}` })), td(String(g.pcs)), td(pesoInt(r2(g.gross)))))
      : [el('tr', {}, el('td', { colspan: '3', class: 'dim', text: 'No paid sales in this period.' }))]));
    // Rows not counted.
    const notPaid = group(rows.filter((r) => r.paid !== 'YES'), (r) => notPaidKind(r.paid)).sort((x, y) => y.pcs - x.pcs);
    set('brNotPaid', notPaid.length ? `Not counted in this period: ${notPaid.map((g) => `${g.pcs} ${g.k}`).join(' · ')} pcs` : 'Every order of this bale in this period is paid.');

    // Every sale.
    const q = $('brSearch').value.trim().toLowerCase();
    const soldOnly = brList === 'sold';
    const want = (r) => (brList === 'sold' ? r.paid === 'YES' : brList === 'unpaid' ? !r.paid : true);
    const list = rows.filter((r) => want(r) && (!q || [r.buyer, r.user, r.order, r.mop, r.date, r.code, r.source, String(r.amount)].some((v) => String(v || '').toLowerCase().includes(q))))
      .sort((x, y) => (y.day || 0) - (x.day || 0));
    brItems = { list, cap, code: b.code, period: $('brPeriod').selectedOptions[0]?.textContent || 'All time', soldOnly, mode: brList };
    $('brSales').replaceChildren(...(list.length ? list.slice(0, 500).map((r) => {
      const ok = r.paid === 'YES';
      return el('tr', { class: ok ? '' : 'brNotPaid' },
        td(r.day ? dayText(r.day) : r.date), el('td', {}, el('b', { text: r.buyer || '—' }), el('span', { class: 'sub', text: r.user ? `@${r.user.replace(/^@/, '')}` : '' })),
        td(r.code || '—'), td(r.order || '—', 'mono'), td(String(r.qty)), td(peso(r2(r.amount))), td(r.deduction ? peso(r2(-r.deduction)) : '—', r.deduction ? 'pinkText' : ''),
        td(ok ? peso(r2(net(r))) : '—', ok ? '' : 'dim'), td(peso(r2(cap * r.qty))),
        td(ok ? peso(r2(inc(r))) : '—', ok ? (inc(r) < 0 ? 'pinkText' : 'okText') : 'dim'), td(r.mop || '—'),
        el('td', {}, el('span', { class: `tag ${ok ? 'green' : r.paid === 'JJ' || r.paid === 'CANCELLED' || r.paid === 'RTS' ? 'pink' : 'amber'}`, text: ok ? 'Paid' : r.paid ? notPaidKind(r.paid) : 'Not paid yet' })));
    }) : [el('tr', {}, el('td', { colspan: '12', class: 'dim', text: q ? 'Nothing matches that search.' : brList === 'sold' ? 'No paid items in this period.' : brList === 'unpaid' ? 'Every item in this period is paid.' : 'No orders in this period.' }))]));
    const listPaid = list.filter((r) => r.paid === 'YES'), listOpen = list.filter((r) => !r.paid);
    set('brSalesSub', `${plural(sum(list, (r) => r.qty), 'piece')} · paid ${sum(listPaid, (r) => r.qty)} (${pesoInt(r2(sum(listPaid, net)))} received) · not paid yet ${sum(listOpen, (r) => r.qty)} (${pesoInt(r2(sum(listOpen, gross)))})${list.length > 500 ? ' · showing the newest 500 (Export has all)' : ''} · newest first`);

    // ---------- Recovery check, tips and the export (Export to Excel · Copy report) ----------
    // The day the bale capital came back: received (sales − deductions) added up day by day, all time.
    const allDayMap = new Map();
    for (const r of paidAll) {
      if (!r.day) continue;
      const k = dayKey(r.day);
      const g = allDayMap.get(k) || { day: r.day, pcs: 0, net: 0 };
      g.pcs += r.qty; g.net += net(r);
      allDayMap.set(k, g);
    }
    let runAll = 0, recDay = null, recSoldBy = 0;
    for (const g of [...allDayMap.values()].sort((x, y) => x.day - y.day)) {
      runAll += g.net; recSoldBy += g.pcs;
      if (!recDay && cost > 0 && runAll >= cost - 0.005) { recDay = g.day; break; }
    }
    for (const g of dayList) g.run = cost > 0 ? g.rec * cost : 0;
    // Rows that are not sales but still matter: returned (RTS), given away (FREE), PAID still empty.
    const qtyOf = (list) => sum(list, (r) => r.qty);
    const rtsRows = mine.filter((r) => r.paid === 'RTS' || /\bRTS\b/.test(r.mop || ''));
    const freeRows = mine.filter((r) => r.paid === 'FREE');
    const blankRows = mine.filter((r) => !r.paid && r.amount > 0);
    const jjRows = mine.filter((r) => r.paid === 'JJ' || r.paid === 'CANCELLED' || r.paid === 'CANCELED');
    const freePcs = qtyOf(freeRows), realLeft = Math.max(0, leftNow - freePcs);
    const avgPrice = soldAll ? sum(paidAll, gross) / soldAll : 0;
    const topPrice = group(paidAll.filter((r) => r.amount >= bePrice), (r) => r.amount).sort((x, y) => y.pcs - x.pcs)[0]?.k || 0;
    const belowCap = paidAll.filter((r) => r.amount > 0 && r.amount < cap);
    const pace = liveDays ? soldAll / liveDays : 0;
    const tips = [];
    if (toGo <= 0) {
      tips.push(`Capital recovered${recDay ? ` on ${dayText(recDay, true)}` : ''}${recDay && first ? `, ${Math.round((recDay - first) / 864e5) + 1} days after the first sale` : ''}, with ${recSoldBy} pcs sold. Received ${pesoInt(r2(netAll))} vs bale capital ${pesoInt(r2(cost))}: ${pesoInt(r2(cashNow))} over.`);
      if (cashNow < cost * 0.05) tips.push(`The margin is thin (${pesoInt(r2(cashNow))}, ${(cashNow / cost * 100).toFixed(1)}% of the capital). A return fee, a refund or a wrong PAID mark could undo it, so check the items below.`);
    } else {
      tips.push(`Not recovered yet: ${pesoInt(r2(toGo))} to go (${pct0(Math.min(1, rec))} back). ${backPrice !== null ? `Sell the ${leftNow} pcs left at ${pesoInt(backPrice)} or more (${payType}) to earn it back.` : 'No pieces left to sell.'}`);
    }
    if (rtsRows.length) tips.push(`${plural(qtyOf(rtsRows), 'piece')} returned (RTS): ${rtsRows.map((r) => `${r.day ? dayText(r.day) : r.date} ${r.order || ''}`.trim()).join(', ')}. Return shipping fees are not in this report: look them up in Income Report → RTS LOSS and take them off the cash income.`);
    if (freePcs) tips.push(`${plural(freePcs, 'piece')} given away FREE. They still count as items left here, so you really have about ${realLeft} pcs left, not ${leftNow}.`);
    if (blankRows.length) tips.push(`${plural(qtyOf(blankRows), 'piece')} with PAID still empty (${pesoInt(r2(sum(blankRows, gross)))}): ${[...blankRows.reduce((m, r) => { const k = `@${String(r.user || r.buyer || '—').replace(/^@/, '')}`; return m.set(k, (m.get(k) || 0) + r.qty); }, new Map())].map(([u, n]) => `${u} ${n}`).join(', ')}. Mark them YES once paid, or JJ.`);
    if (jjRows.length) tips.push(`${plural(qtyOf(jjRows), 'piece')} were JJ (no checkout) or cancelled and went back to stock.`);
    if (belowCap.length) tips.push(`${plural(qtyOf(belowCap), 'piece')} sold below the capital of ${peso(r2(cap))} (sale prices like ${[...new Set(belowCap.map((r) => pesoInt(r.amount)))].slice(0, 3).join(', ')}). They move pieces fast but each one loses money.`);
    if (realLeft > 0) {
      const at = (p) => r2(realLeft * payCalc(p, cap).payout);
      const opts = [...new Set([bePrice, Math.round(avgPrice), topPrice].filter((p) => p > 0 && p >= bePrice))].sort((x, y) => x - y);
      tips.push(toGo <= 0
        ? `Capital is back, so every piece left is extra cash. For the ${realLeft} left (${payType}): ${opts.map((p) => `at ${pesoInt(p)} about ${pesoInt(at(p))}`).join(' · ')}. Do not go below ${pesoInt(bePrice)}, the break-even price.`
        : `For the ${realLeft} left (${payType}): ${opts.map((p) => `at ${pesoInt(p)} about ${pesoInt(at(p))} back`).join(' · ')}.`);
      if (pace > 0) tips.push(`It sold ${pace.toFixed(1)} pcs per live day with sales. At that pace the ${realLeft} left take about ${Math.max(1, Math.ceil(realLeft / pace))} more live days. Best day: ${best ? `${dayText(best.day, true)} with ${best.pcs} pcs` : '—'}.`);
    } else if (soldAll) tips.push('Sold out. Compare this bale with your others in My bales before buying the same kind again.');
    // The tips go in Export to Excel and Copy report only (not shown on the page).
    brLast = {
      b, cap, cost, pcs, soldAll, netAll, cashNow, leftNow, realLeft, freePcs, rec, recDay, first, last, liveDays, bePrice, payType, toGo, backPrice,
      period: $('brPeriod').selectedOptions[0]?.textContent || 'All time', pSold, pGross, pDed, pNet, pCap, pInc, paidCount: paid.length, openPcs, openAmt, openBuyers, recIfPaid, openInc, incIfPaid,
      dayList, prices, mops, srcs, rows, rtsRows, freeRows, blankRows, tips, gross, inc,
    };
  }

  /* ---------- Bale report export ---------- */
  const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const num2 = (v) => r2(v).toFixed(2);
  function exportReport() {
    const R = brLast;
    if (!R) return;
    const lines = [];
    const add = (...cells) => lines.push(cells.map(csvCell).join(','));
    const head = (t) => { lines.push(''); add(t); };
    add(`BALE REPORT · ${R.b.code}`);
    add('Made', new Date().toLocaleString('en-PH'));
    add('Period', R.period);
    add('Counts', 'Only PAID = YES rows of the daily tabs. Received = sales − TikTok deductions (fees and PF discounts).');
    head('RECOVERY CHECK');
    add('Status', R.toGo <= 0 ? 'Capital recovered' : 'Still recovering');
    add('Capital recovered on', R.recDay ? dayText(R.recDay, true) : 'Not yet');
    add('Bale capital', num2(R.cost));
    add('Received so far (all time)', num2(R.netAll));
    add('Cash income now (received − bale capital)', num2(R.cashNow));
    add('Recovered', `${Math.round(R.rec * 100)}%`);
    add('On sale', R.first ? `${dayText(R.first, true)} to ${dayText(R.last, true)}` : '—');
    add('Live days with sales', R.liveDays);
    head('SUMMARY (' + R.period + ')');
    add('Pieces in the bale', R.pcs);
    add('Pieces sold (all time)', R.soldAll);
    add('Pieces left (sheet)', R.leftNow);
    add('Pieces left minus FREE', R.realLeft);
    add('Capital per piece', num2(R.cap));
    add('Paid orders', R.paidCount);
    add('Not paid yet (PAID empty), pieces', R.openPcs);
    add('Not paid yet, amount', num2(R.openAmt));
    add('Recovered if they pay (all time)', `${Math.round(R.recIfPaid * 100)}%`);
    add('Income if unpaid gets paid (before COD fees)', num2(R.incIfPaid));
    add('Pieces sold', R.pSold);
    add('Sales', num2(R.pGross));
    add('TikTok deductions', num2(-R.pDed));
    add('Received', num2(R.pNet));
    add('Capital of pieces sold', num2(R.pCap));
    add('Income', num2(R.pInc));
    add(`Break-even price (${R.payType})`, num2(R.bePrice));
    head('SALES PER LIVE DAY');
    add('Day', 'Pieces', 'Orders', 'Sales', 'Deductions', 'Received', 'Income', 'Received so far', 'Recovered %');
    for (const g of R.dayList) add(dayText(g.day, true), g.pcs, g.orders, num2(g.gross), num2(-g.ded), num2(g.gross - g.ded), num2(g.inc), num2(g.run), `${Math.round(g.rec * 100)}%`);
    add('Total', R.pSold, R.paidCount, num2(R.pGross), num2(-R.pDed), num2(R.pNet), num2(R.pInc));
    head('PRICES SOLD AT');
    add('Price', 'Pieces', 'Sales');
    for (const g of R.prices) add(num2(g.k), g.pcs, num2(g.gross));
    head('PAID BY');
    add('Payment', 'Pieces', 'Sales');
    for (const g of R.mops) add(g.k, g.pcs, num2(g.gross));
    head('RECOMMENDATIONS');
    R.tips.forEach((t, i) => add(i + 1, t));
    head('EVERY ORDER');
    add('Day', 'Buyer', 'Username', 'Order ID', 'Pcs', 'Amount', 'Deduction', 'Received', 'Income', 'MOP', 'PAID');
    for (const r of [...R.rows].sort((x, y) => (x.day || 0) - (y.day || 0))) {
      const ok = r.paid === 'YES';
      add(r.day ? dayText(r.day, true) : r.date, r.buyer || '', r.user ? `@${String(r.user).replace(/^@/, '')}` : '', r.order ? `'${r.order}` : '', r.qty, num2(R.gross(r)), num2(-r.deduction), ok ? num2(R.gross(r) - r.deduction) : '', ok ? num2(R.inc(r)) : '', r.mop || '', r.paid || 'not marked');
    }
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `Bale report ${R.b.code} ${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function copyReport() {
    const R = brLast;
    if (!R) return;
    const text = [
      `BALE ${R.b.code} · ${R.toGo <= 0 ? 'CAPITAL RECOVERED' : 'STILL RECOVERING'}`,
      R.recDay ? `Recovered on ${dayText(R.recDay, true)}` : `${pesoInt(r2(R.toGo))} to go`,
      `Sold ${R.soldAll} of ${R.pcs} pcs · ${R.realLeft} left${R.freePcs ? ` (${R.freePcs} FREE not counted)` : ''}`,
      R.openPcs ? `Not paid yet: ${R.openPcs} pcs · ${pesoInt(r2(R.openAmt))} from ${plural(R.openBuyers, 'buyer')} (${Math.round(R.recIfPaid * 100)}% of capital back if they pay) · income if paid ${pesoInt(r2(R.incIfPaid))}` : 'Not paid yet: none',
      `Received ${pesoInt(r2(R.netAll))} of ${pesoInt(r2(R.cost))} capital · cash income ${pesoInt(r2(R.cashNow))}`,
      `${R.period}: sales ${pesoInt(r2(R.pGross))} · deductions ${pesoInt(r2(-R.pDed))} · income ${pesoInt(r2(R.pInc))}`,
      `On sale ${R.first ? `${dayText(R.first, true)} to ${dayText(R.last, true)}` : '—'} · ${plural(R.liveDays, 'live day')}`,
      '', 'Tips:', ...R.tips.map((t) => `• ${t}`),
    ].join('\n');
    const btn = $('brCopy');
    try { await navigator.clipboard.writeText(text); btn.lastChild.textContent = 'Copied!'; } catch { btn.lastChild.textContent = 'Could not copy'; }
    setTimeout(() => { btn.lastChild.textContent = 'Copy report'; }, 1800);
  }
  /** The Sold items table as rows of cells (the same rows as on the page: period, sold only or all orders, search). */
  function itemRows() {
    const I = brItems;
    const head = ['Date', 'Live tab', 'Buyer', 'Username', 'Item code', 'Order ID', 'Pcs', 'Price', 'Sales', 'Deduction', 'Received', 'Capital', 'Income', 'MOP', 'Source', 'Status'];
    const body = [...I.list].sort((x, y) => (x.day || 0) - (y.day || 0)).map((r) => {
      const ok = r.paid === 'YES', g = r.qty * r.amount, n = g - r.deduction, c = I.cap * r.qty;
      return [r.day ? dayText(r.day, true) : r.date, r.day ? `${String(r.day.getDate()).padStart(2, '0')}${String(r.day.getMonth() + 1).padStart(2, '0')}` : '',
        r.buyer || '', r.user ? `@${String(r.user).replace(/^@/, '')}` : '', r.code || '', r.order || '', r.qty, num2(r.amount), num2(g), num2(-r.deduction),
        ok ? num2(n) : '', num2(c), ok ? num2(n - c) : '', r.mop || '', r.source || '', ok ? 'Paid' : r.paid ? notPaidKind(r.paid) : 'Not paid yet'];
    });
    const paidRows = I.list.filter((r) => r.paid === 'YES');
    const t = (f) => paidRows.reduce((a, r) => a + f(r), 0);
    const tot = ['Total (paid)', '', '', '', '', `${paidRows.length} rows`, t((r) => r.qty), '', num2(t((r) => r.qty * r.amount)), num2(-t((r) => r.deduction)),
      num2(t((r) => r.qty * r.amount - r.deduction)), num2(t((r) => I.cap * r.qty)), num2(t((r) => r.qty * r.amount - r.deduction - I.cap * r.qty)), '', '', ''];
    const open = I.list.filter((r) => !r.paid);
    const tot2 = ['Total not paid yet', '', '', '', '', `${open.length} rows`, open.reduce((a, r) => a + r.qty, 0), '', num2(open.reduce((a, r) => a + r.qty * r.amount, 0)), '', '', '', '', '', '', ''];
    return { head, body, tot, tot2 };
  }
  function exportItems() {
    if (!brItems) return;
    const { head, body, tot, tot2 } = itemRows();
    // A long order number gets a leading tab so Excel keeps every digit (it would round it otherwise).
    const lines = [head, ...body, tot, tot2].map((cells) => cells.map((c, i) => csvCell(i === 5 && /^\d{6,}$/.test(String(c)) ? `\t${c}` : c)).join(','));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `${brItems.mode === 'sold' ? 'Paid items' : brItems.mode === 'unpaid' ? 'Not paid yet' : 'All items'} ${brItems.code} ${brItems.period} ${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function copyItems() {
    if (!brItems) return;
    const { head, body, tot, tot2 } = itemRows();
    const text = [head, ...body, tot, tot2].map((cells) => cells.map((c) => String(c ?? '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
    const btn = $('brCopyItems');
    try { await navigator.clipboard.writeText(text); btn.lastChild.textContent = 'Copied! Paste in Sheets or Excel'; } catch { btn.lastChild.textContent = 'Could not copy'; }
    setTimeout(() => { btn.lastChild.textContent = 'Copy table'; }, 2200);
  }
  $('brExportItems').addEventListener('click', exportItems);
  $('brCopyItems').addEventListener('click', copyItems);
  for (const btn of $$('[data-brlist]')) btn.addEventListener('click', () => {
    brList = btn.dataset.brlist;
    for (const x of $$('[data-brlist]')) x.classList.toggle('active', x === btn);
    renderReport();
  });
  $('brExport').addEventListener('click', exportReport);
  $('brCopy').addEventListener('click', copyReport);


  /** Bars per live day: pieces or sales, with a tooltip on each bar. */
  /* ---------- Best prices: which price buyers really take, per bale and for all bales ---------- */
  // Demand = pieces bought at each price. Markup = price ÷ capital per piece. Profit / pc = payout (PF or COD) − capital.
  const BP_BANDS = [[0, 1, 'Below capital'], [1, 1.25, '1× – 1.25×'], [1.25, 1.5, '1.25× – 1.5×'], [1.5, 2, '1.5× – 2×'], [2, 2.5, '2× – 2.5×'], [2.5, 3, '2.5× – 3×'], [3, Infinity, '3× and up']];
  let bpLast = null;
  function renderPrices() {
    if (!$('bpRows')) return;
    const pickBale = $('bpBale');
    const curBale = pickBale.value || cfg.bpBale || '';
    pickBale.replaceChildren(el('option', { value: '', text: 'All bales' }), el('option', { value: '__open', text: 'Still recovering' }), el('option', { value: '__done', text: 'Recovered' }),
      ...bales.map((b) => el('option', { value: b.code, text: b.code })));
    pickBale.value = [...pickBale.options].some((o) => o.value === curBale) ? curBale : '';
    $('bpPeriod').value = cfg.bpPeriod || 'all';
    $('bpCount').value = cfg.bpCount || 'paid';
    $('bpPay').value = cfg.bpPay || 'cod';
    const empty = !bales.length || !allSales.length;
    for (const id of ['bpKpis', 'bpBaleWrap', 'bpPriceWrap', 'bpNote']) $(id).hidden = empty;
    $('bpEmpty').hidden = !empty;
    if (empty) { $('bpEmpty').textContent = !bales.length ? 'No bales yet. Tap Update from Google Sheet.' : 'Reading your sales… If this stays, tap Update from Google Sheet.'; return; }

    const which = pickBale.value;
    const list = bales.filter((b) => (which === '' ? true : which === '__open' ? recOf(b) < 1 : which === '__done' ? recOf(b) >= 1 : b.code === which));
    const isCod = $('bpPay').value === 'cod', withOpen = $('bpCount').value === 'all';
    const minProfit = n0(cfg.minprofit);
    const [from, to] = periodRange($('bpPeriod').value);
    const capOf = (b) => (n0(b.pcs) > 0 ? baleCost(b) / n0(b.pcs) : n0(b.cap));
    const per = (p, cap) => calc(p, settings(!isCod, 0, cap)).profit; // profit per piece at a price
    const counted = (r) => r.amount > 0 && (r.paid === 'YES' || (withOpen && !r.paid));
    const rows = [];
    const byCode = new Map(list.map((b) => [b.code, b]));
    for (const r of allSales) {
      if (!counted(r)) continue;
      const b = baleFor(r.code, bales);
      if (!b || !byCode.has(b.code)) continue;
      const day = parseDay(r.date);
      if ((from && !(day && day >= from)) || (to && !(day && day < to))) continue;
      rows.push({ r, b, cap: capOf(b) });
    }
    const totalPcs = rows.reduce((a, x) => a + x.r.qty, 0);
    const share = (v, total) => el('td', { class: 'brShare' }, el('span', { text: pct0(total ? v / total : 0) }), el('span', { class: 'baleBar' }, el('i', { class: 'cyanBar', style: `width:${total ? v / total * 100 : 0}%` })));
    const mk = (p, cap) => (cap > 0 ? `${(p / cap).toFixed(2)}× · ${p >= cap ? '+' : '−'}${Math.abs(Math.round((p / cap - 1) * 100))}%` : '—');

    // Per bale: top price, best income price, sale price idea for the pieces left.
    const baleRows = list.map((b) => {
      const cap = capOf(b), mine = rows.filter((x) => x.b === b);
      const m = new Map();
      for (const { r } of mine) { const g = m.get(r.amount) || { p: r.amount, pcs: 0 }; g.pcs += r.qty; m.set(r.amount, g); }
      const prices = [...m.values()].map((g) => ({ ...g, per: per(g.p, cap), inc: g.pcs * per(g.p, cap) }));
      const pcs = prices.reduce((a, g) => a + g.pcs, 0);
      const top = [...prices].sort((x, y) => y.pcs - x.pcs || y.p - x.p)[0] || null;
      const bestInc = [...prices].sort((x, y) => y.inc - x.inc || y.pcs - x.pcs)[0] || null;
      // Sale price idea: the most-bought price that still earns at least the minimum profit per piece (Calculator tab).
      const okPrices = prices.filter((g) => g.per >= minProfit).sort((x, y) => y.pcs - x.pcs || x.p - y.p);
      let idea = okPrices[0]?.p ?? null, ideaWhy = idea !== null ? `most-bought price with ≥ ${pesoInt(minProfit)} profit` : '';
      if (idea === null) { idea = lowestPrice(minProfit, settings(!isCod, 0, cap)); ideaWhy = `lowest price for ${pesoInt(minProfit)} profit`; }
      const left = Math.max(0, n0(b.left));
      return { b, cap, pcs, prices, top, bestInc, idea, ideaWhy, ideaPer: idea !== null ? per(idea, cap) : 0, left };
    }).sort((x, y) => y.pcs - x.pcs || x.b.code.localeCompare(y.b.code));
    $('bpRows').replaceChildren(...baleRows.map((x) => el('tr', {},
      el('td', { class: 'code' }, el('b', { text: x.b.code }), el('span', { class: 'sub' }, el('button', { class: 'baleLink', type: 'button', data: { report: x.b.code }, text: 'Sales report' }))),
      td(peso(r2(x.cap))), td(String(x.pcs)),
      x.top ? el('td', {}, el('b', { text: pesoInt(x.top.p) }), el('span', { class: 'sub', text: `${x.top.pcs} pcs · ${pct0(x.pcs ? x.top.pcs / x.pcs : 0)} of this bale` })) : td('—', 'dim'),
      x.top ? td(mk(x.top.p, x.cap)) : td('—', 'dim'),
      x.top ? td(peso(r2(x.top.per)), x.top.per < 0 ? 'pinkText' : 'okText') : td('—', 'dim'),
      x.bestInc ? el('td', {}, el('b', { text: pesoInt(x.bestInc.p) }), el('span', { class: 'sub', text: `${pesoInt(r2(x.bestInc.inc))} from ${x.bestInc.pcs} pcs` })) : td('—', 'dim'),
      td(String(x.left)),
      x.idea !== null ? el('td', {}, el('b', { class: 'okText', text: pesoInt(x.idea) }), el('span', { class: 'sub', text: `${mk(x.idea, x.cap)} · ${peso(r2(x.ideaPer))}/pc · ${x.ideaWhy}` })) : td('—', 'dim'))));

    // All bales picked, by price.
    const pm = new Map();
    for (const { r, b, cap } of rows) {
      const g = pm.get(r.amount) || { p: r.amount, pcs: 0, bales: new Set(), capSum: 0, inc: 0 };
      g.pcs += r.qty; g.bales.add(b.code); g.capSum += cap * r.qty; g.inc += r.qty * per(r.amount, cap);
      pm.set(r.amount, g);
    }
    const byPrice = [...pm.values()].sort((x, y) => y.pcs - x.pcs || y.p - x.p);
    $('bpPrices').replaceChildren(...(byPrice.length ? byPrice.map((g) => { const avgCap = g.capSum / g.pcs; return el('tr', {},
      el('td', {}, el('b', { text: pesoInt(g.p) })), td(String(g.pcs)), share(g.pcs, totalPcs), td(String(g.bales.size)), td(mk(g.p, avgCap)),
      td(peso(r2(g.inc / g.pcs)), g.inc < 0 ? 'pinkText' : 'okText'), td(pesoInt(r2(g.inc)), g.inc < 0 ? 'pinkText' : 'okText')); })
      : [el('tr', {}, el('td', { colspan: '7', class: 'dim', text: 'No sales in this period.' }))]));

    // By markup (price ÷ capital): which markup buyers still take.
    const bands = BP_BANDS.map(([lo, hi, label]) => ({ lo, hi, label, pcs: 0, gross: 0, inc: 0 }));
    for (const { r, cap } of rows) {
      if (!(cap > 0)) continue;
      const x = r.amount / cap, g = bands.find((k) => x >= k.lo && x < k.hi) || bands[0];
      g.pcs += r.qty; g.gross += r.qty * r.amount; g.inc += r.qty * per(r.amount, cap);
    }
    const usedBands = bands.filter((g) => g.pcs > 0);
    $('bpBands').replaceChildren(...(usedBands.length ? usedBands.map((g) => el('tr', {},
      el('td', {}, el('b', { class: g.lo === 0 ? 'pinkText' : '', text: g.label })), td(String(g.pcs)), share(g.pcs, totalPcs),
      td(pesoInt(r2(g.gross / g.pcs))), td(peso(r2(g.inc / g.pcs)), g.inc < 0 ? 'pinkText' : 'okText'), td(pesoInt(r2(g.inc)), g.inc < 0 ? 'pinkText' : 'okText')))
      : [el('tr', {}, el('td', { colspan: '6', class: 'dim', text: 'No sales in this period.' }))]));

    // KPIs.
    const topP = byPrice[0], topBand = [...usedBands].sort((x, y) => y.pcs - x.pcs)[0];
    const bestIncP = [...byPrice].sort((x, y) => y.inc - x.inc)[0];
    const sweet = [...usedBands].filter((g) => g.lo > 0).sort((x, y) => y.inc - x.inc)[0];
    const below = bands[0];
    const kpi = (label, value, sub, cls = '', vcls = '') => el('div', { class: `dashTile ${cls}` }, el('span', { class: 'dashLabel', text: label }), el('b', { class: vcls, text: value }), el('span', { class: 'dashSub', text: sub }));
    $('bpKpis').replaceChildren(
      kpi('Most-bought price', topP ? pesoInt(topP.p) : '—', topP ? `${topP.pcs} of ${totalPcs} pcs · ${pct0(topP.pcs / totalPcs)} · ${plural(topP.bales.size, 'bale')}` : 'No sales in this period', 'info big'),
      kpi('Most-bought markup', topBand ? topBand.label : '—', topBand ? `${topBand.pcs} pcs · ${pct0(topBand.pcs / totalPcs)} · price ÷ capital per piece` : '—'),
      kpi('Price that earned the most', bestIncP ? pesoInt(bestIncP.p) : '—', bestIncP ? `${pesoInt(r2(bestIncP.inc))} income from ${bestIncP.pcs} pcs · ${isCod ? 'COD' : 'PF'}` : '—', '', 'okText'),
      kpi('Best markup for income', sweet ? sweet.label : '—', sweet ? `${pesoInt(r2(sweet.inc))} income · ${peso(r2(sweet.inc / sweet.pcs))} per piece` : '—', 'good'),
      kpi('Sold below capital', below.pcs ? `${below.pcs} pcs` : 'None', below.pcs ? `${pct0(below.pcs / totalPcs)} of pieces · ${pesoInt(r2(below.inc))} income` : 'Every piece sold above capital', '', below.pcs ? 'pinkText' : 'okText'));
    set('bpSub', `${plural(list.length, 'bale')} · ${totalPcs} pcs ${withOpen ? 'paid + not paid yet' : 'paid'} · ${$('bpPeriod').selectedOptions[0]?.textContent || 'All time'} · profit ${isCod ? 'after COD TikTok fees' : 'PF, no TikTok fees'} · sale price idea needs ≥ ${pesoInt(minProfit)} profit/pc (Calculator tab: Minimum profit)`);
    bpLast = { baleRows, byPrice, usedBands, totalPcs, topP, topBand, bestIncP, sweet, below, isCod, withOpen, minProfit, period: $('bpPeriod').selectedOptions[0]?.textContent || 'All time', which: pickBale.selectedOptions[0]?.textContent || 'All bales' };
  }
  async function copyPrices() {
    const R = bpLast;
    if (!R) return;
    const mkT = (p, cap) => (cap > 0 ? `${(p / cap).toFixed(2)}x` : '—');
    const text = [
      `BEST PRICES · ${R.which} · ${R.period} · ${R.totalPcs} pcs ${R.withOpen ? 'paid + not paid yet' : 'paid'} · ${R.isCod ? 'COD' : 'PF'}`,
      R.topP ? `Most-bought price: ${pesoInt(R.topP.p)} (${R.topP.pcs} pcs, ${pct0(R.topP.pcs / R.totalPcs)})` : '',
      R.topBand ? `Most-bought markup: ${R.topBand.label} (${R.topBand.pcs} pcs)` : '',
      R.bestIncP ? `Price that earned the most: ${pesoInt(R.bestIncP.p)} (${pesoInt(r2(R.bestIncP.inc))})` : '',
      R.sweet ? `Best markup for income: ${R.sweet.label} (${peso(r2(R.sweet.inc / R.sweet.pcs))}/pc)` : '',
      R.below.pcs ? `Sold below capital: ${R.below.pcs} pcs` : '',
      '', 'Per bale (capital/pc · top price · markup · sale price idea):',
      ...R.baleRows.map((x) => `• ${x.b.code}: ${peso(r2(x.cap))} · ${x.top ? `${pesoInt(x.top.p)} (${x.top.pcs} of ${x.pcs} pcs) ${mkT(x.top.p, x.cap)}` : 'no sales'} · sale ${x.idea !== null ? `${pesoInt(x.idea)} (${peso(r2(x.ideaPer))}/pc)` : '—'} · ${x.left} left`),
      '', 'By price (pcs · profit/pc):',
      ...R.byPrice.slice(0, 15).map((g) => `• ${pesoInt(g.p)}: ${g.pcs} pcs · ${peso(r2(g.inc / g.pcs))}`),
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
    const btn = $('bpCopy');
    try { await navigator.clipboard.writeText(text); btn.lastChild.textContent = 'Copied!'; } catch { btn.lastChild.textContent = 'Could not copy'; }
    setTimeout(() => { btn.lastChild.textContent = 'Copy report'; }, 1800);
  }

  function drawChart(dayList) {
    const box = $('brChart');
    const val = (g) => (brMetric === 'pcs' ? g.pcs : g.gross);
    const fmt = (v) => (brMetric === 'pcs' ? `${v} pcs` : pesoInt(r2(v)));
    if (!dayList.length) { box.replaceChildren(el('div', { class: 'dim tiny brChartEmpty', text: 'No paid sales in this period.' })); return; }
    const max = Math.max(...dayList.map(val)) || 1;
    // A round step for the 4 grid lines (1, 2, 2.5 or 5 × 10^n; whole pieces only), so every label is a round number.
    const steps = [];
    for (let e = 0; e < 9; e++) for (const m of e ? [1, 2, 2.5, 5] : [1, 2, 5]) steps.push(m * 10 ** e);
    const top = steps.find((s) => s * 4 >= max) * 4;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => top * f);
    const grid = el('div', { class: 'brGrid' }, ...ticks.reverse().map((t) => el('div', { class: 'brTick' }, el('span', { text: brMetric === 'pcs' ? String(Math.round(t)) : t >= 1000 ? `${sym()}${(t / 1000).toLocaleString('en-PH', { maximumFractionDigits: 1 })}k` : `${sym()}${Math.round(t)}` }))));
    const tip = el('div', { class: 'brTip', hidden: '' });
    const bars = el('div', { class: 'brBars' }, ...dayList.map((g) => {
      const bar = el('div', { class: 'brBarCol', tabindex: '0', 'aria-label': `${dayText(g.day)}: ${g.pcs} pcs, ${pesoInt(r2(g.gross))}` },
        el('div', { class: 'brBar', style: `height:${val(g) / top * 100}%` }),
        el('span', { class: 'brBarLbl', text: g.day.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) }));
      const show = () => {
        tip.replaceChildren(el('b', { text: dayText(g.day, true) }), el('span', { text: `${g.pcs} pcs · ${plural(g.orders, 'order')}` }),
          el('span', { text: `Sales ${pesoInt(r2(g.gross))}` }), el('span', { text: `Income ${pesoInt(r2(g.inc))}` }));
        tip.hidden = false;
        const r = bar.getBoundingClientRect(), p = box.getBoundingClientRect();
        tip.style.left = `${Math.min(p.width - 170, Math.max(0, r.left - p.left + r.width / 2 - 80))}px`;
      };
      bar.addEventListener('mouseenter', show); bar.addEventListener('focus', show);
      bar.addEventListener('mouseleave', () => { tip.hidden = true; }); bar.addEventListener('blur', () => { tip.hidden = true; });
      return bar;
    }));
    // Label every bar when they fit, otherwise about 12 of them.
    const fit = Math.max(4, Math.floor(((box.clientWidth || 800) - 40) / 48));
    const every = Math.max(1, Math.ceil(dayList.length / fit));
    [...bars.children].forEach((c, i) => { if (i % every && i !== dayList.length - 1) c.querySelector('.brBarLbl').classList.add('brHide'); });
    box.replaceChildren(grid, bars, tip);
    box.title = `Highest: ${fmt(max)}`;
  }

  $('brBale').addEventListener('change', () => { cfg.report = $('brBale').value; saveSettings(); renderReport(); });
  $('brPeriod').addEventListener('change', () => { cfg.reportPeriod = $('brPeriod').value; saveSettings(); renderReport(); });
  brPaySel.addEventListener('change', () => { cfg.reportPay = brPaySel.value; saveSettings(); renderReport(); });
  for (const [id, k] of [['bpBale', 'bpBale'], ['bpPeriod', 'bpPeriod'], ['bpCount', 'bpCount'], ['bpPay', 'bpPay']]) $(id).addEventListener('change', () => { cfg[k] = $(id).value; saveSettings(); renderPrices(); });
  $('bpCopy').addEventListener('click', copyPrices);
  $('brSearch').addEventListener('input', renderReport);
  for (const btn of $$('[data-brmetric]')) btn.addEventListener('click', () => {
    brMetric = btn.dataset.brmetric;
    for (const x of $$('[data-brmetric]')) x.classList.toggle('active', x === btn);
    renderReport();
  });

  /* ---------- window and inputs ---------- */
  const inputs = { blPrice: 'allprice', blMode: 'bmode', blDisc: 'bdisc', blPct: 'bpct', bfPrices: 'ft', bcMode: 'mode', bcDisc: 'disc', bcPrice: 'price', bcMin: 'minprofit', bcStep: 'step', bcSold: 'sold', bcGoal: 'goal', bcRound: 'round', blGsLink: 'workbook' };
  function fill() {
    for (const [id, k] of Object.entries(inputs)) $(id).value = cfg[k];
    for (const k of Object.keys(DEFAULT_RATES)) $(`bfR-${k}`).value = cfg.rates[k];
    set('bcProcFee', `${sym()}${n0(cfg.rates.proc)} per order`);
  }
  for (const [id, k] of Object.entries(inputs)) {
    $(id).addEventListener('input', () => {
      cfg[k] = ['bmode', 'mode', 'ft', 'workbook'].includes(k) ? $(id).value : n0($(id).value);
      saveSettings();
      if (k !== 'workbook') render();
    });
  }
  for (const k of Object.keys(DEFAULT_RATES)) $(`bfR-${k}`).addEventListener('input', () => { cfg.rates[k] = n0($(`bfR-${k}`).value); saveSettings(); fill(); render(); });
  $('bfReset').addEventListener('click', () => { cfg.rates = { ...DEFAULT_RATES }; saveSettings(); fill(); render(); });
  $('bcName').addEventListener('change', () => { cfg.name = $('bcName').value; cfg.bcPicked = [cfg.name]; saveSettings(); syncFromBale(); render(); });
  // Price a piece: bale chips, COD / PF, quick prices, the markup slider and price list rows.
  const usePrice = (p) => { cfg.price = Math.max(0, n0(p)); $('bcPrice').value = cfg.price; saveSettings(); render(); };
  for (const btn of $$('[data-bcrec]')) btn.addEventListener('click', () => { cfg.bcRec = btn.dataset.bcrec; saveSettings(); render(); });
  $('bcChips').addEventListener('click', (e) => { const t = e.target.closest('[data-bc]'); if (!t) return; pickBale(t.dataset.bc); });
  $('bcMany').addEventListener('click', () => { cfg.bcMany = !cfg.bcMany; cfg.bcPicked = [$('bcName').value].filter(Boolean); saveSettings(); syncFromBale(); render(); });
  $('bcModeSeg').addEventListener('click', (e) => { const t = e.target.closest('[data-bcmode]'); if (!t) return; cfg.mode = t.dataset.bcmode; $('bcMode').value = cfg.mode; saveSettings(); render(); });
  $('bcQuick').addEventListener('click', (e) => { const t = e.target.closest('[data-bcprice]'); if (t) usePrice(t.dataset.bcprice); });
  $('bcLadder').addEventListener('click', (e) => { const t = e.target.closest('[data-bcprice]'); if (t) usePrice(t.dataset.bcprice); });
  // Live prices: type in MINE, LOCK, GRAB or AUTO LOCK. It saves to PRICE SETUP and the calculator shows that price.
  const showLive = (inp) => { const v = Math.round(n0(inp.value)); if (v > 0) { cfg.price = v; $('bcPrice').value = v; saveSettings(); } };
  $('bcLive').addEventListener('input', (e) => {
    const inp = e.target.closest('[data-livein]');
    if (!inp) return;
    const key = inp.dataset.livein, v = Math.max(0, Math.round(n0(inp.value)));
    const box = document.querySelector(`[data-setting="${key}"]`);
    if (box) box.value = v || '';
    try { changeSetting(key, v ? String(v) : ''); } catch { S[key] = v || null; }
    showLive(inp);
    const word = LIVE_BOXES.find(([k]) => k === key)?.[1] || key;
    set('bcLiveNote', v ? `${word} is now ${pesoInt(v)} in PRICE SETUP. Check it before you go live.` : `${word} is empty in PRICE SETUP.`, `dim tiny ${v ? 'okText' : ''}`);
    render();
  });
  $('bcLive').addEventListener('focusin', (e) => { const inp = e.target.closest('[data-livein]'); if (inp && n0(inp.value) > 0) { showLive(inp); render(); } });
  $('bcSlide').addEventListener('input', () => { const step = Math.max(1, parseInt(cfg.round, 10) || 10); usePrice(Math.ceil((n0($('bcCap').value) * (1 + n0($('bcSlide').value) / 100)) / step - 1e-9) * step); });
  $('blSel').addEventListener('change', (e) => { const v = e.target.value; selected = v ? new Set([v]) : new Set(); drawChips(); renderBales(); });
  $('blChips').addEventListener('click', (e) => {
    const t = e.target.closest('button[data-chip]');
    if (!t) return;
    const k = t.dataset.chip;
    if (k === 'all') selected.clear();
    else if (k === 'b') { const c = t.dataset.code; selected.has(c) ? selected.delete(c) : selected.add(c); if (selected.size === bales.length) selected.clear(); }
    else {
      const want = bales.filter((b) => (k === 'open' ? recOf(b) < 1 : recOf(b) >= 1)).map((b) => b.code);
      const already = want.length === selected.size && want.every((c) => selected.has(c));
      selected = already ? new Set() : new Set(want);
      if (!want.length || want.length === bales.length) selected.clear();
    }
    drawChips(); renderBales();
  });
  const openInCalc = (e) => {
    const i = e.target.dataset?.use;
    if (i === undefined) return;
    $('bcName').value = bales[Number(i)].code;
    cfg.name = $('bcName').value;
    cfg.price = n0(cfg.allprice);
    $('bcPrice').value = cfg.price;
    saveSettings(); syncFromBale(); render();
    setTab('calc');
  };
  $('blRows').addEventListener('click', openInCalc);
  const openReport = (e) => {
    const code = e.target.dataset?.report;
    if (!code) return;
    cfg.report = code;
    $('brBale').value = code;
    setTab('report');
  };
  $('blRows').addEventListener('click', openReport);
  $('blDoneRows').addEventListener('click', openReport);
  $('bpRows').addEventListener('click', openReport);
  $('blDoneRows').addEventListener('click', openInCalc);
  // Tabs: My bales · Calculator · TikTok fee table · Bale list (the last one picked is opened next time).
  function setTab(tab) {
    if (![...$$('[data-baletab]')].some((b) => b.dataset.baletab === tab)) tab = 'dash';
    cfg.tab = tab;
    saveSettings();
    for (const b of $$('[data-baletab]')) b.classList.toggle('active', b.dataset.baletab === tab);
    for (const pane of $$('[data-balepane]')) pane.hidden = pane.dataset.balepane !== tab;
    $('baleModal').querySelector('.sheetBody').scrollTop = 0;
    if (tab === 'report') { fillReportPicker(); renderReport(); }
    if (tab === 'prices') renderPrices();
  }
  for (const b of $$('[data-baletab]')) b.addEventListener('click', () => setTab(b.dataset.baletab));
  $('blEdit').addEventListener('click', (e) => {
    const i = e.target.dataset?.del;
    if (i === undefined) return;
    const code = bales[Number(i)].code;
    if (!confirm(`Remove ${code} from your bales in this app? It stays out until you tap Reset bale list. The workbook is not changed.`)) return;
    S.baleRemoved = [...(S.baleRemoved || []), code];
    S.baleList = S.baleList.filter((b) => b.code !== code);
    bales = bales.filter((b) => b.code !== code);
    saveSettings(); buildBales(); syncFromBale(); render();
  });
  $('blResetList').addEventListener('click', () => {
    if (!confirm('Put back every bale marked ADDED in BALE SETTINGS, including ones you removed in this app?')) return;
    S.baleRemoved = [];
    S.baleList = DEFAULT_LIST.map((b) => ({ ...b }));
    bales = S.baleList.map((b) => ({ ...b, ...(S.baleFigures?.[b.code] || {}) }));
    saveSettings(); buildBales(); syncFromBale(); render();
    update();
  });
  $('blGsBtn').addEventListener('click', () => { if (!loading) update(); });
  $('baleBtn').addEventListener('click', () => {
    $('baleModal').hidden = false;
    setTab(cfg.tab || 'dash');
    fill();
    buildBales();
    if (cfg.name && bales.some((b) => b.code === cfg.name)) $('bcName').value = cfg.name;
    syncFromBale();
    render();
    drawIcons();
    if (S.baleUpdated) set('blGsNote', `Last updated ${new Date(S.baleUpdated).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Updating now…`, 'dim tiny');
    update(); // the latest paid sales each time the window opens
  });
})();
