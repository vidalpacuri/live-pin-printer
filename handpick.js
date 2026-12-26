/* ---------- Handpick window (Handpick button in the top bar) ---------- */
// Items and capital: the HANDPICK tab of the LIVE SELLING SALES workbook (the same link as Bales → Bale list).
// Sales: every OVERALL row whose ITEM CODE starts with HP-. Only PAID = YES counts as sold.
// Export to Excel saves a .csv file (opens in Excel); Copy report puts a short text summary on the clipboard.
(() => {
  if (!document.getElementById('hpKpis')) return;
  let data = null; // { items, sales, fromDaily }
  let loading = false;
  const n0 = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  const sym = () => S.currencySymbol || '₱';
  const peso = (v) => { const a = Math.abs(v); return `${v < 0 ? '−' : ''}${sym()}${a.toLocaleString('en-PH', Number.isInteger(r2(a)) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
  const td = (text, cls) => el('td', { class: cls, text });
  const cfg = () => (S.hpCfg = S.hpCfg || { period: 'all', cat: '', show: 'all' });
  const key = (v) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const FALLBACK_WORKBOOK = '';
  const workbookId = () => String(S.baleCfg?.workbook || FALLBACK_WORKBOOK).match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
  const catName = (c) => String(c || '').toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase());

  /** The day of a sale: from its tab name (DDMM) and month ("2026-12"), else its DATE text. */
  function saleDay(r) {
    const m = String(r.month || '').match(/^(\d{4})-(\d{2})$/), t = String(r.tab || '').match(/^(\d{2})(\d{2})$/);
    if (m && t) return new Date(Number(m[1]), Number(t[2]) - 1, Number(t[1]));
    const t0 = String(r.date || '').trim();
    if (!t0) return null;
    const now = new Date();
    const d = new Date(/\d{4}/.test(t0) ? t0 : `${t0}, ${now.getFullYear()}`);
    if (Number.isNaN(d.getTime())) return null;
    if (!/\d{4}/.test(t0) && d - now > 7 * 864e5) d.setFullYear(d.getFullYear() - 1);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const dayText = (d) => (d ? d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  function periodRange(p) {
    const t = typeof liveDayStart === 'function' ? new Date(liveDayStart()) : new Date();
    t.setHours(0, 0, 0, 0);
    const day = 864e5;
    if (p === 'today') return [t, new Date(+t + day)];
    if (p === 'week') { const s = new Date(t); s.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return [s, null]; }
    if (p === 'month') return [new Date(t.getFullYear(), t.getMonth(), 1), null];
    if (p === 'last') return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 1)];
    if (p === '30' || p === '7') return [new Date(+t - (Number(p) - 1) * day), null];
    return [null, null];
  }
  const periodLabel = () => $('hpPeriod').selectedOptions[0]?.textContent || 'All time';

  /** An item code of a sale: the code itself, or the code before a "-suffix" (HP-DR-163-2 → HP-DR-163). */
  function itemFor(code, byCode) {
    let c = key(code);
    while (c) {
      if (byCode.has(c)) return byCode.get(c);
      const i = c.lastIndexOf('-');
      if (i <= 2) return null;
      c = c.slice(0, i);
    }
    return null;
  }

  /** Every figure of the report for the chosen period and category. */
  function build() {
    const c = cfg();
    const items = data.items.map((x) => ({ ...x, sales: [] }));
    const byCode = new Map(items.map((x) => [x.code, x]));
    const missing = new Map();
    for (const s of data.sales) {
      const it = itemFor(s.code, byCode);
      const row = { ...s, day: saleDay(s) };
      if (it) it.sales.push(row);
      else if (s.paid === 'YES') missing.set(s.code, (missing.get(s.code) || 0) + 1);
    }
    const [from, to] = periodRange(c.period);
    const inPeriod = (r) => (!from || (r.day && r.day >= from)) && (!to || (r.day && r.day < to));
    for (const it of items) {
      it.paidAll = it.sales.filter((r) => r.paid === 'YES');
      it.paid = it.paidAll.filter(inPeriod);
      it.soldAll = it.paidAll.reduce((t, r) => t + n0(r.qty), 0);
      it.sold = it.paid.reduce((t, r) => t + n0(r.qty), 0);
      it.gross = it.paid.reduce((t, r) => t + n0(r.qty) * n0(r.amount), 0);
      it.ded = it.paid.reduce((t, r) => t + n0(r.deduction), 0);
      it.netAll = it.paidAll.reduce((t, r) => t + n0(r.qty) * n0(r.amount) - n0(r.deduction), 0);
      it.income = it.gross - it.ded - it.capital * it.sold;
      it.last = it.paidAll.slice().sort((a, b) => (b.day || 0) - (a.day || 0))[0] || null;
      it.lastInPeriod = it.paid.slice().sort((a, b) => (b.day || 0) - (a.day || 0))[0] || null;
      it.left = it.soldAll > 0 ? 0 : 1;
    }
    const shown = items.filter((x) => !c.cat || x.category === c.cat);
    const cats = new Map();
    for (const it of shown) {
      const g = cats.get(it.category) || { category: it.category, items: 0, sold: 0, left: 0, capital: 0, gross: 0, ded: 0, income: 0, stockLeft: 0, netAll: 0 };
      g.items++; g.sold += it.sold; g.left += it.left; g.capital += it.capital; g.gross += it.gross; g.ded += it.ded; g.income += it.income;
      g.stockLeft += it.left ? it.capital : 0; g.netAll += it.netAll;
      cats.set(it.category, g);
    }
    const catList = [...cats.values()];
    const sum = (k) => catList.reduce((t, g) => t + g[k], 0);
    const T = { category: 'TOTAL', items: sum('items'), sold: sum('sold'), left: sum('left'), capital: sum('capital'), gross: sum('gross'), ded: sum('ded'), income: sum('income'), stockLeft: sum('stockLeft'), netAll: sum('netAll') };
    const days = new Map();
    for (const it of shown) for (const r of it.paid) {
      const k = r.day ? +r.day : 0;
      const g = days.get(k) || { day: r.day, sold: 0, gross: 0, ded: 0, cap: 0 };
      g.sold += n0(r.qty); g.gross += n0(r.qty) * n0(r.amount); g.ded += n0(r.deduction); g.cap += it.capital * n0(r.qty);
      days.set(k, g);
    }
    const dayList = [...days.values()].sort((a, b) => (b.day || 0) - (a.day || 0));
    return { items: shown, cats: catList, T, days: dayList, missing };
  }

  const rec = (g) => (g.capital > 0 ? Math.min(999, Math.round(g.netAll / g.capital * 100)) : 0);

  function render() {
    renderFind();
    const c = cfg();
    const parts = ['hpKpis', 'hpCatsWrap', 'hpDaysWrap', 'hpItemsWrap'];
    if (!data?.items?.length) {
      for (const p of parts) $(p).hidden = true;
      $('hpEmpty').hidden = false;
      $('hpEmpty').textContent = loading ? 'Reading the HANDPICK tab and your daily tabs…' : 'No HP- items found yet. Tap Update from Google Sheet.';
      return;
    }
    for (const p of parts) $(p).hidden = false;
    $('hpEmpty').hidden = true;
    const R = build();
    const T = R.T;
    const kpi = (label, value, sub, vcls = '') => el('div', { class: 'dashTile' }, el('span', { class: 'dashLabel', text: label }), el('b', { class: vcls, text: value }), el('span', { class: 'dashSub', text: sub }));
    $('hpKpis').replaceChildren(
      kpi('Items sold', String(T.sold), `${periodLabel()} · ${T.left} of ${T.items} items not sold yet`),
      kpi('Sales', peso(r2(T.gross)), `${peso(r2(T.ded))} TikTok deductions`),
      kpi('Income', peso(r2(T.income)), 'after deductions and capital', T.income < 0 ? 'pinkText' : 'okText'),
      kpi('Stock left (capital)', peso(r2(T.stockLeft)), `${T.left} items still to sell`),
      kpi('Capital recovered', `${rec(T)}%`, `${peso(r2(T.netAll))} of ${peso(r2(T.capital))} (all time)`));
    const row = (g, bold) => el('tr', {}, el('td', {}, el('b', { text: bold ? g.category : catName(g.category) })), td(String(g.items)), td(String(g.sold)), td(String(g.left)),
      td(peso(r2(g.capital))), td(peso(r2(g.gross))), td(peso(r2(g.income)), g.income < 0 ? 'pinkText' : 'okText'), td(peso(r2(g.stockLeft))),
      el('td', {}, `${rec(g)}%`, el('span', { class: 'baleBar' }, el('i', { class: rec(g) >= 100 ? '' : 'part', style: `width:${Math.min(100, rec(g))}%` }))));
    $('hpCats').replaceChildren(...R.cats.map((g) => row(g)));
    $('hpCatsFoot').replaceChildren(row(T, true));
    $('hpCatsSub').textContent = `${periodLabel()} · sold, sales and income are for this period; left, stock left and recovered are as of today.`;
    $('hpDays').replaceChildren(...(R.days.length ? R.days.map((g) => el('tr', {}, el('td', {}, el('b', { text: dayText(g.day) || '—' })), td(String(g.sold)), td(peso(r2(g.gross))),
      td(g.ded ? peso(r2(-g.ded)) : '—', g.ded ? 'pinkText' : ''), td(peso(r2(g.cap))), td(peso(r2(g.gross - g.ded - g.cap)), g.gross - g.ded - g.cap < 0 ? 'pinkText' : 'okText')))
      : [el('tr', {}, el('td', { colspan: '6', class: 'dim', text: 'No paid HP- sales in this period.' }))]));
    const dT = R.days.reduce((t, g) => ({ sold: t.sold + g.sold, gross: t.gross + g.gross, ded: t.ded + g.ded, cap: t.cap + g.cap }), { sold: 0, gross: 0, ded: 0, cap: 0 });
    $('hpDaysFoot').replaceChildren(el('tr', {}, el('td', {}, el('b', { text: 'Total' })), td(String(dT.sold)), td(peso(r2(dT.gross))), td(peso(r2(-dT.ded))), td(peso(r2(dT.cap))), td(peso(r2(dT.gross - dT.ded - dT.cap)))));
    // Every item.
    const q = $('hpSearch').value.trim().toLowerCase();
    const list = R.items.filter((it) => (c.show === 'sold' ? it.sold > 0 : c.show === 'left' ? it.left > 0 : true))
      .filter((it) => !q || [it.code, it.category, ...it.sales.map((r) => `${r.buyer} ${r.user}`)].some((v) => String(v || '').toLowerCase().includes(q)));
    $('hpItems').replaceChildren(...(list.length ? list.slice(0, 800).map((it) => {
      const s = it.lastInPeriod || it.last;
      const sold = it.soldAll > 0;
      const unpaid = !sold && it.sales.length ? it.sales[it.sales.length - 1] : null;
      return el('tr', { class: sold ? '' : 'brNotPaid' },
        el('td', { class: 'mono' }, el('b', { text: it.code })), td(catName(it.category)), td(peso(r2(it.capital))),
        el('td', {}, el('span', { class: `tag ${sold ? 'green' : unpaid ? 'amber' : ''}`, text: sold ? 'Sold' : unpaid ? `Mined, ${unpaid.paid || 'not paid'}` : 'Available' })),
        td(s ? dayText(s.day) : '—'), el('td', {}, s ? el('b', { text: s.buyer || '—' }) : '—', s?.user ? el('span', { class: 'sub', text: `@${String(s.user).replace(/^@/, '')}` }) : null),
        td(s ? peso(r2(n0(s.amount))) : '—'), td(s?.deduction ? peso(r2(-n0(s.deduction))) : '—', s?.deduction ? 'pinkText' : ''),
        td(s ? peso(r2(n0(s.qty) * n0(s.amount) - n0(s.deduction) - it.capital * n0(s.qty))) : '—', s ? (n0(s.amount) - n0(s.deduction) - it.capital < 0 ? 'pinkText' : 'okText') : 'dim'));
    }) : [el('tr', {}, el('td', { colspan: '9', class: 'dim', text: 'No item matches.' }))]));
    $('hpItemsSub').textContent = `${list.length} item${list.length === 1 ? '' : 's'}${list.length > 800 ? ' · showing 800' : ''}`;
    $('hpMissing').textContent = R.missing.size ? `Sold but not in the HANDPICK tab (add them there so their capital is known): ${[...R.missing.keys()].join(', ')}` : '';
  }

  /** Find an item: type part of a code (DR-163, co131) to see its capital, category and status right away. */
  function renderFind() {
    const box = $('hpHits');
    const raw = $('hpFind').value.trim().toUpperCase();
    if (!raw) { box.replaceChildren(); return; }
    // Bale codes too (WA315, LDS…): capital per piece from Bales (BALE SETTINGS).
    const bk = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9.]/g, '');
    const baleHits = (S.baleList || []).filter((b) => b.code && !/^HP-/i.test(b.code) && bk(b.code).includes(bk(raw))).slice(0, 6).map((b) => {
      const f = S.baleFigures?.[b.code] || {};
      const cap = n0(b.cap) || (n0(b.pcs) ? n0(b.cost) / n0(b.pcs) : 0);
      return el('div', { class: 'dashTile hpHit' },
        el('span', { class: 'dashLabel' }, el('b', { class: 'mono', text: b.code }), ' · Bale'),
        el('b', { class: 'hpCap', text: peso(r2(cap)) }),
        el('span', { class: 'tag', text: 'Capital per piece' }),
        el('span', { class: 'dashSub', text: `${f.left !== undefined ? `${f.left} of ${n0(b.pcs)} pcs left` : `${n0(b.pcs)} pcs`} · bale cost ${peso(r2(n0(b.cost)))}` }));
    });
    if (!data?.items?.length) {
      if (baleHits.length) { box.replaceChildren(...baleHits); return; } box.replaceChildren(el('span', { class: 'dim tiny', text: loading ? 'Reading the HANDPICK tab…' : 'No items yet. Tap Update from Google Sheet.' })); return; }
    const flat = (v) => v.replace(/[^A-Z0-9]/g, '').replace(/^HP/, '');
    const q = flat(raw);
    // A number at the end matches the whole number (DR-16 finds HP-DR-16, not HP-DR-163) when the full code is typed.
    const hits = data.items.filter((it) => flat(it.code) === q).concat(data.items.filter((it) => flat(it.code) !== q && flat(it.code).includes(q))).slice(0, 12);
    if (!hits.length && !baleHits.length) { box.replaceChildren(el('span', { class: 'dim tiny pinkText', text: `No ${raw} in the HANDPICK tab or your bales. Add it there with its capital.` })); return; }
    box.replaceChildren(...baleHits, ...hits.map((it) => {
      const paid = data.sales.filter((s) => s.paid === 'YES' && (s.code === it.code || s.code.startsWith(`${it.code}-`)));
      const any = data.sales.filter((s) => s.code === it.code || s.code.startsWith(`${it.code}-`));
      const s = paid[paid.length - 1] || any[any.length - 1];
      const sub = paid.length ? `Sold ${dayText(saleDay(s))} at ${peso(n0(s.amount))} to ${s.buyer || s.user || '—'} · income ${peso(r2(n0(s.amount) - n0(s.deduction) - it.capital))}`
        : s ? `Mined ${dayText(saleDay(s))} by ${s.buyer || s.user || '—'}, ${s.paid || 'not paid yet'}` : 'Not sold yet';
      return el('div', { class: 'dashTile hpHit' },
        el('span', { class: 'dashLabel' }, el('b', { class: 'mono', text: it.code }), ` · ${catName(it.category)}`),
        el('b', { class: 'hpCap', text: peso(it.capital) }),
        el('span', { class: `tag ${paid.length ? 'green' : s ? 'amber' : ''}`, text: paid.length ? 'Sold' : s ? 'Mined, not paid' : 'Available' }),
        el('span', { class: 'dashSub', text: sub }));
    }));
  }

  function fillCats() {
    const cur = cfg().cat;
    const cats = [...new Set(data.items.map((x) => x.category))];
    $('hpCat').replaceChildren(el('option', { value: '', text: 'All' }), ...cats.map((x) => el('option', { value: x, text: catName(x) })));
    $('hpCat').value = cats.includes(cur) ? cur : '';
    cfg().cat = $('hpCat').value;
  }

  async function update() {
    const id = workbookId();
    const note = $('hpNote');
    if (!id) { note.className = 'dim tiny pinkText'; note.textContent = 'Add your LIVE SELLING SALES link in Bales → Bale list first.'; return; }
    if (loading) return;
    loading = true;
    note.className = 'dim tiny';
    note.textContent = 'Reading the HANDPICK and OVERALL tabs…';
    render();
    try {
      const months = typeof salesMonthsParam === 'function' ? salesMonthsParam() : '';
      const response = await fetch(`/api/sheet/handpick?id=${encodeURIComponent(id)}&months=${encodeURIComponent(months)}`);
      const book = await response.json();
      if (!response.ok) throw new Error(book.error || 'Could not read the HANDPICK tab.');
      data = book;
      fillCats();
      const f = book.fromDaily || {};
      note.className = 'dim tiny okText';
      note.textContent = `Updated ${new Date().toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${book.items.length} HP items · ${book.sales.length} HP rows from ${f.days || 0} daily tabs${f.failed ? ` · ${f.failed} tab(s) could not be read, update again` : ''}`;
    } catch (err) {
      note.className = 'dim tiny pinkText';
      note.textContent = typeof oldServerHint === 'function' ? oldServerHint(err) : err.message;
    } finally {
      loading = false;
      render();
    }
  }

  /* ---------- Export and copy ---------- */
  const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  function exportCsv() {
    if (!data?.items?.length) return;
    const R = build();
    const lines = [];
    const add = (...cells) => lines.push(cells.map(csvCell).join(','));
    add('HANDPICK REPORT', periodLabel(), $('hpCat').value ? catName($('hpCat').value) : 'All categories', `Made ${new Date().toLocaleString('en-PH')}`);
    add();
    add('CATEGORY', 'ITEMS', 'SOLD', 'LEFT', 'CAPITAL', 'SALES', 'DEDUCTIONS', 'INCOME', 'STOCK LEFT (CAPITAL)', 'RECOVERED %');
    for (const g of [...R.cats, R.T]) add(g === R.T ? 'TOTAL' : catName(g.category), g.items, g.sold, g.left, r2(g.capital), r2(g.gross), r2(g.ded), r2(g.income), r2(g.stockLeft), rec(g));
    add();
    add('DATE', 'ITEMS SOLD', 'SALES', 'DEDUCTIONS', 'CAPITAL', 'INCOME');
    for (const g of R.days) add(dayText(g.day), g.sold, r2(g.gross), r2(g.ded), r2(g.cap), r2(g.gross - g.ded - g.cap));
    add();
    add('CODE', 'CATEGORY', 'CAPITAL', 'STATUS', 'DATE SOLD', 'BUYER', 'USERNAME', 'ORDER ID', 'PRICE', 'DEDUCTION', 'INCOME', 'MOP');
    for (const it of R.items) {
      const s = it.lastInPeriod || it.last;
      add(it.code, catName(it.category), r2(it.capital), it.soldAll > 0 ? 'SOLD' : 'AVAILABLE', s ? dayText(s.day) : '', s?.buyer || '', s?.user || '',
        s?.order ? `'${s.order}` : '', s ? r2(n0(s.amount)) : '', s ? r2(n0(s.deduction)) : '', s ? r2(n0(s.qty) * n0(s.amount) - n0(s.deduction) - it.capital * n0(s.qty)) : '', s?.mop || '');
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `Handpick report ${periodLabel()} ${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  async function copyReport() {
    if (!data?.items?.length) return;
    const R = build(), T = R.T;
    const text = [
      `HANDPICK REPORT · ${periodLabel()}${$('hpCat').value ? ` · ${catName($('hpCat').value)}` : ''}`,
      `Items sold: ${T.sold} · Sales: ${peso(r2(T.gross))} · Income: ${peso(r2(T.income))}`,
      `Not sold yet: ${T.left} of ${T.items} items (${peso(r2(T.stockLeft))} capital) · Recovered: ${rec(T)}%`,
      '',
      ...R.cats.map((g) => `${catName(g.category)}: ${g.sold} sold · ${peso(r2(g.gross))} sales · ${peso(r2(g.income))} income · ${g.left} left`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      $('hpCopy').lastChild.textContent = 'Copied!';
    } catch { $('hpCopy').lastChild.textContent = 'Could not copy'; }
    setTimeout(() => { $('hpCopy').lastChild.textContent = 'Copy report'; }, 1800);
  }

  /* ---------- Events ---------- */
  const paneOpen = () => !$('hpModal').hidden;
  /** The Handpick window replaces the live page, like Dashboard and Bales. */
  $('hpBtn').addEventListener('click', () => {
    for (const id of ['dashModal', 'baleModal', 'helpModal', 'trendModal']) if ($(id)) $(id).hidden = true;
    $('hpModal').hidden = false;
    window.scrollTo(0, 0);
    if (typeof drawIcons === 'function') drawIcons();
    if (!data || Date.now() - (data.at || 0) > 60e3) update().then(() => { if (data) data.at = Date.now(); });
    else render();
  });
  for (const id of ['dashBtn', 'baleBtn', 'helpBtn', 'trendBtn']) $(id)?.addEventListener('click', () => { $('hpModal').hidden = true; }, true);
  $('hpRefresh').addEventListener('click', () => update().then(() => { if (data) data.at = Date.now(); }));
  $('hpPeriod').value = cfg().period;
  $('hpShow').value = cfg().show;
  $('hpPeriod').addEventListener('change', () => { cfg().period = $('hpPeriod').value; saveSettings(); render(); });
  $('hpCat').addEventListener('change', () => { cfg().cat = $('hpCat').value; saveSettings(); render(); });
  $('hpShow').addEventListener('change', () => { cfg().show = $('hpShow').value; saveSettings(); render(); });
  $('hpSearch').addEventListener('input', () => render());
  $('hpFind').addEventListener('input', renderFind);
  $('hpExport').addEventListener('click', exportCsv);
  $('hpCopy').addEventListener('click', copyReport);
})();
