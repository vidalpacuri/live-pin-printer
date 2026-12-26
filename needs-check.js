// Needs checking (To Ship check): the app looks for mistakes in the last 30 days by itself and says what looks wrong.
// It only shows them. Nothing is written unless the seller clicks a button, and "No problem, hide" hides a line on this laptop only.
const NEEDS_KEY = 'mymp_tiktok_needs_ok';
var NEEDS = { found: null, ok: new Set(load(NEEDS_KEY, null) || []), open: false, kinds: new Set(), old: false, busy: '', said: '' };

const NEEDS_KINDS = [
  ['jj', 'JJ, but paid or checked out', 'A buyer with a payment or a checkout is not a JJ.'],
  ['twice', 'Same payment written twice', 'Same date, amount and reference number in the GCASH tab. If it is one payment, delete one row, or it is counted twice.'],
  ['noname', 'Payment with no username', 'Type the username in the GCASH tab, so the app knows who paid.'],
  ['nopay', 'Marked PAID by GCash, but no payment found', 'The GCASH tab has no payment, or not enough, for these items. The payment may be under another name, or was cash.'],
  ['sent', 'Paid item that may be shipped already', 'The buyer has a newer order, but this older paid item has no Order ID. If it was sent, type its Order ID, or YES in DONE CO.'],
];

const needsIsJj = (r) => /\bJJ\b/i.test(`${r.order} ${r.mop} ${r.paid}`);
const needsDays = (rows) => [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b).map((d) => toShipWhen(new Date(d), false)).join(', ');
const needsPlain = (text) => String(text || '').normalize('NFKC').toLowerCase();

/**
 * Looks for the mistakes. rows = the daily tabs of the last 30 days, pays = GCASH payments with a username, cash = every GCASH row
 * ({ sheet, row, date, day, user, name, amount, ref, note }) or null with an older app server, orders = the uploaded orders,
 * plan = what the check above matched, owing = buyers still to pay ({ user, left }).
 * Returns [{ kind, id, who, text, rows }].
 */
function needsFind({ rows, pays, cash, orders, plan, owing }) {
  const out = [], byUser = new Map();
  for (const r of rows) if (r.user) byUser.set(r.user, [...(byUser.get(r.user) || []), r]);
  const inSheet = new Set(rows.map((r) => r.order)), given = new Map(plan.filter((p) => p.buyer && p.rows.length).map((p) => [p.order.id, p.buyer]));
  const short = [], first = pays.reduce((t, x) => Math.min(t, x.day), Infinity);

  for (const [user, mine] of byUser) {
    // JJ, but there is money or a checkout. Payments already used by the buyer's other items do not count.
    const jj = mine.filter((r) => needsIsJj(r) && r.amount >= 0), other = mine.filter((r) => !needsIsJj(r));
    if (jj.some((r) => r.amount > 0)) {
      const from = Math.min(...jj.map((r) => r.day));
      const book = toShipLedger(user, jj.filter((r) => r.amount > 0), other, pays), money = tsRound(book.got + book.maybe);
      const order = orders.filter((o) => o.created && !inSheet.has(o.id) && !given.has(o.id) && !toShipVague(o.buyer) && toShipFits(o.buyer, user) && tsDay(liveDayStart(o.created)) >= from)
        .find((o) => [...byUser.keys()].filter((u) => toShipFits(o.buyer, u)).length === 1);
      const why = [money > 0 ? `paid ${book.list.length ? tsPayList(book.list) : book.early.length ? tsPayList(book.early) : pesoX(money)}` : '', order ? `checked out order ${order.id}` : ''].filter(Boolean);
      if (why.length) out.push({ kind: 'jj', id: `jj ${user} ${jj.map((r) => `${r.tab}-${r.row}`).join()} ${order?.id || ''} ${money}`, who: `@${user}`, text: `Marked JJ on ${plural(jj.length, 'item')} (${needsDays(jj)}), but ${why.join(' and ')}.`, rows: jj });
    }

    // Marked PAID by GCash: is there enough money in the GCASH tab, on or after each live?
    const left = pays.filter((x) => x.user === user).sort((a, b) => a.day - b.day).map((x) => ({ ...x }));
    const paid = other.filter((r) => r.day >= first && r.amount > 0 && /^YES$/i.test(r.paid) && /\bGCASH\b/i.test(r.mop) && !/\b(RTS|CANCELL?ED|FREE)\b/i.test(`${r.order} ${r.mop}`)).sort((a, b) => a.day - b.day);
    const missing = [];
    for (const r of paid) {
      let need = toShipNet(r);
      for (const x of left) { if (x.day < r.day || x.amount <= 0) continue; const part = Math.min(need, x.amount); x.amount = tsRound(x.amount - part); need = tsRound(need - part); if (need <= 0) break; }
      if (need > 0) missing.push({ r, need });
    }
    const gap = tsRound(missing.reduce((t, m) => t + m.need, 0)), less = tsRound(paid.reduce((t, r) => t + (r.ded ? 0 : pfDayLess(r.tab, r.amount)), 0));
    if (gap > Math.max(TOSHIP_EXTRA_OK, less)) short.push({ user, gap, less: tsRound(missing.reduce((t, m) => t + (m.r.ded ? 0 : pfDayLess(m.r.tab, m.r.amount)), 0)), rows: missing.map((m) => m.r), none: !pays.some((x) => x.user === user && x.day >= missing[0].r.day) });

    // Paid and still open, while a newer live of this buyer already has an Order ID.
    const open = mine.filter((r) => toShipKind(r) === 'paid' && !r.order && !String(r.done || '').trim() && !plan.some((p) => p.fill.includes(r) || p.rows.some((x) => x.tab === r.tab && x.row === r.row && x.sheet === r.sheet)));
    const newest = Math.max(...mine.filter((r) => /^\d{15,}$/.test(r.order) && toShipKind(r) !== 'void').map((r) => r.day), -Infinity);
    const before = open.filter((r) => r.day < newest);
    if (before.length) out.push({ kind: 'sent', id: `sent ${user} ${before.map((r) => `${r.tab}-${r.row}`).join()}`, who: `@${user}`, text: `${plural(before.length, 'paid item')} from ${needsDays(before)}, ${pesoX(tsSum(before))}. Newest order: live of ${toShipWhen(new Date(newest), false)}.`, rows: before });
  }

  // GCASH rows with no username. A note says what the money is for, so only rows with no note are asked about.
  const nameless = (cash || []).filter((x) => !x.user);
  const said = nameless.flatMap((x) => needsPlain(x.note).replace(/[._]/g, '').split(/[^\p{L}\p{N}]+/u)).filter((w) => w.length > 1 && !/^(ate|cash|out|from|sales|sa|labas|add|payment|\d+)$/.test(w));
  for (const x of nameless.filter((x) => !x.note)) {
    const fits = [...new Set([...short.filter((s) => [s.gap, tsRound(s.gap - s.less)].some((v) => tsSame(v, x.amount)) && s.rows.some((r) => r.day <= x.day)).map((s) => s.user),
      ...owing.filter((b) => tsSame(b.left, x.amount) && b.rows.some((r) => r.day <= x.day)).map((b) => b.user)])];
    const hint = !fits.length ? 'No buyer owes exactly this amount.' : fits.length === 1 ? `Exactly what @${fits[0]} has to pay. Ask first if it is theirs.` : `Fits ${plural(fits.length, 'buyer')}: ${fits.slice(0, 3).map((u) => `@${u}`).join(', ')}${fits.length > 3 ? ' and more' : ''}.`;
    out.push({ kind: 'noname', id: `noname ${x.date} ${x.amount} ${x.ref}`, who: pesoX(x.amount), text: `${toShipWhen(new Date(x.day), false)}${x.time ? `, ${x.time}` : ''}${x.ref ? `, ref ${x.ref}` : ''}${x.name ? `, ${x.name}` : ''}. ${hint}` });
  }

  // The same payment typed twice. Banks repeat a reference number, so the date and the amount must be the same too.
  const seen = new Map();
  for (const x of cash || []) if (x.ref) { const k = `${x.date} ${x.amount} ${x.ref}`; seen.set(k, [...(seen.get(k) || []), x]); }
  for (const [k, list] of seen) if (list.length > 1) {
    const who = [...new Set(list.map((x) => x.user || x.name).filter(Boolean))];
    out.push({ kind: 'twice', id: `twice ${k} ${list.length}`, who: who.length ? who.map((u) => `@${u}`).join(', ') : pesoX(list[0].amount), text: `${pesoX(list[0].amount)} on ${toShipWhen(new Date(list[0].day), false)}, ref ${list[0].ref}, is in rows ${list.map((x) => x.row).join(' and ')} of the GCASH tab.` });
  }

  // Without the notes of the GCASH tab (older app server) too many paid items would look unpaid.
  for (const s of cash ? short : []) {
    // The seller wrote this buyer in the note of a payment for several people.
    const names = [s.user, needsPlain(s.rows[0].name)].map((n) => n.replace(/[^\p{L}\p{N}]/gu, ''));
    if (names.some((n) => said.some((w) => n.startsWith(w)))) continue;
    out.push({ kind: 'nopay', id: `nopay ${s.user} ${s.rows.map((r) => `${r.tab}-${r.row}`).join()} ${s.gap}`, who: `@${s.user}`, text: `${plural(s.rows.length, 'item')} from ${needsDays(s.rows)}: ${s.none ? `no payment for ${pesoX(s.gap)}` : `${pesoX(s.gap)} not found`}.` });
  }
  return out;
}

/** Called by the To Ship check each time it has read the sheet. */
function needsCheck(rows, pays) {
  NEEDS.old = !pays.all;
  try {
    NEEDS.found = needsFind({ rows, pays, cash: pays.all || null, orders: TOSHIP.orders, plan: TOSHIP.plan, owing: (TSPEND.list || []).filter((b) => b.due.length && b.left > 0) });
  } catch (err) { NEEDS.found = null; NEEDS.said = `Could not look for mistakes: ${err.message || err}`; }
  renderNeeds();
}

/** The seller says a line is right: it stays hidden on this laptop, until the items or the amount change. */
function needsRight(x) {
  NEEDS.ok.add(x.id);
  store(NEEDS_KEY, [...NEEDS.ok].slice(-500));
  renderNeeds();
}

const needsCanUndo = (x) => x.kind === 'jj' && String(S.sheetWriteUrl || '').trim() && x.rows.every((r) => /^JJ$/i.test(r.order) && /^JJ$/i.test(r.mop) && /^JJ$/i.test(r.paid));

/** Takes the JJ off the items of one buyer, after a click. A free item (no price) gets FREE back in MOP. */
async function needsUndoJj(x) {
  if (NEEDS.busy) return;
  Object.assign(NEEDS, { busy: x.id, said: '' });
  renderNeeds();
  let done = 0, error = '';
  try {
    for (const sheet of new Set(x.rows.map((r) => r.sheet))) {
      const changes = x.rows.filter((r) => r.sheet === sheet).map((r) => ({ tab: r.tab, row: r.row, who: r.user, amount: r.amount, mop: r.amount ? '' : 'FREE' }));
      const body = await fetch('/api/sheet/jj', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: S.sheetWriteUrl, sheet, undo: true, changes }) }).then((r) => r.json());
      if (body.ok) done += changes.length - (body.skipped || []).length; else error = body.error || 'Google did not accept the change.';
    }
  } catch { error = 'the app server did not answer.'; }
  NEEDS.busy = '';
  NEEDS.said = done ? `JJ removed: ${x.who}, ${plural(done, 'item')}. Type GCASH in MOP and YES in PAID if it is not filled in by itself.${done < x.rows.length ? ` ${plural(x.rows.length - done, 'item')} skipped, because the row was changed in the sheet.` : ''}` : `Not saved: ${error || 'the rows were changed in the sheet. Click Check again.'}`;
  if (done) await loadToShipPending(); else renderNeeds();
}

function renderNeeds() {
  const box = $('needsCheck');
  if (!box) return;
  const list = (NEEDS.found || []).filter((x) => !NEEDS.ok.has(x.id)), hidden = (NEEDS.found || []).length - list.length;
  const said = NEEDS.said ? el('p', { class: 'tiny amberText', role: 'status', text: NEEDS.said }) : '';
  if (!NEEDS.found) { box.replaceChildren(said); return; }
  const kinds = NEEDS_KINDS.map(([kind, title, help]) => [kind, title, help, list.filter((x) => x.kind === kind)]).filter((k) => k[3].length);
  const again = hidden ? el('button', { type: 'button', class: 'chipBtn quiet', text: `Show ${hidden} hidden`, title: 'Shows again the lines you said are right', onclick: () => { NEEDS.found.forEach((x) => NEEDS.ok.delete(x.id)); store(NEEDS_KEY, [...NEEDS.ok]); renderNeeds(); } }) : '';
  const line = (x) => el('div', { class: 'row between wrap', style: 'padding:10px 18px;gap:8px 16px;border-top:1px solid var(--line)' },
    el('span', { style: 'flex:1 1 320px;min-width:0' }, el('b', { text: x.who }), ' ', el('span', { text: x.text })),
    el('span', { class: 'row wrap' },
      needsCanUndo(x) ? el('button', { type: 'button', class: 'chipBtn cyan', disabled: NEEDS.busy ? true : undefined, text: NEEDS.busy === x.id ? 'Removing the JJ…' : 'Remove the JJ', title: 'Clears the JJ of this buyer in your sheet', onclick: () => needsUndoJj(x) }) : '',
      el('button', { type: 'button', class: 'chipBtn quiet', text: 'No problem, hide', title: 'Hides this line on this laptop. Nothing is changed in the sheet.', onclick: () => needsRight(x) })));
  const old = NEEDS.old ? el('p', { class: 'tiny amberText', text: 'Close the app and open it again once, so payments with no username and payments written twice are checked too.' }) : '';
  const main = el('details', { class: 'tsGroup', open: NEEDS.open ? true : undefined, ontoggle: (e) => { if (e.target === main) NEEDS.open = main.open; } },
    el('summary', {}, el('b', { class: list.length ? 'amberText' : 'okText', text: String(list.length) }),
      el('span', { text: 'Needs checking' }, el('small', { text: list.length ? kinds.map(([, title, , rows]) => `${rows.length} ${title}`).join(' · ') : 'No mistakes found in the last 30 days.' }))),
    el('div', { style: 'padding:0 0 12px' },
      el('p', { class: 'tiny dim', style: 'padding:0 18px', text: 'The app compares your sheet, the GCASH tab and your uploaded orders. Nothing is changed until you click a button.' }),
      ...kinds.map(([kind, title, help, rows]) => el('details', { class: 'tsGroup', open: NEEDS.kinds.has(kind) ? true : undefined, ontoggle: (e) => { e.stopPropagation(); if (e.target.open) NEEDS.kinds.add(kind); else NEEDS.kinds.delete(kind); } },
        el('summary', {}, el('b', { class: 'amberText', text: String(rows.length) }), el('span', { text: title }, el('small', { text: help }))), ...rows.map(line))),
      again ? el('div', { class: 'row', style: 'padding:12px 18px 0' }, again) : ''));
  box.replaceChildren(el('div', { class: 'tsGroups' }, main), old, said);
}
