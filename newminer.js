/* ---------- New miners who have not received their first item yet (Dec 26) ----------
   Shop rule: a new miner must receive the item before mining again, unless the new item is PF (paid first).
   This only warns: a tag on the buyer's comments, and the "Pin anyway" window on PIN for these buyers only.
   Comments are never hidden or delayed, and every other buyer pins as fast as before.
   New miner = first live in the last 14 days (NW_NEW_DAYS), not today. The item counts as received when an uploaded export says
   delivered or settled, when it was checked out 10 days ago or more, on LALAMOVE / PERSONAL, or when the seller says so. */
const NW_NEW_DAYS = 14, NW_ARRIVE_DAYS = 10, NW_DAY = 86400000;
const NW_OK_KEY = 'mymp_newminer_received';
const NW = { rows: null, today: 0, old: null, oldNames: new Map(), at: 0, busy: false, seen: new Map() };
let nwOk = load(NW_OK_KEY, {});

const nwOn = () => jj.settings.newWaitAlerts !== false && !(typeof planAllows === 'function' && !planAllows('alerts'));
const nwToday = () => tsDay(liveDayStart());
const nwDate = (day) => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
/** The day of a tab "2312"; a month still to come is last year's. */
function nwTabDay(tab, today) {
  const now = new Date(today), m = Number(tab.slice(2)) - 1, d = Number(tab.slice(0, 2));
  const day = new Date(now.getFullYear(), m, d).getTime();
  return day > today + NW_DAY ? new Date(now.getFullYear() - 1, m, d).getTime() : day;
}

/** Everyone in a daily tab before the last 14 days: { users, names }. Null when it could not be read. */
async function nwOldBuyers(today) {
  const from = today - NW_NEW_DAYS * NW_DAY, users = new Set(), names = new Map();
  if (typeof salesMonthsParam === 'function') {
    if (!MINERS.buyers) await loadMiners();
    if (!MINERS.buyers) return null;
    for (const [key, b] of Object.entries(MINERS.buyers)) {
      const tab = b.tabs.find((t) => /^\d{4}$/.test(t) && nwTabDay(t, today) < from);
      if (!tab) continue;
      if (key[0] === '@') users.add(handleKey(key)); else names.set(key.slice(5), tab);
    }
    return { users, names };
  }
  const first = new Date(from), last = new Date(from);
  first.setDate(first.getDate() - 47);
  last.setDate(last.getDate() - 1);
  // An account that started less than two weeks ago has no older tabs: then nobody is an old buyer yet.
  const { rows, failed } = await toShipTabRows(first, last.getTime()).catch((e) => { if (/No daily tabs/.test(e.message)) return { rows: [], failed: [] }; throw e; });
  if (failed.some((f) => /^\d{4}$/.test(f))) return null;
  for (const r of rows) { users.add(r.user); if (r.name) names.set(r.name.trim().toLowerCase(), r.tab); }
  return { users, names };
}

/** Reads the last 14 days in the background, so a pin never waits. Until it is read there is no warning. */
async function nwLoad() {
  if (NW.busy || !nwOn()) return;
  NW.busy = true;
  try {
    const today = nwToday();
    if (!NW.old || NW.today !== today) {
      const old = await nwOldBuyers(today);
      if (!old) throw new Error('older tabs not read');
      NW.old = old.users;
      NW.oldNames = old.names;
    }
    const { rows, failed } = await toShipTabRows(new Date(today - NW_NEW_DAYS * NW_DAY), today - 1);
    // A tab that could not be read may hold a checkout: keep the last full read.
    if (failed.some((f) => /^\d{4}$/.test(f)) && NW.rows) throw new Error('a tab was not read');
    NW.rows = new Map();
    for (const r of rows) {
      if (!r.user || /FACEBOOK/i.test(r.source)) continue;
      if (!NW.rows.has(r.user)) NW.rows.set(r.user, []);
      NW.rows.get(r.user).push(r);
    }
    Object.assign(NW, { today, at: Date.now(), seen: new Map() });
    scheduleFeed();
  } catch { setTimeout(nwLoad, 60000); /* the last read stays */ }
  NW.busy = false;
}

/** Did this order reach the buyer, by the uploads on this laptop? true, false (cancelled or returned), or null when they do not say. */
function nwOrderReceived(id) {
  const paid = typeof incomeData === 'function' ? incomeData().orders[id] : null;
  if (paid) { const kind = incomeKind(paid); return kind !== 'rts' && kind !== 'cancelled'; } // TikTok pays only after delivery
  const sent = typeof shipData === 'function' ? shipData().orders[id] : null;
  if (!sent) return null;
  if (shipBad(sent)) return false;
  return sent.delivered || /completed|delivered/i.test(`${sent.status || ''} ${sent.sub || ''}`) ? true : null;
}

/** A new miner still waiting for the first item: { day, items, state, hint }, else null. */
function nwWaiting(username, name) {
  const key = handleKey(username);
  if (!nwOn() || !NW.rows || NW.today !== nwToday() || !key || nwOk[key] || NW.old.has(key)) return null;
  if (!NW.seen.has(key)) NW.seen.set(key, nwCheck(key, name));
  return NW.seen.get(key);
}
function nwCheck(key, name) {
  if (typeof TSOLD !== 'undefined' && (TSOLD.has(key) || TSCANJJ.has(key))) return null; // the seller said: an old buyer
  const words = (r) => `${r.order} ${r.mop} ${r.paid} ${r.done}`;
  // JJ, RTS and CANCELLED items have their own warnings.
  const rows = (NW.rows.get(key) || []).filter((r) => !/\b(JJ|RTS|CANCELL?ED)\b/i.test(words(r)));
  if (!rows.length || rows.some((r) => /\b(LALAMOVE|PERSONAL)\b/i.test(words(r)))) return null;
  const orders = [...new Map(rows.flatMap((r) => (r.order.match(/\d{15,}/g) || []).map((id) => [id, r.day])))];
  const got = orders.map(([id, day]) => { const known = nwOrderReceived(id); return known ?? NW.today - day >= NW_ARRIVE_DAYS * NW_DAY; });
  if (got.some(Boolean)) return null;
  const first = Math.min(...rows.map((r) => r.day));
  // An older order in the uploads that was never in the sheet.
  if (typeof toShipExports === 'function' && toShipExports().some((o) => o.day < first && !o.cancelled && !toShipVague(o.buyer) && toShipFits(o.buyer, key))) return null;
  const day = Math.max(...rows.map((r) => r.day)), tab = NW.oldNames.get(String(name || rows[0].name || '').trim().toLowerCase());
  return {
    day,
    items: rows.filter((r) => r.day === day).length,
    state: orders.length ? 'checked out, no delivery record yet' : rows.some((r) => /\bYES\b/i.test(r.paid)) ? 'paid, not checked out yet' : 'not checked out yet',
    hint: tab ? `Same name as a buyer in tab ${tab}: may be an old buyer.` : '',
  };
}

/** The warning for a comment or a pin, or ''. PF is allowed, so it never warns on PF. */
function nwNote(username, name, platform, text) {
  if (platform === 'facebook' || S.payDefault === 'pf' || isPfComment(text)) return '';
  const w = nwWaiting(username, name);
  return w ? `NEW MINER · Last mined ${nwDate(w.day)} (${plural(w.items, 'item')}) · ${w.state}` : '';
}
const nwHelp = (username, name) => ['Must receive the first item before mining again. PF is allowed.', nwWaiting(username, name)?.hint].filter(Boolean).join(' ');
function nwTag(c) {
  if (c.platform !== 'tiktok' || !nwNote(c.username, c.displayName, c.platform, c.message)) return null;
  const w = nwWaiting(c.username, c.displayName);
  return el('span', { class: 'tag pink tiny', title: `${nwNote(c.username, c.displayName, c.platform, c.message)}. ${nwHelp(c.username, c.displayName)}`,
    text: `⏳ NOT RECEIVED YET · ${new Date(w.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` });
}

/** The seller says the buyer has the item: no more warning for them. Undo is in Settings, Alerts. */
function nwReceived(username) {
  const key = handleKey(username);
  nwOk[key] = Date.now();
  store(NW_OK_KEY, nwOk);
  toast(`Received: @${key}`, 'No more NEW MINER warning for this buyer. Undo is in Settings, Alerts.', 'success', 6000);
  nwRenderOk();
  scheduleFeed();
}
/** The third button of the PIN warning, only while the buyer is waiting. */
function nwButton(username, show, go) {
  let button = $('mannGot');
  if (!button) {
    button = el('button', { id: 'mannGot', class: 'mannGo', type: 'button', title: 'The buyer already has the item: pin now, and do not warn again for this buyer' }, 'Already received');
    $('mannGo').before(button);
  }
  button.hidden = !show;
  button.style.cssText = show ? 'white-space:nowrap;padding-inline:8px;font-size:clamp(16px, 2vw, 22px)' : 'display:none';
  button.onclick = () => { $('mannModal').hidden = true; nwReceived(username); go(); };
}
function nwRenderOk() {
  let box = $('nwOkBox');
  if (!box) {
    if (!$('newMinerAlerts')) return;
    box = el('div', { id: 'nwOkBox' });
    $('newMinerAlerts').after(box);
  }
  const keys = Object.keys(nwOk).sort((a, b) => nwOk[b] - nwOk[a]);
  box.hidden = !keys.length;
  box.replaceChildren(el('details', {}, el('summary', { text: `NEW MINERS YOU MARKED AS RECEIVED (${keys.length})` }),
    el('ul', { class: 'dashed' }, ...keys.map((key) => el('li', {}, el('b', { class: 'grow1', text: `@${key}` }),
      el('button', { class: 'mini quiet', text: 'Undo', onclick: () => { delete nwOk[key]; store(NW_OK_KEY, nwOk); nwRenderOk(); scheduleFeed(); } }))))));
}
nwRenderOk();
setTimeout(nwLoad, 12000);
setInterval(nwLoad, 10 * 60000);
