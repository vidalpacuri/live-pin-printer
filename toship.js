/* ---------- To Ship orders: Order IDs into the sheet, and is each checkout the right amount? ---------- */
// Seller Center → Orders → To ship (or Shipped) → Export gives an .xlsx with one row per item of each order. TikTok hides part of the
// username (t***ipet), so an order is matched to a buyer of the daily tabs by the letters that still show and the
// length of the name, then by the prices of the items checked out:
//   - the ORDER ID is already in the sheet: only the amount is checked
//   - the buyer checked out with another account: the miner is the one named in the message on the order, or the one whose
//     USERNAME cell has a note with that account (toShipNamed)
//   - it is not: the buyer's rows with a blank ORDER ID and the same prices get it, by itself right after an upload or Check again.
//     Only sure matches ('fill'); the ones with a note wait for a tick and the button. Opening the window never writes.
// Amounts are compared before TikTok's discounts and without shipping (AMOUNT in the sheet has neither).
// Rows paid direct (PAID = YES, MOP not COD) are not part of the amount to check out, but ship in the same parcel, so they
// get the ORDER ID too. The small listings for paid items ("FOR PD 7-10 ITEMS CHECK OUT HERE", "For Bulky Paid Items Only") are the checkout for rows already paid.
// If those rows are not marked PAID yet, the GCASH tab is checked: did this buyer send enough since that live? A small checkout alone is no proof of payment.
// Only blank ORDER ID cells are ever written (CANCELLED, JJ, PF, PERSONAL… stay), and the sheet script checks each row again.
// The last upload of each TikTok account is kept on this laptop (like the TikTok report), never in the Google Sheet, and is
// compared with the sheet again each time the window opens.
var TOSHIP = { saved: null, orders: [], skipped: 0, plan: [], picked: new Set(), auto: new Set(), autoIds: null, wrote: new Set(), notes: false, tabs: [], opened: new Set(), firstDay: 0, busy: false, saving: false, turn: 0 };

const TOSHIP_KEY = 'mymp_tiktok_toship';
const TOSHIP_SERVER = 17; // server.js answers with the same number. An app server started before an update would drop GCASH and PAID without a word, so then nothing is written.
const TOSHIP_RESTART = 'The app was updated. Close the app and open it again, then click Check again. Nothing is put in the sheet until then.';

const TOSHIP_BACK_DAYS = 7; // a buyer can check out items of the lives of the past week
const tsNum = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
const tsRound = (n) => Math.round(n * 100) / 100;
const tsSame = (a, b) => Math.abs(a - b) < 0.01;
const tsSum = (rows) => tsRound(rows.reduce((t, r) => t + r.amount, 0));

/* ---------- the saved uploads, one per account ---------- */

/** { MAIN: { orders, skipped, files, at }, … } */
function toShipSaved() {
  if (!TOSHIP.saved) {
    TOSHIP.saved = load(TOSHIP_KEY, null) || {};
    // Dates are saved as text, and an upload saved by an older version did not know every listing for paid items.
    for (const up of Object.values(TOSHIP.saved)) for (const o of up.orders) { o.created = o.created ? new Date(o.created) : null; toShipListing(o); }
  }
  return TOSHIP.saved;
}

/** The orders of every account together; an order in two uploads is counted once. */
function useToShipSaved() {
  const uploads = Object.values(toShipSaved());
  TOSHIP.orders = [...new Map(uploads.flatMap((up) => up.orders).map((o) => [o.id, o])).values()];
  TOSHIP.skipped = uploads.reduce((t, up) => t + up.skipped, 0);
}

/* ---------- reading the export ---------- */

/** "12/21/2026 3:11:59 PM" → Date, or null. */
function toShipDate(text) {
  const m = String(text || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?/i);
  if (!m) return null;
  const hour = m[7] ? (Number(m[4]) % 12) + (/PM/i.test(m[7]) ? 12 : 0) : Number(m[4]);
  return new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]), hour, Number(m[5]), Number(m[6]) || 0);
}

/** Is it the small listing for buyers who already paid direct? Its price is only for the shipping, not the items. */
function toShipListing(o) {
  const paid = (i) => /\b(PD|PF|PAID)\b/i.test(i.product);
  o.direct = o.items.every(paid);
  // The listing checked out together with items to pay: only those items are compared.
  if (!o.direct) o.items = o.items.filter((i) => !paid(i));
  const m = o.direct && o.items.map((i) => i.product.match(/(\d+)\s*-\s*(\d+)\s*(?:PCS|PD|PAID|ITEM)/i)).find(Boolean);
  o.range = m ? [Number(m[1]), Number(m[2])] : null;
  o.total = tsRound(o.items.reduce((t, i) => t + i.qty * i.price, 0));
}

/** The orders of one export: { orders, skipped }. Cancelled orders are left out. */
function toShipOrders(sheets) {
  const sheet = sheets.find((s) => s.rows.some((r) => r.includes('Order ID') && r.includes('Buyer Username')));
  if (!sheet) throw new Error('No "Order ID" and "Buyer Username" columns. Export it from Seller Center → Orders → To ship or Shipped → Export.');
  const h = sheet.rows.findIndex((r) => r.includes('Order ID') && r.includes('Buyer Username'));
  const head = sheet.rows[h].map((x) => String(x).trim());
  const get = (r, name) => String(r[head.indexOf(name)] ?? '').trim();
  const missing = ['Quantity', 'SKU Unit Original Price', 'Created Time'].filter((n) => !head.includes(n));
  if (missing.length) throw new Error(`The file has no ${missing.join(', ')} column.`);
  const orders = new Map(), cancelled = new Set();
  for (const r of sheet.rows.slice(h + 1)) {
    const id = get(r, 'Order ID').replace(/\s/g, '');
    if (!/^\d{15,}$/.test(id)) continue; // the row under the header explains each column
    if (/cancel/i.test(`${get(r, 'Order Status')} ${get(r, 'Cancelation/Return Type')}`)) { cancelled.add(id); continue; }
    if (!orders.has(id)) {
      orders.set(id, { id, buyer: get(r, 'Buyer Username').replace(/^@+/, ''), recipient: get(r, 'Recipient'), created: toShipDate(get(r, 'Created Time')),
        payment: get(r, 'Payment Method'), items: [], total: 0, direct: false, range: null });
    }
    const o = orders.get(id);
    const product = get(r, 'Product Name');
    // Buyers who check out with another account often write here who mined.
    const message = [get(r, 'Seller Note'), get(r, 'Buyer Message')].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 300);
    if (message) o.message = message;
    const qty = tsNum(get(r, 'Quantity')) || 1, price = tsNum(get(r, 'SKU Unit Original Price'));
    o.items.push({ product, qty, price });
  }
  orders.forEach(toShipListing);
  return { orders: [...orders.values()], skipped: cancelled.size, cancelled: [...cancelled] };
}

/* ---------- matching ---------- */

/** Does a username fit the masked one? Each * hides one character: t***ipet = toniipet. */
function toShipFits(masked, username) {
  const pattern = String(masked).toLowerCase().split('').map((ch) => (ch === '*' ? '.' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
  return Boolean(username) && new RegExp(`^${pattern}$`).test(username);
}

/** Too few letters show to be sure who it is (a**********n): never ticked by itself. */
const toShipVague = (masked) => String(masked).includes('*') && String(masked).replace(/\*/g, '').length < 3;

/**
 * Who mined, when the checkout is from another account: { user, via } or null. Two places say it: the message on the order
 * ("mineQlection po d2 aq mag check out", a username or a TikTok name), and the seller's note on the miner's USERNAME cell.
 * Only when exactly one buyer is named.
 */
function toShipNamed(order, rows) {
  const plain = (text) => String(text || '').normalize('NFKC').toLowerCase();
  const words = (text) => ` ${plain(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const one = (list, via) => { const users = [...new Set(list.map((r) => r.user))]; return users.length === 1 ? { user: users[0], via } : null; };
  if (!toShipVague(order.buyer)) {
    const noted = one(rows.filter((r) => r.note && plain(r.note).split(/[^a-z0-9._]+/).some((w) => toShipFits(order.buyer, w.replace(/\.+$/, '')))), 'your note on the USERNAME cell');
    if (noted) return noted;
  }
  if (!order.message) return null;
  const said = plain(order.message), saidWords = words(order.message);
  const byUser = rows.filter((r) => r.user.length > 4 && new RegExp(`(?<![a-z0-9._])${r.user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9_]|\\.[a-z0-9_])`).test(said));
  if (byUser.length) return one(byUser, 'the message on the order');
  return one(rows.filter((r) => words(r.name).length > 6 && saidWords.includes(words(r.name))), 'the message on the order');
}

/** What a sheet row is for the checkout: 'void' (not part of any order), 'free', 'paid' (direct) or 'due'. */
function toShipKind(r) {
  const has = (w) => new RegExp(`\\b(${w})\\b`, 'i').test(`${r.order} ${r.paid} ${r.mop}`);
  if (has('CANCELL?ED|JJ|RTS|REFUND(?:ED)?') || /\bPERSONAL\b/i.test(`${r.order} ${r.source}`)) return 'void';
  if (has('FREE') || !r.amount) return 'free';
  return /^YES$/i.test(r.paid) && !/\bCOD\b/i.test(r.mop) ? 'paid' : 'due';
}

/** The rows an order pays for: same item prices, or else the same total for one live or for all. Null when nothing fits. */
function toShipPick(order, rows) {
  const left = [...rows], picked = [];
  const byPrice = order.items.every((item) => {
    for (let i = 0; i < item.qty; i++) {
      const at = left.findIndex((r) => tsSame(r.amount, item.price));
      if (at < 0) return false;
      picked.push(...left.splice(at, 1));
    }
    return true;
  });
  if (byPrice) return picked;
  const days = [...new Set(rows.map((r) => r.day))];
  const groups = [...days.map((d) => rows.filter((r) => r.day === d)), rows];
  // A downpayment (DP) is taken off what the buyer still has to check out.
  return groups.find((g) => g.length && (tsSame(tsSum(g), order.total) || tsSame(tsSum(g) - g.reduce((t, r) => t + r.dp, 0), order.total))) || null;
}

/**
 * One result per order: { order, status, buyer, rows, fill, sheet, diff, note }.
 *   status: 'ok' in the sheet and right · 'fill' right, ORDER ID still blank · 'part' right, but the buyer has more items or the name is not sure
 *           'ship' already paid direct, the checkout is only for the shipping, and the ORDER ID is in the sheet
 *           'look' in the sheet with the right amount, but something is still open: see the note
 *           'diff' amount is not the same · 'none' no buyer found · 'old' checked out before the first daily tab, so not checked
 *   rows: the rows of this order · fill: the ones with a blank ORDER ID · sheet: their amount to check out
 * liveDay(date) gives the live day of a checkout as a number, compared with each row's day.
 */
function toShipPlan(orders, rows, liveDay) {
  const taken = new Set(); // blank rows already given to an order of this file
  const open = (user, order) => rows.filter((r) => r.user === user && !r.order && !taken.has(r) && toShipKind(r) !== 'void' && (!order.created || r.day <= liveDay(order.created)))
    .sort((a, b) => b.day - a.day || a.row - b.row); // the newest live first
  const users = [...new Set(rows.map((r) => r.user).filter(Boolean))];
  const kind = (list, k) => list.filter((r) => toShipKind(r) === k);
  // Free items may or may not be counted by the buyer, so both numbers are fine.
  const inRange = (order, n) => n >= order.range[0] && n <= order.range[1];
  const countNote = (order, list) => (order.range && !inRange(order, list.length) && !inRange(order, list.filter((r) => toShipKind(r) !== 'free').length)
    ? `The listing is for ${order.range[0]}-${order.range[1]} items, but the sheet has ${plural(list.length, 'item')}.` : '');
  const plan = [];
  const add = (order, status, x) => {
    const r = { order, status, buyer: '', rows: [], fill: [], sheet: 0, note: '', ...x };
    r.diff = order.direct || status === 'none' || status === 'old' ? 0 : tsRound(order.total - r.sheet);
    r.fill.forEach((row) => taken.add(row));
    plan.push(r);
  };

  const ids = new Set(rows.map((r) => r.order));
  const firstDay = rows.reduce((t, r) => Math.min(t, r.day), Infinity);
  const old = (o) => Boolean(o.created) && !ids.has(o.id) && liveDay(o.created) < firstDay;
  const byTime = orders.filter((o) => !old(o)).sort((a, b) => (a.created || 0) - (b.created || 0));
  const inSheet = (order) => (ids.has(order.id) ? rows.filter((r) => r.order === order.id) : []);
  // Orders already in the sheet first, so their buyer's leftover rows are known before the others are matched.
  for (const order of byTime.filter((o) => inSheet(o).length)) {
    const mine = inSheet(order).filter((r) => toShipKind(r) !== 'void');
    const base = { buyer: inSheet(order)[0].user, rows: mine };
    const other = toShipFits(order.buyer, base.buyer) ? '' : `Checked out with another account (${order.buyer}).`;
    const due = kind(mine, 'due');
    // A DP on a COD row is the part the checkout covers; the rest is a balance the buyer still pays.
    const sheet = tsRound(due.reduce((t, r) => t + (codDpSplit(r)?.cod ?? r.amount), 0));
    const balance = tsRound(tsSum(due) - sheet);
    const blank = kind(open(base.buyer, order), 'due').filter((r) => mine.some((m) => m.day === r.day));
    const more = blank.length ? `${plural(blank.length, 'more item')} of this buyer (${pesoX(tsSum(blank))}) with no ORDER ID${tsSame(sheet, order.total) || order.direct ? '' : `, ${pesoX(sheet + tsSum(blank))} in all`}.` : '';
    const say = (...notes) => notes.filter(Boolean).join(' ');
    if (order.direct) {
      // A DP can leave a balance as small as the listing's own price: then the checkout paid it.
      const owed = tsRound(tsSum(due) - due.reduce((t, r) => t + r.dp, 0));
      const bad = owed > 0 && !tsSame(owed, order.total) ? `Checked out the listing for paid items, but ${plural(due.length, 'item')} (${pesoX(sheet)}) not marked PAID.` : '';
      const count = mine.length ? countNote(order, mine) : '';
      const unpaid = blank.length ? `Not paid yet: ${plural(blank.length, 'more item')} of this buyer (${pesoX(tsSum(blank))}).` : '';
      add(order, bad ? 'diff' : count || unpaid ? 'look' : 'ship', { ...base, sheet, note: say(bad || count, unpaid, other), quiet: Boolean(count && !unpaid && !bad) });
    } else if (tsSame(sheet, order.total) || tsSame(sheet - due.reduce((t, r) => t + r.dp, 0), order.total)) {
      add(order, balance > 0 || more ? 'look' : 'ok', { ...base, sheet: order.total, note: say(balance > 0 ? `Balance still to pay: ${pesoX(balance)}.` : '', more, other) });
    } else {
      // Some rows of the order have the ID and the rest are still blank: together they are right.
      if (blank.length && tsSame(sheet + tsSum(blank), order.total)) add(order, 'fill', { ...base, rows: [...mine, ...blank], fill: blank, sheet: order.total, note: say('The other rows already have this ORDER ID.', other) });
      else if (!mine.length && tsSame(tsSum(inSheet(order)), order.total)) add(order, 'look', { ...base, sheet: order.total, note: say('Marked cancelled, returned (RTS) or JJ in the sheet, but the buyer checked it out.', other) });
      else add(order, 'diff', { ...base, sheet, note: say(!due.length && kind(mine, 'paid').length ? `The items in the sheet are already marked PAID. Ask the buyer what this ${pesoX(order.total)} is for.` : '', more, other) });
    }
  }
  /**
   * More paid items than one basket holds: the buyer checks out two or more small listings (12 items = 7-10 and 1-3).
   * When the listings together fit the number of items, each order gets its share. Null when they do not fit.
   */
  const shares = new Map();
  const shareOf = (order, user, list) => {
    if (!order.direct || !order.range) return null;
    if (!shares.has(user)) {
      const all = byTime.filter((o) => o.direct && !ids.has(o.id) && (o.buyer === order.buyer || toShipFits(o.buyer, user)) && Math.abs((o.created || 0) - (order.created || 0)) < 8 * 86400000);
      const sum = (i) => all.reduce((t, o) => t + o.range[i], 0);
      const ok = all.length > 1 && all.every((o) => o.range) && list.length >= sum(0) && list.length <= sum(1);
      const got = new Map(), left = [...list];
      let spare = ok ? list.length - sum(0) : 0;
      if (ok) for (const o of [...all].sort((a, b) => b.range[1] - a.range[1])) { const more = Math.min(spare, o.range[1] - o.range[0]); spare -= more; got.set(o, left.splice(0, o.range[0] + more)); }
      shares.set(user, ok ? { got, all: list } : null);
    }
    const s = shares.get(user);
    return s?.got.has(order) ? { rows: s.got.get(order), all: s.all, count: s.got.size } : null;
  };
  const unsure = new Set(); // more than one buyer can be behind the hidden username
  for (const order of byTime.filter((o) => !inSheet(o).length)) {
    const look = (user) => {
      const all = open(user, order);
      if (order.direct) return { user, all, rows: kind(all, 'paid') };
      return { user, all, rows: toShipPick(order, kind(all, 'due')) || [] };
    };
    let fits = users.filter((u) => toShipFits(order.buyer, u));
    let tries = fits.map(look), via = '';
    const named = toShipNamed(order, rows);
    if (!named && (fits.length > 1 || toShipVague(order.buyer))) unsure.add(order.id);
    if (named && (fits.includes(named.user) || !tries.some((t) => t.rows.length))) {
      if (!fits.includes(named.user)) via = `Checked out with another account (${order.buyer}). Found by ${named.via}.`;
      fits = [named.user];
      tries = fits.map(look);
    }
    const hits = tries.filter((t) => t.rows.length);
    const two = fits.length > 1 ? `${fits.length} buyers fit this name: ${fits.map((u) => `@${u}`).join(', ')}. Check who it is.` : '';
    if (hits.length > 1) { add(order, 'diff', { note: two }); continue; }
    if (hits.length) {
      const vague = !two && !named && toShipVague(order.buyer) ? `TikTok shows only ${order.buyer} for this name. Check who it is before you tick it.` : '';
      // Two shipping checkouts days apart have no item prices to tell which items go with which.
      const share = two || vague ? null : shareOf(order, hits[0].user, hits[0].rows);
      if (share) hits[0].rows = share.rows;
      const twins = order.direct && !share ? byTime.filter((o) => o !== order && o.direct && !ids.has(o.id) && (o.buyer === order.buyer || toShipFits(o.buyer, hits[0].user)) && Math.abs((o.created || 0) - (order.created || 0)) < 8 * 86400000).length : 0;
      const twin = twins ? `This buyer has ${twins + 1} shipping checkouts close together. Check which items go with this one.` : '';
      const dp = order.direct ? 0 : hits[0].rows.reduce((t, r) => t + r.dp, 0);
      const over = dp > 0 && tsSame(tsSum(hits[0].rows), order.total) ? `Checked out the full price, but ${pesoX(dp)} was already paid (DP).` : '';
      add(order, two || vague || twin || over ? 'part' : 'fill', { buyer: hits[0].user, rows: hits[0].rows, fill: hits[0].rows, sheet: order.direct ? 0 : order.total, note: [via, two || vague, twin, over].filter(Boolean).join(' '), fresh: true });
      continue;
    }
    // The buyer is known but no rows fit: show the newest live with blank rows, to be checked by hand.
    const near = tries.filter((t) => kind(t.all, 'due').length);
    if (near.length === 1) {
      const due = kind(near[0].all, 'due');
      const day = due.filter((r) => r.day === due[0].day), share = two ? null : shareOf(order, near[0].user, day), list = share ? share.rows : day;
      add(order, 'diff', { buyer: near[0].user, rows: list, share, sheet: tsSum(list), note: [via, two, order.direct ? 'Checked out the listing for paid items, but these are not marked PAID.' : 'No ORDER ID yet. Type it by hand after asking the buyer.'].filter(Boolean).join(' ') });
    } else if (!order.direct && tries.length === 1 && kind(tries[0].all, 'paid').length) {
      // Paid direct already, then checked out the items again instead of the small listing.
      const paid = kind(tries[0].all, 'paid'), list = paid.filter((r) => r.day === paid[0].day);
      add(order, 'diff', { buyer: tries[0].user, rows: list, note: [via, `The items in the sheet are already marked PAID (${plural(list.length, 'item')}, ${pesoX(tsSum(list))}). Ask the buyer what this ${pesoX(order.total)} is for.`].filter(Boolean).join(' ') });
    } else if (fits.length) add(order, 'none', { buyer: fits.length === 1 ? fits[0] : '', note: [via, two || 'This buyer has no rows with a blank ORDER ID.'].filter(Boolean).join(' ') });
    else add(order, 'none', { note: `No buyer in the daily tabs fits this name. The buyer may have used another account.${order.message ? ` Message on the order: "${order.message.slice(0, 120)}"` : ''}` });
  }
  // Once every order has its rows (a buyer can have two orders): what is left of the same live. Free items, and items
  // paid direct, go in the parcel; items still to pay mean the buyer did not check out everything.
  for (const p of plan.filter((x) => x.fresh)) {
    const days = new Set(p.rows.map((r) => r.day));
    const sameLive = open(p.buyer, p.order).filter((r) => days.has(r.day));
    const left = kind(sameLive, 'due');
    if (p.order.direct && left.length) {
      // Some items are paid and some are not: nothing is filled in until the rest is settled.
      p.fill.forEach((r) => taken.delete(r));
      Object.assign(p, { status: 'diff', rows: [...left, ...p.rows], fill: [], note: [p.note, `Checked out the listing for paid items, but ${plural(left.length, 'item')} (${pesoX(tsSum(left))}) not marked PAID.`].filter(Boolean).join(' ') });
      continue;
    }
    const paid = left.length ? [] : kind(sameLive, 'paid');
    const extra = left.length ? [] : [...paid, ...kind(sameLive, 'free')];
    extra.forEach((r) => taken.add(r));
    p.rows = p.fill = [...p.rows, ...extra];
    let bad = countNote(p.order, p.rows);
    if (bad && p.order.direct && p.rows.length > p.order.range[1]) bad += ` ${plural(p.rows.length, 'item')} need ${toShipBaskets(p.rows.length).length} checkouts: ${toShipBaskets(p.rows.length).join(' + ')}. Ask the buyer for the other one.`;
    if (bad) p.status = 'diff'; else if (left.length) p.status = 'part';
    p.note = [p.note, bad, left.length ? `Not checked out yet: ${plural(left.length, 'item')} (${pesoX(tsSum(left))}).` : '', paid.length ? `Plus ${plural(paid.length, 'item')} paid direct.` : ''].filter(Boolean).join(' ');
  }
  orders.filter(old).forEach((order) => add(order, 'old', {}));
  plan.forEach((p) => { p.sure = Boolean(p.buyer) && !unsure.has(p.order.id); });
  return plan;
}

/** "Pasabay nung keep ko", "isama mo", "kasali": the buyer asks to add kept items to this parcel. */
const TOSHIP_KEEP_WORDS = /\b(?:paki|pa|i|naki)?-?sabay|\b(?:paki|i)-?sama|\bkasa(?:ma|li)\b|\bkeep\b/i;
/**
 * Paid items the buyer asked the shop to keep, from lives before this order (book = the daily tabs of the last weeks), still with no ORDER ID.
 * When the message on the order asks to add them, they get this Order ID too. If not, the order only shows a note to ask the buyer.
 */
function toShipKept(plan, book) {
  const key = (r) => `${r.sheet} ${r.tab} ${r.row}`;
  const used = new Set(plan.flatMap((p) => [...p.rows, ...p.fill]).map(key)), seen = new Set();
  // Kept items that already have the Order ID, from lives older than the tabs of this check: only for the totals.
  for (const p of plan) p.older = book.filter((r) => r.order === p.order.id && !used.has(key(r)));
  for (const p of [...plan].sort((a, b) => (b.order.created || 0) - (a.order.created || 0))) {
    if (!p.sure || !p.rows.length || !['ok', 'ship', 'fill', 'look'].includes(p.status) || seen.has(p.buyer)) continue;
    seen.add(p.buyer); // a buyer with two orders: the newest one
    const last = Math.max(...p.rows.map((r) => r.day));
    const kept = book.filter((r) => r.user === p.buyer && !r.order && !String(r.done || '').trim() && toShipKind(r) === 'paid' && r.day < last && !used.has(key(r)));
    if (!kept.length) continue;
    const what = `${plural(kept.length, 'paid item')} from ${[...new Set(kept.map((r) => toShipWhen(new Date(r.day), false)))].join(', ')}`;
    if (TOSHIP_KEEP_WORDS.test(p.order.message || '') && p.status !== 'look') {
      p.note = `${p.note} The buyer wrote "${p.order.message.slice(0, 120)}": ${what} kept with you ${kept.length > 1 ? 'go' : 'goes'} in this parcel too.`.trim();
      p.fill = [...p.fill, ...kept];
      p.rows = [...p.rows, ...kept];
      p.status = 'fill';
    } else {
      p.note = `${p.note} This buyer also has ${what} not shipped yet. Ask if it goes in this parcel. If yes, type this Order ID on it in the sheet.${p.order.message ? ` Message on the order: "${p.order.message.slice(0, 120)}"` : ''}`.trim();
      if (['ok', 'ship'].includes(p.status)) Object.assign(p, { status: 'look', quiet: true });
    }
  }
}

/** The buyer of an order when the check is sure who it is, for the shipping labels: { username, name } or null. */
function toShipSureBuyer(id) {
  const p = TOSHIP.plan.find((x) => x.order.id === id && x.sure);
  return p ? { username: p.buyer, name: p.rows?.[0]?.name || '' } : null;
}

/** The PF discounts used in these daily tabs: a DEDUCTION on two or more items paid direct. */
function toShipOffs(rows) {
  const times = new Map();
  for (const r of rows) if (r.ded > 0 && toShipKind(r) === 'paid') times.set(r.ded, (times.get(r.ded) || 0) + 1);
  return [...times].filter(([, n]) => n > 1).map(([off]) => off);
}

/**
 * Is what is missing only a PF discount not typed in DEDUCTION yet? A Map of row → discount when it is the discount of
 * Settings, or the same discount per item as other buyers got. Only a hint: a buyer can be short by the same amount.
 */
function toShipLess(items, left, offs) {
  if (!items.length || left <= 0) return null;
  const tries = [items.map((r) => pfDayLess(r.tab, r.amount)), items.map((r) => Number(pfDiscount(r.amount)) || 0), ...offs.map((off) => items.map(() => off))];
  const hit = tries.find((list) => list.every((off, i) => off > 0 && off < items[i].amount / 2) && tsSame(list.reduce((t, off) => t + off, 0), left));
  return hit ? new Map(items.map((r, i) => [r, hit[i]])) : null;
}

/** What a buyer sends by GCash for an item: the price less the PF discount. */
const toShipNet = (r) => tsRound(r.amount - (r.ded || 0));

/** A payment dated on the day of a live, but before this hour, may be for older items: the live had not started. */
const TOSHIP_LIVE_HOUR = 18;
/** Money above the price up to this much is only rounding. More than this can be for another item. */
const TOSHIP_EXTRA_OK = 20;
/** Why a payment of the live's own day is not sure. */
const tsPayEarly = (list) => `${tsPayList(list)} came on the day of the live${list.every((x) => x.hour >= 0) ? ` but before ${TOSHIP_LIVE_HOUR - 12}:00 PM` : ''}, so it may be for older items.`;
const tsPayList = (list) => list.map((x) => `${toShipWhen(new Date(x.day), false)} ${pesoX(x.amount)}`).join(', ');

/**
 * The GCASH payments of one buyer, matched to their items by date. A payment never pays for a live after it, and pays only once:
 * first the rows already marked PAID and the DPs (each uses the oldest payment on or after its own live), then the items asked about.
 *   items = the rows asked about · theirs = the other rows of this buyer · dp: the DP on the items also came in as a payment
 * Returns { got: surely for these items, maybe: came the same day but before the live started, spare: left after the items are paid, used, list }.
 */
function toShipLedger(user, items, theirs, pays, dp = true) {
  const first = pays.reduce((t, x) => Math.min(t, x.day), Infinity); // before the first payment written down nothing can be matched
  const mine = pays.filter((x) => x.user === user).sort((a, b) => a.day - b.day || (a.hour ?? 0) - (b.hour ?? 0)).map((x) => ({ ...x, left: x.amount, here: 0 }));
  const take = (need, fits, here) => {
    for (const x of mine) {
      if (need <= 0) break;
      if (!fits(x) || x.left <= 0) continue;
      const part = Math.min(need, x.left);
      x.left = tsRound(x.left - part); need = tsRound(need - part);
      if (here) x.here = tsRound(x.here + part);
    }
    return need;
  };
  const claims = [...theirs.map((r) => [r.day, toShipKind(r) === 'paid' ? toShipNet(r) : toShipKind(r) === 'void' ? 0 : r.dp]), ...(dp ? items.map((r) => [r.day, r.dp]) : [])];
  for (const [day, sum] of claims.filter(([day, sum]) => day >= first && sum > 0).sort((a, b) => a[0] - b[0])) take(sum, (x) => x.day >= day);
  // A DP bigger than its own item pays for the other items too.
  let down = dp ? tsRound(items.reduce((t, r) => t + r.dp, 0)) : 0, got = down, maybe = 0;
  const open = [...items].sort((a, b) => a.day - b.day).map((r) => { const net = Math.max(toShipNet(r), 0), cut = Math.min(down, net); down = tsRound(down - cut); return { day: r.day, need: tsRound(net - cut) }; });
  const sure = (x, day) => x.day > day || (x.day === day && x.hour >= TOSHIP_LIVE_HOUR);
  for (const o of open) { const left = take(o.need, (x) => sure(x, o.day), true); got = tsRound(got + o.need - left); o.need = left; }
  const early = mine.filter((x) => x.left > 0);
  for (const o of open) { const left = take(o.need, (x) => x.day === o.day); maybe = tsRound(maybe + o.need - left); o.need = left; }
  const from = Math.min(...items.map((r) => r.day));
  return { got, maybe, early: early.filter((x) => open.some((o) => o.day === x.day) && !sure(x, x.day)), spare: tsSum(mine.filter((x) => items.some((r) => sure(x, r.day))).map((x) => ({ amount: x.left }))),
    used: mine.filter((x) => x.day >= from && x.left <= 0 && !x.here && !early.includes(x)), list: mine.filter((x) => x.here > 0) };
}

/**
 * The small listing for paid items: did the buyer really pay, and is it exact or short? pays = [{ user, day, amount }] of the GCASH tab.
 * Sets p.pay = { text, cls }. Rows not marked PAID whose full payment is there get the result 'gcash'.
 */
function toShipGcash(plan, rows, pays, book = rows) {
  const offs = toShipOffs(rows);
  const first = pays.reduce((t, x) => Math.min(t, x.day), Infinity); // lives before the first payment written down cannot be checked
  for (const p of plan) {
    if (!p.order.direct || !p.buyer || p.status === 'old' || p.status === 'none') continue;
    const due = p.rows.filter((r) => toShipKind(r) === 'due'), marked = !due.length;
    const items = marked ? p.rows.filter((r) => toShipKind(r) === 'paid') : due;
    if (!items.length || (!marked && p.status !== 'diff')) continue;
    const from = Math.min(...items.map((r) => r.day));
    if (from < first) continue;
    const mine = pays.filter((x) => x.user === p.buyer && x.day >= from).sort((a, b) => a.day - b.day);
    const all = p.share ? p.share.all : items; // two checkouts for one payment are counted together
    const theirs = rows.filter((r) => r.user === p.buyer && !all.includes(r));
    const key = (r) => `${r.sheet} ${r.tab} ${r.row}`, own = new Set(all.map(key)), others = book.filter((r) => r.user === p.buyer && !own.has(key(r)));
    // Matched by date; money already used for other items of this buyer (rows marked PAID, and DPs) does not count.
    const full = tsRound(all.reduce((t, r) => t + toShipNet(r), 0)), book1 = toShipLedger(p.buyer, all, others, pays, false);
    const got = marked ? tsRound(book1.got + book1.maybe + book1.spare) : tsRound(book1.got + book1.spare);
    const less = mine.length ? toShipLess(all.filter((r) => !r.ded && (marked || /\bPF\b/i.test(r.mop))), tsRound(full - got), offs) : null;
    const gap = less ? tsRound(full - got) : 0, off = marked ? gap : 0, owed = tsRound(full - off), left = tsRound(owed - got);
    const used = tsRound(tsSum(mine) - got - (marked ? 0 : book1.maybe));
    if (marked) {
      p.pay = left > 0 ? { text: `Marked PAID in the sheet. GCASH tab: ${pesoX(got)} of ${pesoX(owed)} found`, cls: 'amberText' } : { text: left < 0 ? 'PAID' : off ? `PAID, exact with the ${pesoX(off)} PF discount` : 'PAID, exact amount', cls: 'okText' };
      if (left > 0 || off) p.quiet = false;
      if ((left > 0 || off) && p.status === 'ship') p.status = 'look';
      if (off) p.note = `${p.note} The PF discount is not in DEDUCTION yet. Type it there so your income is right.`.trim();
      continue;
    }
    const say = (text) => { p.note = `${p.note} ${text}`.trim(); };
    const count = plural(all.length, 'item'), since = toShipWhen(new Date(from), false);
    if (!mine.length) {
      p.pay = { text: 'NO PAYMENT FOUND', cls: 'pinkText' };
      say(`No payment from this username in the GCASH tab since ${since}. The ${count} cost ${pesoX(owed)}.`);
      continue;
    }
    const list = `${mine.map((x) => `${toShipWhen(new Date(x.day), false)} ${pesoX(x.amount)}`).join(', ')}${used > 0 ? `, less ${pesoX(used)} for items already paid` : ''}`;
    if (left > 0 && tsRound(left - book1.maybe) <= 0) {
      p.pay = { text: 'Payment found, check it', cls: 'amberText' };
      say(`GCASH tab: ${tsPayEarly(book1.early)} Check what it is for.`);
      continue;
    }
    if (left > 0) {
      p.pay = { text: `${pesoX(left)} SHORT`, cls: 'pinkText' };
      say(`GCASH tab: ${pesoX(got)} of ${pesoX(owed)} received (${list}).${gap ? ' If this is the PF discount, type it in DEDUCTION, then click Check again.' : ''}`);
      continue;
    }
    const text = `GCASH tab: ${pesoX(got)} received for ${count}, ${pesoX(owed)} (${list}).`;
    const older = others.filter((r) => r.day < from && !r.order && toShipKind(r) === 'due');
    const same = plan.some((x) => x !== p && x.order.direct && x.buyer === p.buyer && x.rows.some((r) => items.includes(r)));
    if (older.length || same || /buyers fit this name/.test(p.note)) {
      p.pay = { text: 'Payment found, check it', cls: 'amberText' };
      say(`${text}${older.length ? ` But this buyer also has ${plural(older.length, 'older unpaid item')} (${pesoX(tsSum(older))}). Check what the payment is for.` : ''}${same ? ' This buyer has another checkout like this. Check which items each one is for.' : ''}`);
      continue;
    }
    if (-left > TOSHIP_EXTRA_OK) {
      p.pay = { text: 'Payment found, check it', cls: 'amberText' };
      say(`${text} ${pesoX(-left)} more than the price, so it may be for something else. Check what the payment is for.`);
      continue;
    }
    p.pay = { text: `PAID, ${left < 0 ? `${pesoX(-left)} extra` : 'exact amount'}`, cls: 'okText' };
    p.status = 'gcash';
    p.note = `${p.note.startsWith('Checked out with another account') ? `${p.note.split(/(?<=cell\.|order\.) /)[0]} ` : ''}${text}`;
    // The rest of the parcel gets the ORDER ID too: free items and items already marked PAID of the same live.
    const days = new Set(items.map((r) => r.day));
    const extra = theirs.filter((r) => days.has(r.day) && !r.order && ['free', 'paid'].includes(toShipKind(r)) && !plan.some((x) => x !== p && x.fill.includes(r)));
    p.rows = [...items, ...extra.filter((r) => !p.rows.includes(r))];
    p.fill = [...items, ...extra];
    if (p.share) p.note += ` ${p.share.count} checkouts, this one for ${plural(items.length, 'item')}.`;
  }
}

/**
 * A normal checkout by a buyer who also sent GCash: money in the GCASH tab that no item in the sheet uses yet means a part
 * was paid already, so a checkout of the full price is too much and one of the balance looks too small. Both get a note.
 * When the payment and the checkout are together exactly what the buyer owes, the checkout is right: it only needs a tick.
 */
function toShipPartPaid(plan, rows, pays, book = rows) {
  const first = pays.reduce((t, x) => Math.min(t, x.day), Infinity);
  for (const p of plan) {
    if (p.order.direct || !p.buyer || !p.rows.length || !['ok', 'look', 'fill', 'part', 'diff'].includes(p.status)) continue;
    const from = Math.min(...p.rows.map((r) => r.day));
    if (from < first) continue;
    const theirs = rows.filter((r) => r.user === p.buyer);
    // Rows a small checkout of this buyer is about to mark PAID count as paid already.
    const soon = new Set(plan.filter((x) => x.status === 'gcash' && x.buyer === p.buyer).flatMap((x) => x.fill));
    const key = (r) => `${r.sheet} ${r.tab} ${r.row}`, now = new Set([...soon].map(key));
    const past = book.filter((r) => r.user === p.buyer).map((r) => (now.has(key(r)) ? { ...r, mop: 'GCASH', paid: 'YES' } : r));
    // Nothing is asked about here (price 0): what is left of the payments since the oldest item of this checkout.
    const got = toShipLedger(p.buyer, p.rows.map((r) => ({ ...r, amount: 0, ded: 0, dp: 0 })), past, pays).spare;
    if (got <= 0) continue;
    p.partPaid = true;
    const open = theirs.filter((r) => !soon.has(r) && toShipKind(r) === 'due' && r.day >= from && (p.rows.includes(r) || !r.order));
    const owed = tsRound(open.reduce((t, r) => t + toShipNet(r), 0));
    const text = `GCASH tab: ${pesoX(got)} from this buyer is not used for any item yet.`;
    const exact = tsSame(got + p.order.total, owed) && open.length;
    const blank = open.filter((r) => !r.order);
    if (exact && p.status === 'diff' && !/buyers fit this name/.test(p.note) && !plan.some((x) => x !== p && x.fill.some((r) => open.includes(r)))) {
      open.forEach((r) => { r.part = true; }); // COD in MOP would say the rider collects the full price
      const other = p.note.startsWith('Checked out with another account') ? `${p.note.split(/(?<=cell\.|order\.|\)\.) /)[0]} ` : '';
      p.note = `${other}GCASH tab: ${pesoX(got)} already received. This checkout is the rest of ${pesoX(owed)}.${blank.length ? ' Tick it to put the Order ID in the sheet.' : ''}`;
      Object.assign(p, { status: blank.length ? 'part' : 'ok', rows: [...new Set([...p.rows, ...open])], fill: blank, sheet: p.order.total, diff: 0 });
      continue;
    }
    p.note = `${p.note} ${text} ${exact ? `With this checkout that is the full ${pesoX(owed)}.` : 'Check if a part was already paid.'}`.trim();
    if (p.status === 'ok') p.status = 'look';
    if (p.status === 'fill') p.status = 'part';
  }
}

/** The hour (0 to 23) of "2:23 PM", or undefined when the time is not known. */
const tsHour = (time) => { const m = String(time || '').match(/^(\d{1,2}):\d{2}(?::\d{2})?\s*([AP])M$/i); return m ? (m[1] % 12) + (/p/i.test(m[2]) ? 12 : 0) : undefined; };

/** The payments in the GCASH tab of each month sheet read, and of this month. A tab that cannot be read only leaves out the remark. */
async function toShipPays(rows) {
  const sheets = new Set([...rows.map((r) => r.sheet), codsSheetFor(codsYmd(new Date()).slice(0, 7))].filter(Boolean));
  const all = []; // every row of the GCASH tab, for Needs checking (needs-check.js)
  let whole = true; // false with an older app server
  const lists = await Promise.all([...sheets].map((id) => fetch(`/api/sheet/gcash?id=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : {})).then((d) => { if (d.all) all.push(...d.all.map((x) => ({ ...x, user: handleKey(x.user), day: new Date(`${x.date}T00:00`).getTime() }))); else whole = false; return d.rows || []; }).catch(() => [])));
  const pays = lists.flat().map((x) => { const [y, m, d] = x.date.split('-').map(Number); return { user: handleKey(x.username), day: new Date(y, m - 1, d).getTime(), hour: tsHour(x.time), amount: tsNum(x.amount) }; });
  if (whole) pays.all = all;
  return pays;
}

/* ---------- reading the sheet ---------- */

const tsDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Every row of the daily tabs around the orders, from each month's own sheet. */
async function toShipRows(orders) {
  const days = orders.filter((o) => o.created).map((o) => tsDay(liveDayStart(o.created)));
  if (!days.length) throw new Error('The orders in this file have no created time.');
  const first = new Date(Math.min(...days));
  first.setDate(first.getDate() - TOSHIP_BACK_DAYS);
  return toShipTabRows(first, Math.max(...days));
}

/** Every row of the daily tabs from one day to another (last is a time). */
async function toShipTabRows(d, last) {
  const byMonth = new Map();
  for (; d.getTime() <= last; d.setDate(d.getDate() + 1)) {
    const key = codsYmd(d).slice(0, 7);
    if (!byMonth.has(key)) byMonth.set(key, new Map());
    byMonth.get(key).set(`${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`, d.getTime());
  }
  const rows = [], failed = [];
  for (const [key, tabs] of byMonth) {
    // Tab names have no year: a month from almost a year ago would read this year's tabs.
    if (Math.max(...tabs.values()) < Date.now() - 300 * 86400000) continue;
    const sheet = codsSheetFor(key);
    if (!sheet) { failed.push(`${key} (no sheet link)`); continue; }
    const res = await fetch(`/api/sheet/orderrows?id=${encodeURIComponent(sheet)}&tabs=${encodeURIComponent([...tabs.keys()].join(','))}`);
    if (res.status === 404) throw new Error('Close the app and open it again first (the app server is still the old one).');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not read the sheet.');
    failed.push(...data.failed);
    TOSHIP.oldServer = data.version !== TOSHIP_SERVER;
    for (const r of data.rows) {
      rows.push({ ...r, sheet, day: tabs.get(r.tab), user: handleKey(r.username), amount: tsNum(r.amount), dp: tsNum(r.dp), ded: tsNum(r.ded) });
    }
  }
  if (!rows.length) throw new Error('No daily tabs could be read for these days.');
  return { rows, failed };
}

/** Adds the seller's notes on the USERNAME cells to the rows (r.note). False when there are none to use: an older script, no link. */
async function toShipReadNotes(rows) {
  if (!String(S.sheetWriteUrl || '').trim()) return false;
  let found = false;
  for (const sheet of new Set(rows.map((r) => r.sheet))) {
    const mine = rows.filter((r) => r.sheet === sheet), tabs = [...new Set(mine.sort((a, b) => b.day - a.day).map((r) => r.tab))].slice(0, 20);
    const data = await fetch('/api/sheet/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: S.sheetWriteUrl, sheet, tabs, open: true }) }).then((r) => r.json()).catch(() => ({}));
    for (const n of data.open || []) {
      const row = mine.find((r) => r.tab === n.tab && r.row === n.row && r.user === handleKey(n.username));
      if (row) { row.note = n.note; found = true; }
    }
  }
  return found;
}

/* ---------- not checked out yet ---------- */

const TOSHIP_PENDING_DAYS = 30;
// The small listings for paid items in the TikTok basket, by how many paid items the buyer has.
const TOSHIP_BASKETS = [[1, 3], [4, 6], [7, 10]];
const TOSHIP_BASKET_MAX = TOSHIP_BASKETS[TOSHIP_BASKETS.length - 1][1];
/** The checkouts a buyer needs for this many paid items: 5 → ['4-6'], 12 → ['7-10', '1-3'] (the biggest basket first, then the rest). */
function toShipBaskets(count) {
  const out = [];
  for (let n = count; n > 0; n -= TOSHIP_BASKET_MAX) out.push((TOSHIP_BASKETS.find(([, max]) => n <= max) || TOSHIP_BASKETS[TOSHIP_BASKETS.length - 1]).join('-'));
  return out;
}
var TSPEND = { list: null, taken: 0, failed: [], error: '', opened: new Set(), turn: 0, dates: new Set(), older: false, early: 0, jjPick: new Map(), jjBusy: false, jjSaid: '', jjUndo: null };
// The time to check out: until 2:00 PM of the day after the live (its daily tab). After it, a new miner with no checkout can be marked JJ.
const TOSHIP_CO_HOUR = 14;
const toShipDeadline = (day) => { const d = new Date(day); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, TOSHIP_CO_HOUR).getTime(); };
// Buyers the seller said are old buyers ("Old buyer" button), kept on this laptop. They are never listed as new miners again.
const TSOLD_KEY = 'mymp_tiktok_toship_old';
var TSOLD = new Set(load(TSOLD_KEY, null) || []);
// Old buyers the seller still wants to be able to mark JJ ("Can be JJ" button).
const TSCANJJ_KEY = 'mymp_tiktok_toship_canjj';
var TSCANJJ = new Set(load(TSCANJJ_KEY, null) || []);
var TSPAST = { users: null, names: null, at: 0, failed: 0, error: '' };

/** A row that was checked out or paid once. An order that ended as JJ or CANCELLED does not count, an RTS does. */
function toShipDid(r) {
  const words = `${r.order || ''} ${r.mop || ''} ${r.paid || ''} ${r.done || ''}`;
  if (/\bRTS\b/i.test(words)) return true;
  return !/\b(JJ|CANCELL?ED)\b/i.test(words) && (/\bYES\b/i.test(`${r.paid || ''} ${r.done || ''}`) || /\b(COD|PERSONAL|LALAMOVE)\b/i.test(words) || /\d{15}/.test(r.order || ''));
}

/** Everyone who checked out or paid in any daily tab the app can read (TSPAST.users). Kept for 15 minutes. */
async function toShipPast() {
  if (TSPAST.users && !TSPAST.failed && Date.now() - TSPAST.at < 15 * 60000) return;
  Object.assign(TSPAST, { users: null, names: null, failed: 0, error: '' });
  try {
    if (typeof salesMonthsParam === 'function') {
      const res = await fetch(`/api/sheet/buyers?months=${encodeURIComponent(salesMonthsParam())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const list = Object.entries(data.buyers);
      if (list.length && !('co' in list[0][1])) { TSPAST.error = 'Close the app and open it again to see which new miners can be marked JJ.'; return; }
      Object.assign(TSPAST, { users: new Set(list.filter(([k, b]) => k[0] === '@' && b.co).map(([k]) => handleKey(k))), names: new Map(list.filter(([k, b]) => k.startsWith('name:') && b.co).map(([k, b]) => [k.slice(5), b.tabs])), failed: data.failed || 0, at: Date.now() });
    } else {
      const last = tsDay(liveDayStart(new Date())), first = new Date(last);
      first.setDate(first.getDate() - 61);
      const { rows, failed } = await toShipTabRows(first, last);
      const did = rows.filter(toShipDid), names = new Map();
      did.forEach((r) => { const n = toShipName(r); if (n) names.set(n, [...new Set([...(names.get(n) || []), r.tab])]); });
      Object.assign(TSPAST, { users: new Set(did.map((r) => r.user)), names, failed: failed.length, at: Date.now() });
    }
  } catch { TSPAST.error = 'Could not read the older daily tabs, so new miners are not separated right now. Click Check again or open this window again.'; }
}

const toShipName = (r) => String(r.name || '').trim().toLowerCase();

/** Every order in the Orders exports on this laptop (this window and Pending COD): { id, buyer, day, cancelled }. */
function toShipExports() {
  const out = new Map();
  const ship = typeof shipData === 'function' ? shipData().orders : {};
  for (const o of Object.values(ship)) {
    if (!o.user || !o.created) continue;
    const reason = `${o.cancelReason || ''}`, off = /cancel/i.test(`${o.status || ''} ${o.cancelType || ''}`) && !/deliver|collection/i.test(reason); // not received by the buyer = an RTS, so it counts as a checkout
    out.set(o.id, { id: o.id, buyer: o.user.replace(/^@+/, ''), day: new Date(`${o.created}T00:00`).getTime(), cancelled: off });
  }
  for (const o of Object.values(toShipSaved()).flatMap((up) => up.orders)) if (o.created) out.set(o.id, { id: o.id, buyer: o.buyer, day: o.created.getTime(), cancelled: false });
  return [...out.values()];
}

/**
 * Did this buyer buy before, even if no daily tab has the username? { old } says why, { hint } is only something to check first.
 * Older daily tabs have rows with only a name, and some orders of the exports were never in the sheet.
 */
function toShipBefore(b, exported) {
  if (TSOLD.has(b.user)) return { old: 'Old buyer: you said so.' };
  if (TSCANJJ.has(b.user)) return { hint: 'Bought before, but you said this buyer can be JJ.' };
  const first = Math.min(...b.rows.map((r) => r.day));
  const orders = exported.filter((o) => o.day < first && toShipFits(o.buyer, b.user)).sort((x, y) => y.day - x.day);
  const show = (o) => `order ${o.id} of ${toShipWhen(new Date(o.day), false)}`;
  const real = orders.find((o) => !o.cancelled && !toShipVague(o.buyer));
  if (real) return { old: `Old buyer: ${show(real)}.` };
  const names = TSPAST.names || new Map(), live = (tabs) => `daily tab ${tabs[tabs.length - 1]}`;
  if (names.has(b.user)) return { old: `Old buyer: same name in ${live(names.get(b.user))}.` };
  const same = b.rows.map(toShipName).find((n) => names.has(n));
  if (same) return { hint: `Same TikTok name as an older buyer (${live(names.get(same))}). Check first.` };
  if (orders.length) return { hint: orders[0].cancelled ? `Had a cancelled ${show(orders[0])}.` : `Can be the buyer of ${show(orders[0])}. Check first.` };
  return {};
}

/** The seller says who is an old buyer (or takes it back). Kept, so the app does not ask again. */
function toShipSayOld(b, old) {
  (old ? TSOLD : TSCANJJ).add(b.user); (old ? TSCANJJ : TSOLD).delete(b.user);
  store(TSOLD_KEY, [...TSOLD]);
  store(TSCANJJ_KEY, [...TSCANJJ]);
  TSPEND.jjPick.delete(b.user);
  if (!old) { TSPEND.opened.add('jj'); loadToShipPending(); return; }
  Object.assign(b, { group: 'due', wait: false, old: true, note: 'Old buyer: you said so.' });
  renderToShipPending();
}

/**
 * Takes the new miners out of "Not fully paid yet": never checked out or paid in any daily tab, no payment in the GCASH tab, no DP, mined on TikTok,
 * no order in the uploads that can be theirs, and past the time to check out. They get the group 'jj'.
 */
function toShipNewMiners(list, rows, pays) {
  if (!TSPAST.users) return;
  const did = new Set(rows.filter(toShipDid).map((r) => r.user)), sent = new Set(pays.map((x) => x.user));
  const others = new Map(TOSHIP.plan.map((p) => [p.order.id, p.buyer])), exported = toShipExports();
  for (const b of list) {
    if (b.group !== 'due' || b.rows.some((r) => /FACEBOOK/i.test(r.source)) || b.got > 0 || b.paid.length || b.rows.some((r) => r.dp > 0) || sent.has(b.user) || did.has(b.user) || TSPAST.users.has(b.user)) continue;
    const order = TOSHIP.orders.find((o) => (!others.get(o.id) || others.get(o.id) === b.user) && toShipFits(o.buyer, b.user));
    if (order) { b.note = `New miner, but an order in your uploads can be theirs (${order.id}).`; continue; }
    const before = toShipBefore(b, exported);
    if (before.old) { b.old = true; b.note = before.old; continue; }
    const till = Math.max(...b.rows.map((r) => toShipDeadline(r.day)));
    b.till = till;
    // Not past the time yet: only with the new miners once the seller asks to see them early.
    b.wait = Date.now() < till;
    if (!b.wait || till <= TSPEND.early || TSCANJJ.has(b.user)) b.group = 'jj';
    b.pf = b.rows.some((r) => /\bPF\b/i.test(r.mop));
    b.note = [before.hint, b.wait ? `New miner. Can still check out until ${toShipWhen(new Date(till))}.` : '', b.pf ? 'PF: said they will pay you by GCash, but no payment yet. Ask them first.' : ''].filter(Boolean).join(' ');
  }
}
/** Is this new miner ticked? Never by itself: the seller confirms every username before it is marked JJ. */
const toShipTicked = (b) => TSPEND.jjPick.get(b.user) === true;
/** The accounts with no upload since the last time to check out of these buyers: they may have checked out there. */
const toShipStale = (list) => { const till = Math.min(Math.max(...list.map((b) => b.till)), Date.now() - 30 * 60000); // before the time to check out: an upload of the last 30 minutes
  return INC_ACCOUNTS.filter((a) => !(toShipSaved()[a]?.at >= till)).map(incAcctName); };

/** Shows the new miners who can still check out with the other new miners, or hides them again. Only for the lives there are now, not the next one. */
function showToShipEarly() {
  const waiting = tsPendShown().filter((b) => b.wait), show = !waiting.some((b) => b.group === 'jj');
  TSPEND.early = show ? Math.max(...waiting.map((b) => b.till)) : 0;
  TSPEND.list.filter((b) => b.wait).forEach((b) => { b.group = b.till <= TSPEND.early ? 'jj' : 'due'; if (!show) TSPEND.jjPick.delete(b.user); });
  if (show) TSPEND.opened.add('jj');
  renderToShipPending();
}

/** Marks the ticked new miners JJ in the sheet, or takes the last marking back (undo). Every row is checked by the sheet script first. */
async function markToShipJj(undo) {
  if (TSPEND.jjBusy) return;
  const items = undo ? TSPEND.jjUndo : tsPendShown().filter((b) => b.group === 'jj' && toShipTicked(b)).flatMap((b) => b.rows.map((r) => ({ sheet: r.sheet, tab: r.tab, row: r.row, who: r.user, amount: r.amount, mop: r.mop })));
  if (!items?.length) return;
  if (!String(S.sheetWriteUrl || '').trim()) { TSPEND.jjSaid = 'Not saved: add the Daily tab script link in Settings first.'; renderToShipPending(); return; }
  Object.assign(TSPEND, { jjBusy: true, jjSaid: undo ? 'Taking the JJ back…' : 'Marking JJ in the Google Sheet…' });
  renderToShipPending();
  const done = [];
  let error = '';
  try {
    for (const sheet of new Set(items.map((x) => x.sheet))) {
      const mine = items.filter((x) => x.sheet === sheet);
      for (let i = 0; i < mine.length; i += 200) {
        const part = mine.slice(i, i + 200);
        const res = await fetch('/api/sheet/jj', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: S.sheetWriteUrl, sheet, undo, changes: part }) });
        if (res.status === 404) { error = 'close the app and open it again first.'; break; }
        const body = await res.json();
        if (!body.ok) { error = /Missing tab/i.test(body.error || '') ? 'the Google Sheet script needs its update first.' : body.error || 'Google did not accept the change.'; continue; }
        const skipped = new Set(body.skipped || []);
        done.push(...part.filter((x) => !skipped.has(`${x.tab}-${x.row}`)));
      }
    }
  } catch { error = 'the app server did not answer.'; }
  const skipped = items.length - done.length, buyers = plural(new Set(done.map((x) => x.who)).size, 'buyer');
  TSPEND.jjBusy = false;
  if (done.length) { TSPEND.jjUndo = undo ? null : done; toast('Google Sheet updated', undo ? `JJ taken back: ${buyers}` : `Marked JJ: ${buyers}`); }
  TSPEND.jjSaid = [done.length ? `${undo ? 'JJ taken back' : 'Marked JJ in the sheet'}: ${buyers}, ${plural(done.length, 'item')}.` : '', error ? `Not saved: ${error}` : skipped ? `${plural(skipped, 'item')} skipped, because the row was moved or changed in the sheet.` : ''].filter(Boolean).join(' ');
  if (done.length || skipped) await loadToShipPending(); else renderToShipPending();
}

/**
 * The buyers with items that have no ORDER ID yet: [{ user, group, rows, paid, free, due, owed, got, note }], the oldest live first.
 *   group: 'jj' new miners who can be marked JJ (toShipNewMiners) · '1-3' '4-6' '7-10' 'more' all paid, by how many · 'check' a payment that may be for something else · 'due' something is still to pay · 'free' only free items
 * covered: the rows an uploaded order is already for (they are in the results above).
 */
function toShipPending(rows, pays, covered) {
  const key = (r) => `${r.sheet} ${r.tab} ${r.row}`;
  const waiting = rows.filter((r) => r.user && !r.order && !String(r.done || '').trim() && toShipKind(r) !== 'void');
  const open = waiting.filter((r) => !covered.has(key(r)));
  const list = [...new Set(open.map((r) => r.user))].map((user) => {
    const mine = open.filter((r) => r.user === user).sort((a, b) => a.day - b.day);
    const of = (k) => mine.filter((r) => toShipKind(r) === k);
    const due = of('due'), paid = of('paid'), free = of('free');
    const owed = tsRound(due.reduce((t, r) => t + toShipNet(r), 0));
    // GCash is matched by date, less what other items already used. A DP was sent by GCash too, so it is not added on top.
    const own = new Set(due), pay = due.length ? toShipLedger(user, due, rows.filter((r) => r.user === user && !own.has(r)), pays) : { got: 0, maybe: 0, spare: 0, used: [], list: [], early: [] };
    const got = pay.got, left = tsRound(owed - got), full = left <= 0, count = paid.length + due.length;
    const rival = due.length ? waiting.filter((r) => r.user === user && covered.has(key(r)) && toShipKind(r) === 'due') : [];
    // Money that cannot be tied to these items only is never called paid.
    const check = due.length > 0 && ((!full && tsRound(left - pay.maybe) <= 0) || (full && (pay.spare > TOSHIP_EXTRA_OK || (rival.length > 0 && pay.list.length > 0)))), all = full && !check;
    const baskets = toShipBaskets(count), name = baskets.length > 1 ? 'more' : baskets[0];
    const notes = [];
    if (due.length && full) notes.push(`${pay.list.length ? `GCASH tab: ${tsPayList(pay.list)}. ` : ''}The full ${pesoX(owed)} ${pay.list.length ? 'is there' : 'is in DP'}, but not marked PAID yet.`);
    if (full && pay.spare > TOSHIP_EXTRA_OK) notes.push(`${pesoX(pay.spare)} more than the price, so it may be for something else. Check what it is for.`);
    if (full && check && rival.length) notes.push('This buyer also has a checkout in the lines above. Check which items were paid.');
    if (!full && pay.early.length) notes.push(`${tsPayEarly(pay.early)} Not counted.`);
    if (!full && got > 0) notes.push(`${pesoX(got)} of ${pesoX(owed)} received.`);
    if (!all && paid.length) notes.push(`${plural(paid.length, 'item')} already paid.`);
    if (!full && pay.used.length) notes.push(`Payments already used (items marked PAID, or DP): ${tsPayList(pay.used)}.`);
    if (!all && (got > 0 || paid.length)) notes.push(`Once all is paid: ${baskets.join(' + ')} basket.`);
    return { user, group: !count ? 'free' : check ? 'check' : all ? name : 'due', rows: mine, paid, free, due, owed, got, left: Math.max(left, 0), baskets, note: notes.join(' ') };
  });
  return { list: list.sort((a, b) => a.rows[0].day - b.rows[0].day || a.user.localeCompare(b.user)), taken: waiting.length - open.length };
}

/** Reads the last 30 days of daily tabs and shows who has not checked out yet. Only reads, never writes. */
async function loadToShipPending() {
  const turn = ++TSPEND.turn;
  renderToShipPending('Reading your daily tabs…');
  try {
    const today = tsDay(liveDayStart(new Date())), first = new Date(today);
    first.setDate(first.getDate() - TOSHIP_PENDING_DAYS);
    const { rows, failed } = await toShipTabRows(first, today);
    const [pays] = await Promise.all([toShipPays(rows), toShipPast()]);
    if (turn !== TSPEND.turn) return;
    const covered = new Set(TOSHIP.plan.flatMap((p) => [...p.rows, ...p.fill]).filter((r) => !r.order).map((r) => `${r.sheet} ${r.tab} ${r.row}`));
    const next = toShipPending(rows, pays, covered);
    toShipNewMiners(next.list, rows, pays);
    Object.assign(TSPEND, next, { failed, error: '' });
    if (typeof needsCheck === 'function') needsCheck(rows, pays);
    const days = new Set(next.list.flatMap((b) => b.rows.map((r) => r.day)));
    TSPEND.dates.forEach((d) => { if (!days.has(d)) TSPEND.dates.delete(d); });
  } catch (err) {
    if (turn !== TSPEND.turn) return;
    TSPEND.list = null;
    TSPEND.error = `Could not read who has not checked out yet: ${err.message || err}`;
  }
  renderToShipPending();
}

const TSPEND_GROUPS = [
  ['jj', 'New miners who did not check out', 'pinkText', `First-time buyers: no checkout and no payment found before. Bought before? Click Old buyer and the app remembers it. They show here after ${TOSHIP_CO_HOUR % 12 || 12}:00 ${TOSHIP_CO_HOUR < 12 ? 'AM' : 'PM'} the day after the live. Nobody is marked JJ until you tick the username.`],
  ...TOSHIP_BASKETS.map(([a, b]) => [`${a}-${b}`, `Paid, ${a}-${b} items basket`, 'okText', `All paid. Tell them to check out the listing for ${a}-${b} paid items.`]),
  ['more', `Paid, more than ${TOSHIP_BASKET_MAX} items: 2 or more checkouts`, 'okText', 'All paid, but too many for one basket. The Basket column says which listings to check out.'],
  ['check', 'Payment found, check it first', 'amberText', 'There is a GCash payment, but it may be for other items. Check it before they check out.'],
  ['due', 'Not fully paid yet', 'pinkText', 'No paid basket yet. They pay you first, or check out the items on TikTok at the normal price.'],
  ['free', 'Free items only', 'dim', 'They only have free items waiting. No price to pay.'],
];
/** The dates picked above the list (the live days). None picked = every date. */
const tsPendIn = (r) => !TSPEND.dates.size || TSPEND.dates.has(r.day);
/** The buyers with an item from a picked date. Each keeps all their items, because the basket and the amount to pay count them all. */
const tsPendShown = () => (TSPEND.list || []).filter((b) => b.rows.some(tsPendIn));
/** The items of these buyers, only from the picked dates. */
const tsPendItems = (list) => list.reduce((t, b) => t + b.rows.filter(tsPendIn).length, 0);
const tsPendDates = () => [...TSPEND.dates].sort((a, b) => b - a).map((d) => toShipWhen(new Date(d), false)).join(', ');
const TSPEND_DATES = 6; // the newest dates always show, the rest after a click on "Older dates"

/** One button per live date that still has items, the newest first. More than one can be picked. */
function tsPendDateBar() {
  const { dates } = TSPEND, count = new Map();
  TSPEND.list.forEach((b) => b.rows.forEach((r) => count.set(r.day, (count.get(r.day) || 0) + 1)));
  const days = [...count.keys()].sort((a, b) => b - a);
  if (days.length < 2) return '';
  const pick = (text, on, title, onclick) => el('button', { type: 'button', class: `chipBtn${on ? ' cyan' : ''}`, 'aria-pressed': String(on), title, text, onclick: () => { onclick(); renderToShipPending(); } });
  const shown = days.filter((d, i) => i < TSPEND_DATES || TSPEND.older || dates.has(d));
  return el('div', { class: 'row wrap', style: 'margin:4px 0 10px', role: 'group', 'aria-label': 'Live dates' },
    el('span', { class: 'tiny dim', text: 'Live date:' }),
    pick('All dates', !dates.size, 'Show every date', () => dates.clear()),
    ...shown.map((d) => pick(`${toShipWhen(new Date(d), false)} (${count.get(d)})`, dates.has(d), `${plural(count.get(d), 'item')} not checked out from this live. You can pick more than one date.`, () => { if (!dates.delete(d)) dates.add(d); })),
    days.length > TSPEND_DATES ? pick(TSPEND.older ? 'Hide older dates' : 'Older dates', false, 'Lives before these', () => { TSPEND.older = !TSPEND.older; }) : '');
}

function renderToShipPending(loading = '') {
  const box = $('toShipPending'), { opened } = TSPEND, list = TSPEND.list && tsPendShown();
  const saved = toShipSaved();
  const none = INC_ACCOUNTS.filter((a) => !saved[a]).map(incAcctName);
  const head = el('div', { class: 'row between wrap' }, el('h3', { text: 'NOT CHECKED OUT YET', style: 'margin:0' }),
    list?.length ? el('button', { type: 'button', class: 'chipBtn', text: 'Copy this list', onclick: copyToShipPending }) : null);
  if (!list) { box.replaceChildren(head, el('p', { class: `tiny ${loading ? 'dim' : 'pinkText'}`, text: loading || TSPEND.error })); return; }
  const td = (text, cls = '') => el('td', { class: cls, text });
  const table = (group, rows) => {
    const jj = group === 'jj', due = group === 'due' || jj, more = group === 'more', heads = [...(jj ? [''] : []), 'Buyer', 'Live', 'Items', ...(more ? ['Basket'] : []), ...(due ? ['Still to pay'] : ['Paid']), 'Note'];
    const wrap = el('div', { class: 'dashTableWrap' }, el('table', { class: 'dashTable incTable' },
      el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { class: ['Still to pay', 'Paid'].includes(h) ? 'num' : '', text: h })))),
      el('tbody', {}, ...rows.map((b) => el('tr', {}, ...(jj ? [el('td', {}, jjTick(b))] : []), td(`@${b.user}`), td([...new Set(b.rows.map((r) => r.tab))].join(', ')),
        td(tsPendCount(b)), ...(more ? [td(b.baskets.join(' + '))] : []),
        td(pesoX(due ? b.left : tsRound([...b.paid, ...b.due].reduce((t, r) => t + toShipNet(r), 0))), 'num'), el('td', { class: 'tiny tsNote' }, el('span', { text: jj && TSPEND.jjBusy && toShipTicked(b) ? 'You confirmed: marking JJ now…' : b.note }), oldBtn(b, jj)))))));
    return jj ? el('div', {}, (jjTop = jjBar(rows)), wrap) : wrap;
  };
  const oldBtn = (b, jj) => (jj || b.old ? el('button', { type: 'button', class: 'chipBtn sm', style: 'margin-left:8px', ...(TSPEND.jjBusy ? { disabled: '' } : {}), text: jj ? 'Old buyer' : 'Can be JJ', title: jj ? 'This buyer bought before: take them out of the new miners for good' : 'Put this buyer with the new miners, so you can tick and mark them JJ', onclick: () => toShipSayOld(b, jj) }) : '');
  let jjTop = null; // only this part is drawn again after a tick, so the list stays where it was scrolled
  const jjTick = (b) => {
    const tick = el('input', { type: 'checkbox', 'aria-label': `Mark @${b.user} JJ`, onchange: (e) => { TSPEND.jjPick.set(b.user, e.target.checked); const next = jjBar(list.filter((x) => x.group === 'jj')); jjTop.replaceWith(next); jjTop = next; } });
    tick.checked = toShipTicked(b); tick.disabled = TSPEND.jjBusy;
    return tick;
  };
  const jjBar = (rows) => {
    const chosen = rows.filter(toShipTicked), stale = toShipStale(rows), every = chosen.length === rows.length;
    const go = el('button', { type: 'button', class: 'chipBtn', text: `${TSPEND.jjBusy ? 'Please wait, marking' : 'Mark'} ${plural(chosen.length, 'buyer')} as JJ (${plural(chosen.reduce((t, b) => t + b.rows.length, 0), 'item')})`, onclick: () => markToShipJj(false) });
    const all = el('button', { type: 'button', class: 'chipBtn', text: every ? 'Untick all' : 'Tick all', onclick: () => { rows.forEach((b) => TSPEND.jjPick.set(b.user, !every)); renderToShipPending(); } });
    go.disabled = !chosen.length || TSPEND.jjBusy; all.disabled = TSPEND.jjBusy;
    return el('div', { style: 'padding:0 18px 14px' }, el('div', { class: 'row wrap' }, go, all),
      el('p', { class: 'tiny dim', style: 'margin:8px 0 0', text: 'Puts JJ in ORDER ID, MOP, PAID and DONE CO of their items, the same as you type it. Check each username first: only the ticked buyers are marked. You can undo it right after.' }),
      !TSPEND.jjBusy && stale.length ? el('p', { class: 'tiny amberText', style: 'margin:6px 0 0', text: `Before you tick: upload the newest file of ${stale.join(' and ')} first. Someone here may have checked out there.` }) : '',
      !TSPEND.jjBusy && TSPAST.failed ? el('p', { class: 'tiny amberText', style: 'margin:6px 0 0', text: `Before you tick: ${plural(TSPAST.failed, 'older daily tab')} could not be read, so someone here may be an old buyer.` }) : '');
  };
  const waiting = list.filter((b) => b.wait), early = waiting.some((b) => b.group === 'jj');
  const earlyBar = waiting.length ? el('div', { class: 'row wrap', style: 'margin:4px 0 10px' },
    el('button', { type: 'button', class: 'chipBtn', text: early ? `Hide the ${plural(waiting.length, 'new miner')} who can still check out` : `Show ${plural(waiting.length, 'new miner')} now, before the time is up`, onclick: showToShipEarly }),
    el('span', { class: 'tiny dim', text: early ? 'They are in the first line below. Tick only the ones you are sure of.' : 'To mark JJ without waiting. They can still check out until the time in their Note.' })) : '';
  box.replaceChildren(head, tsPendDateBar(), earlyBar,
    el('div', { class: 'tsHead' }, el('b', { text: plural(tsPendItems(list), 'item') }), el('span', { text: list.length ? `still with you, from ${plural(list.length, 'buyer')}${TSPEND.dates.size ? ` · live of ${tsPendDates()}` : ''}` : 'Everyone has checked out' }),
      el('small', { text: [TSPEND.dates.size ? 'Only buyers with items from the picked dates. "2 of 5" means 2 of their 5 items are from these dates. The basket and the amount count all 5.' : '', `Items in your daily tabs of the last ${TOSHIP_PENDING_DAYS} days with no ORDER ID. Cancelled, JJ, RTS and PERSONAL are left out.`,
        TSPEND.taken ? `${plural(TSPEND.taken, 'item')} not counted because the checkout is in the lines above.` : '',
        TSPEND.failed.length ? `Could not read: ${TSPEND.failed.join(', ')}.` : ''].filter(Boolean).join(' ') }),
      none.length ? el('small', { class: 'amberText', text: `No upload yet for ${none.join(' and ')}. Buyers who checked out there still show here.` }) : el('small', { text: 'Upload the newest file of each account first, so buyers who already checked out do not show here.' })),
    TSPAST.error ? el('p', { class: 'tiny amberText', text: TSPAST.error }) : '',
    TSPEND.jjSaid ? el('div', { class: 'row wrap' }, el('p', { class: `tiny ${/Not saved|skipped/.test(TSPEND.jjSaid) ? 'pinkText' : 'okText'}`, text: TSPEND.jjSaid }),
      TSPEND.jjUndo && !TSPEND.jjBusy ? el('button', { type: 'button', class: 'chipBtn sm', text: 'Undo', onclick: () => markToShipJj(true) }) : null) : '',
    list.length ? el('div', { class: 'tsGroups' }, ...TSPEND_GROUPS.map((g) => [...g, list.filter((b) => b.group === g[0])]).filter((g) => g[4].length).map(([group, title, color, help, rows]) => {
      const line = el('details', { class: 'tsGroup' }, el('summary', {}, el('b', { class: color, text: String(rows.length) }), el('span', { text: `${title} · ${plural(tsPendItems(rows), 'item')}` }, el('small', { text: help }))));
      const fill = () => { if (line.open && line.children.length === 1) line.append(table(group, rows)); };
      line.addEventListener('toggle', () => { if (line.open) opened.add(group); else opened.delete(group); fill(); });
      line.open = opened.has(group);
      fill();
      return line;
    })) : '');
}

/** "4" or "4 + 1 free"; with a date picked "2 of 4" when the buyer has items from other dates too. */
const tsPendCount = (b) => {
  const inside = b.rows.filter(tsPendIn).length;
  return inside < b.rows.length ? `${inside} of ${b.rows.length}${b.free.length ? ` (${b.free.length} free)` : ''}` : tsPendAll(b);
};
const tsPendAll = (b) => [b.paid.length + b.due.length || '', b.free.length ? `${b.free.length} free` : ''].filter(Boolean).join(' + ');

async function copyToShipPending() {
  const list = tsPendShown();
  const text = [`NOT CHECKED OUT YET${TSPEND.dates.size ? ` (live of ${tsPendDates()})` : ''}: ${plural(tsPendItems(list), 'item')}, ${plural(list.length, 'buyer')}`,
    ...TSPEND_GROUPS.flatMap(([group, title]) => {
      const rows = list.filter((b) => b.group === group);
      return rows.length ? ['', `${title.toUpperCase()}: ${plural(rows.length, 'buyer')}, ${plural(tsPendItems(rows), 'item')}`, ...rows.map((b) => `  @${b.user} · ${tsPendCount(b)}${group === 'more' ? ` · ${b.baskets.join(' + ')}` : ''}${b.left ? ` · ${pesoX(b.left)} to pay` : ''}`)] : [];
    })].join('\n');
  try { await navigator.clipboard.writeText(text); toast('List copied', 'Paste it in a chat or a note.'); } catch { toast('Could not copy', '', 'error'); }
}

/* ---------- the window ---------- */

// One line per result, in this order. Its orders show when the line is clicked.
const TOSHIP_GROUPS = [
  ['new', 'Order ID just put in the sheet', 'okText', 'The app filled these in for you just now. Nothing to do.'],
  ['diff', 'Not the same as the sheet', 'pinkText', 'The checkout is different from the sheet. The Note says what is wrong. Ask the buyer, or fix the sheet.'],
  ['none', 'Buyer not found', 'pinkText', 'Usually checked out with another account. In the sheet, put a note on the USERNAME cell of the one who mined, with the username that checked out. Then click Check again.'],
  ['gcash', 'Paid on GCash, not marked PAID yet', 'amberText', 'The GCASH tab has the full payment. Click Check again and the app puts in the Order ID, MOP = GCASH, PAID = YES and DONE CO = YES.'],
  ['part', 'Right amount, but see the note', 'amberText', 'Not filled in by itself. Read the note first. If it is right, tick the order and click the "Put Order IDs" button above.'],
  ['fill', 'Right amount, no Order ID yet', 'okText', 'The ORDER ID cell is still blank. Click Check again and the app fills it in.'],
  ['look', 'In the sheet, but something is still open', 'amberText', 'The Order ID is there, but the buyer still has unpaid or not checked out items, or the payment does not match. The Note says what.'],
  ['ship', 'Already paid, small checkout for shipping', 'okText', 'They paid you directly (like GCash), then checked out a small listing so the parcel can ship. Nothing to do.'],
  ['ok', 'Right amount, already in the sheet', 'okText', 'The amount is right and the Order ID is there. Nothing to do.'],
  ['old', 'Older than the sheet, not checked', 'dim', 'From before your first daily tab, so there is nothing to compare with. Nothing to do.'],
];
/** "Dec 21, 3:11 PM", with the year when it is not this year. */
const toShipWhen = (d, time = true) => (d ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }), ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }) : '');

/** "Nov 27 to Dec 24": the checkout dates of these orders. */
function toShipSpan(orders) {
  const times = orders.filter((o) => o.created).map((o) => o.created.getTime());
  if (!times.length) return '';
  const ends = [new Date(Math.min(...times)), new Date(Math.max(...times))];
  const years = ends[0].getFullYear() !== ends[1].getFullYear();
  const [a, b] = ends.map((d) => (years ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : toShipWhen(d, false)));
  return a === b ? a : `${a} to ${b}`;
}

/** What was checked out. The listing for items already paid direct has its own small price, not the price of the items. */
const toShipBought = (o) => (o.direct ? `Already paid (${pesoX(o.total)} listing)` : o.items.length > 1 || o.items[0].qty > 1 ? `${toShipItems(o)} = ${pesoX(o.total)}` : pesoX(o.total));
const toShipItems = (o) => o.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ''}${pesoX(i.price)}`).join(' + ');

/** Which upload is kept for each account, and when it was uploaded. */
function renderToShipSaved() {
  const saved = toShipSaved();
  $('toShipSaved').replaceChildren(...INC_ACCOUNTS.filter((a) => saved[a]).map((a) => el('span', { class: 'row tiny', title: saved[a].files.join(', ') },
    el('span', {}, el('b', { text: incAcctName(a) }), ` · ${plural(saved[a].orders.length, 'order')}${toShipSpan(saved[a].orders) ? ` checked out ${toShipSpan(saved[a].orders)}` : ''} · last upload ${new Date(saved[a].at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`),
    el('button', { type: 'button', class: 'chipBtn sm', text: 'Remove', 'aria-label': `Remove the saved upload of the ${incAcctName(a)}`, onclick: () => removeToShip(a) }))));
}

/** The button that writes, from what is ticked now. */
function renderToShipBar() {
  const writable = TOSHIP.plan.filter((p) => p.fill.length);
  const chosen = writable.filter((p) => TOSHIP.picked.has(p.order.id));
  const cells = chosen.reduce((t, p) => t + p.fill.length, 0);
  $('toShipBar').hidden = !TOSHIP.plan.length;
  const marks = TOSHIP.plan.reduce((t, p) => t + toShipMarks(p).filter((r) => !p.fill.includes(r)).length, 0);
  $('toShipSave').hidden = !writable.length && !marks;
  $('toShipSave').disabled = (!cells && !marks) || TOSHIP.busy;
  $('toShipSave').lastChild.textContent = writable.length ? `Put ${plural(chosen.length, 'Order ID')} in the sheet (${plural(cells, 'row')})` : `Put COD and DONE CO in the sheet (${plural(marks, 'row')})`;
}

/** The orders of one result, the newest checkout first. */
function toShipTable(status, list) {
  const { picked } = TOSHIP;
  const td = (text, cls = '') => el('td', { class: cls, text });
  const ticks = list.some((p) => p.fill.length), old = status === 'old', pay = list.some((p) => p.pay);
  const heads = [...(ticks ? [''] : []), 'Checkout date', 'Buyer', 'Order ID', ...(old ? [] : ['Live']), 'Checked out', ...(old ? [] : ['In the sheet', 'Difference', ...(pay ? ['Paid on GCash?'] : []), 'Note'])];
  const right = ['Checked out', 'In the sheet', 'Difference'];
  return el('div', { class: 'dashTableWrap' }, el('table', { class: 'dashTable incTable' },
    el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { class: right.includes(h) ? 'num' : '', text: h })))),
    el('tbody', {}, ...list.map((p) => {
      const tick = p.fill.length ? el('input', { type: 'checkbox', 'aria-label': `Put ${p.order.id} in the sheet`, onchange: (e) => { if (e.target.checked) picked.add(p.order.id); else picked.delete(p.order.id); renderToShipBar(); } }) : null;
      if (tick) { tick.checked = picked.has(p.order.id); tick.disabled = TOSHIP.busy; }
      const tabs = new Map([...p.rows].sort((a, b) => a.day - b.day).map((r) => [r.day, r.tab]));
      return el('tr', {},
        ...(ticks ? [el('td', {}, tick)] : []),
        td(toShipWhen(p.order.created)),
        td(p.buyer ? `@${p.buyer}` : `${p.order.buyer}${p.order.recipient ? ` (${p.order.recipient})` : ''}`),
        td(p.order.id, 'mono'),
        ...(old ? [] : [td([...tabs.values()].join(', '))]),
        td(toShipBought(p.order), 'num'),
        ...(old ? [] : [
          td(p.status === 'none' || (!p.buyer && !p.rows.length) ? '' : p.order.direct ? plural(p.rows.length, 'item') : pesoX(p.sheet), 'num'),
          td(p.diff && p.buyer ? `${p.diff > 0 ? '+' : ''}${pesoX(p.diff)}` : '', 'num pinkText'),
          ...(pay ? [td(p.pay?.text || '', p.pay?.cls || '')] : []),
          td(toShipWrong(p), 'tiny tsNote')]));
    }))));
}

/**
 * How much the uploaded orders are: { orders, buyers, items, free, blank }. A buyer with two orders counts once. Items = the sheet rows that have
 * the Order ID or are about to get it, free ones too; blank = orders with no such row yet. What was really packed is not known here.
 */
function toShipTotals(plan) {
  const list = plan.filter((p) => p.status !== 'old');
  const of = (p) => [...p.rows, ...(p.older || [])].filter((r) => toShipKind(r) !== 'void' && (r.order === p.order.id || p.fill.includes(r)));
  const rows = new Set(list.flatMap(of));
  return { orders: list.length, buyers: new Set(list.map((p) => p.buyer || p.order.buyer || p.order.id)).size, items: rows.size,
    free: [...rows].filter((r) => toShipKind(r) === 'free').length, blank: list.filter((p) => !of(p).length).length };
}
/** The three totals under "orders are right". */
function toShipTotalsBox(plan) {
  const t = toShipTotals(plan);
  const box = (count, word, title, help, warn) => el('div', { style: 'border:1px solid var(--line);border-radius:12px;padding:12px 16px' },
    el('b', { style: 'display:block;font-size:22px;font-weight:900;font-variant-numeric:tabular-nums', text: plural(count, word) }),
    el('span', { style: 'display:block;font-size:14px;font-weight:700', text: title }),
    el('small', { class: 'dim', style: 'display:block;margin-top:3px;font-size:13px;line-height:1.4', text: help }),
    warn ? el('small', { class: 'amberText', style: 'display:block;margin-top:3px;font-size:13px', text: warn }) : '');
  return el('div', { id: 'toShipTotals', style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin:4px 0 12px' },
    box(t.buyers, 'buyer', 'checked out', 'Each buyer is counted once, even with two or more orders.'),
    box(t.items, 'item', 'to pack', `Items in your sheet for these orders${t.free ? `, with ${t.free} free` : ', free items too'}.`, t.blank ? `Not counted: ${plural(t.blank, 'order')} with no items in the sheet yet.` : ''),
    box(t.orders, 'order', 'to arrange', 'Orders in the files you uploaded. Cancelled ones are left out.'));
}

function renderToShip() {
  const box = $('toShipBody');
  const { plan, opened } = TOSHIP;
  renderToShipSaved();
  renderToShipBar();
  if (!plan.length) { box.replaceChildren(); return; }
  const group = (p) => (TOSHIP.wrote.has(p.order.id) && ['ok', 'ship'].includes(p.status) ? 'new' : p.status);
  const of = (s) => plan.filter((p) => group(p) === s).sort((a, b) => (b.order.created || 0) - (a.order.created || 0) || a.buyer.localeCompare(b.buyer));
  const checked = plan.filter((p) => p.status !== 'old');
  const right = checked.filter((p) => ['ok', 'ship', 'fill', 'part', 'gcash'].includes(p.status)).length;
  const span = toShipSpan(TOSHIP.orders);
  box.replaceChildren(
    el('div', { class: 'tsHead' },
      el('b', { text: checked.length ? `${right} of ${plural(checked.length, 'order')}` : 'No orders to check' }),
      el('span', { text: checked.length ? 'are right' : 'All are older than the sheet' }),
      el('small', { text: [span ? `The upload covers checkouts from ${span}.` : '', TOSHIP.firstDay ? `Daily tabs read from ${toShipWhen(new Date(TOSHIP.firstDay), false)}.` : '', TOSHIP.skipped ? `${plural(TOSHIP.skipped, 'cancelled order')} left out.` : ''].filter(Boolean).join(' ') })),
    checked.length ? toShipTotalsBox(plan) : '',
    el('div', { class: 'tsGroups' }, ...TOSHIP_GROUPS.map(([status, title, color, help]) => [status, title, color, help, of(status)]).filter((g) => g[4].length).map(([status, title, color, help, list]) => {
      const group = el('details', { class: 'tsGroup' }, el('summary', {}, el('b', { class: color, text: String(list.length) }), el('span', { text: title }, el('small', { text: help }))));
      // The table is made only when the line is opened: a file can have hundreds of orders.
      const fill = () => { if (group.open && group.children.length === 1) group.append(toShipTable(status, list)); };
      group.addEventListener('toggle', () => { if (group.open) opened.add(status); else opened.delete(status); fill(); });
      group.open = opened.has(status);
      fill();
      return group;
    })));
}

function toShipSay(text, cls = 'dim') {
  $('toShipStatus').className = `tiny ${cls}`;
  $('toShipStatus').textContent = text;
}

/** Reads the daily tabs and compares again. Rows that are right and still blank are ticked; the others wait for you. */
async function checkToShip(done = '') {
  if (!TOSHIP.orders.length || TOSHIP.saving) return;
  const turn = ++TOSHIP.turn; // a newer upload or check replaces this one
  TOSHIP.busy = true;
  $('toShipAgain').disabled = true;
  renderToShip();
  toShipSay('Reading your daily tabs…');
  let say, write = false, noteNow = false;
  try {
    const { rows, failed } = await toShipRows(TOSHIP.orders);
    if (turn !== TOSHIP.turn) return;
    TOSHIP.firstDay = rows.reduce((t, r) => Math.min(t, r.day), Infinity);
    const plan = () => toShipPlan(TOSHIP.orders, rows, (d) => tsDay(liveDayStart(d)));
    TOSHIP.plan = plan();
    // Still not known who it is: maybe the seller wrote the other account as a note in the sheet.
    if (TOSHIP.plan.some((p) => p.status === 'none')) {
      const noted = await toShipReadNotes(rows);
      if (turn !== TOSHIP.turn) return;
      if (noted) TOSHIP.plan = plan();
    }
    if (TOSHIP.plan.some((p) => p.buyer && p.status !== 'old')) {
      const pays = await toShipPays(rows);
      if (turn !== TOSHIP.turn) return;
      // A late payment can be for a live of weeks ago, so the payments are matched with a longer list of lives.
      const back = new Date(TOSHIP.firstDay); back.setDate(back.getDate() - TOSHIP_PENDING_DAYS);
      const book = await toShipTabRows(back, tsDay(liveDayStart(new Date())));
      if (turn !== TOSHIP.turn) return;
      failed.push(...book.failed.filter((t) => !failed.includes(t)));
      toShipGcash(TOSHIP.plan, rows, pays, book.rows);
      toShipPartPaid(TOSHIP.plan, rows, pays, book.rows);
      toShipKept(TOSHIP.plan, book.rows);
    }
    TOSHIP.picked = new Set(TOSHIP.plan.filter((p) => ['fill', 'gcash'].includes(p.status)).map((p) => p.order.id));
    say = [`${done ? `${done} ` : ''}${plural(TOSHIP.plan.filter((p) => p.status !== 'old').length, 'order')} compared with your daily tabs at ${timeNow()}.${failed.length ? ` Could not read: ${failed.join(', ')}.` : ''}`, failed.length ? 'amberText' : 'okText'];
    // Right after an upload the sure matches go in the sheet by themselves. A tab that could not be read may hold the right rows, so then nothing does.
    const sure = TOSHIP.plan.filter((p) => ['fill', 'gcash'].includes(p.status) && TOSHIP.auto.has(p.order.id));
    const mark = TOSHIP.plan.some((p) => TOSHIP.auto.has(p.order.id) && toShipMarks(p).length);
    if (TOSHIP.oldServer) say = [TOSHIP_RESTART, 'pinkText'];
    else if ((sure.length || mark) && failed.length) say = [`${say[0]} Nothing was put in the sheet yet. Click Check again to try again.`, 'amberText'];
    else {
      write = sure.length > 0 || mark;
      if (write) TOSHIP.autoIds = new Set(TOSHIP.auto);
      if (write) TOSHIP.picked = new Set(sure.map((p) => p.order.id));
      else if (TOSHIP.auto.size) say[0] += ' No new Order IDs to put in the sheet.';
      TOSHIP.auto.clear();
    }
    TOSHIP.tabs = failed.length ? [] : [...new Set(rows.map((r) => `${r.sheet} ${r.tab}`))].map((t) => t.split(' '));
    noteNow = TOSHIP.notes && !write && !TOSHIP.oldServer;
  } catch (err) {
    if (turn !== TOSHIP.turn) return;
    TOSHIP.plan = [];
    say = [`${done ? `${done} ` : ''}Could not check: ${err.message || err}`, 'pinkText'];
  }
  TOSHIP.busy = false;
  $('toShipAgain').disabled = false;
  renderToShip();
  toShipSay(...say);
  if (write) { await saveToShip(done, TOSHIP.autoIds); return; } // it checks again after writing
  loadToShipPending();
  if (TOSHIP.plan.length && typeof refreshShipUsers === 'function') refreshShipUsers(true); // the shipping labels below get the new usernames
  if (noteNow) await noteToShip(say);
}

/** A new upload replaces the saved one of its account only. Files of the same account picked together are added up. */
async function uploadToShip(files) {
  if (!files.length) return;
  if (TOSHIP.saving) { toShipSay('Wait until the Order IDs are saved, then upload again.', 'amberText'); return; }
  toShipSay('Reading the file…');
  const fresh = {};
  try {
    for (const file of files) {
      const account = incAccountFromName(file.name) || $('toShipAccount').value;
      if (!account) throw new Error('Pick the account first (Main, Second or Third), then upload again.');
      const sheets = /\.csv$/i.test(file.name) ? readCsv(await file.text()) : await readXlsx(await file.arrayBuffer());
      const got = toShipOrders(sheets);
      if (!got.orders.length) throw new Error(`No orders to check in ${file.name}.`);
      const up = fresh[account] = fresh[account] || { orders: [], skipped: 0, cancelled: [], files: [], at: Date.now() };
      const ids = new Set(got.orders.map((o) => o.id));
      up.orders = [...up.orders.filter((o) => !ids.has(o.id)), ...got.orders];
      up.skipped += got.skipped;
      up.cancelled.push(...got.cancelled);
      up.files.push(file.name);
    }
  } catch (err) {
    toShipSay(`Not read: ${err.message || err}${Object.keys(toShipSaved()).length ? ' The saved uploads are not changed.' : ''}`, 'pinkText');
    return;
  }
  Object.assign(toShipSaved(), fresh);
  store(TOSHIP_KEY, toShipSaved());
  $('toShipAccount').value = ''; // picked again for each upload, so one account never replaces another by mistake
  useToShipSaved();
  TOSHIP.plan = [];
  TOSHIP.wrote.clear();
  TOSHIP.notes = true;
  Object.values(fresh).forEach((up) => up.orders.forEach((o) => TOSHIP.auto.add(o.id)));
  await checkToShip(`${Object.keys(fresh).map(incAcctName).join(', ')} saved.`);
}

function removeToShip(account) {
  if (TOSHIP.saving) return;
  delete toShipSaved()[account];
  store(TOSHIP_KEY, toShipSaved());
  useToShipSaved();
  TOSHIP.plan = [];
  if (TOSHIP.orders.length) { checkToShip(`${incAcctName(account)} removed.`); return; }
  TOSHIP.turn++;
  TOSHIP.busy = false;
  renderToShip();
  toShipSay(`${incAcctName(account)} removed.`);
  loadToShipPending();
}

/** An item the checkout itself pays for. A row with a DP or a part payment is left alone: with COD in MOP, the DP would mean something else (codDpSplit). */
const toShipCodRow = (r) => toShipKind(r) === 'due' && !r.dp && !r.part;

/** Rows of an exact checkout that already have the ORDER ID, but MOP or DONE CO is still blank (or MOP still says PF). */
function toShipMarks(p) {
  if (!['ok', 'ship', 'look', 'fill', 'part', 'gcash'].includes(p.status) || p.partPaid) return []; // part paid on GCash: COD may be wrong
  return p.rows.filter((r) => r.order === p.order.id && r.done !== undefined && ((toShipCodRow(r) && !p.order.direct && /^(PF)?$/i.test(r.mop.trim())) || !r.done.trim()));
}

/** Puts the ticked Order IDs in the sheet: by the button, or by itself after an upload (before = what to say first). */
async function saveToShip(before = '', only = null) {
  TOSHIP.notes = true;
  const chosen = TOSHIP.plan.filter((p) => p.fill.length && TOSHIP.picked.has(p.order.id));
  // By itself after an upload: only the orders of that upload. By the button: all.
  const marks = TOSHIP.plan.filter((p) => !only || only.has(p.order.id)).flatMap((p) => toShipMarks(p).filter((r) => !p.fill.includes(r)).map((r) => [p, r]));
  if (TOSHIP.busy || (!chosen.length && !marks.length)) return;
  if (TOSHIP.oldServer) { toShipSay(TOSHIP_RESTART, 'pinkText'); return; }
  if (!String(S.sheetWriteUrl || '').trim()) { toShipSay('The Order IDs are not in the sheet yet. Add the Daily tab script link in Settings → Google Sheet, then click the button.', 'pinkText'); toast('No Google Sheet script', 'Add the Daily tab script link in Settings → Google Sheet first.', 'error'); return; }
  TOSHIP.busy = TOSHIP.saving = true;
  $('toShipAgain').disabled = true;
  renderToShip();
  toShipSay('Writing the Order IDs in the Google Sheet…');
  const bySheet = new Map(); // key: the sheet, and whether the rows also get GCASH and PAID
  for (const p of chosen) {
    for (const r of p.fill) {
      const gcash = p.status === 'gcash', key = `${r.sheet} ${gcash ? 'gcash' : ''}`;
      if (!bySheet.has(key)) bySheet.set(key, []);
      bySheet.get(key).push({ tab: r.tab, row: r.row, who: r.user, amount: r.amount, order: p.order.id, cod: !gcash && toShipCodRow(r), gcash: gcash && toShipKind(r) === 'due', done: true });
    }
  }
  for (const [p, r] of marks) {
    const key = `${r.sheet} mark`;
    if (!bySheet.has(key)) bySheet.set(key, []);
    bySheet.get(key).push({ tab: r.tab, row: r.row, who: r.user, amount: r.amount, order: p.order.id, cod: !p.order.direct && toShipCodRow(r), same: true, done: true });
  }
  let done = 0, marked = 0, skipped = 0, error = '';
  const wrote = new Set(), missed = new Set();
  try {
    for (const [key, list] of bySheet) {
      const [sheet, kind] = key.split(' ');
      for (let i = 0; i < list.length; i += 200) {
        const part = list.slice(i, i + 200);
        const res = await fetch('/api/sheet/orderids', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: S.sheetWriteUrl, sheet, gcash: Boolean(kind), changes: part }) });
        const body = await res.json();
        if (!body.ok) { error = body.error || 'Google did not accept the change.'; continue; }
        if (kind === 'mark') { marked += Number(body.done) || 0; continue; }
        done += Number(body.done) || 0;
        skipped += (body.skipped || []).length;
        part.forEach((c) => wrote.add(c.order));
        (body.skipped || []).forEach((id) => missed.add(String(id)));
      }
    }
  } catch { error = 'The app server did not answer.'; }
  TOSHIP.busy = TOSHIP.saving = false;
  $('toShipAgain').disabled = false;
  if (/Missing tab/i.test(error)) error = 'The Google Sheet script needs updating first, to fill MOP, PAID and DONE CO of these rows (google-sheet-script\\Code.gs → Apps Script → Deploy → Manage deployments → Edit → New version).';
  wrote.forEach((id) => { if (!missed.has(id)) TOSHIP.wrote.add(id); });
  if (done) toast('Google Sheet updated', `${plural(done, 'row')} got an Order ID`);
  if (!done && marked) toast('Google Sheet updated', `${plural(marked, 'row')} got COD or DONE CO`);
  if (error && !done && !marked) { renderToShip(); toShipSay(`Not saved: ${error}`, 'pinkText'); return; }
  await checkToShip(`${before ? `${before} ` : ''}${done || !marked ? `${plural(done, 'row')} got an Order ID.` : ''}${marked ? `${done ? ' ' : ''}${plural(marked, 'row')} that already had it got COD or DONE CO.` : ''}${skipped ? ` ${plural(skipped, 'row')} skipped (the row was moved or changed in the sheet; click Check again).` : ''}${error ? ` Some rows were not saved: ${error}` : ''}`);
}

/** What is wrong with a checkout, in plain words: "Checked out 1 × ₱109, but the sheet has 5 × ₱99 = ₱495 (₱386 less)." */
function toShipWrong(p) {
  const due = p.rows.filter((r) => toShipKind(r) === 'due');
  if (p.status !== 'diff' || p.order.direct || !due.length || tsSame(p.order.total, p.sheet)) return p.note;
  const list = (items) => {
    const by = new Map();
    items.forEach(([price, qty]) => by.set(price, (by.get(price) || 0) + qty));
    return [...by].map(([price, qty]) => `${qty} × ${pesoX(price)}`).join(' + ');
  };
  const all = (text, total) => (/^1 × [^+]*$/.test(text) ? text : `${text} = ${pesoX(total)}`);
  // With a DP the rows do not add up to the amount to check out, so only the total is said.
  const sheet = tsSame(tsSum(due), p.sheet) ? all(list(due.map((r) => [r.amount, 1])), p.sheet) : pesoX(p.sheet);
  const bought = all(list(p.order.items.map((i) => [i.price, i.qty])), p.order.total);
  return `Checked out ${bought}, but the sheet has ${sheet} (${pesoX(Math.abs(p.diff))} ${p.diff > 0 ? 'more' : 'less'}). ${p.note}`.trim();
}

/** The remarks for the sheet: a cell note on the first ORDER ID cell of each checkout that needs a look. */
function toShipRemarks() {
  const at = new Map();
  for (const p of TOSHIP.plan) {
    const text = ['diff', 'part', 'look', 'gcash'].includes(p.status) && p.rows.length && !p.quiet ? toShipWrong(p) : '';
    if (!text) continue;
    const r = p.rows[0], key = [r.sheet, r.tab, r.row].join(' ');
    const line = `${text}\nOrder ID ${p.order.id}${p.order.created ? `, checked out ${toShipWhen(p.order.created)}` : ''}.`;
    if (at.has(key)) at.get(key).text += `\n\n${line}`;
    else at.set(key, { sheet: r.sheet, tab: r.tab, row: r.row, who: r.user, amount: r.amount, text: line });
  }
  return [...at.values()];
}

/** Puts the remarks in the sheet, and takes away the app's own old ones of orders that are right now. Notes typed by a person stay. */
async function noteToShip(say) {
  TOSHIP.notes = false;
  if (!TOSHIP.tabs.length || !String(S.sheetWriteUrl || '').trim()) return;
  const turn = TOSHIP.turn, remarks = toShipRemarks();
  // Cancelled orders have nothing to say any more, so their old remarks go too.
  const orders = [...TOSHIP.plan.filter((p) => p.status !== 'old').map((p) => p.order.id), ...Object.values(toShipSaved()).flatMap((up) => up.cancelled || [])];
  let done = 0, kept = 0, error = '';
  try {
    for (const sheet of new Set(TOSHIP.tabs.map((t) => t[0]))) {
      const notes = remarks.filter((r) => r.sheet === sheet).map(({ tab, row, who, amount, text }) => ({ tab, row, who, amount, text }));
      const res = await fetch('/api/sheet/ordernotes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: S.sheetWriteUrl, sheet, tabs: TOSHIP.tabs.filter((t) => t[0] === sheet).map((t) => t[1]), orders, notes }) });
      if (res.status === 404) { error = 'close the app and open it again first'; break; }
      const body = await res.json();
      if (!body.ok) { error = /Missing tab/i.test(body.error) ? 'the Google Sheet script needs updating first' : body.error || 'Google did not accept the change'; continue; }
      done += Number(body.done) || 0;
      kept += Number(body.kept) || 0;
    }
  } catch { error = 'the app server did not answer'; }
  if (turn !== TOSHIP.turn) return;
  if (error) toShipSay(`${say[0]} The remarks are only in this window, not in the sheet: ${error}.`, 'amberText');
  else if (done || kept) toShipSay(`${say[0]}${done ? ` ${plural(done, 'remark')} in the sheet (point at the ORDER ID cell to read it).` : ''}${kept ? ` ${plural(kept, 'cell')} already had your own note, so it was left alone.` : ''}`, say[1]);
}

/** The orders that need a look, as text for a chat. */
function toShipText() {
  const line = (p) => `  ${toShipWhen(p.order.created)} · ${p.buyer ? `@${p.buyer}` : p.order.buyer} · ${p.order.id} · checked out: ${toShipBought(p.order)}${p.buyer && !p.order.direct && p.status !== 'none' ? ` · sheet ${pesoX(p.sheet)}` : ''}${toShipWrong(p) ? ` · ${toShipWrong(p)}` : ''}`;
  const of = (s) => TOSHIP.plan.filter((p) => p.status === s).sort((a, b) => (b.order.created || 0) - (a.order.created || 0));
  const part = (title, s) => { const l = of(s); return l.length ? [`${title}: ${l.length}`, ...l.map(line), ''] : []; };
  const checked = TOSHIP.plan.filter((p) => p.status !== 'old');
  const good = checked.filter((p) => ['ok', 'ship', 'fill', 'part', 'gcash'].includes(p.status)).length;
  const span = toShipSpan(TOSHIP.orders), old = of('old').length, sum = toShipTotals(TOSHIP.plan);
  const paid = TOSHIP.plan.filter((p) => p.pay).sort((a, b) => (b.order.created || 0) - (a.order.created || 0));
  return ['TO SHIP CHECK', ...(span ? [`Checkouts from ${span}`] : []), `Right amount: ${good} of ${checked.length} orders`, `${plural(sum.buyers, 'buyer')} checked out · ${plural(sum.items, 'item')} to pack (free ones too) · ${plural(sum.orders, 'order')} to arrange`, ...(old ? [`Older than the sheet, not checked: ${old}`] : []), '',
    ...(paid.length ? [`ALREADY-PAID CHECKOUTS, GCASH TAB: ${paid.length}`, ...paid.map((p) => `  @${p.buyer} · ${p.order.id} · ${p.pay.text}`), ''] : []),
    ...part('NOT THE SAME AS THE SHEET', 'diff'), ...part('BUYER NOT FOUND', 'none'), ...part('PAID ON GCASH, NOT MARKED PAID YET', 'gcash'), ...part('AMOUNT OK, SEE NOTE', 'part'), ...part('IN THE SHEET, STILL OPEN', 'look')].join('\n').trim();
}

if (typeof document !== 'undefined') {
  $('toShipOpen').addEventListener('click', () => {
    // Last in the page, so it opens on top of the dashboard it is opened from.
    if ($('toShipModal').nextElementSibling) document.body.append($('toShipModal'));
    $('toShipModal').hidden = false;
    useToShipSaved();
    if (!TOSHIP.busy) { TOSHIP.auto.clear(); TOSHIP.wrote.clear(); TOSHIP.notes = false; } // opening the window never writes in the sheet
    renderToShip();
    if (TOSHIP.orders.length) checkToShip(); // the sheet may have changed since the last time
    else loadToShipPending();
  });
  // Back goes to the dashboard (the app's own close shuts every window).
  $('toShipModal').querySelector('[data-close]').addEventListener('click', (e) => { e.stopPropagation(); $('toShipModal').hidden = true; });
  const drop = $('toShipDrop');
  drop.addEventListener('click', () => $('toShipFile').click());
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); uploadToShip([...e.dataTransfer.files]); });
  $('toShipFile').addEventListener('change', async (e) => { const files = [...e.target.files]; e.target.value = ''; await uploadToShip(files); });
  $('toShipAgain').addEventListener('click', () => {
    TOSHIP.notes = true;
    // Something may have been fixed in the sheet or the GCASH tab: what is right now goes in by itself, like after an upload.
    TOSHIP.orders.forEach((o) => TOSHIP.auto.add(o.id));
    checkToShip();
  });
  $('toShipSave').addEventListener('click', () => saveToShip());
  $('toShipCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(toShipText()); toast('Report copied', 'Paste it in a chat or a note.'); } catch { toast('Could not copy', '', 'error'); }
  });
}
