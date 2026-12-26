// Quick answers: click a question, get the answer from the Google Sheet. No AI, nothing leaves this laptop, and nothing is written in the sheet.
// The names and counts come from the same functions as NOT CHECKED OUT YET in the To Ship check (toship.js), so both always say the same.
var QUICK = { asked: '', data: null, at: 0, busy: false, error: '', all: false, turn: 0 };

const QUICK_ROWS = 10; // the first buyers show at once, the rest after a click on "Show all"
const quickPaidSum = (b) => tsRound(b.paid.reduce((t, r) => t + toShipNet(r), 0) + (b.group === 'due' || b.group === 'check' ? 0 : b.due.reduce((t, r) => t + toShipNet(r), 0)));
/** The items this buyer surely paid. Fully paid by GCash but not marked PAID yet counts too, the same as the paid baskets. */
const quickPaidItems = (b) => b.paid.length + (b.group === 'due' || b.group === 'check' ? 0 : b.due.length);
const quickLives = (rows) => [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b).map((d) => toShipWhen(new Date(d), false)).join(', ');
/** Marked PAID, but ORDER ID has PF or DONE CO has NO in place of being blank. The To Ship check does not list these rows. */
const quickMarked = (r) => r.user && toShipKind(r) === 'paid' && (/^PF$/i.test(r.order) || (!r.order && /^NO\b/i.test(r.done)));
/** A PERSONAL order (by message, not a TikTok checkout) with PAID still blank. The same rule as the unpaid list of the Live Dashboard. */
const quickPersonal = (r) => r.user && r.amount > 0 && /\bPERSONAL\b/i.test(`${r.order} ${r.source}`) && /^(PF|PERSONAL)?$/i.test(String(r.order || '').trim())
  && paidBlank(r.paid) && !/\b(JJ|CANCELL?ED|RTS|FREE)\b/i.test(r.mop || '');

/** Reads the sheet and the saved To Ship uploads the way the To Ship check does, without touching that window. */
async function quickRead() {
  if (!codsSheetFor(codsYmd(new Date()).slice(0, 7))) throw new Error('add the Google Sheet link in Settings first.');
  useToShipSaved();
  const orders = TOSHIP.orders, today = tsDay(liveDayStart(new Date()));
  const back = (day, n) => { const d = new Date(day); d.setDate(d.getDate() - n); return d.getTime(); };
  const from = back(today, TOSHIP_PENDING_DAYS);
  const days = orders.filter((o) => o.created).map((o) => tsDay(liveDayStart(o.created)));
  const first = days.length ? back(Math.min(...days), TOSHIP_BACK_DAYS) : today, last = days.length ? Math.max(...days) : today;
  const { rows: all, failed } = await toShipTabRows(new Date(Math.min(from, days.length ? back(first, TOSHIP_PENDING_DAYS) : from)), today);
  let covered = new Set();
  const near = all.filter((r) => r.day >= first && r.day <= last).map((r) => ({ ...r }));
  if (days.length && near.length) {
    let plan = toShipPlan(orders, near, (d) => tsDay(liveDayStart(d)));
    if (plan.some((p) => p.status === 'none') && await toShipReadNotes(near)) plan = toShipPlan(orders, near, (d) => tsDay(liveDayStart(d)));
    if (plan.some((p) => p.buyer && p.status !== 'old')) {
      const pays = await toShipPays(near), old = back(near.reduce((t, r) => Math.min(t, r.day), Infinity), TOSHIP_PENDING_DAYS), book = all.filter((r) => r.day >= old);
      toShipGcash(plan, near, pays, book);
      toShipPartPaid(plan, near, pays, book);
      toShipKept(plan, book);
    }
    covered = new Set(plan.flatMap((p) => [...p.rows, ...p.fill]).filter((r) => !r.order).map((r) => `${r.sheet} ${r.tab} ${r.row}`));
  }
  const rows = all.filter((r) => r.day >= from);
  return { list: toShipPending(rows, await toShipPays(rows), covered).list, marked: rows.filter(quickMarked), personal: rows.filter(quickPersonal), failed };
}

/** Each question: { title, find(data) → { big, text, sub, heads, main, more } }. A row is an array of cells, the buyer first. */
const QUICK_ASK = {
  paid: {
    title: 'Who paid but has not checked out?',
    find({ list, marked }) {
      const row = (b) => [`@${b.user}`, String(quickPaidItems(b)), b.baskets.join(' + '), pesoX(quickPaidSum(b)), quickLives([...b.paid, ...b.due])];
      const sort = (rows) => rows.sort((a, b) => quickPaidItems(b) - quickPaidItems(a) || a.user.localeCompare(b.user));
      const full = sort(list.filter((b) => !['free', 'due', 'check'].includes(b.group)));
      const some = sort(list.filter((b) => b.group === 'due' && b.paid.length)), check = sort(list.filter((b) => b.group === 'check'));
      const by = new Map();
      marked.forEach((r) => by.set(r.user, [...(by.get(r.user) || []), r]));
      const count = full.reduce((t, b) => t + quickPaidItems(b), 0);
      return {
        big: plural(full.length, 'buyer'), text: full.length ? `paid for ${plural(count, 'item')} but did not check out yet` : 'Everyone who paid has checked out',
        sub: 'All their items are paid. Basket = the listing for paid items to check out.',
        heads: ['Buyer', 'Paid items', 'Basket', 'Paid', 'Live'], main: full.map(row),
        more: [
          ['Paid for some items only', 'They still have unpaid items, so they may be waiting to check out everything together.', ['Buyer', 'Paid items', 'Not paid yet', 'Still to pay', 'Live'],
            some.map((b) => [`@${b.user}`, String(b.paid.length), String(b.due.length), pesoX(b.left), quickLives([...b.paid, ...b.due])])],
          ['Payment found, check it first', 'There is a GCash payment, but it may be for other items.', ['Buyer', 'Items', 'Note', 'Live'],
            check.map((b) => [`@${b.user}`, String(b.paid.length + b.due.length), b.note, quickLives([...b.paid, ...b.due])])],
          ['Paid, but the sheet has PF in ORDER ID or NO in DONE CO', 'Not in the To Ship check, because the cell is not blank. Check if they already have an order.', ['Buyer', 'Paid items', 'Live'],
            [...by].map(([user, rows]) => [`@${user}`, String(rows.length), quickLives(rows)])],
        ],
      };
    },
  },
  unpaid: {
    title: 'Who has not paid or checked out?',
    find({ list, personal }) {
      const byPersonal = new Map();
      personal.forEach((r) => byPersonal.set(r.user, [...(byPersonal.get(r.user) || []), r]));
      const owes = [...byPersonal].map(([user, rows]) => ({ user, rows, left: Math.max(0, tsRound(rows.reduce((t, r) => t + toShipNet(r) - (r.dp || 0), 0))) }))
        .filter((b) => b.left > 0).sort((a, b) => b.left - a.left || a.user.localeCompare(b.user));
      const due = list.filter((b) => b.group === 'due').sort((a, b) => b.left - a.left || a.user.localeCompare(b.user));
      return {
        big: plural(due.length, 'buyer'), text: due.length ? `with ${plural(due.reduce((t, b) => t + b.due.length, 0), 'item')} not paid and not checked out, ${pesoX(tsRound(due.reduce((t, b) => t + b.left, 0)))} still to pay` : 'Nobody is waiting to pay',
        sub: 'New miners are included. A DP or GCash payment already received is taken off.',
        heads: ['Buyer', 'Items not paid', 'Still to pay', 'Live'], main: due.map((b) => [`@${b.user}`, String(b.due.length), pesoX(b.left), quickLives(b.due)]),
        more: [
          ['PERSONAL, not paid yet', 'Ordered by message, so there is no TikTok checkout to wait for. Not counted above. They leave this list when PAID is YES in the sheet.', ['Buyer', 'Items not paid', 'Still to pay', 'Live'],
            owes.map((b) => [`@${b.user}`, String(b.rows.length), pesoX(b.left), quickLives(b.rows)])],
        ],
      };
    },
  },
};

const quickTable = (heads, rows) => el('div', { class: 'dashTableWrap', style: 'max-height:480px;overflow:auto' }, el('table', { class: 'dashTable incTable' },
  el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { text: h })))),
  el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((text, i) => el('td', { text, style: heads[i] === 'Note' ? 'white-space:normal;min-width:240px' : i === 1 ? 'font-weight:800' : '' })))))));

function renderQuick() {
  $('quickAsk').replaceChildren(...Object.entries(QUICK_ASK).map(([id, q]) => el('button', { type: 'button', class: `chipBtn${QUICK.asked === id ? ' cyan' : ''}`, 'aria-pressed': String(QUICK.asked === id), text: q.title, onclick: () => (QUICK.asked === id ? closeQuick() : askQuick(id)) })));
  const box = $('quickAnswer');
  box.hidden = !QUICK.asked;
  if (!QUICK.asked) { box.replaceChildren(); return; }
  if (QUICK.busy) { box.replaceChildren(el('p', { class: 'tiny dim', text: 'Reading your daily tabs…' })); return; }
  const again = el('button', { type: 'button', class: 'chipBtn', text: 'Read again', title: 'Reads your sheet again', onclick: () => askQuick(QUICK.asked, true) });
  if (QUICK.error) { box.replaceChildren(el('p', { class: 'tiny pinkText', text: QUICK.error }), el('div', { class: 'row' }, again)); return; }
  const a = QUICK_ASK[QUICK.asked].find(QUICK.data), { failed } = QUICK.data, saved = toShipSaved(), none = INC_ACCOUNTS.filter((x) => !saved[x]).map(incAcctName);
  const more = a.more.filter((m) => m[3].length), shown = QUICK.all ? a.main : a.main.slice(0, QUICK_ROWS);
  box.replaceChildren(
    el('div', { class: 'tsHead' }, el('b', { text: a.big }), el('span', { text: a.text }), el('small', { text: `${a.sub} From your daily tabs of the last ${TOSHIP_PENDING_DAYS} days, read ${new Date(QUICK.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` }),
      failed.length ? el('small', { class: 'pinkText', text: `Could not read: ${failed.join(', ')}. Buyers there are missing here. Click Read again.` }) : null,
      el('small', { class: none.length ? 'amberText' : '', text: none.length ? `No To Ship file yet for ${none.join(' and ')}. Buyers who checked out there can still show here.` : 'Checkouts newer than your last upload in the To Ship check can still show here.' })),
    el('div', { class: 'row wrap' }, el('button', { type: 'button', class: 'chipBtn', text: 'Copy this list', onclick: () => copyQuick(a, more) }), again, el('button', { type: 'button', class: 'chipBtn quiet', text: 'Hide', onclick: closeQuick })),
    a.main.length ? quickTable(a.heads, shown) : '',
    a.main.length > QUICK_ROWS ? el('div', { class: 'row' }, el('button', { type: 'button', class: 'chipBtn', text: QUICK.all ? `Show the first ${QUICK_ROWS} only` : `Show all ${a.main.length} buyers`, onclick: () => { QUICK.all = !QUICK.all; renderQuick(); } })) : '',
    more.length ? el('div', { class: 'tsGroups' }, ...more.map(([title, help, heads, rows]) => el('details', { class: 'tsGroup' },
      el('summary', {}, el('b', { class: 'amberText', text: String(rows.length) }), el('span', { text: title }, el('small', { text: help }))), quickTable(heads, rows)))) : '');
}

function closeQuick() { QUICK.asked = ''; renderQuick(); }

async function askQuick(id, again = false) {
  if (QUICK.asked !== id) QUICK.all = false;
  QUICK.asked = id;
  // Both questions use the same reading, so the second one answers at once.
  if (!again && (QUICK.busy || (QUICK.data && Date.now() - QUICK.at < 60000))) { renderQuick(); return; }
  const turn = ++QUICK.turn;
  Object.assign(QUICK, { busy: true, error: '' });
  renderQuick();
  let data = null, error = '';
  try { data = await quickRead(); } catch (err) { error = `Could not read the answer: ${err.message || err}`; }
  if (turn !== QUICK.turn) return;
  Object.assign(QUICK, { data, error, busy: false, at: Date.now() });
  renderQuick();
}

async function copyQuick(a, more) {
  const lines = (heads, rows) => rows.map((r) => `  ${r[0]}${r.slice(1).map((x, i) => ` · ${heads[i + 1]}: ${x}`).join('')}`);
  const text = [QUICK_ASK[QUICK.asked].title, `${a.big} ${a.text}`, ...lines(a.heads, a.main), ...more.flatMap(([title, , heads, rows]) => ['', `${title}: ${plural(rows.length, 'buyer')}`, ...lines(heads, rows)])].join('\n');
  try { await navigator.clipboard.writeText(text); toast('List copied', 'Paste it in a chat or a note.'); } catch { toast('Could not copy', '', 'error'); }
}

// The questions are at the top of the To Ship check. Each time that window opens, no question is open and the sheet is read fresh.
if (typeof document !== 'undefined' && $('quickAsk')) {
  $('toShipOpen').addEventListener('click', () => { QUICK.turn++; Object.assign(QUICK, { asked: '', data: null, busy: false, error: '', all: false }); renderQuick(); });
  renderQuick();
}
