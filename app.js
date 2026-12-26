'use strict';
// Comment text is untrusted: it only ever reaches the page through textContent.

const $ = (id) => document.getElementById(id);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const nb = window.niimbluelib;

const SAMPLE_PINS = [
  { username: '@demo_buyer1', displayName: 'Demo Buyer 1', comment: 'mine mi', price: 280 },
  { username: '@demo_buyer2', displayName: 'Demo Buyer 2', comment: 'mine 250 dress', price: 250 },
  { username: '@demo_buyer3', displayName: 'Demo Buyer 3', comment: 'mine 350 blue jacket', price: 350 },
  { username: '@demo_buyer4', displayName: 'Demo Buyer 4', comment: 'mine 150 top', price: 150 },
  { username: '@demo_buyer5', displayName: 'Demo Buyer 5', comment: 'mine 450 floral set', price: 450 },
  { username: '@demo_buyer6', displayName: 'Demo Buyer 6', comment: 'mine 650 blazer', price: 650 },
];
const SAMPLE_COMMENTS = [
  { username: '@demo_buyer7', displayName: 'Demo Buyer 7', message: 'mine 280 po' },
  { username: '@demo_buyer2', displayName: 'Demo Buyer 2', message: 'mine 250 next' },
  { username: '@demo_buyer3', displayName: 'Demo Buyer 3', message: 'mine 350 please' },
  { username: '@demo_buyer4', displayName: 'Demo Buyer 4', message: 'mine 150 top' },
  { username: '@demo_buyer5', displayName: 'Demo Buyer 5', message: 'mine 450' },
  { username: '@demo_buyer8', displayName: 'Demo Buyer 8', message: 'hm po yan?' },
  { username: '@demo_buyer9', displayName: 'Demo Buyer 9', message: 'mine 280 akin yan' },
];

const DEFAULTS = {
  platform: 'tiktok',
  hostHandle: '',
  fbVideoId: '',
  eulerApiKey: '',
  fbAccessToken: '',
  fbPageName: '',
  customLogoUrl: '',
  logoType: 'brand_script',
  logoSize: 'large',
  cleanThermalLogo: true,
  dateFormat: 'full_date',
  currencySymbol: '₱',
  paperSizeMode: '50x30',
  activePaperSize: '50x30',
  liveAutoConnect: true,
  sheetWriteUrl: '',
  sheetTabOverride: '',
  liveDayStartHour: 6, // Before this hour still counts as the previous live day (a live past midnight).
  sheetUrl: '',
  extraSheetUrls: '',
  freeMin: 10, // FREE switch: mined items needed on this live before a free item; 0 = not required
  mannOn: false, // TAP/SHARE CONTRI minimum: warn before pinning someone with less taptap or shares than this
  mannTaps: 10000,
  mannShares: 10,
  autoPrint: false,
  autoPrintMode: 'preview_confirm',
  autoPin: false, // Dec 24: pins an Auto Lock + PF comment ("A1 PF") by itself
  showAlignmentGuides: false,
  niimbotOffsetX: 0,
  niimbotOffsetY: 4,
  soundAlerts: true,
  qrType: 'fb_page',
  qrCustomUrl: '',
  qrLabel: 'FB PAGE',
  pricePresets: [150, 250, 350, 450, 650],
  fixedPrices: true,
  wordPrices: 'mine=129, lock=149, lak=149',
  // Price boxes: the final price of mine, lock, grab and auto lock. Blank = not used.
  priceBase: '',
  lockPrice: null,
  grabPrice: null,
  autoPrice: null,
  // Old add-on boxes (only read once, to turn them into final prices).
  addLock: '',
  addGrab: '',
  addAuto: '',
  // Payment First discounts by item price, set before the live: "0-199=10, 200-299=20, 300+=30" or "180=10, 250=20".
  pfDiscounts: '',
  freeWords: 'ayuda, swerte, suwerte, libre, free', // Dec 21: giveaway code words (Price Setup -> FREE code words)
  codePrices: '', // Dec 24: items with their own price (Price Setup -> ITEM CODE PRICES)
  payDefault: 'auto',
  printerConnectionMode: 'ble',
  flashOffsetX: 0,
  flashOffsetY: 0,
  flashFlip: false,
  flashInvert: false,
  flashGapSensor: false,
  shipPrinter: '', // Windows printer for shipping labels; empty = use the print window
  rollLoaded: 'sticker', // (picker removed; stickers always print) Roll in the printer: 'sticker' (50x30, live) or 'shipping' (100x150)
  niimbotModelKey: 'auto',
  niimbotDensity: 3,
  labelQuantity: 1,
  blePacingMs: 10,
};
const JJ_DEFAULTS = {
  alertsEnabled: true, soundEnabled: true, returnAlertsEnabled: true, returnSoundEnabled: true, soundVolume: 0.8,
  voiceName: '', jjPhrase: '', rtsPhrase: '', joinPhrase: '', newMinerPhrase: '',
  newMinerAlertsEnabled: true, newWaitAlerts: true, newMinerAlertAt: 3,
};
const RETURN_REASONS = {
  damaged: 'Damaged item reported',
  suspected_swap: 'Suspected item swap — verify before acting',
  declined_no_funds: 'Previously declined delivery / no funds',
};

/* ---------- storage ---------- */

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    toast('Could not save on this device', 'Browser storage is full or blocked.', 'error');
  }
}

const S = { ...DEFAULTS, ...load('mymp_app_settings', {}) };
// The price boxes now hold the final price of mine, lock, grab and auto lock (no add-ons). The numbers
// already typed in the old boxes are kept as they are, and the word prices and quick prices are rebuilt from them.
if (S.lockPrice === null || S.grabPrice === null || S.autoPrice === null) {
  const keepPrice = (v) => (Number(v) > 0 ? Number(v) : '');
  if (S.lockPrice === null) S.lockPrice = keepPrice(S.addLock);
  if (S.grabPrice === null) S.grabPrice = keepPrice(S.addGrab);
  if (S.autoPrice === null) S.autoPrice = keepPrice(S.addAuto);
  applyPriceBoxes();
  store('mymp_app_settings', S);
}
// The word prices always follow the PRICE SETUP boxes (so a new word, such as "auto", works at once).
applyPriceBoxes();
// v2 sticker position: the label is now placed 3 mm from the sticker's left edge, so it lands in
// the same spot in Chrome and Edge whatever paper width the browser uses. Old X nudges are cleared once.
if (!load('mymp_pos_v2', false)) { S.niimbotOffsetX = 0; store('mymp_app_settings', S); store('mymp_pos_v2', true); }
const jj = {
  settings: { ...JJ_DEFAULTS, ...load('mymp_jj_settings', {}) },
  miners: load('mymp_jj_miners', {}),
  returns: load('mymp_jj_returns', {}),
  minerAlerts: load('mymp_jj_miner_alerts', []),
  returnAlerts: load('mymp_jj_return_alerts', []),
};
let ledger = load('mymp_ledger', []);
let buyer = null;
let comments = [];
let feedFilter = 'all';
let pending = null;   // Label waiting in the preview window.

const saveSettings = () => store('mymp_app_settings', S);
// FlashLabel Bluetooth is hidden in this app (USB only): a saved Bluetooth choice goes back to System Print.
if (S.printerConnectionMode === 'flashble' && !window.PHONE_APP && document.querySelector('[data-value="flashble"]')?.hidden) { S.printerConnectionMode = 'system'; saveSettings(); }
// On a phone, the laptop's printer choice (USB / Windows printer) does not apply: start with the printer's own app.
if (window.PHONE_APP && !S.phonePrinterPicked) {
  if (!['share', 'ble', 'flashble', 'demo'].includes(S.printerConnectionMode)) S.printerConnectionMode = 'share';
  S.phonePrinterPicked = true;
  saveSettings();
}
if (window.PHONE_APP) { const b = document.querySelector('[data-value="flashble"]'); if (b) b.hidden = false; }

// The old pacing choices were slower than the printer library's tested default.
if (!S.pacingMigrated) {
  S.blePacingMs = 10;
  S.pacingMigrated = true;
  saveSettings();
}

// Older copies of this app came with the app maker's own shop links filled in. Those are cleared once,
// so a buyer's labels never go to someone else's sheet. Compared by a short fingerprint, not the links themselves.
if (!S.sellerLinksCleared) {
  const mark = (text) => { let x = 0x811c9dc5; for (const c of text) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } return x.toString(16); };
  const NOT_YOURS = new Set(['f0a5d1a9', '765f51db', '71f940a4', '68060ab1', 'd86b4d34', 'a8ff895c']);
  const idOf = (link) => String(link || '').trim().match(/\/d\/([\w-]{20,})|\/s\/([\w-]{20,})|facebook\.com\/([\w.]+)|^@?([\w.]+)$/)?.slice(1).find(Boolean) || '';
  if (NOT_YOURS.has(mark(idOf(S.sheetUrl)))) S.sheetUrl = '';
  if (NOT_YOURS.has(mark(idOf(S.sheetWriteUrl)))) S.sheetWriteUrl = '';
  if (NOT_YOURS.has(mark(idOf(S.qrCustomUrl)))) S.qrCustomUrl = '';
  if (NOT_YOURS.has(mark(idOf(S.hostHandle)))) S.hostHandle = '';
  S.extraSheetUrls = String(S.extraSheetUrls || '').split(/[\s,]+/).filter((u) => u && !NOT_YOURS.has(mark(idOf(u)))).join('\n');
  if (S.baleCfg && NOT_YOURS.has(mark(idOf(S.baleCfg.workbook)))) S.baleCfg.workbook = '';
  S.sellerLinksCleared = true;
  saveSettings();
}
// Dec 18 2026: a JJ buyer's voice alert just says "May joy joy na pumasok sa live" (no name). Done once, so words typed in later stay.
if (!jj.settings.jjVoiceSimple2026) {
  jj.settings.jjPhrase = '';
  jj.settings.jjJoinPhrase = '';
  jj.settings.jjVoiceSimple2026 = true;
  try { localStorage.setItem('mymp_jj_settings', JSON.stringify(jj.settings)); } catch { /* storage full: defaults still apply this run */ }
}
// Dec 26 2026: the RTS voice said other things (old or typed words). It now says "May RTS na pumasok sa live", like the JJ one. Done once.
if (!jj.settings.rtsVoiceSimple2026) {
  jj.settings.rtsPhrase = '';
  jj.settings.joinPhrase = '';
  jj.settings.rtsVoiceSimple2026 = true;
  try { localStorage.setItem('mymp_jj_settings', JSON.stringify(jj.settings)); } catch { /* storage full: defaults still apply this run */ }
}
const saveJj = () => {
  store('mymp_jj_settings', jj.settings);
  store('mymp_jj_miners', jj.miners);
  store('mymp_jj_returns', jj.returns);
  store('mymp_jj_miner_alerts', jj.minerAlerts);
  store('mymp_jj_return_alerts', jj.returnAlerts);
};
const saveLedger = () => store('mymp_ledger', ledger);

/* ---------- small helpers ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'data') Object.assign(node.dataset, value);
    else node.setAttribute(key, value);
  }
  node.append(...children.filter(Boolean));
  return node;
}
const icon = (name) => el('i', { 'data-lucide': name });
const drawIcons = () => window.lucide.createIcons({ attrs: { width: 14, height: 14 } });
const timeNow = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const money = (value) => `${S.currencySymbol}${value}`;
const handleKey = (text) => String(text ?? '').trim().replace(/^@+/, '').toLowerCase();
/* Taptap (likes), shares and reposts of every viewer of this live, shown beside the username before anything is pinned.
   The server sends only the changed counts every 2 seconds; they are written straight into the tags already on screen. */
var ENG = new Map();
var ENG_NAMES = new Map(); // username → TikTok name, for the Top 10
var ENG_ON = false; // stays off (no tags at all) until the server says it is recording, so nobody looks like a zero by mistake
/* TAP/SHARE CONTRI minimum (off by default): only viewers with this much taptap and this many shares may mine. The seller turns it on while that item is offered.
   It warns, it never blocks: TikTok sends only part of the taptap. A box left at 0 is not required. */
const mannMin = () => [S.mannTaps, S.mannShares].map((n) => Math.max(0, Math.floor(Number(n) || 0)));
const mannOn = () => ENG_ON && S.mannOn === true && mannMin().some((n) => n > 0);
/** What this viewer still lacks, such as "2,300 taptap, 4 shares"; '' when both minimums are reached. */
function mannLack(key) {
  const have = ENG.get(key) || [0, 0, 0];
  const [taps, shares] = mannMin().map((n, i) => Math.max(0, n - have[i]));
  return [taps ? `${taps.toLocaleString('en-US')} ${taps === 1 ? 'tap' : 'taps'}` : '', shares ? plural(shares, 'share') : ''].filter(Boolean).join(', ');
}
/* Dec 23: pinning someone on the JJ or RTS list warns first ("JJ 2x: @user"), the same way as CONTRI and FREE.
   It uses the lists the app already has (JJ / RTS tabs + daily tabs + names added by hand). It warns, it never blocks. */
/* Dec 24: when the JJ / RTS was, newest first: "Sep 14, 2026". Sheet dates are read as written; a daily tab with no
   date gives its DDMM name. Dates that cannot be read are shown as written; none at all says so. */
function watchDay(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  let d = null;
  if (/^\d{4}$/.test(t)) { // DDMM tab name: this year, or last year when that day is still ahead
    const now = new Date();
    d = new Date(now.getFullYear(), Number(t.slice(2)) - 1, Number(t.slice(0, 2)));
    if (d > now) d.setFullYear(d.getFullYear() - 1);
  } else {
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    d = m ? new Date(Number(m[3].length === 2 ? `20${m[3]}` : m[3]), Number(m[1]) - 1, Number(m[2])) : new Date(t);
  }
  if (d && !Number.isNaN(d.getTime()) && !/\d{4}/.test(t)) { // "Dec 14" with no year: this year, or last year when still ahead
    const now = new Date();
    d.setFullYear(now.getFullYear());
    if (d > now) d.setFullYear(now.getFullYear() - 1);
  }
  return Number.isNaN(d?.getTime()) ? { key: t, at: 0, text: t } : { key: d.toDateString(), at: d.getTime(), text: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) };
}
function watchDates(list) {
  const seen = new Map();
  for (const day of (list || []).map(watchDay).filter(Boolean)) if (!seen.has(day.key)) seen.set(day.key, day);
  const days = [...seen.values()].sort((x, y) => y.at - x.at);
  if (!days.length) return 'no date in the sheet';
  return days.slice(0, 4).map((d) => d.text).join(', ') + (days.length > 4 ? ` +${days.length - 4} more` : '');
}
/* Dec 25: when a buyer went JJ and how many items, for the JJ alerts. The daily tabs count first (one row per item);
   the JJ tab fills in the days the daily tabs do not have. Newest first; null when the sheet has no JJ rows for them. */
function jjDays(miner) {
  const add = (rows) => {
    const days = new Map();
    for (const [date, items] of rows || []) {
      const day = watchDay(date) || { key: '', at: 0, text: '' };
      const had = days.get(day.key) || { ...day, items: 0 };
      had.items += Math.max(1, Number(items) || 1);
      days.set(day.key, had);
    }
    return days;
  };
  const days = new Map([...add(miner.sheetDays?.list), ...add(miner.sheetDays?.daily)]);
  return days.size ? [...days.values()].sort((a, b) => b.at - a.at) : null;
}
/** The JJ line of an alert: "JJ on Dec 21, 2026 · 4 items", or the last one and the total when there were more. */
function jjLine(miner, previous = miner.count) {
  const days = jjDays(miner);
  if (!days) return miner.sheetDates?.length ? `Last JJ: ${watchDates(miner.sheetDates).split(/ \+|, (?=[A-Z])/)[0]}` : `Previous JJ: ${previous}`;
  const [last] = days, total = days.reduce((sum, d) => sum + d.items, 0);
  if (days.length === 1) return `JJ${last.text ? ` on ${last.text}` : ''} · ${plural(total, 'item')}`;
  return `Last JJ: ${last.text || 'no date'} (${plural(last.items, 'item')}) · ${plural(total, 'item')} in ${days.length} lives`;
}
function watchNote(username, platform) {
  if (platform === 'facebook') return '';
  if (typeof planAllows === 'function' && !planAllows('alerts')) return '';
  const key = handleKey(username);
  if (!key) return '';
  const miner = jj.miners[key], returned = jj.returns[key], cancel = CANCELS.get(key);
  const who = `@${key}`;
  return [
    miner ? `JJ ${jjDays(miner) ? plural(jjDays(miner).reduce((sum, d) => sum + d.items, 0), 'item') : `${Math.max(1, Number(miner.count) || 1)}x`}${miner.sheetDates ? ` (${watchDates(miner.sheetDates)})` : ''}: ${who}` : '',
    cancel ? `CANCELLED ${cancel.lives}x (last ${cancelDay(cancel.last)}): ${who}` : '',
    returned ? (returned.reason === 'sheet' ? `RTS ${Math.max(1, Number(returned.sheet?.count) || 1)}x (${watchDates(returned.sheet?.dates || [returned.sheet?.date])}): ${who}` : `RTS: ${who} (${reasonText(returned)})`) : '',
  ].filter(Boolean).join(' · ');
}
/* Dec 23: buyers with a CANCELLED item this month (any daily tab with CANCELLED in ORDER ID, MOP or PAID), counted once per live.
   Read in the background (one tab at a time, every 15 minutes) so a pin never waits; the warning uses the last read. */
var CANCELS = new Map(); // username -> { lives, last: 'DDMM' }
let cancelBusy = false;
async function cancelLoad() {
  const id = sheetId();
  if (!id || cancelBusy) return;
  cancelBusy = true;
  try {
    const found = new Map();
    let read = 0;
    for (const tab of monthTabs()) {
      try {
        const res = await fetch(`/api/sheet/day?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
        const data = await res.json();
        if (!res.ok) continue;
        read += 1;
        const seen = new Set();
        for (const r of data.found ? data.rows : []) {
          const key = handleKey(r.username);
          if (!key || seen.has(key) || dashStatus(r) !== 'cancelled') continue;
          seen.add(key);
          const had = found.get(key) || { lives: 0, last: '' };
          had.lives += 1;
          had.last = tab;
          found.set(key, had);
        }
      } catch { /* that tab is skipped this time */ }
    }
    if (read) CANCELS = found;
  } finally { cancelBusy = false; }
}
setTimeout(cancelLoad, 30000);
setInterval(cancelLoad, 15 * 60 * 1000);
const cancelDay = (tab) => new Date(2000, Number(tab.slice(2)) - 1, Number(tab.slice(0, 2))).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** Before a pin: true = the warning is on screen and nothing was pinned or printed. "Pin anyway" runs go(). */
function mannAsk(username, name, platform, free, go, text = '') {
  const needContri = platform !== 'facebook' && S.mannOn === true && mannMin().some((n) => n > 0);
  const lack = needContri && ENG_ON ? mannLack(handleKey(username)) : '';
  const noTaps = needContri && !ENG_ON;
  const min = free ? freeMin() : 0;
  const { n, known } = min ? minedCount(username) : { n: 0, known: true };
  const few = n < min;
  const wait = typeof nwNote === 'function' ? nwNote(username, name, platform, text) : ''; // new miner, first item not received yet (newminer.js)
  const watch = [watchNote(username, platform), wait].filter(Boolean).join(' · ');
  if (!lack && !noTaps && !few && !watch) return false;
  if (!go) return true; // only asking (auto-pin): nothing is shown
  const who = String(username || name).startsWith('@') ? username : `@${username || name}`;
  $('mannTitle').textContent = watch && !lack && !noTaps && !few ? `🚨 ${watch}` : watch ? `🚨 Check first: ${who}` : `⚠ Not enough yet: ${who}`;
  $('mannText').textContent = [
    wait ? `${wait}: ${who}. ${nwHelp(username, name)}` : watch ? `${watch}. Check this buyer first.` : '',
    few ? (known ? `Mined ${n} of ${min}. FREE needs ${min - n} more mined.` : `Mined ${n} of ${min}, but the sheet could not be read. Please check.`) : '',
    lack ? `Needs ${lack} more. TikTok does not send every tap, so you decide.` : '',
    noTaps ? 'Taps are not being recorded yet. Close and reopen the app.' : ''].filter(Boolean).join(' ');
  if (wait && watch === wait && !lack && !noTaps && !few) $('mannTitle').textContent = `⏳ Item not received yet: ${who}`;
  if (typeof nwButton === 'function') nwButton(username, Boolean(wait), go);
  $('mannGo').onclick = () => { $('mannModal').hidden = true; go(); };
  $('mannModal').hidden = false;
  $('mannNo').focus();
  return true;
}
/** How many mined items FREE needs (the box beside the button); 0 = not required. */
const freeMin = () => Math.max(0, Math.floor(Number(S.freeMin) || 0));
/* FREE needs mined items: a free item ships only together with something the buyer mined on this live.
   Counted from the live's daily tab (no FREE, JJ, RTS or CANCELLED rows), plus stickers printed that the last sheet read did not have yet. */
var MINED = { tab: '', at: 0, rows: [], map: null, key: '', turn: 0 };
function minedSet(tab, rows, at) {
  if (tab === dailyTabName() && at >= MINED.at) { Object.assign(MINED, { tab, rows, at, end: Date.now() }); minedRefresh(); mineNoRefresh(); }
}
/** The sheet was just read again: the open preview and the pinned buyer show the new count (a row deleted or marked CANCELLED is out). */
function mineNoRefresh() {
  if (buyer) { const n = mineNo(buyer); $('mineNoTag').textContent = n ? `#${n}` : ''; $('mineNoTag').hidden = !n; }
  if (pending && !$('previewModal').hidden) renderPreview();
}
async function minedLoad() {
  const id = sheetId(), tab = dailyTabName(), at = Date.now(), turn = ++MINED.turn;
  if (!id) return;
  try {
    const res = await fetch(`/api/sheet/day?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    const data = await res.json();
    if (res.ok && turn === MINED.turn) minedSet(tab, data.found ? data.rows : [], at);
  } catch { /* the last list stays */ }
}
function minedMap() {
  const known = MINED.tab === dailyTabName();
  const key = [ledger[0]?.id, ledger.length, printQueueKey(), sheetOutbox.length, known && MINED.at].join('|');
  if (MINED.map && MINED.key === key) return MINED.map;
  const map = new Map(), rowsOf = new Map(), printed = new Map(), fresh = new Map();
  const add = (m, name, n) => { const k = handleKey(name); if (k) m.set(k, (m.get(k) || 0) + n); };
  for (const r of known ? MINED.rows : []) {
    const name = r.username || r.name;
    const status = dashStatus(r);
    if (status === 'free') continue; // free stickers are left out on both sides
    add(rowsOf, name, 1);
    if (!['cancelled', 'rts', 'jj'].includes(status)) add(map, name, Math.max(1, Number(r.items) || 1));
  }
  // The sheet row lands some seconds after the print. A sticker counts by itself only while its row is not in the sheet yet:
  // printed in the last minute, or still waiting to be sent. Older ones follow the sheet, so a row deleted there is not counted.
  const from = liveDayStart().getTime(), waiting = new Set(sheetOutbox.map((r) => handleKey(r.username))), seen = new Set();
  const byHand = !S.sheetWriteUrl.trim();
  const sticker = (name, price, at) => {
    if (!(Number(price) > 0)) return;
    // Not printed yet, or printed after the sheet was last read: surely not in those rows, so it counts on top of them.
    if (known && at > (MINED.end || Infinity)) { add(map, name, 1); return; }
    add(printed, name, 1);
    if (!known || byHand || at > MINED.at - 60000 || waiting.has(handleKey(name))) add(fresh, name, 1);
  };
  for (const r of ledger) {
    if (r.reprint || !(r.at >= from) || (r.key && seen.has(r.key))) continue;
    if (r.key) seen.add(r.key);
    sticker(r.username, r.price, r.at);
  }
  for (const job of openJobs()) {
    const k = job.buyer?.sheetKey;
    if (job.reprint || job.test || (k && (seen.has(k) || sheetWritten.has(k)))) continue;
    if (k) seen.add(k);
    sticker(job.buyer?.username, job.buyer?.price, Date.now() + 1);
  }
  for (const [k, n] of fresh) {
    const missing = Math.min(n, (printed.get(k) || 0) - (rowsOf.get(k) || 0));
    if (missing > 0) map.set(k, (map.get(k) || 0) + missing);
  }
  Object.assign(MINED, { map, key });
  return map;
}
/** Stickers not recorded as printed yet: the one printing now, one that stopped with an error (Retry), then the waiting ones. */
const openJobs = () => [printingJob, failedJob?.job, ...queue].filter(Boolean);
const printQueueKey = () => openJobs().map((job) => job.buyer?.username).join(',');
/* Dec 23: which mine this is for the buyer on this live ("Mine #4 this live"), shown in Pinned Buyer and the preview, never on
   the sticker. Same count as FREE's "Mined" (FREE, JJ, RTS and CANCELLED left out; checked-out items count), plus this item
   while its sticker is not printed yet. 0 = a FREE / ₱0 pin. */
function mineNo(b) {
  if (!b?.username || !(Number(b.price) > 0)) return 0;
  if (Date.now() - MINED.at > 60000 || MINED.tab !== dailyTabName()) minedLoad();
  // Its own sticker is already in the count once it is printed, printing or waiting.
  const printed = b.sheetKey && (ledger.some((r) => r.key === b.sheetKey && !r.reprint)
    || openJobs().some((job) => !job.reprint && !job.test && job.buyer?.sheetKey === b.sheetKey));
  return minedCount(b.username).n + (printed ? 0 : 1);
}
/** Items mined on this live; known = the live's tab was read, so the number is complete. */
const minedCount = (username) => ({ n: minedMap().get(handleKey(username)) || 0, known: MINED.tab === dailyTabName() });
function minedFill(tag) {
  const min = freeMin();
  tag.hidden = !AYUDA_ON || !min;
  if (tag.hidden) return;
  const { n, known } = minedCount(tag.dataset.mined);
  tag.className = `engPill minedTag ${n >= min ? 'yes' : 'no'}`;
  tag.textContent = `Mined ${n}/${min}${known || n >= min ? '' : ' ?'}`;
}
function minedTag(username) {
  const tag = el('span', { title: 'FREE is on: items mined on this live / items needed for a free item. ? = the sheet was not read yet.' });
  tag.dataset.mined = username;
  minedFill(tag);
  return tag;
}
function minedRefresh() { feedKeepStill(() => { for (const tag of document.querySelectorAll('[data-mined]')) minedFill(tag); }); topSoon(); }
/* TOP 10 of this live: most mined items, taps and shares, counting every viewer. Drawn only while the panel is open,
   at most once every 3 seconds, so it costs nothing when closed and never slows the comments. */
var TOP = { open: false, timer: 0 };
function topSoon() {
  if (!TOP.open || TOP.timer) return;
  TOP.timer = setTimeout(() => { TOP.timer = 0; if (TOP.open) topDraw(); }, 3000);
}
/* Dec 25: who is still watching. TikTok never says who left, so this is the last time each viewer did something the app can see:
   joined, commented, tapped, shared, reposted or sent a gift. Kept for this tab, so a refresh does not empty it. */
var HERE = { at: null, dirty: false, only: false };
const HERE_MS = 5 * 60000;
function hereMap() {
  if (HERE.at) return HERE.at;
  HERE.at = new Map();
  try { for (const [key, at] of JSON.parse(sessionStorage.getItem('livepin.here') || '[]')) if (Date.now() - at < 6 * 3600000) HERE.at.set(key, at); } catch { /* starts empty */ }
  for (const c of comments) if (c.platform === 'tiktok' && c.at) hereMark([c.username], c.at);
  return HERE.at;
}
function hereMark(names, at = Date.now()) {
  const map = hereMap();
  for (const name of names) {
    const key = handleKey(name);
    if (key && !key.startsWith('#') && at > (map.get(key) || 0)) { map.set(key, at); HERE.dirty = true; }
  }
}
const hereNow = (key) => Date.now() - (hereMap().get(key) || 0) < HERE_MS;
function hereAgo(key) {
  const at = hereMap().get(key);
  if (!at) return '';
  const min = Math.floor((Date.now() - at) / 60000);
  return min < 1 ? 'now' : min < 60 ? `${min}m` : `${Math.floor(min / 60)}h`;
}
function hereSave() {
  if (!HERE.dirty) return;
  HERE.dirty = false;
  try { sessionStorage.setItem('livepin.here', JSON.stringify([...HERE.at])); } catch { /* only for a refresh */ }
}
setInterval(() => { hereSave(); topSoon(); }, 10000); // the minutes move on even when nobody does anything
window.addEventListener('pagehide', hereSave);
/** Only the active viewers in the lists. The panel keeps its height, so the comments below do not move under the mouse. */
function hereOnly(on) {
  const panel = $('topPanel');
  HERE.only = false;
  panel.style.minHeight = '';
  if (TOP.open) topDraw();
  if (on && TOP.open) panel.style.minHeight = `${panel.offsetHeight}px`;
  HERE.only = on;
  $('hereBtn').classList.toggle('active', on);
  $('hereBtn').setAttribute('aria-pressed', String(on));
  if (on && TOP.open) topDraw();
}
/** One line: the whole username, then the TikTok name small beside it, cut with … when space is short. Only the username when no name is known or it is the same. */
function topWho(key, known) {
  const name = String(known.get(key) || '').trim();
  const same = !name || handleKey(name) === key;
  const ago = hereAgo(key);
  const title = ago ? `Last active: ${ago === 'now' ? 'just now' : `${ago} ago`}` : 'No activity seen yet';
  return el('span', { class: 'topName' }, el('i', { class: `hereDot${hereNow(key) ? ' on' : ''}`, title }), el('span', { text: key }), same ? null : el('small', { text: name }), ago && ago !== 'now' ? el('em', { class: 'hereAgo', text: ago, title }) : null);
}
/** Names the page itself has seen: stickers printed and comments in the list (a name guessed from the username is left out). */
function topKnownNames() {
  const known = new Map();
  for (const r of [...ledger, ...comments]) if (r.displayName && r.displayName !== Label.nameFromHandle(r.username)) known.set(handleKey(r.username), r.displayName);
  for (const [key, name] of ENG_NAMES) known.set(key, name); // what TikTok sent wins
  return known;
}
function topDraw() {
  const names = topKnownNames();
  const own = handleKey(S.hostHandle), isShop = (key) => key === own; // the shop's own accounts are not buyers
  const top = (pairs) => pairs.filter(([key, n]) => n > 0 && key && !key.startsWith('#') && !isShop(key) && (!HERE.only || hereNow(key))).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 10);
  const fill = (id, list, text, empty) => $(id).replaceChildren(...(list.length
    ? list.map(([key, n]) => el('li', { title: names.get(key) ? `${key} (${names.get(key)})` : key }, topWho(key, names), el('b', { text: text(n, key) })))
    : [el('li', { class: 'topNone', text: empty })]));
  const num = (n) => Number(n).toLocaleString('en-US');
  const viewers = [...ENG];
  const known = MINED.tab === dailyTabName();
  const none = HERE.only ? 'No one active now' : 'None yet';
  $('hereCount').textContent = num([...hereMap().keys()].filter((key) => hereNow(key) && !isShop(key)).length);
  fill('topMined', top([...minedMap()]), num, known ? none : 'Reading the sheet…');
  fill('topTaps', top(viewers.map(([key, v]) => [key, v[0]])), num, none);
  fill('topShares', top(viewers.map(([key, v]) => [key, v[1]])), num, none);
  // Gifts: the whole list stays hidden until someone gives one. Most coins first.
  const gifts = viewers.filter(([key, v]) => v[4] && !key.startsWith('#') && !isShop(key) && (!HERE.only || hereNow(key)))
    .map(([key, v]) => ({ key, coins: v[3] || 0, list: Object.entries(v[4]).sort((x, y) => y[1] - x[1]) }))
    .sort((x, y) => y.coins - x.coins || y.list.length - x.list.length).slice(0, 10);
  $('topGiftBox').hidden = !gifts.length;
  $('topGifts').replaceChildren(...gifts.map(({ key, coins, list }) => {
    const given = list.map(([name, n]) => `${name} ×${n}`).join(', ');
    return el('li', { title: `${key}: ${given}` }, topWho(key, names), el('span', { class: 'topGift', text: given }), el('b', { text: `${num(coins)} ${coins === 1 ? 'coin' : 'coins'}` }));
  }));
}
function topToggle(open) {
  TOP.open = open;
  $('topPanel').hidden = !open;
  $('topBtn').classList.toggle('active', open);
  $('topBtn').setAttribute('aria-expanded', String(open));
  if (!open) { hereOnly(false); return; }
  topDraw();
  if (Date.now() - MINED.at > 45000 || MINED.tab !== dailyTabName()) minedLoad();
}
function mannRefresh() {
  $('mannState').textContent = S.mannOn === true ? 'ON' : 'OFF';
  $('mannBtn').setAttribute('aria-pressed', String(S.mannOn === true));
  $('mannNote').hidden = S.mannOn !== true;
  $('mannRow').classList.toggle('on', S.mannOn === true);
  for (const tag of document.querySelectorAll('[data-eng]')) engFill(tag);
}
function engFill(tag) {
  if (tag.classList.contains('engMiss')) {
    const lack = mannOn() ? mannLack(tag.dataset.eng) : '';
    tag.hidden = !lack;
    tag.textContent = lack ? `Needs ${lack} more` : '';
    return;
  }
  const [likes, shares, reposts] = ENG.get(tag.dataset.eng) || [0, 0, 0];
  const big = tag.classList.contains('big');
  const pill = (ok, text, label) => el('span', { class: `engPill ${ok ? 'yes' : 'no'}` }, el('b', { text }), label ? ` ${label}` : null);
  tag.hidden = !ENG_ON;
  const on = mannOn();
  const [minTaps, minShares] = on ? mannMin() : [1, 1];
  const parts = on ? [mannLack(tag.dataset.eng) ? pill(false, 'NOT ENOUGH') : pill(true, '✓ OK')] : [];
  if (!likes && !shares && !reposts && !on) parts.push(pill(false, 'No taps or shares yet'));
  else {
    parts.push(pill(likes >= minTaps, `❤ ${Number(likes).toLocaleString('en-US')}`, big ? 'taps (at least)' : ''), pill(shares >= minShares, `↗ ${shares}`, shares === 1 ? 'share' : 'shares'));
    if (reposts) parts.push(pill(true, `🔁 ${reposts}`, 'repost'));
  }
  tag.replaceChildren(...parts);
}
/** The red line under a comment: what is still missing for TAP/SHARE CONTRI. */
function engMiss(username) {
  const line = el('div', { class: 'engMiss' });
  line.dataset.eng = handleKey(username);
  engFill(line);
  return line;
}
function engTag(username, big = false) {
  const tag = el('span', { class: `engTag${big ? ' big' : ''}`, title: 'Taptap and shares seen from this viewer today. TikTok does not send every taptap, so the real number can be higher.' });
  tag.dataset.eng = handleKey(username);
  engFill(tag);
  return tag;
}
function engUpdate(users, reset, names) {
  const first = !ENG_ON;
  ENG_ON = true;
  if (reset) ENG.clear();
  for (const key of Object.keys(users || {})) ENG.set(key, users[key]);
  for (const key of Object.keys(names || {})) ENG_NAMES.set(key, names[key]);
  feedKeepStill(() => { for (const tag of document.querySelectorAll('[data-eng]')) if (first || reset || Object.hasOwn(users, tag.dataset.eng)) engFill(tag); });
  topSoon();
}
/** Everything recorded so far today, when the page opens or reconnects. */
async function engLoad() {
  try {
    const res = await fetch(`/api/engage?tab=${liveTabFor(new Date())}&hour=${Number(S.liveDayStartHour) || 0}`, { cache: 'no-store' });
    if (!res.ok) return;
    const got = await res.json();
    engUpdate(got.users || {}, false, got.names);
  } catch { /* the app was not restarted yet */ }
}
const clampQty = (value) => Math.min(20, Math.max(1, Number(value) || 1));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let toastTimer;
function toast(title, sub = '', type = 'success', ms = 4000) {
  $('toast').hidden = false;
  $('toast').className = `toast ${type}`;
  $('toastTitle').textContent = title;
  $('toastSub').textContent = sub;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}

function log(line) {
  const box = $('debugLog');
  box.textContent = `${timeNow()} ${line}\n${box.textContent}`.slice(0, 6000);
}

/* ---------- sounds ---------- */

let audio;
function audioContext() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    return audio;
  } catch { return null; }
}
function tone(notes, gain = 0.12) {
  const ctx = audioContext();
  if (!ctx) return;
  const start = ctx.currentTime;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = 'square';
  notes.forEach(([freq, at]) => osc.frequency.setValueAtTime(freq, start + at));
  vol.gain.setValueAtTime(Math.max(0.0001, gain), start);
  vol.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
  osc.connect(vol);
  vol.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + 0.28);
}
const beep = () => { if (S.soundAlerts) tone([[880, 0], [1174, 0.08]], 0.05); };
const printChime = () => { if (S.soundAlerts) tone([[987.77, 0], [1318.51, 0.08]]); };

/** Makes a TikTok name sayable: no emoji, no @, and dots and underscores become pauses. */
function speakableName(text) {
  return String(text ?? '')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}️‍]/gu, '')
    .replace(/^@+/, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const jjAlertText = (name) => `JJ alert: ${name}`;
const rtsAlertText = (name) => `RTS alert: ${name}`;
const newMinerAlertText = (name, mineNumber) => `${name}, this is mine number ${mineNumber} today`;
// What the voice says. Each phrase can be changed in Settings; an empty box uses the standard words.
const PHRASE_DEFAULTS = { jjPhrase: 'May joy joy na pumasok sa live', jjJoinPhrase: 'May joy joy na pumasok sa live', rtsPhrase: 'May R T S na pumasok sa live', joinPhrase: 'May R T S na pumasok sa live', newMinerPhrase: '{name}, pang {number} na mine mo na' };
function spokenPhrase(key, vars) {
  const text = String(jj.settings[key] || '').trim() || PHRASE_DEFAULTS[key];
  return text.replace(/\{(name|type|number)\}/gi, (match, k) => String(vars[k.toLowerCase()] ?? ''));
}

// Alerts wait their turn so none is cut off, but a busy live must not build up a long backlog.
const MAX_SPOKEN_WAITING = 3;
/**
 * The voice that reads Tagalog most clearly. A Filipino voice first (Microsoft Edge has
 * "Angelo" and "Blessica" Filipino voices), then Indonesian or Malay, which say Tagalog words
 * the way they are spelled, and only then the default English voice.
 */
function alertVoice() {
  const voices = speechSynthesis.getVoices();
  const chosen = jj.settings.voiceName && voices.find((v) => v.name === jj.settings.voiceName); // picked in Settings -> Alert voice
  if (chosen) return chosen;
  const by = (re) => voices.filter((v) => re.test(v.lang));
  const natural = (list) => list.find((v) => /natural|online|google/i.test(v.name)) ?? list[0];
  return natural(by(/^(fil|tl)\b/i)) ?? natural(by(/^id\b|^in\b/i)) ?? natural(by(/^ms\b/i)) ?? null;
}
if ('speechSynthesis' in window) speechSynthesis.getVoices(); // Starts loading the voice list early.

// One alert at a time. Edge sometimes never reports the end of a voice (or an online voice does not start), which used to
// block every alert after it: each one now has a time limit, one more try with a voice on the laptop, and a tone at the end.
const spokenQueue = [];
let speakingNow = null; // kept here so the browser does not drop it halfway
function sayAlert(text) {
  if (!('speechSynthesis' in window) || spokenQueue.length + (speakingNow ? 1 : 0) >= MAX_SPOKEN_WAITING) return;
  spokenQueue.push({ text, local: false });
  sayNext();
}
function sayNext() {
  if (speakingNow || !spokenQueue.length) return;
  const item = spokenQueue.shift();
  const voice = new SpeechSynthesisUtterance(item.text);
  const picked = item.local ? speechSynthesis.getVoices().find((v) => v.localService) : alertVoice();
  if (picked) { voice.voice = picked; voice.lang = picked.lang; }
  voice.volume = Math.max(0, Math.min(1, jj.settings.soundVolume));
  voice.rate = 0.9;
  let started = false, over = false, timer = 0;
  const finish = (ok) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    speakingNow = null;
    if (!ok) {
      speechSynthesis.cancel();
      if (!item.local) spokenQueue.unshift({ ...item, local: true });
      else tone([[880, 0], [1174, 0.08]], 0.12 * voice.volume);
    }
    setTimeout(sayNext, 50);
  };
  voice.onstart = () => { started = true; clearTimeout(timer); timer = setTimeout(() => finish(true), 20000); };
  voice.onend = () => finish(true);
  voice.onerror = () => finish(started);
  timer = setTimeout(() => finish(false), 6000);
  speakingNow = voice;
  speechSynthesis.resume();
  speechSynthesis.speak(voice);
}

/* ---------- timers that keep running while this tab is not in front ---------- */

// Chrome slows page timers to about once a second when the tab is hidden, and the printer
// library waits on a timer before every row of the label. Worker timers are not slowed.
const sleepInWorker = (() => {
  const waiting = new Map();
  let nextId = 0;
  let worker = null;
  const wakeAll = () => {
    worker = null;
    for (const wake of waiting.values()) wake();
    waiting.clear();
  };
  try {
    // Windows timers overshoot short waits by many milliseconds, and the wait before each label
    // row adds up. Short waits count the clock instead. This only occupies the worker's own thread.
    const code = `onmessage = ({ data: { id, ms } }) => {
      if (ms > 25) { setTimeout(() => postMessage(id), ms); return; }
      const end = performance.now() + ms;
      while (performance.now() < end);
      postMessage(id);
    };`;
    worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    worker.onmessage = (e) => {
      waiting.get(e.data)?.();
      waiting.delete(e.data);
    };
    worker.onerror = wakeAll;
  } catch { worker = null; }
  return (ms) => new Promise((resolve) => {
    if (!worker) { setTimeout(resolve, ms); return; }
    const id = ++nextId;
    waiting.set(id, resolve);
    worker.postMessage({ id, ms });
  });
})();
nb.Utils.sleep = sleepInWorker;

/* ---------- printer ---------- */

/** Counts Bluetooth writes for one label, to show whether the wait is in the writes or the pacing. */
function measureWrites(channel) {
  const stats = { packets: 0, writeMs: 0 };
  const write = channel.writeValueWithoutResponse;
  channel.writeValueWithoutResponse = async (data) => {
    const startedAt = performance.now();
    try {
      return await write.call(channel, data);
    } finally {
      stats.packets += 1;
      stats.lastWriteAt = performance.now();
      stats.writeMs += stats.lastWriteAt - startedAt;
    }
  };
  return { stats, stop: () => { delete channel.writeValueWithoutResponse; } };
}

/**
 * Turbo: puts two label rows in one Bluetooth write. Timing showed the Bluetooth link carries about
 * one write every 40ms however fast the app sends, so fewer writes is what can shorten the wait.
 * Off by default, because not every printer may accept this.
 */
function bundleRows(channel, paceMs) {
  const ROW_COMMANDS = new Set([131, 132, 133]);
  const MAX_BYTES = 122;
  const write = channel.writeValueWithoutResponse.bind(channel);
  let parts = [];
  let size = 0;
  const flush = async () => {
    if (!size) return;
    const joined = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    parts = [];
    size = 0;
    await sleepInWorker(paceMs);
    await write(joined.buffer);
  };
  channel.writeValueWithoutResponse = async (data) => {
    const bytes = new Uint8Array(data);
    if (bytes[0] !== 0x55 || bytes[1] !== 0x55 || !ROW_COMMANDS.has(bytes[2])) {
      await flush(); // Anything else, such as page end, must follow every row before it.
      return write(data);
    }
    if (size + bytes.length > MAX_BYTES) await flush();
    parts.push(bytes);
    size += bytes.length;
    return undefined;
  };
}

const printer = {
  client: null,
  connected: false,
  connecting: false,
  detectedPaper: null,

  selectedMeta() {
    if (this.connected) {
      const meta = this.client?.getModelMetadata();
      if (meta) return meta;
    }
    return S.niimbotModelKey === 'auto' ? null : nb.getPrinterMetaByModel(S.niimbotModelKey);
  },
  dpi() { return this.selectedMeta()?.dpi === 300 ? 300 : 203; },
  name() { return this.client?.getModelMetadata()?.model ?? 'Niimbot'; },

  makeClient() {
    if (this.client) return;
    this.client = new nb.NiimbotBluetoothClient();
    this.client.setFetchRfidOnPrintEnd(false); // The roll is read on connect. Re-reading delays the next label.
    // Same check as the library's, on the timer above so a hidden tab does not slow it.
    const { protocol } = this.client;
    protocol.waitUntilPrintFinishedByStatusPoll = async (pages, intervalMs = 300) => {
      for (;;) {
        await sleepInWorker(intervalMs);
        const status = await protocol.getPrintStatus(2);
        if (status.page === pages) return;
      }
    };
    this.client.on('disconnect', () => {
      this.connected = false;
      refresh();
      toast('Printer disconnected', 'Turn it on and click Pair Niimbot.', 'error');
    });
  },

  async connect(authorizedDevice) {
    this.makeClient();
    this.connecting = true;
    refresh();
    try {
      const info = await this.client.connect(authorizedDevice ? { authorizedDevice } : undefined);
      if (info?.deviceName) store('mymp_niimbot_name', info.deviceName);
      this.client.setPacketInterval(Number(S.blePacingMs) || 10);
      this.connected = true;
      this.readRoll();
    } finally {
      this.connecting = false;
      refresh();
    }
  },

  /** Reconnects without the picker. Only works when Chrome already remembers the printer. */
  async reconnectRemembered() {
    if (typeof navigator.bluetooth?.getDevices !== 'function') return;
    try {
      const devices = await navigator.bluetooth.getDevices();
      const saved = load('mymp_niimbot_name', '');
      const device = devices.find((d) => d.name === saved);
      if (device) await this.connect(device);
    } catch { /* The printer is off or out of range: pairing by hand still works. */ }
  },

  readRoll() {
    const info = this.client.getRfidInfo?.()?.labelRfidInfo;
    const text = `${info?.barCode ?? ''} ${info?.serialNumber ?? ''}`.toLowerCase();
    this.detectedPaper = /40[*x]?20/.test(text) ? '40x20'
      : /50[*x]?30/.test(text) || info?.allPaper === 230 ? '50x30'
        : info?.allPaper === 320 || info?.allPaper === 160 ? '40x20' : null;
    refresh();
  },

  async print(canvas, copies) {
    const meta = this.selectedMeta();
    const direction = meta?.printDirection ?? 'top';
    const across = direction === 'top' ? canvas.width : canvas.height;
    if (meta?.printheadPixels && across > meta.printheadPixels) {
      throw new Error(`This label is too wide for the ${meta.model}. Its printhead is ${Math.floor((meta.printheadPixels * 25.4) / meta.dpi)} mm wide.`);
    }
    const taskName = this.client.getPrintTaskType()
      ?? (meta ? nb.findPrintTask(meta.model) : undefined)
      ?? 'B1';
    const density = meta
      ? Math.min(meta.densityMax, Math.max(meta.densityMin, Number(S.niimbotDensity)))
      : Number(S.niimbotDensity);
    const paceMs = Number(S.blePacingMs) || 10;
    const turbo = Boolean(S.bleTurbo && this.client.channel);
    this.client.setPacketInterval(turbo ? 0 : paceMs); // In Turbo the wait happens before each joined write.
    this.client.stopHeartbeat(); // Status checks would compete with the label data.
    const image = nb.ImageEncoder.encodeCanvas(canvas, nb.PageColorType.SingleColor, direction);
    const task = this.client.protocol.newPrintTask(taskName, { totalPages: copies, density, labelType: nb.LabelType.WithGaps });
    const probe = this.client.channel ? measureWrites(this.client.channel) : null;
    if (turbo) bundleRows(this.client.channel, paceMs);
    try {
      const startedAt = performance.now();
      await task.printInit();
      const initAt = performance.now();
      await task.printPage(image, copies);
      const sentAt = performance.now();
      const packets = probe?.stats.packets ?? 0;
      const writeMs = probe?.stats.writeMs ?? 0;
      // After the last write the app is only waiting for the printer to confirm the page.
      const confirmMs = probe?.stats.lastWriteAt ? sentAt - probe.stats.lastWriteAt : 0;
      probe?.stop();
      await task.waitForPageFinished();
      await task.waitForFinished();
      return {
        initMs: initAt - startedAt,
        pageMs: sentAt - initAt,
        finishMs: performance.now() - sentAt,
        packets,
        writeMs,
        confirmMs,
        model: meta?.model ?? 'unknown model',
        task: taskName,
      };
    } finally {
      probe?.stop();
      await task.printEnd().catch(() => {});
      this.client.setPacketInterval(paceMs);
      if (this.connected) this.client.startHeartbeat();
    }
  },
};

// Auto-Detect with a Windows printer: the paper size saved for the DEFAULT Windows printer
// (the one auto-print uses), such as "TIKTOK (50X30)". Read again every minute and on changes.
const winPaper = { printer: '', paper: null, size: null, at: 0, loading: false, error: '' };

/** '50x30' or '40x20' for a sticker-sized paper (either way round), otherwise null. */
function stickerSizeOf(p) {
  if (!p) return null;
  const short = Math.min(p.width, p.height);
  const long = Math.max(p.width, p.height);
  if (Math.abs(short - 30) <= 3 && Math.abs(long - 50) <= 4) return '50x30';
  if (Math.abs(short - 20) <= 3 && Math.abs(long - 40) <= 4) return '40x20';
  return null;
}

const autoFromWindows = () => S.paperSizeMode === 'auto' && S.printerConnectionMode === 'system';

async function refreshWinPaper(force = false) {
  if (S.printerConnectionMode !== 'system' || winPaper.loading) return;
  if (!force && Date.now() - winPaper.at < 60000) return;
  winPaper.loading = true;
  try {
    const res = await fetch('/api/printer-default');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.status);
    winPaper.printer = data.name || '';
    winPaper.paper = data.paper;
    winPaper.size = stickerSizeOf(data.paper);
    winPaper.error = '';
  } catch (err) {
    winPaper.error = err.message || String(err);
  } finally {
    winPaper.at = Date.now();
    winPaper.loading = false;
    refresh();
  }
  if (autoFromWindows() && winPaper.size && queue.length) pumpQueue(); // Stickers held for the wrong paper print now.
}
setInterval(() => refreshWinPaper(), 60000);

function renderAutoPaper() {
  const note = $('autoPaperNote');
  if (!note) return;
  let text = "Niimbot: reads the roll's RFID chip. Windows printer: reads the default printer's paper size.";
  let warn = false;
  if (S.paperSizeMode === 'auto' && S.printerConnectionMode === 'ble') {
    text = printer.detectedPaper ? `Niimbot roll detected: ${printer.detectedPaper.replace('x', '×')} mm.` : "Niimbot: reads the roll's RFID chip once the printer is connected.";
  } else if (autoFromWindows()) {
    const p = winPaper.paper;
    const paperName = p ? (p.name && /\d/.test(p.name) ? p.name : `${Math.round(p.width)} × ${Math.round(p.height)} mm`) : '';
    if (winPaper.error) { text = `Could not read the Windows printer: ${winPaper.error}. Using ${(S.activePaperSize || '50x30').replace('x', '×')}.`; warn = true; } else if (!winPaper.at) text = 'Reading your default Windows printer…';
    else if (!p) { text = `Windows does not say the paper size of "${winPaper.printer}". Using ${(S.activePaperSize || '50x30').replace('x', '×')}.`; warn = true; } else if (winPaper.size) text = `Windows printer "${winPaper.printer}": ${paperName} → ${winPaper.size.replace('x', '×')} mm stickers.`;
    else { text = `⚠ The default Windows printer "${winPaper.printer}" is set to ${paperName}, not a sticker size. Stickers wait until the default printer is your 50×30 (or 40×20) sticker printer.`; warn = true; }
  } else if (S.paperSizeMode === 'auto') {
    text = 'Works with Niimbot Bluetooth or a Windows printer (System Print). Now using 50×30.';
  }
  note.textContent = text;
  note.classList.toggle('amberText', warn);
}

function activePaper() {
  if (S.paperSizeMode === 'auto') {
    if (S.printerConnectionMode === 'ble' && printer.detectedPaper) return printer.detectedPaper;
    if (autoFromWindows() && winPaper.size) return winPaper.size;
    return S.activePaperSize || '50x30';
  }
  return S.paperSizeMode;
}

function systemPrint(canvas, copies, paper) {
  const [w, h] = paper === '40x20' ? [40, 20] : [50, 30];
  const src = canvas.toDataURL('image/png');
  const frame = el('iframe', { title: 'Niimbot label print', 'aria-hidden': 'true', style: 'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0' });
  document.body.append(frame);
  const doc = frame.contentDocument;
  const style = doc.createElement('style');
  // Label anchored to the left edge (not centred): Edge can use a wider page than 50 mm, and a
  // centred label then lands about 1 cm off on the sticker.
  // No fixed page size, so the paper picked in the print window is used (the FlashLabel's 50x30
  // stickers). The label keeps its ${w}x${h} shape at about 46x27.5 mm, a little smaller
  // than the sticker and moved down slightly, so the printer never cuts off the logo, date or
  // store name, or spills the bottom onto the next sticker.
  style.textContent = `@page{margin:0}html,body{margin:0;padding:0}
    img{display:block;width:auto;height:auto;max-width:48mm;max-height:27.5mm;margin:1.2mm 0 0 3mm;
      break-inside:avoid;break-after:page}img:last-child{break-after:auto}`;
  doc.head.append(style);
  for (let i = 0; i < copies; i++) {
    const img = doc.createElement('img');
    img.src = src;
    doc.body.append(img);
  }
  return new Promise((resolve) => {
    const done = () => { frame.remove(); resolve(); };
    frame.contentWindow.addEventListener('afterprint', done, { once: true });
    setTimeout(done, 120000);
    setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); }, 250);
  });
}

/* ---------- FlashLabel over Bluetooth (TEST) ---------- */
// The FlashLabel (Y41BT) has no published Bluetooth protocol. This test mode sends TSPL, the label
// language most printers of this kind understand, over the usual printer write channels. If a
// label prints wrong, the settings under FlashLabel Bluetooth flip, invert or move it.
const FLASH_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];
const flash = {
  device: null,
  ch: null,
  connected: false,
  connecting: false,
  name() { return this.device?.name || 'FlashLabel'; },

  async connect() {
    this.connecting = true;
    refresh();
    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: 'Y41' }, { namePrefix: 'Flash' }, { namePrefix: 'FLASH' }],
        optionalServices: FLASH_SERVICES,
      });
      device.addEventListener('gattserverdisconnected', () => {
        if (!this.connected) return;
        this.connected = false;
        this.ch = null;
        toast('FlashLabel disconnected', 'Turn it on and click Pair FlashLabel.', 'error');
        refresh();
      });
      const server = await device.gatt.connect();
      // Known print channels first; otherwise the first channel that accepts writes.
      const PREFERRED = ['2af1', 'ff02', 'ffe1', 'ae01', '49535343-8841-43f4-a8d4-ecbe34729bb3', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'];
      const writable = [];
      for (const service of await server.getPrimaryServices()) {
        for (const c of await service.getCharacteristics()) {
          const p = c.properties;
          log(`flash: service ${service.uuid} channel ${c.uuid} write=${p.write} fast=${p.writeWithoutResponse} notify=${p.notify}`);
          if (p.writeWithoutResponse || p.write) writable.push(c);
        }
      }
      const short = (uuid) => (/^0000(....)-0000-1000-8000-00805f9b34fb$/.exec(uuid)?.[1] ?? uuid);
      const ch = writable.find((c) => PREFERRED.includes(short(c.uuid))) ?? writable[0] ?? null;
      if (!ch) {
        device.gatt.disconnect();
        throw new Error('This printer has no print channel the app recognises.');
      }
      log(`flash: ${device.name} via service ${ch.service.uuid}, channel ${ch.uuid}`);
      this.device = device;
      this.ch = ch;
      this.connected = true;
    } finally {
      this.connecting = false;
      refresh();
    }
  },

  async disconnect() {
    this.connected = false;
    this.ch = null;
    this.device?.gatt?.disconnect();
  },

  async send(bytes) {
    log(`flash: sending ${bytes.length} bytes on ${this.ch.uuid}`);
    // Writes the printer confirms are slower but never dropped, so they are used when offered.
    // Otherwise small pieces with a pause, so the printer's buffer does not overflow.
    const confirmed = this.ch.properties.write;
    const size = confirmed ? 180 : 100;
    for (let i = 0; i < bytes.length; i += size) {
      const part = bytes.slice(i, i + size);
      if (confirmed) {
        await this.ch.writeValueWithResponse(part);
      } else {
        await this.ch.writeValueWithoutResponse(part);
        await sleepInWorker(30);
      }
    }
  },

  /** One 50x30 label, drawn about 46x27.5 mm like System Print, as a TSPL bitmap. */
  async print(canvas, copies) {
    const dotsPerMm = 8; // 203 dpi
    const offX = Math.max(0, Number(S.flashOffsetX) || 0);
    const offY = Math.max(0, Number(S.flashOffsetY) || 0);
    const pageW = Math.round((50 + offX) * dotsPerMm);
    const pageH = 30 * dotsPerMm;
    const widthBytes = Math.ceil(pageW / 8);
    const page = document.createElement('canvas');
    page.width = widthBytes * 8;
    page.height = pageH;
    const ctx = page.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, page.width, page.height);
    const w = 368;
    const h = Math.round(w * canvas.height / canvas.width);
    const x = Math.round(offX * dotsPerMm + (50 * dotsPerMm - w) / 2);
    const y = Math.round((1.2 + offY) * dotsPerMm);
    ctx.drawImage(canvas, x, y, w, Math.min(h, pageH - y));
    const pixels = ctx.getImageData(0, 0, page.width, page.height).data;
    const bits = new Uint8Array(widthBytes * pageH);
    const blackBit = S.flashInvert ? 1 : 0; // TSPL: 0 prints black. Some printers use 1.
    for (let row = 0; row < pageH; row++) {
      for (let byte = 0; byte < widthBytes; byte++) {
        let value = 0;
        for (let bit = 0; bit < 8; bit++) {
          const i = (row * page.width + byte * 8 + bit) * 4;
          const dark = pixels[i] * 0.3 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.11 < 128;
          if ((dark ? blackBit : 1 - blackBit) === 1) value |= 0x80 >> bit;
        }
        bits[row * widthBytes + byte] = value;
      }
    }
    const enc = new TextEncoder();
    // Without the gap sensor each label moves 33 mm (30 mm sticker + 3 mm gap), as on USB.
    const head = enc.encode([
      S.flashGapSensor ? `SIZE ${50 + offX} mm,30 mm` : `SIZE ${50 + offX} mm,33 mm`,
      S.flashGapSensor ? 'GAP 3 mm,0 mm' : 'GAP 0 mm,0 mm',
      `DIRECTION ${S.flashFlip ? 0 : 1},0`,
      'REFERENCE 0,0',
      'CLS',
      `BITMAP 0,0,${widthBytes},${pageH},0,`,
    ].join('\r\n'));
    const tail = enc.encode(`\r\nPRINT 1,${Math.max(1, copies | 0)}\r\n`);
    const all = new Uint8Array(head.length + bits.length + tail.length);
    all.set(head, 0);
    all.set(bits, head.length);
    all.set(tail, head.length + bits.length);
    await this.send(all);
    log('flash: label sent');
  },
};

/* ---------- Share to the printer's own app (phone and tablet, any brand) ---------- */
// Every label printer has its own phone app (NIIMBOT, FlashLabel, Phomemo…) that can print a picture.
// The label is handed to it through the phone's Share menu. Phones only open that menu on a tap,
// so each label waits for the seller to tap Send to printer app.
function shareLabel(canvas, job) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error('Could not make the label picture.')); return; }
      const safe = job.buyer.username.replace(/[^\w.-]+/g, '') || 'label';
      const file = new File([blob], `label-${safe}-${Date.now()}.png`, { type: 'image/png' });
      const panel = $('sharePanel');
      const copies = job.quantity > 1 ? ` · set ${job.quantity} copies in the printer app` : '';
      $('shareText').textContent = `Sticker for ${job.buyer.username} (${priceText(job.buyer.price)}) is ready${copies}`;
      const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
      $('shareMore').textContent = [queue.length ? `${plural(queue.length, 'more label')} waiting` : '', apple ? 'Printer app not in the list? Tap Save Image, then print the picture from the printer app.' : ''].filter(Boolean).join(' · ');
      const preview = $('sharePreview');
      preview.width = canvas.width;
      preview.height = canvas.height;
      preview.getContext('2d').drawImage(canvas, 0, 0);
      panel.hidden = false;
      $('toast').hidden = true; // The "Printing…" notice would cover the button.
      const finish = (fn) => {
        panel.hidden = true;
        $('shareSend').onclick = null;
        $('shareSkip').onclick = null;
        fn();
      };
      $('shareSend').onclick = async () => {
        const data = { files: [file] }; // Picture only: with a title, some iPhone apps get just the text.
        if (navigator.canShare?.(data)) {
          try {
            await navigator.share(data);
            finish(resolve);
          } catch (err) {
            // Closing the Share menu without picking an app leaves the label waiting.
            if (err?.name !== 'AbortError') finish(() => reject(new Error(err?.message || 'Share did not work.')));
          }
          return;
        }
        // No Share menu for pictures (an older browser): save the picture to print from the printer app.
        const link = el('a', { href: URL.createObjectURL(file), download: file.name });
        document.body.append(link);
        link.click();
        link.remove();
        toast('Label saved as a picture', 'Open your printer app and print it from Photos or Files.', 'info', 8000);
        finish(resolve);
      };
      $('shareSkip').onclick = () => finish(() => reject(new Error('Not sent to the printer app.')));
    }, 'image/png');
  });
}

/* ---------- print queue: one label at a time, in the order they were sent ---------- */

const queue = [];
let printing = false;
let failedJob = null;
let printingJob = null; // the job printing now: out of the queue, not in the ledger yet

function enqueue(job) {
  // The mine number printed on the sticker ("#4"), fixed when the sticker is queued; a reprint keeps the one it had.
  if (job.buyer && !job.reprint && !job.test && job.buyer.mineNo == null) job.buyer.mineNo = mineNo(job.buyer);
  queue.push(job);
  pumpQueue();
}

async function pumpQueue() {
  if (printing || failedJob || !queue.length) return;
  const mode = S.printerConnectionMode;
  if (autoFromWindows()) {
    refreshWinPaper(); // In the background; the last reading decides, so two labels never start at once.
    if (winPaper.paper && !winPaper.size) {
      toast(`${plural(queue.length, 'sticker')} waiting: wrong paper on the default printer`, `Auto-Detect read "${winPaper.printer}": ${winPaper.paper.name || `${Math.round(winPaper.paper.width)} × ${Math.round(winPaper.paper.height)} mm`}. Make your 50×30 sticker printer the default in Windows, or pick 50 × 30 mm in Settings → Paper size.`, 'error', 12000);
      refresh();
      return;
    }
  }
  // The roll picker was removed: live stickers always print (shipping labels have their own print preview).
  if (mode === 'ble' && !printer.connected) {
    toast(`${plural(queue.length, 'label')} waiting for the printer`, 'Click Pair Niimbot. They will print once it connects.', 'info', 6000);
    refresh();
    return;
  }
  if (mode === 'flashble' && !flash.connected) {
    toast(`${plural(queue.length, 'label')} waiting for the printer`, 'Click Pair FlashLabel. They will print once it connects.', 'info', 6000);
    refresh();
    return;
  }
  const job = queue.shift();
  printing = true;
  printingJob = job;
  const startedAt = performance.now();
  toast(`Printing ${job.buyer.username}…`, queue.length ? `${plural(queue.length, 'more label')} waiting` : '', 'info', 60000);
  refresh();
  try {
    const paper = activePaper();
    await waitForProof(job.buyer);
    const canvas = await Label.draw(kindBuyer(job.buyer), S, { paper, dpi: printer.dpi(), thermal: true });
    const drawMs = performance.now() - startedAt;
    const tabHidden = document.hidden;
    let phases = null;
    if (mode === 'system') await systemPrint(canvas, job.quantity, paper);
    else if (mode === 'flashble') await flash.print(canvas, job.quantity);
    else if (mode === 'share') await shareLabel(canvas, job);
    else if (mode === 'demo') await new Promise((r) => setTimeout(r, 800));
    else phases = await printer.print(canvas, job.quantity);
    if (phases) {
      const sec = (ms) => (ms / 1000).toFixed(1);
      const perWrite = phases.packets ? Math.round(phases.writeMs / phases.packets) : 0;
      log(`timing: draw ${sec(drawMs)}s, start ${sec(phases.initMs)}s, send ${sec(phases.pageMs)}s (printer confirm ${sec(phases.confirmMs)}s of it), printer finish ${sec(phases.finishMs)}s, ${phases.packets} packets, ${phases.packets ? Math.round(phases.pageMs / phases.packets) : 0}ms per packet, write ${perWrite}ms each, pacing ${S.blePacingMs}ms, turbo ${S.bleTurbo ? 'on' : 'off'}, lighter ${S.fastLabel ? 'on' : 'off'}, ${phases.model} (${phases.task}), tab ${tabHidden ? 'hidden' : 'in front'}`);
    }
    printChime();
    printingJob = null; // counted from the ledger from here on
    if (!job.test) recordPrint(job);
    // Only a label that really printed adds its row, with the price it printed with, and only once.
    if (!job.test && mode !== 'demo' && job.buyer.sheetKey && !sheetWritten.has(job.buyer.sheetKey)) {
      sheetWritten.add(job.buyer.sheetKey);
      store('mymp_sheet_written', [...sheetWritten].slice(-500));
      queueSheetRow(job.buyer);
    }
    const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
    log(`printed ${job.buyer.username} in ${seconds}s`);
    toast(`${mode === 'demo' ? 'Demo: would print' : 'Printed'} ${plural(job.quantity, 'label')} in ${seconds} seconds`, `${job.buyer.username} · ${money(job.buyer.price)}`);
  } catch (err) {
    console.error(err);
    printingJob = null;
    failedJob = { job, error: err?.message || String(err) };
    $('printBarText').textContent = `Printing stopped. ${job.buyer.username}: ${failedJob.error}`;
  }
  printing = false;
  refresh();
  pumpQueue();
}

$('printRetry').addEventListener('click', () => {
  const { job } = failedJob;
  failedJob = null;
  queue.unshift(job);
  refresh();
  pumpQueue();
});
$('printDiscard').addEventListener('click', () => {
  const gone = failedJob?.job;
  failedJob = null;
  // Never printed, so the buyer's waiting stickers move down one number.
  const n = gone && !gone.reprint && !gone.test ? Number(gone.buyer?.mineNo) || 0 : 0;
  const key = gone?.buyer?.sheetKey;
  if (n && !(key && (ledger.some((r) => r.key === key) || queue.some((job) => job.buyer?.sheetKey === key)))) {
    for (const job of queue) {
      if (!job.reprint && !job.test && handleKey(job.buyer?.username) === handleKey(gone.buyer.username) && job.buyer.mineNo > n) job.buyer.mineNo -= 1;
    }
  }
  refresh();
  pumpQueue();
});

function printBuyer(target, quantity) {
  if (!target) return;
  enqueue({ buyer: { ...target }, quantity: clampQty(quantity ?? target.quantity ?? S.labelQuantity) });
}

function recordPrint(job) {
  ledger.unshift({
    id: crypto.randomUUID(),
    username: job.buyer.username,
    displayName: job.buyer.displayName,
    comment: job.buyer.comment,
    price: job.buyer.price,
    mineNo: job.buyer.mineNo,
    platform: job.buyer.platform,
    quantity: job.quantity,
    printedAt: Label.formatDate(new Date(), 'full_date'),
    proofUrl: job.buyer.proofUrl || undefined,
    codPrice: job.buyer.pf ? job.buyer.codPrice : undefined,
    pfDiscount: job.buyer.pf ? (Number(job.buyer.pfDiscount) || 0) : undefined,
    at: Date.now(),
    pf: !!job.buyer.pf,
    reprint: !!job.reprint,
  });
  ledger = ledger.slice(0, 2000);
  saveLedger();
  renderLedger();
}

/* ---------- name and username to the daily tab ---------- */

// Saved on this laptop until Google confirms, so nothing is lost if the internet or the page drops.
let sheetOutbox = load('mymp_sheet_outbox', []);
// Rows still waiting that went to the calendar date's tab after midnight move back to the live day's tab.
{
  const now = new Date();
  const calendarTab = `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const liveTab = dailyTabName(now);
  if (calendarTab !== liveTab && sheetOutbox.some((r) => r.tab === calendarTab)) {
    sheetOutbox = sheetOutbox.map((r) => (r.tab === calendarTab ? { ...r, tab: liveTab } : r));
    store('mymp_sheet_outbox', sheetOutbox);
  }
}
// Labels whose row is already in the sheet, so printing the same buyer again adds nothing.
const sheetWritten = new Set(load('mymp_sheet_written', []));
let sheetSending = false;
let sheetLast = null;
let sheetError = '';
const SHEET_RETRY_MS = 30 * 1000;

/** Start of the live day: a live that runs past midnight stays on the same day (and tab) until the set hour, 6 AM by default. */
function liveDayStart(date = new Date()) {
  const hour = Math.min(12, Math.max(0, Number(S.liveDayStartHour) || 0));
  const d = new Date(date.getTime());
  if (d.getHours() < hour) d.setDate(d.getDate() - 1);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function dailyTabName(date = new Date()) {
  const override = S.sheetTabOverride.trim();
  if (override) return override;
  const d = liveDayStart(date);
  return `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function sheetPayment(printed) {
  const price = Number(printed.price) || 0;
  // A free item (ayuda, giveaway): MOP gets FREE, so the dashboard counts it as free, not unpaid.
  if (price <= 0) return { amount: 0, mop: 'FREE' };
  if (!printed.pf) return { amount: price };
  const off = Number(printed.pfDiscount) || 0;
  const regular = off > 0 ? Number(printed.codPrice) || price + off : price;
  // With Settings -> All PF, every item is PF, so MOP is left empty for the seller to fill (GCASH, COD…).
  // The invoice then treats every row as PF. In Auto, MOP gets PF so the invoice knows which ones.
  return { amount: regular, deduction: off > 0 ? off : 0, mop: S.payDefault === 'pf' ? '' : 'PF' };
}

function queueSheetRow(printed) {
  // A practice run never touches the real sheet.
  if (S.printerConnectionMode === 'demo') return;
  countPin(printed.username);
  savePfDay(S.pfDiscounts, false);
  if (typeof planAllows === 'function' && !planAllows('sheet')) return; // Standard plan and up
  if (!S.sheetWriteUrl.trim()) return;
  sheetOutbox.push({
    id: crypto.randomUUID(),
    tab: dailyTabName(),
    name: printed.displayName || Label.nameFromHandle(printed.username),
    username: printed.username.replace(/^@+/, ''),
    // Column H, with 1 in column G (TOTAL ITEM/S). A PF sticker with a discount sends the regular price
    // to H and the discount to DEDUCTION (J), so TOTAL (H + EARNING - DEDUCTION) is the PF price; MOP (L) gets PF.
    ...sheetPayment(printed),
  });
  store('mymp_sheet_outbox', sheetOutbox);
  renderSheetWrite();
  sendSheetRows();
}

/** The ID inside the Google Sheet link in Settings, or '' when there is none. */
function sheetId() {
  return S.sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? '';
}

async function sendSheetRows() {
  if (sheetSending || !sheetOutbox.length || !S.sheetWriteUrl.trim()) return;
  sheetSending = true;
  renderSheetWrite();
  while (sheetOutbox.length) {
    const row = sheetOutbox[0];
    let result;
    try {
      const response = await fetch('/api/sheet/append', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The sheet in Settings when it is sent, so a waiting label goes to the sheet now in use.
        body: JSON.stringify({ url: S.sheetWriteUrl, sheet: sheetId(), ...row }),
      });
      // Only a copy of the app from before this feature answers 404.
      result = response.status === 404
        ? { ok: false, error: 'The app window needs a restart. Close the start.bat window and open it again.' }
        : await response.json();
    } catch {
      result = { ok: false, error: 'Lost contact with the laptop app.' };
    }
    if (!result.ok) {
      if (result.error !== sheetError) toast('Not added to the daily tab yet', result.error, 'error', 8000);
      sheetError = result.error;
      break;
    }
    sheetError = '';
    sheetLast = { name: row.name, tab: result.tab, row: result.row };
    log(`sheet: ${row.username} added to ${result.tab} row ${result.row}`);
    if (sheetOutbox[0]?.id === row.id) sheetOutbox.shift();
    store('mymp_sheet_outbox', sheetOutbox);
    renderSheetWrite();
  }
  sheetSending = false;
  renderSheetWrite();
}

function renderSheetWrite() {
  const status = $('sheetWriteStatus');
  const waiting = sheetOutbox.length;
  $('sheetWriteActions').hidden = !waiting;
  status.className = sheetError ? 'amberText' : 'dim';
  if (!S.sheetWriteUrl.trim()) {
    status.textContent = waiting
      ? `${plural(waiting, 'label')} waiting. Add the script link in Settings.`
      : 'Not connected. Add the script link in Settings.';
  } else if (sheetError) {
    status.textContent = `${plural(waiting, 'label')} waiting. ${sheetError} Trying again every 30 seconds.`;
  } else if (sheetSending) {
    status.textContent = `Adding ${plural(waiting, 'label')}…`;
  } else if (sheetLast) {
    status.textContent = `Last added: ${sheetLast.name} to tab ${sheetLast.tab}, row ${sheetLast.row}`;
  } else {
    status.textContent = `Connected. Pinned buyers go to tab ${dailyTabName()}.`;
  }
}

$('sheetWriteRetry').addEventListener('click', sendSheetRows);
$('sheetWriteDiscard').addEventListener('click', () => {
  sheetOutbox = [];
  sheetError = '';
  store('mymp_sheet_outbox', sheetOutbox);
  renderSheetWrite();
});
for (const id of ['sheetWriteUrlInput', 'sheetTabInput']) {
  $(id).addEventListener('input', () => {
    sheetError = '';
    renderSheetWrite();
  });
}
$('sheetWriteUrlInput').addEventListener('change', sendSheetRows);

/* ---------- pinning ---------- */

function setBuyer(next, allowAuto) {
  buyer = { platform: S.platform, timestamp: Date.now(), status: 'detected', quantity: S.labelQuantity, ...next };
  if (allowAuto) buyer = applyPayDefault(buyer);
  buyer = attachProof(buyer);
  renderBuyer();
  if (!allowAuto || !S.autoPrint) return;
  if (S.autoPrintMode === 'instant') printBuyer(buyer);
  else openPreview(S.autoPrintMode === 'countdown_3s');
}

/**
 * Word prices. When they are on, numbers in a comment are item codes ("code 1 mine 1"), so the
 * price comes from the word in Settings -> Prices, such as "mine=129, lock=149, grab=99,
 * autolock=159". Longer words are checked first, so "autolock" (or "auto lock") is not read as
 * "lock", and "locked" counts as "lock". "L1", "G1", "A1" (first letter plus
 * the seller's code) and "lock1", "grab1" also work. A comment with none of the words gets the mine price. When they are
 * off, the price is read from the comment's number as before.
 */
function wordPriceList() {
  return String(S.wordPrices || '').split(/[,;\n]+/)
    .map((pair) => pair.split(/[=:]/).map((part) => part.trim()))
    .filter(([word, price]) => word && Number(price) > 0)
    .map(([word, price]) => ({ word: word.toLowerCase(), price: Number(price) }))
    .sort((a, b) => b.word.length - a.word.length);
}
const wordPattern = (word) => new RegExp(`(?:^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*').replace(/^auto(?=\w)/, 'auto\\s*')}(?:ed)?(?![a-z])`, 'i');
function commentWord(text) {
  return wordPriceList().filter(({ word }) => word.length > 1).find(({ word }) => wordPattern(word).test(text)) ?? null;
}
// Letter codes: the first letter of a word plus the seller's code, such as "L1" or "L 12" for
// lock, "G1" for grab, "A1" for autolock, "M1" for mine. Not "XL1" or a size "L" alone.
// Whole words with the code joined on, such as "lock1" or "grab1", are matched by the words.
// The letter may also come right after the code, such as "1L" or "12G" (no space, so "mine 1 L"
// for size Large stays a mine).
const LETTER_CODE = /(?:^|[^a-z0-9])(?:([a-z])[\s.\-_:#]*\d{1,4}(?![a-z])|\d{1,4}[.\-_]?([a-z])(?![a-z0-9]))/i;
const LOCK_CODE = /(?:^|[^a-z0-9])(?:[lgam][\s.\-_:#]*\d{1,4}(?![a-z])|\d{1,4}[.\-_]?[lgam](?![a-z0-9]))/i; // Beeps for L1, G1, A1, M1 only.
function letterCodeWord(text, list) {
  const m = text.match(LETTER_CODE);
  const letter = (m?.[1] ?? m?.[2])?.toLowerCase();
  if (!letter) return null;
  // A one-letter entry such as "a=159" decides; otherwise the longest word starting with it.
  return list.find(({ word }) => word === letter) ?? list.find(({ word }) => word.startsWith(letter)) ?? null;
}
/**
 * Code = price mode: BASE is blank and at least one dagdag box is filled. The number in the
 * comment is the item's price, and lock, grab or auto lock add their dagdag to it.
 * "180 mine" or "180" = 180, "180 lock", "L180", "180L" or "lak 180" = 180 + lock,
 * "180 grab", "G180" = 180 + grab, "180 auto lock", "A180" = 180 + auto lock.
 */
function codePriceMode() {
  return false; // retired: LOCK, GRAB and AUTO LOCK are final prices now, not add-ons to the number in the comment
}
function codePrice(text) {
  const t = String(text || '').toLowerCase();
  const m = t.match(/(?:^|[^0-9])(\d{2,5})(?![0-9])/);
  if (!m) return null;
  const base = Number(m[1]);
  const kind = (letter, words) => new RegExp(`(?:^|[^a-z])(?:${words})(?![a-z])|(?:^|[^a-z0-9])${letter}\\s*\\d{2,5}(?![0-9])|\\d{2,5}${letter}(?![a-z0-9])`).test(t);
  const add = (v) => base + (Number(v) || 0);
  if (kind('a', 'auto\\s*lock(?:ed)?')) return add(S.addAuto);
  if (kind('g', 'grab(?:bed)?')) return add(S.addGrab);
  if (kind('l', 'lock(?:ed)?|lak')) return add(S.addLock);
  return base;
}

/* ---------- word codes (Dec 17) ----------
 * The host sometimes gives a word as the code, such as "code RED". Buyers then type "RED" (mine),
 * "GRED" / "G RED" / "G-RED" (grab), "LRED" (lock) or "ARED" (auto lock), also "RED G" or "RED PF".
 * A word counts as the live's code once 3 or more different buyers typed it as their whole comment
 * in the last 10 minutes, so chat such as "hi" or "ganda" never becomes a code. */
const CODE_STOP = new Set(('hi hello helo hey yes yess no ok oki okay oo opo po sis ate kuya mam maam miss wow omg ' +
  'ganda sana pa na naman lang pls please thanks ty salamat hm hmm haha hahaha lol size color kulay how much hm magkano ' +
  'pf cod mine kuha get avail akin lock locked lak lok lck lk grab grabbed grb auto autolock al code item order ' +
  'sold done next yes' ).split(/\s+/));
const CODE_WINDOW_MS = 10 * 60 * 1000;
const CODE_MIN_BUYERS = 3;
/** The comment without a trailing PF, lower case, or '' when it is more than one short word. */
function codeToken(text) {
  const t = String(text || '').toLowerCase().replace(/[!?.,~]+/g, ' ').replace(/\s+(?:pf|payment\s*first)\s*$/, '').trim();
  return /^[a-z]{2,12}$/.test(t) ? t : '';
}
let codeCache = { list: null, at: 0, codes: new Set() };
function activeCodes() {
  const now = Date.now();
  // The feed asks for every comment it draws: work it out once per comment list (and every 5 s).
  if (codeCache.list === comments && now - codeCache.at < 5000) return codeCache.codes;
  const users = new Map();
  for (const c of comments) {
    if (!c.at || now - c.at > CODE_WINDOW_MS) continue;
    const t = codeToken(c.message);
    if (!t || CODE_STOP.has(t)) continue;
    if (!users.has(t)) users.set(t, new Set());
    users.get(t).add(handleKey(c.username) || c.username);
  }
  const codes = new Set([...users].filter(([, u]) => u.size >= CODE_MIN_BUYERS).map(([t]) => t));
  codeCache = { list: comments, at: now, codes };
  return codes;
}
/** 'mine', 'lock', 'grab' or 'autolock' when the comment is the live's word code, else null. */
function wordCodeKind(text) {
  const raw = String(text || '').toLowerCase().replace(/[!?,~]+/g, ' ').replace(/\s+(?:pf|payment\s*first)\s*$/, '').trim();
  if (!/^[a-z][a-z\s.\-_:#]{1,16}$/.test(raw)) return null;
  const codes = activeCodes();
  if (!codes.size) return null;
  const KIND = { l: 'lock', g: 'grab', a: 'autolock', m: 'mine' };
  // Letter first: "gred", "g red", "g-red", "g.red".
  let m = raw.match(/^([lgam])[\s.\-_:#]*([a-z]{2,12})$/);
  if (m && codes.has(m[2]) && !codes.has(m[1] + m[2])) return KIND[m[1]];
  // Letter after, with a gap: "red g", "red-g".
  m = raw.match(/^([a-z]{2,12})[\s.\-_]+([lgam])$/);
  if (m && codes.has(m[1])) return KIND[m[2]];
  // Word after the code: "red grab", "red lock" (the words already price these; this marks them MINE).
  m = raw.match(/^([a-z]{2,12})\s+(mine|lock(?:ed)?|lak|lok|lck|lk|grab(?:bed)?|grb|auto(?:\s*lock)?|al)$/);
  if (m && codes.has(m[1])) return /^(?:auto|al)/.test(m[2]) ? 'autolock' : /^l/.test(m[2]) ? 'lock' : /^g/.test(m[2]) ? 'grab' : 'mine';
  m = raw.match(/^(mine|lock(?:ed)?|lak|lok|lck|lk|grab(?:bed)?|grb|auto(?:\s*lock)?|al)\s+([a-z]{2,12})$/);
  if (m && codes.has(m[2])) return /^(?:auto|al)/.test(m[1]) ? 'autolock' : /^l/.test(m[1]) ? 'lock' : /^g/.test(m[1]) ? 'grab' : 'mine';
  if (codes.has(raw.replace(/\s+/g, ''))) return 'mine';
  return null;
}
/** A mine comment: the usual words and number codes, or the live's word code. */
const isMineText = (text) => Label.isMineComment(text) || Boolean(wordCodeKind(text)) || Boolean(itemCode(text));

/** Which price word a priced word belongs to: lak -> lock, grb -> grab, al -> autolock. */
function wordKind(word) {
  const w = String(word || '').toLowerCase().replace(/\s+/g, '');
  if (/^(?:autolock|auto|al|a)$/.test(w)) return 'autolock';
  if (/^(?:lock|locked|lak|lok|lck|lk|l)$/.test(w)) return 'lock';
  if (/^(?:grab|grabbed|grb|g)$/.test(w)) return 'grab';
  if (/^(?:mine|m)$/.test(w)) return 'mine';
  return null;
}

/* ---------- item code prices (Dec 24) ----------
 * One item with its own price, such as "PT13 = 289" ("PT13 - 289" works too). A comment with that code
 * ("PT13", "mine pt 13", "PT-13 mine") gets that price instead of the MINE / LOCK / GRAB / AUTO LOCK price. */
let itemCodeCache = { src: null, list: [] };
function itemCodes() {
  const src = String(S.codePrices ?? '');
  if (itemCodeCache.src === src) return itemCodeCache.list;
  const list = src.split(/[,;\n]+/)
    .map((part) => part.trim().match(/^(.*?[a-z0-9])(?:\s*[=:]\s*|\s+[-\u2013\u2014]\s*|(?<=\d)[-\u2013\u2014]\s*|\s+)(?:\u20B1|php|p)?\s*(\d+(?:\.\d+)?)$/i))
    .filter((m) => m && Number(m[2]) > 0)
    .map((m) => {
      const parts = m[1].toLowerCase().match(/[a-z]+|\d+/g);
      const code = parts.join('');
      // A code of numbers only ("13") may follow a letter; "PT13" must not be the end of a longer word.
      const before = /^\d/.test(code) ? '(?<!\\d)' : '(?<![a-z0-9]|(?:^|[^a-z0-9])[a-z]-)|(?<=(?:^|[^a-z])(?:mine|lock|lak|grab|auto))';
      const after = /\d$/.test(code) ? '(?!\\d)' : '(?![a-z0-9])';
      return { code, price: Number(m[2]), re: new RegExp(`(?:${before})${parts.join('[\\s.\\-_:#]*')}${after}`, 'i') };
    })
    .sort((a, b) => b.code.length - a.code.length);
  itemCodeCache = { src, list };
  return list;
}
const itemCode = (text) => itemCodes().find(({ re }) => re.test(String(text || ''))) ?? null;

/** The word price that a comment matches, with its kind (mine, lock, grab, autolock). */
function commentMatch(text) {
  const list = wordPriceList();
  const word = commentWord(text);
  const code = letterCodeWord(text, list);
  // "GRED" when the live's code is RED: a grab (word codes are checked before the plain words).
  const wk = wordCodeKind(text);
  const byKind = (k) => list.find(({ word: w }) => wordKind(w) === k);
  const wcode = wk && wk !== 'mine' ? byKind(wk) : null;
  // "L1 mine" is still a lock: a letter code wins over the plain word mine.
  const match = (word && word.word !== 'mine' ? word : null) ?? code ?? wcode ?? word
    ?? list.find(({ word: w }) => w === 'mine');
  return match ? { ...match, kind: wordKind(match.word) } : null;
}

function commentPrice(text, fallback) {
  const own = itemCode(text);
  if (own) return own.price;
  if (codePriceMode()) return codePrice(text) || fallback;
  if (!S.fixedPrices) return Label.priceFrom(text, fallback);
  return commentMatch(text)?.price || fallback;
}

/** How the comment claimed the item: 'mine', 'lock', 'grab', 'autolock' or null. */
function commentKind(text) {
  if (S.fixedPrices && !codePriceMode()) return commentMatch(text)?.kind ?? null;
  const t = String(text || '');
  if (/(?:^|[^a-z])(?:auto\s*lock(?:ed)?|auto|al)(?![a-z])/i.test(t)) return 'autolock';
  if (/(?:^|[^a-z])(?:grab(?:bed)?|grb)(?![a-z])/i.test(t)) return 'grab';
  if (/(?:^|[^a-z])(?:lock(?:ed)?|lak|lok|lck|lk)(?![a-z])/i.test(t)) return 'lock';
  const k = wordCodeKind(t);
  return k ?? null;
}

/** The tag printed beside the price: LOCK, GRAB or AUTO, or '' for mine, free and manual prices.
 * Only the buyer's own comment decides (lock / L25 / grab / GRED / auto ...). A price picked by hand
 * never adds a tag, and a tag is dropped when the price was changed away from that kind's price. */
function stickerKind(b) {
  if (!b) return '';
  const price = Number(b.price) || 0;
  if (!(price > 0)) return '';
  const TAG = { lock: 'LOCK', grab: 'GRAB', autolock: 'AUTO' };
  const tag = TAG[b.kind] || '';
  if (!tag) return '';
  const base = b.pf ? price + (Number(b.pfDiscount) || 0) : price;
  const boxes = S.fixedPrices && !codePriceMode() ? boxPrices() : null;
  if (boxes && boxes[b.kind] && boxes[b.kind] !== base) return '';
  return tag;
}
const kindBuyer = (b) => (b ? { ...b, kindTag: stickerKind(b) } : b);

/* ---------- PF (Payment First) ---------- */

/** Dec 24: PF typed stuck to the code or word is split from it, so the PF tag AND the right price are read:
 * "minepf" -> "mine pf", "L5pf" -> "L5 pf", "PFlock" -> "PF lock", "P.F" -> "PF". Other words are not touched. */
const PF_WORDS = 'pa-?mine|mine|kuha|get|akin|avail|auto\\s*lock(?:ed)?|auto|al|lock(?:ed)?|lak|lok|lck|lk|grab(?:bed)?|grb';
const PF_SPLITS = [
  [/(^|[^a-z.])p\.\s?f(?![a-z0-9])\.?/gi, '$1PF'],
  [new RegExp(`(^|[^a-z])(${PF_WORDS})(pf)(?![a-z])`, 'gi'), '$1$2 $3'],
  [/(\d[lgam]?)(pf)(?![a-z])/gi, '$1 $2'],
  [new RegExp(`(^|[^a-z])(pf)((?:${PF_WORDS})(?![a-z])|[lgam]?\\d)`, 'gi'), '$1$2 $3'],
];
const splitPf = (text) => PF_SPLITS.reduce((t, [re, to]) => t.replace(re, to), String(text ?? ''));

/** "PF" or "payment first" in a comment, not inside another word. */
const isPfComment = (text) => /(?:^|[^a-z])(?:pf|payment\s*first)(?![a-z])/i.test(String(text || ''));

/** The PF discount for an item price from Settings: exact prices first, then ranges such as 200-299 or 300+. */
function pfDiscount(price, setting = S.pfDiscounts) {
  const p = Number(price) || 0;
  if (!p) return 0;
  // Just one number, such as "20": the same discount for every PF item.
  const flat = String(setting || '').trim();
  if (/^\d+$/.test(flat)) return Number(flat);
  const rules = String(setting || '').split(/[,;\n]+/).map((r) => r.trim()).filter(Boolean)
    .map((r) => r.split('=').map((x) => x.trim()))
    .filter(([range, off]) => range && Number(off) > 0);
  for (const [range, off] of rules) if (/^\d+$/.test(range) && Number(range) === p) return Number(off);
  for (const [range, off] of rules) {
    let m = range.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m && p >= Number(m[1]) && p <= Number(m[2])) return Number(off);
    m = range.match(/^(\d+)\s*\+$/);
    if (m && p >= Number(m[1])) return Number(off);
    if (/^(all|any|\*)$/i.test(range)) return Number(off);
  }
  return 0;
}

/* The PF less of each live day, S.pfDays: tab DDMM -> { v, at, b }. v = the PF discount of Price Setup in that live, saved
   with every sticker (blank = no less). b = an amount typed in an invoice of that live; it wins over v, for every buyer.
   (Before Dec 25, 2026 a typed amount was saved in v, with box: 1.) */
const pfDayTyped = (d) => (d ? d.b ?? (d.box ? d.v : undefined) : undefined);
function setPfDay(tab, day) {
  const keep = Object.entries(S.pfDays || {}).filter(([, d]) => Date.now() - d.at < 100 * 86400e3);
  S.pfDays = { ...Object.fromEntries(keep), [tab]: day };
  saveSettings();
}
/** Remembers the PF discount of Price Setup for this live, so its invoices always use that live's own less. */
function savePfDay(value) {
  const tab = liveTabFor(new Date()), old = (S.pfDays || {})[tab], fresh = old && Date.now() - old.at < 3 * 86400e3;
  const v = String(value ?? '').trim(), b = fresh ? pfDayTyped(old) : undefined;
  if (fresh && old.v === v && !old.box) return;
  setPfDay(tab, { v, at: Date.now(), ...(b !== undefined ? { b } : {}) });
}
/** The PF less setting of a live: typed in its invoice, else Price Setup in that live; undefined when nothing was saved. */
function pfDaySetting(tab) {
  const d = (S.pfDays || {})[tab];
  return d ? String(pfDayTyped(d) ?? d.v ?? '') : tab === liveTabFor(new Date()) ? String(S.pfDiscounts || '') : undefined;
}
/** The PF less that was set in the live of that daily tab, for an item price; 0 when none was set. */
function pfDayLess(tab, price) {
  const off = Number(pfDiscount(price, pfDaySetting(tab) ?? '')) || 0;
  return off < price ? off : 0;
}
/** Earlier lives' unpaid items, per price: how many are PF (want.old<price>, the rest COD) and how many of those PF
    items get no less (want.oldnl<price>). Unless changed, an item gets the less of its own live, or no less when none
    was saved. An item whose less is already in the sheet (locked) is left as it is. */
function pfOldSplit(items, less, want, mix) { // less: the amount for an item of a live without a less, only when "no less" is lowered by hand
  const out = [], byPrice = new Map(), groups = new Map(), nl = new Map(), nlDef = new Map();
  for (const e of items) {
    if (e.locked || (!less && !mix)) { out.push(e); continue; }
    if (!byPrice.has(e.price)) byPrice.set(e.price, []);
    for (let i = 0; i < e.qty; i++) byPrice.get(e.price).push({ ...e, qty: 1, off: 0, day: less ? pfDayLess(e.tab, e.price) : 0 });
  }
  for (const [price, units] of byPrice) {
    const pfN = mix ? Math.min(units.length, want['old' + price] ?? units.length) : units.length;
    const pf = units.slice(0, pfN), def = pf.filter((u) => !u.day).length;
    const n = less ? Math.min(pfN, want['oldnl' + price] ?? def) : pfN;
    groups.set(price, units.length); nl.set(price, n); nlDef.set(price, def);
    // No less goes first to the items of lives without a PF less.
    pf.sort((a, b) => (a.day ? 1 : 0) - (b.day ? 1 : 0));
    const lines = new Map();
    const add = (u) => { const k = [u.tab, u.pf, u.off].join('|'); if (lines.has(k)) lines.get(k).qty++; else lines.set(k, u); };
    pf.forEach(({ day, ...u }, i) => add({ ...u, pf: true, off: i < n ? 0 : day || (less < price ? less : 0) }));
    units.slice(pfN).forEach(({ day, ...u }) => add({ ...u, pf: false, cod: true }));
    out.push(...lines.values());
  }
  return { items: out, groups, nl, nlDef };
}

/* ---------- who goes first (Dec 24) ----------
 * Several buyers type the same item number ("A1", "mine 1 PF", "A1 PF"): the higher price goes first (Auto Lock,
 * Grab, Lock, Mine, by the Price Setup prices). At the same price, the buyer who wrote PF goes first, then the
 * earlier comment. The feed only marks who goes first: a PIN never asks or waits, so pinning stays fast.
 * Nothing already pinned or printed is ever changed. */
const TURN_MS = 10 * 60 * 1000;
/** What a comment claims: { item, price, label }. "A1", "a.1 pf" and "auto lock 1" are item 1 at the Auto Lock price; "mine 1" and "1" are item 1 at the Mine price. null = no code. */
function claimOf(text) {
  const t = String(text || '').toLowerCase().replace(/(^|[^a-z])(?:pf|payment\s*first)(?![a-z])/g, '$1 ').trim();
  const own = itemCode(t);
  if (own) return { item: own.code, price: own.price, label: own.code.toUpperCase() };
  const boxes = boxPrices();
  const priceOf = (k) => { const kind = { A: 'autolock', G: 'grab', L: 'lock' }[k] ?? 'mine'; return boxes ? boxes[kind] ?? boxes.mine : { autolock: 4, grab: 3, lock: 2, mine: 1 }[kind]; };
  const word = (re) => new RegExp(`(?:^|[^a-z])(?:${re})(?![a-z])`).test(t);
  const num = t.match(/\d+/)?.[0];
  if (num) {
    if (num.length > 4 || !(isMineText(t) || LETTER_CODE.test(t) || /^\W*\d+\W*$/.test(t))) return null;
    const m = t.match(LETTER_CODE);
    const letter = (m?.[1] ?? m?.[2] ?? '').toUpperCase();
    const n = String(Number(num));
    if (letter && !'LGAM'.includes(letter)) return { item: letter + n, price: priceOf(''), label: letter + n }; // "B5" is its own item
    const kind = letter && letter !== 'M' ? letter
      : word('auto(?:\\s*lock(?:ed)?)?|autolock(?:ed)?|al') ? 'A' : word('grab(?:bed)?|grb') ? 'G' : word('lock(?:ed)?|lak|lok|lck|lk') ? 'L' : '';
    return { item: n, price: priceOf(kind), label: kind + n, auto: kind === 'A' };
  }
  const wk = wordCodeKind(t); // the live's word code, such as RED
  const code = wk ? [...activeCodes()].find((w) => t.replace(/[^a-z]/g, '').includes(w)) : '';
  if (!code) return null;
  const kind = { lock: 'L', grab: 'G', autolock: 'A' }[wk] ?? '';
  return { item: code, price: priceOf(kind), label: `${kind ? `${kind} ` : ''}${code.toUpperCase()}`, auto: kind === 'A', code };
}
/** Comment id -> { label, first } (goes first), { label, wait } (another buyer goes first) or { label, late } (should have gone first, but the item is pinned to a lower one). */
function feedTurns() {
  const now = Date.now();
  const byItem = new Map();
  for (let i = comments.length - 1; i >= 0; i--) { // oldest first
    const c = comments[i];
    if (now - (c.at || now) > TURN_MS || isFreeComment(c.message)) continue;
    const claim = claimOf(c.message);
    if (!claim) continue;
    const pf = isPfComment(c.message);
    if (!byItem.has(claim.item)) byItem.set(claim.item, []);
    byItem.get(claim.item).push({ c, pf, at: c.at || now, price: claim.price, label: `${claim.label}${pf ? ' PF' : ''}` });
  }
  const better = (a, b) => b.price - a.price || Number(b.pf) - Number(a.pf); // below 0: a goes before b (equal: the earlier one)
  const turns = new Map();
  for (const list of byItem.values()) {
    // A pin ends the turn for that item: only comments after it are compared again (the number may be used for the next item).
    // Buyers who should have gone before the pinned one stay marked, so the seller still sees them.
    const pins = list.filter((x) => x.c.pinnedAt).sort((a, b) => b.c.pinnedAt - a.c.pinnedAt);
    const pinned = pins[0];
    const beats = (x) => Boolean(pinned) && better(x, pinned) < 0;
    const open = list.filter((x) => !x.c.sheetAdded && !x.c.pinnedAt && x.at > (pins.find((p) => better(x, p) >= 0)?.c.pinnedAt ?? 0)).sort(better);
    const top = open[0];
    if (!top || !open.some((x) => x.pf || beats(x) || better(top, x) < 0)) continue; // all the same, no PF: the earlier comment, as always
    for (const x of open) {
      turns.set(x.c.id, beats(x) ? { label: x.label, late: pinned } : x === top ? { label: x.label, first: true } : { label: x.label, wait: top });
    }
  }
  return turns;
}
/* ---------- auto-pin (Dec 24) ----------
 * With Auto-pin ON, a comment that is only an Auto Lock code with PF ("A1 PF") is pinned by itself: no other buyer can
 * go before it. After the pin, printing follows the Auto-Print mode. One auto-pin per item number in 10 minutes; an item
 * already pinned to anyone is never auto-pinned. A buyer still on screen without a sticker is never replaced: the
 * auto-pin waits. JJ, RTS and CONTRI buyers are left for the seller. */
const ITEM_PINS_KEY = 'livepins_v1'; // item number -> time of its last pin; kept after a refresh
const itemPins = new Map(Object.entries(load(ITEM_PINS_KEY, null) ?? {}));
function noteItemPin(text) {
  const claim = claimOf(text);
  if (!claim) return;
  const now = Date.now();
  itemPins.set(claim.item, now);
  for (const [item, at] of itemPins) if (now - at > TURN_MS) itemPins.delete(item);
  try { localStorage.setItem(ITEM_PINS_KEY, JSON.stringify(Object.fromEntries(itemPins))); } catch { /* storage full */ }
}
const itemPinned = (item) => Date.now() - (itemPins.get(item) ?? 0) < TURN_MS;
const AUTO_PIN_WORDS = new Set('a al auto lock locked autolock pf payment first mine po opo sis ate pls please plss maam mam ma am'.split(' '));
/** The claim when the whole comment is one Auto Lock code with PF. Questions and other talk ("hm a1 pf?", "cancel a1 pf") are not. */
function autoPinClaim(text) {
  if (!isPfComment(text) || /\?/.test(text) || isFreeComment(text)) return null;
  const claim = claimOf(text);
  if (!claim?.auto) return null;
  const words = String(text).toLowerCase().match(/[a-z]+|\d+/g) ?? [];
  if (words.filter((w) => /\d/.test(w)).length !== (claim.code ? 0 : 1)) return null;
  return words.every((w) => /\d/.test(w) || AUTO_PIN_WORDS.has(w) || (claim.code && (w === claim.code || w === `a${claim.code}`))) ? claim : null;
}
let autoPinWait = []; // comment ids to pin, oldest first
function autoPinCheck(comment) {
  if (!S.autoPin || AYUDA_ON || S.payDefault === 'cod' || /(^|:)(?:sim|ocr)_/.test(String(comment.id))) return;
  const claim = autoPinClaim(comment.message);
  if (!claim || itemPinned(claim.item)) return;
  autoPinWait.push(comment.id);
  autoPinPump();
}
/** Is there room for a new pin? Not while a preview, warning or edit is open, or a pinned buyer has no sticker yet (Auto-Print OFF). */
function autoPinRoom() {
  if (!$('mannModal').hidden || !$('previewModal').hidden || !$('buyerEdit').hidden) return false;
  if (S.autoPrint || !buyer?.sheetKey) return true;
  return ledger.some((r) => r.key === buyer.sheetKey) || openJobs().some((job) => job.buyer?.sheetKey === buyer.sheetKey);
}
function autoPinPump() {
  while (autoPinWait.length && autoPinRoom()) {
    const comment = comments.find((c) => c.id === autoPinWait.shift());
    if (!comment || !S.autoPin || AYUDA_ON || comment.sheetAdded || Date.now() - comment.at > TURN_MS) continue;
    const claim = autoPinClaim(comment.message);
    if (!claim || itemPinned(claim.item) || !feedTurns().get(comment.id)?.first) continue;
    if (mannAsk(comment.username, comment.displayName, comment.platform, false, null, comment.message)) {
      toast(`Not auto-pinned: ${comment.username}`, `"${comment.message}" · Check this buyer, then click PIN.`, 'info', 8000);
      continue;
    }
    comments = comments.map((c) => (c.id === comment.id ? { ...c, autoPinnedAt: Date.now() } : c));
    pinComment(comments.find((c) => c.id === comment.id), true);
    toast(`📌 Auto-pinned: ${comment.username}`, `"${comment.message}"`);
  }
}
setInterval(autoPinPump, 400); // the waiting ones go in as soon as there is room

function turnTag(turn) {
  if (!turn) return null;
  if (turn.first) return el('span', { class: 'tag amber tiny', title: 'Pin this buyer first: highest price for this item, then PF, then the earlier comment.', text: `⭐ FIRST · ${turn.label}` });
  if (turn.late) return el('span', { class: 'tag pink tiny', title: 'This buyer should go before the one already pinned (higher price or PF). You decide.', text: `⚠ ${turn.label} · pinned to ${turn.late.c.username}` });
  return el('span', { class: 'tag pink tiny', title: 'Another buyer goes first for this item: higher price, PF, or an earlier comment.', text: `WAIT · ${turn.wait.label}: ${turn.wait.c.username}` });
}

/** Turns a COD price into the PF price when the comment says PF and a discount is set for that price. */
function applyPf(target, text) {
  if (!isPfComment(text)) return target;
  // PF after the code ("180 PF", "L180 PF") always gets the PF tag; the discount comes off only when one is set.
  const off = pfDiscount(target.price);
  const use = off && off < target.price ? off : 0;
  return { ...target, pf: true, cod: false, codPrice: target.price, pfDiscount: use, price: target.price - use };
}

function renderPfResult() {
  const node = $('pfResult');
  if (!node) return;
  const cur = S.currencySymbol || '₱';
  const samples = [150, 180, 250, 350].map((p) => [p, pfDiscount(p)]).filter(([, off]) => off);
  node.textContent = samples.length
    ? `Example: ${samples.map(([p, off]) => `${cur}${p} → PF ${cur}${p - off}`).join(' · ')}. A comment with "PF" prints the PF price with a PF tag.`
    : 'One number (such as 20) for the same discount on every item, or by price (such as 0-199=10, 200-299=20, 300+=30). When a comment says "PF", the discount comes off automatically.';
}

/* Dec 21: giveaway code words. A comment with AYUDA, SWERTE / SUWERTE, LIBRE or FREE pins as FREE (₱0) right away,
   so Instant print never prints ₱99 for a free item. The sheet row then gets AMOUNT 0 and MOP = FREE. */
// The words come from Price Setup -> FREE code words, so the host's code of the day (such as "PASKO") works too.
let freeWordsCache = { src: null, re: null };
function freeWordsRe() {
  const src = String(S.freeWords ?? '');
  if (freeWordsCache.src === src) return freeWordsCache.re;
  const words = src.split(/[,;\n]+/).map((w) => w.trim().toLowerCase()).filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'));
  const re = words.length ? new RegExp(`(?:^|[^a-z0-9])(?:${words.join('|')})(?![a-z])`, 'i') : null;
  freeWordsCache = { src, re };
  return re;
}
const isFreeComment = (text) => Boolean(freeWordsRe()?.test(String(text || '')));
var AYUDA_ON = false; // the FREE switch: every new pin is FREE while it is on
/** FREE for this pin? By its code word, or by the switch. A comment already printed keeps its price, the same as its sheet row. */
const pinsFree = (text, key) => isFreeComment(text) || (AYUDA_ON && !(key && sheetWritten.has(key)));
var LAST_PAID = 280;
/** Price for a comment that says none: the last paid price. A FREE pin before it must not make it free too. */
function pinPrice() {
  if (Number(buyer?.price) > 0) LAST_PAID = Number(buyer.price);
  return LAST_PAID;
}
const FREE_PIN = { price: 0, pf: false, pfDiscount: 0, codPrice: undefined, kind: null };
/** Returns false when the TAP/SHARE CONTRI warning stopped it (nothing pinned, nothing printed). */
function pinComment(comment, sure = false) {
  if (!sure && mannAsk(comment.username, comment.displayName, comment.platform, AYUDA_ON && pinsFree(comment.message, `pin:${comment.id}`), () => pinComment(comment, true), comment.message)) return false;
  const pinned = {
    username: comment.username,
    displayName: comment.displayName || Label.nameFromHandle(comment.username),
    comment: comment.message,
    price: commentPrice(comment.message, pinPrice()),
    kind: commentKind(comment.message),
    platform: comment.platform,
  };
  Object.assign(pinned, applyPf(pinned, comment.message));
  if (pinsFree(comment.message, `pin:${comment.id}`)) Object.assign(pinned, FREE_PIN);
  // Pretend comments never go to the sheet.
  const real = !/(^|:)sim_/.test(String(comment.id));
  const key = `pin:${comment.id}`;
  // Auto-Print ON with Instant prints on every PIN click, so PIN clicked twice on the same comment
  // within 4 seconds is a double click: no second sticker. Other print modes are not changed.
  const instant = S.autoPrint && S.autoPrintMode === 'instant';
  // The same for a PIN clicked just as the app auto-pinned that comment.
  if (!sure && real && Date.now() - (comment.autoPinnedAt || 0) < 4000) { toast('Already auto-pinned', `${comment.displayName || comment.username}: one sticker only.`, 'info', 3000); return; }
  if (instant && real && buyer?.sheetKey === key && Date.now() - (Number(buyer.timestamp) || 0) < 4000) {
    toast('Already pinned', `${comment.displayName || comment.username}: one sticker only. Click PIN again after 4 seconds for another.`, 'info', 3000);
    return;
  }
  // Every sticker of this comment carries its key; the first one that prints writes the row (name,
  // username, 1 item, price) and the others add nothing, so the row is never lost and never doubled.
  if (real) pinned.sheetKey = key;
  if (real) noteItemPin(comment.message);
  comments = comments.map((c) => ({ ...c, isPinned: c.id === comment.id, sheetAdded: c.sheetAdded || (real && c.id === comment.id), pinnedAt: c.id === comment.id ? c.pinnedAt || Date.now() : c.pinnedAt }));
  setBuyer(pinned, true);
  renderFeed();
}

function pinPasted(text, sure = false) {
  const parsed = Label.parseComment(text.trim(), S.platform, pinPrice());
  parsed.comment = splitPf(parsed.comment);
  if (!sure && mannAsk(parsed.username, parsed.displayName, S.platform, AYUDA_ON, () => pinPasted(text, true), text)) return;
  const isFb = S.platform === 'facebook';
  const name = parsed.displayName && parsed.displayName !== 'Buyer' ? parsed.displayName : Label.nameFromHandle(parsed.username);
  const username = isFb ? name : parsed.username;
  const entry = { id: `paste_${Date.now()}`, username, displayName: name, platform: S.platform, message: parsed.comment, timestamp: timeNow(), isPinned: true };
  noteItemPin(entry.message);
  comments = [entry, ...comments.map((c) => ({ ...c, isPinned: false }))].slice(0, 100);
  renderFeed();
  parsed.price = commentPrice(parsed.comment, parsed.price);
  const pinned = applyPf({ username, displayName: name, comment: parsed.comment, price: parsed.price, kind: commentKind(parsed.comment), platform: S.platform, sheetKey: `pin:${entry.id}` }, parsed.comment);
  if (pinsFree(parsed.comment)) Object.assign(pinned, FREE_PIN);
  setBuyer(pinned, true);
  toast(`📌 Auto-Detected: ${name}${isFb ? '' : ` (${parsed.username})`} · ${pinned.pf ? 'PF ' : ''}${money(pinned.price)}`, `Comment: "${parsed.comment}" · Ready to print`);
}

async function pasteFromClipboard() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { /* Permission refused: use the box instead. */ }
  if (text.trim()) pinPasted(text);
  else {
    openManual();
    toast('Paste Pinned Comment', 'Paste the copied TikTok or FB comment into the box to auto-detect.', 'info');
  }
}

/* ---------- incoming comments ---------- */

const seenEvents = new Set();

/* Dec 23: the comment list stays after a refresh (Ctrl+F5) or after closing and opening the app. It is kept in this
   browser only (no mymp_ in the name, so it is not in Export settings). Bringing it back only draws the list: nothing
   is pinned, printed or sent to the sheet. A new live day starts with an empty list. */
const FEED_KEY = 'livefeed_v1';
const FEED_GAP_MS = 3 * 60 * 60 * 1000; // a live running past the start hour of a new day keeps its list
let feedSaved = comments; // the list as last saved
let feedSaveTimer = 0;
let seenPins = []; // pins already handled, so TikTok sending one again after a refresh does not print it twice
let seenPinsChanged = false;
function saveFeed() {
  clearTimeout(feedSaveTimer);
  feedSaveTimer = 0;
  if (comments === feedSaved && !seenPinsChanged) return;
  try {
    localStorage.setItem(FEED_KEY, JSON.stringify({ at: Date.now(), comments, pins: seenPins }));
    feedSaved = comments;
    seenPinsChanged = false;
  } catch { /* storage full: the live goes on, only the list is not kept */ }
}
function saveFeedSoon() {
  if (!feedSaveTimer && (comments !== feedSaved || seenPinsChanged)) feedSaveTimer = setTimeout(saveFeed, 1000);
}
function restoreFeed() {
  const saved = load(FEED_KEY, null);
  if (!saved || !Array.isArray(saved.comments)) return;
  if (!(saved.at >= liveDayStart().getTime()) && !(Date.now() - saved.at < FEED_GAP_MS)) return;
  comments = saved.comments.filter((c) => c && c.id && typeof c.message === 'string').slice(0, 100);
  feedSaved = comments;
  seenPins = Array.isArray(saved.pins) ? saved.pins : [];
  for (const c of comments) seenEvents.add(c.id);
  for (const key of seenPins) seenEvents.add(key);
}
window.addEventListener('pagehide', saveFeed); // the last second before the refresh

let feedFrame = 0;
function scheduleFeed() {
  if (feedFrame) return;
  const draw = () => { feedFrame = 0; renderFeed(); };
  // A hidden window gets no frames: draw right away there.
  feedFrame = document.hidden ? (setTimeout(draw, 0), 1) : requestAnimationFrame(draw);
}
function receiveComment(event) {
  event = { ...event, message: splitPf(event.message) };
  const key = `${event.platform}:${event.id}`;
  if (seenEvents.has(key)) return;
  seenEvents.add(key);
  if (seenEvents.size > 5000) seenEvents.delete(seenEvents.values().next().value);

  const comment = {
    id: key,
    username: event.username || 'Live Viewer',
    displayName: event.displayName || '',
    platform: event.platform,
    platformUserId: event.platformUserId,
    message: event.message,
    timestamp: timeNow(),
    at: Date.now(),
    isPinned: false,
  };
  comments = [comment, ...comments].slice(0, 100);
  scheduleFeed(); // many comments in the same moment draw the list once (next screen frame), not once each
  log(`${event.platform} ${comment.username}: ${comment.message}`);
  if (/\b(?:mine|kuha|avail\w*|get|lock(?:ed)?|lak|lok|lck|lk|grab(?:bed)?|grb|auto(?:\s*lock)?|al)\b/i.test(comment.message) || (S.fixedPrices && (commentWord(comment.message) || LOCK_CODE.test(comment.message))) || wordCodeKind(comment.message) || itemCode(comment.message)) beep();
  if (event.platform === 'tiktok') {
    hereMark([event.username]);
    checkWatchlists(comment, event.id);
    watchArrival(comment, 'comment');
  }
  autoPinCheck(comment);
}

function receivePin(event) {
  event = { ...event, message: splitPf(event.message) };
  const key = `pin:${event.id}`;
  if (seenEvents.has(key)) return;
  seenEvents.add(key);
  seenPins = [...seenPins, key].slice(-300);
  seenPinsChanged = true;
  log(`pin ${event.username}: ${event.message}`);
  // The exact comment pinned: by its message ID when the laptop app sends it. A buyer who writes the
  // same words again ("mine", "G.25") is a new comment and gets its own row in the sheet, even when
  // that comment never showed in the feed. Pinning the very same comment again still adds nothing.
  const same = (c) => c.username === event.username && c.message === event.message;
  // Feed comments are keyed "tiktok:<message ID>".
  const chatKey = event.msgId ? `${event.platform}:${event.msgId}` : '';
  const existing = chatKey
    ? comments.find((c) => c.id === chatKey)
    : comments.find((c) => same(c) && !c.sheetAdded) ?? comments.find(same);
  // Pinned on TikTok after the app auto-pinned it: the same buyer and item, so no second sticker.
  if (existing?.autoPinnedAt) { toast('Already auto-pinned', `${existing.displayName || existing.username}: one sticker only.`, 'info', 3000); return; }
  if (existing) { pinComment(existing); return; }
  if (chatKey) seenEvents.add(chatKey); // the comment arriving late in the feed is not added twice
  const comment = {
    id: chatKey || key, username: event.username, displayName: event.displayName, platform: event.platform, message: event.message, timestamp: timeNow(), isPinned: false, // pinComment marks it
  };
  comments = [comment, ...comments].slice(0, 100);
  if (pinComment(comment) === false) { renderFeed(); return; } // the TAP/SHARE CONTRI warning is open
  toast(`📌 Pinned: ${event.displayName || event.username}`, `"${event.message}"`);
}

/* ---------- JJ miners and return-to-sender ---------- */

const processedMines = new Set();

/* A JJ or RTS buyer joins the live or writes any comment: one alert per buyer per app start
   (a "mine" comment still alerts every time, in checkWatchlists). */
const arrivedWatch = new Set();
function watchArrival(event, how) {
  if (typeof planAllows === 'function' && !planAllows('alerts')) return; // Standard plan and up
  const key = handleKey(event.username);
  if (!key || arrivedWatch.has(key)) return;
  const miner = jj.settings.alertsEnabled ? jj.miners[key] : null;
  const returned = jj.settings.returnAlertsEnabled ? jj.returns[key] : null;
  if (!miner && !returned) return;
  arrivedWatch.add(key);
  const name = event.displayName || event.username;
  const joined = how === 'join';
  const title = `${miner ? 'JJ BUYER' : 'RTS'} ${joined ? 'JOINED THE LIVE' : 'COMMENTED'}!`;
  const lines = [`${name} (${event.username})`];
  if (miner) lines.push(jjLine(miner));
  if (returned) lines.push(reasonText(returned));
  if (!joined && event.message) lines.push(`Comment: "${event.message}"`);
  (miner ? jj.minerAlerts : jj.returnAlerts).unshift({ id: crypto.randomUUID(), username: event.username, displayName: name, item: joined ? 'joined the live' : event.message, previous: miner?.count, text: returned ? reasonText(returned) : undefined, at: Date.now() });
  jj.minerAlerts = jj.minerAlerts.slice(0, 30);
  jj.returnAlerts = jj.returnAlerts.slice(0, 30);
  toast(`🚨 ${title}`, lines.slice(1).join(' · '), returned && !miner ? 'error' : 'success', 15000);
  jjPopup(title, lines, miner ? '#d11a2a' : '#c25a00');
  const spokenName = speakableName(name) || speakableName(event.username);
  if ((miner && jj.settings.soundEnabled) || (returned && jj.settings.returnSoundEnabled)) {
    sayAlert(miner ? spokenPhrase('jjJoinPhrase', { name: spokenName }) : (joined ? spokenPhrase('joinPhrase', { name: spokenName, type: 'nag R T S' }) : spokenPhrase('rtsPhrase', { name: spokenName })));
  }
  saveJj();
  renderJj();
}

/** A big red box in the middle of the screen, so a JJ buyer is not missed during a live. */
// Windows notifications need the seller's OK once; asked on the first click anywhere on the page.
document.addEventListener('click', () => {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
}, { once: true });
const plainTitle = document.title;

function jjPopup(title, lines, color = '#d11a2a') {
  document.getElementById('jjPopup')?.remove();
  // The seller may be looking at TikTok or another window: show a Windows notification and mark the tab too.
  document.title = `🚨 ${title} ${lines[0] || ''}`;
  if ('Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
    try {
      const note = new Notification(`🚨 ${title}`, { body: lines.join('\n'), requireInteraction: true, tag: 'jj-alert' });
      note.onclick = () => { window.focus(); note.close(); };
    } catch { /* Notifications blocked: the pop-up below still shows. */ }
  }
  const close = () => { box.remove(); document.title = plainTitle; };
  const box = el('div', {
    id: 'jjPopup',
    style: 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55)',
    onclick: (e) => { if (e.target === box) close(); },
  },
    el('div', { style: `background:${color};color:#fff;border-radius:18px;padding:28px 36px;max-width:560px;width:90%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.5);font-family:inherit` },
      el('div', { style: 'font-size:56px;line-height:1' }, '🚨'),
      el('div', { style: 'font-size:30px;font-weight:900;margin:10px 0 8px' }, title),
      ...lines.map((line) => el('div', { style: 'font-size:18px;font-weight:600;margin:4px 0;word-break:break-word' }, line)),
      el('button', { style: 'margin-top:18px;background:#fff;color:#111;border:0;border-radius:10px;padding:10px 28px;font-size:18px;font-weight:800;cursor:pointer', onclick: close }, 'OK'),
    ));
  document.body.append(box);
}

function checkWatchlists(comment, eventId) {
  if (typeof planAllows === 'function' && !planAllows('alerts')) return; // Standard plan and up
  // In code = price mode a comment that is just a price ("180") is a mine too.
  const isMine = Label.MINE_STRICT.test(comment.message) || (codePriceMode() && Boolean(codePrice(comment.message))) || Boolean(wordCodeKind(comment.message))
    || comment.message.trim().search(itemCode(comment.message)?.re ?? /$^/) === 0; // starts with an item code ("PT13")
  if (!isMine) return;
  if (processedMines.has(eventId)) return;
  processedMines.add(eventId);

  const key = handleKey(comment.username);
  const item = comment.message;
  if (jj.miners[key] || jj.returns[key]) arrivedWatch.add(key); // the mine alert below covers their arrival
  const name = comment.displayName || comment.username;
  const miner = jj.miners[key];
  if (miner) {
    const previous = miner.count;
    miner.count += 1;
    miner.displayName = name;
    jj.minerAlerts.unshift({ id: crypto.randomUUID(), username: comment.username, displayName: name, item, previous, at: Date.now() });
    jj.minerAlerts = jj.minerAlerts.slice(0, 30);
    if (jj.settings.alertsEnabled) {
      const spokenName = speakableName(name) || speakableName(comment.username);
      toast('🚨 JJ buyer mined', `${comment.username} · ${item} · ${jjLine(miner, previous)}`, 'success', 12000);
      jjPopup('JJ MINER!', [`${name} (${comment.username})`, `Comment: "${item}"`, jjLine(miner, previous)]);
      if (jj.settings.soundEnabled) sayAlert(spokenPhrase('jjPhrase', { name: spokenName }));
    }
  }
  const returned = jj.returns[key];
  if (returned) {
    jj.returnAlerts.unshift({ id: crypto.randomUUID(), username: comment.username, displayName: name, item, text: reasonText(returned), at: Date.now() });
    jj.returnAlerts = jj.returnAlerts.slice(0, 30);
    if (jj.settings.returnAlertsEnabled) {
      const spokenName = speakableName(name) || speakableName(comment.username);
      toast(`⚠️ ${rtsAlertText(spokenName)}`, `${comment.username} · ${reasonText(returned)} · ${item}`, 'error', 15000);
      jjPopup('RTS BUYER!', [`${name} (${comment.username})`, reasonText(returned), `Comment: "${item}"`], '#c25a00');
      if (jj.settings.returnSoundEnabled) sayAlert(spokenPhrase('rtsPhrase', { name: spokenName }));
    }
  }
  const newMinerAlerted = !miner && !returned && countNewMine(key, comment.username, name, item);
  if (miner || returned || newMinerAlerted) {
    saveJj();
    renderJj();
  }
}

/* ---------- new buyers who mine a lot ---------- */

// Pins today per buyer (each pin is one row in the daily tab). Kept across a restart, started over each day.
let todaysPins = load('mymp_pin_counts', { day: '', pins: {}, alerted: {} });

function todaysPinCounts() {
  const day = dailyTabName();
  if (todaysPins.day !== day) todaysPins = { day, pins: {}, alerted: {} };
  return todaysPins;
}

// Rows per username in today's tab, so earlier pins, a restart or rows typed by hand still count.
let sheetDayCounts = { tab: '', counts: {} };
const DAY_COUNTS_MS = 60 * 1000;

async function refreshDayCounts() {
  const id = sheetId();
  if (!id) return;
  const tab = dailyTabName();
  try {
    const response = await fetch(`/api/sheet/daycounts?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    if (!response.ok) return;
    const data = await response.json();
    if (data.tab === dailyTabName()) sheetDayCounts = { tab: data.tab, counts: data.counts ?? {} };
  } catch {
    // Offline: the pins counted on this laptop still work.
  }
}

/** Times this buyer was pinned today: the larger of this laptop's count and the rows in today's tab. */
function pinsToday(key) {
  const local = todaysPinCounts().pins[key] ?? 0;
  const inSheet = sheetDayCounts.tab === dailyTabName() ? sheetDayCounts.counts[key] ?? 0 : 0;
  return Math.max(local, inSheet);
}

function countPin(username) {
  const today = todaysPinCounts();
  const key = handleKey(username);
  today.pins[key] = (today.pins[key] ?? 0) + 1;
  store('mymp_pin_counts', today);
}

/**
 * A buyer on neither list who was already pinned and printed 3 times today mines again.
 * Returns true when it set off the alert.
 */
function countNewMine(key, username, name, item) {
  const today = todaysPinCounts();
  const pins = pinsToday(key);
  // Alert on this mine number: the 3rd mine means 2 earlier pins today.
  const alertAt = Math.max(2, Math.round(Number(jj.settings.newMinerAlertAt) || 3));
  const threshold = alertAt - 1;
  // Once per buyer per day, so their 5th and 6th mines do not repeat it.
  const alert = jj.settings.newMinerAlertsEnabled && pins >= threshold && !today.alerted[key];
  if (!alert) return false;
  today.alerted[key] = true;
  store('mymp_pin_counts', today);
  const mineNumber = pins + 1;
  jj.minerAlerts.unshift({ id: crypto.randomUUID(), username, displayName: name, item, newCount: pins, at: Date.now() });
  jj.minerAlerts = jj.minerAlerts.slice(0, 30);
  const spokenName = speakableName(name) || speakableName(username);
  toast(`🆕 Mine #${mineNumber}: already pinned ${pins} times today`, `${name} (${username}) · ${item}`, 'error', 15000);
  jjPopup(`MINE #${mineNumber} TODAY`, [`${name} (${username})`, `Comment: "${item}"`, `Already pinned ${pins} times today`], '#b8860b');
  if (jj.settings.soundEnabled) sayAlert(spokenPhrase('newMinerPhrase', { name: spokenName, number: mineNumber }));
  return true;
}

/** The RTS line of an alert: "RTS on Nov 20, 2026". The number of items shows only when the daily tabs have it (the RTS tab has no item count). */
function rtsLine(sheet) {
  const { count = 1, amount = 0, date, dates, daily } = sheet ?? {};
  const days = [...new Map((dates || [date]).map(watchDay).filter(Boolean).map((d) => [d.key, d])).values()].sort((a, b) => b.at - a.at);
  const inDaily = new Set((daily || []).map(([day]) => watchDay(day)?.key));
  const items = days.length && days.every((d) => inDaily.has(d.key)) ? daily.reduce((sum, [, n]) => sum + Math.max(1, Number(n) || 1), 0) : 0;
  const when = !days.length ? `RTS in your sheet: ${plural(count, 'time')}` : days.length === 1 ? `RTS on ${days[0].text}` : `Last RTS: ${days[0].text} · ${days.length} lives`;
  return `${when}${items ? ` · ${plural(items, 'item')}` : ''}${amount ? ` · ${money(amount.toLocaleString())}` : ''}`;
}
function reasonText(entry) {
  if (entry.text) return entry.text;
  if (entry.reason === 'sheet') {
    return rtsLine(entry.sheet);
  }
  return RETURN_REASONS[entry.reason] ?? (entry.note || 'Other return-to-sender reason');
}

/* The sheet's part of each count is tracked apart, so a re-sync replaces it instead of adding to it. */
/* Dec 24: a JJ buyer the seller gave another chance and who did not JJ again is "cleared": the JJ rows stay in the sheet
   as history, but no JJ alert or warning while the sheet has no more JJ rows for them than when they were cleared.
   A new JJ row brings the alerts back. */
const JJ_CLEAR_SEED = []; // Sale Version: every shop starts with an empty cleared list
function jjClearedMap() {
  const cleared = jj.settings.jjCleared || (jj.settings.jjCleared = {});
  if (!jj.settings.jjClearSeeded) { // the seed is used once, so an Undo in Settings stays undone
    for (const key of JJ_CLEAR_SEED) if (!(key in cleared)) cleared[key] = -1; // -1 = take the count at the next sheet sync
    jj.settings.jjClearSeeded = true;
  }
  return cleared;
}
function jjCleared(key, count) {
  const cleared = jjClearedMap();
  if (cleared[key] === -1) cleared[key] = count;
  return key in cleared && count <= cleared[key];
}
/** Settings -> JJ list "Cleared": no JJ alerts for this buyer until the sheet has a new JJ row for them. */
function jjClear(key) {
  const m = jj.miners[key];
  if (!m) return;
  jjClearedMap()[key] = Number(m.sheetCount) || 0;
  delete jj.miners[key];
  saveJj();
  renderJj();
  toast(`Cleared: @${key}`, 'No JJ alert for this buyer until a new JJ row is in the sheet. Undo is in the CLEARED list.', 'success', 6000);
}
function jjUnclear(key) {
  delete jjClearedMap()[key];
  saveJj();
  renderJj();
  if (typeof syncSheet === 'function') syncSheet(); // brings the sheet's JJ rows for them back now
}
function applySheetLists({ jj: sheetJj, rts: sheetRts }) {
  for (const miner of Object.values(jj.miners)) {
    miner.count -= miner.sheetCount || 0;
    miner.sheetCount = 0;
    delete miner.sheetDates;
    delete miner.sheetDays;
  }
  for (const person of sheetJj) {
    const key = handleKey(person.username);
    if (jjCleared(key, person.count)) continue;
    const miner = jj.miners[key] ?? { username: sheetHandle(person.username), displayName: '', count: 0, fromSheet: true };
    miner.sheetCount = person.count;
    miner.count += person.count;
    miner.displayName = miner.displayName || person.name;
    miner.sheetDates = person.dates || (person.date ? [person.date] : []); // when the JJ was (Dec 24)
    if (person.listDays || person.dailyDays) miner.sheetDays = { list: person.listDays, daily: person.dailyDays }; // date and pieces (Dec 25)
    jj.miners[key] = miner;
  }
  for (const [key, miner] of Object.entries(jj.miners)) {
    if (miner.fromSheet && !miner.manual && !miner.sheetCount) delete jj.miners[key];
  }

  for (const entry of Object.values(jj.returns)) delete entry.sheet;
  for (const person of sheetRts) {
    const key = handleKey(person.username);
    const entry = jj.returns[key] ?? { username: sheetHandle(person.username), reason: 'sheet', fromSheet: true };
    entry.sheet = { count: person.count, amount: person.amount, date: person.date, dates: person.dates || (person.date ? [person.date] : []), daily: person.dailyDays };
    jj.returns[key] = entry;
  }
  for (const [key, entry] of Object.entries(jj.returns)) {
    if (entry.fromSheet && !entry.sheet) delete jj.returns[key];
  }
}

const sheetHandle = (username) => (/^[a-zA-Z0-9._]+$/.test(username) ? `@${username}` : username);

const SHEET_SYNC_MS = 5 * 60 * 1000;
let sheetSyncing = false;

async function syncSheet() {
  const id = S.sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? '';
  if (!S.sheetUrl.trim()) {
    $('sheetStatus').textContent = 'Not connected. Add the link in Settings.';
    return;
  }
  if (sheetSyncing) return;
  sheetSyncing = true;
  $('sheetSyncBtn').disabled = true;
  $('sheetStatus').textContent = 'Syncing…';
  $('sheetStatus').className = 'dim';
  try {
    // The month's daily tabs too, so a buyer marked JJ or RTS in a daily tab is remembered.
    const response = await fetch(`/api/sheet/watchlists?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(monthTabs().join(','))}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    applySheetLists(data);
    saveJj();
    renderJj();
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('sheetStatus').textContent = `${plural(data.jj.length, 'JJ name')}, ${plural(data.rts.length, 'RTS name')}${data.fromDaily ? ` (JJ / RTS tabs + ${plural(data.fromDaily.tabs.length, 'daily tab')} this month)` : ''} · last synced ${time} · updates every 5 minutes`;
    log(`sheet synced: ${data.jj.length} JJ, ${data.rts.length} RTS`);
  } catch (err) {
    $('sheetStatus').textContent = `${err.message} Your saved lists are still in use.`;
    $('sheetStatus').className = 'amberText';
  }
  sheetSyncing = false;
  $('sheetSyncBtn').disabled = false;
}

$('sheetSyncBtn').addEventListener('click', syncSheet);
$('sheetUrlInput').addEventListener('change', syncSheet);
$('sheetUrlInput').addEventListener('change', refreshDayCounts);

$('jjForm').addEventListener('submit', (event) => {
  event.preventDefault();
  for (const line of $('jjInput').value.split(/\r?\n/)) {
    const [name, count] = line.split('=');
    const key = handleKey(name);
    if (!/^[a-z0-9._]{2,24}$/.test(key)) continue;
    const prior = Math.max(0, parseInt(count, 10) || 0);
    jj.miners[key] = {
      ...jj.miners[key],
      username: `@${key}`,
      displayName: jj.miners[key]?.displayName ?? '',
      count: Math.max(prior, jj.miners[key]?.count ?? 0),
      manual: true,
    };
  }
  $('jjInput').value = '';
  saveJj();
  renderJj();
});

$('rtsReason').addEventListener('change', () => { $('rtsNote').hidden = $('rtsReason').value !== 'other'; });

$('rtsForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const key = handleKey($('rtsUser').value);
  if (!/^[a-z0-9._]{2,24}$/.test(key)) {
    toast('Check the username', 'Enter a TikTok username, such as @buyer_name.', 'error');
    return;
  }
  jj.returns[key] = { ...jj.returns[key], username: `@${key}`, reason: $('rtsReason').value, note: $('rtsNote').value.trim(), addedAt: Date.now(), fromSheet: false };
  $('rtsUser').value = '';
  $('rtsNote').value = '';
  saveJj();
  renderJj();
});

$('jjTest').addEventListener('click', () => {
  audioContext();
  fillJjVoices();
  sayAlert(spokenPhrase('jjPhrase', { name: 'Maria' }));
  { const v = alertVoice(); toast('Alert voice', v ? `${v.name} (${v.lang})` : 'Default English voice. For a Filipino voice, open the app in Microsoft Edge.', v && /^(fil|tl)/i.test(v.lang) ? 'success' : 'info', 10000); }
  sayAlert(spokenPhrase('rtsPhrase', { name: 'Maria' }));
});

function entryRow(main, sub, onRemove) {
  const row = el('li', {}, el('div', { class: 'grow1' }, el('b', { text: main }), sub ? el('div', { class: 'dim tiny', text: sub }) : null));
  if (onRemove) row.append(el('button', { class: 'mini quiet', text: 'Remove', onclick: onRemove }));
  return row;
}

function renderList(id, rows, emptyText) {
  $(id).replaceChildren(...(rows.length ? rows : [el('li', { class: 'dim tiny', text: emptyText })]));
}

function renderJj() {
  const miners = Object.entries(jj.miners);
  const returns = Object.entries(jj.returns);
  $('jjCount').textContent = miners.length;
  $('rtsCount').textContent = returns.length;
  // Names from the sheet have no Remove button: the next sync would only bring them back.
  renderList('jjList', miners.map(([key, m]) => {
    const row = entryRow(
      m.displayName && handleKey(m.displayName) !== key ? `${m.username} (${m.displayName})` : m.username,
      `Previous JJ mines: ${m.count}${m.sheetCount ? ' · from sheet' : ''}`,
      m.sheetCount ? null : () => {
        delete jj.miners[key];
        saveJj();
        renderJj();
      },
    );
    // Cleared: given another chance and did not JJ again. The sheet rows stay; a new JJ row brings the alerts back.
    row.append(el('button', { class: 'mini quiet', text: 'Cleared', title: 'Did not JJ again: no JJ alert until a new JJ row is in the sheet', onclick: () => jjClear(key) }));
    return row;
  }), 'Add known JJ miner TikTok usernames to enable returning-miner alerts.');
  {
    const cleared = Object.entries(jjClearedMap());
    let box = document.getElementById('jjClearedBox');
    if (!box) {
      box = el('div', { id: 'jjClearedBox' }, el('h3', { id: 'jjClearedTitle' }), el('ul', { class: 'dashed', id: 'jjClearedList' }));
      $('jjList').after(box);
    }
    box.hidden = !cleared.length;
    $('jjClearedTitle').textContent = `CLEARED JJ (${cleared.length})`;
    $('jjClearedList').replaceChildren(...cleared.map(([key, n]) => el('li', {},
      el('div', { class: 'grow1' }, el('b', { text: `@${key}` }), el('div', { class: 'dim tiny', text: n === -1 ? 'Cleared · waiting for the next sheet sync' : n > 0 ? `No JJ alert while the sheet has ${plural(n, 'JJ row')} or fewer` : 'No JJ alert until a JJ row is in the sheet' })),
      el('button', { class: 'mini quiet', text: 'Undo', onclick: () => jjUnclear(key) }))));
  }
  renderList('rtsList', returns.map(([key, r]) => entryRow(
    r.username,
    reasonText(r) + (r.sheet && r.reason !== 'sheet' ? ` · also in sheet: ${plural(r.sheet.count, 'time')}` : ''),
    r.sheet ? null : () => {
      delete jj.returns[key];
      saveJj();
      renderJj();
    },
  )), 'No return-to-sender customers saved yet.');
  // JJ buyers and new buyers who mine a lot today are different alerts, so they get separate lists.
  const alertTime = (a) => new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  renderList('jjAlerts', jj.minerAlerts.filter((a) => !a.newCount).map((a) => entryRow(`${a.displayName} (${a.username})`, `${a.item} · Previous JJ mines: ${a.previous} · ${alertTime(a)}`)), 'JJ buyers who mine again will appear here.');
  renderList('newMinerAlerts', jj.minerAlerts.filter((a) => a.newCount).map((a) => entryRow(`🆕 ${a.displayName} (${a.username})`, `${a.item} · Mine #${a.newCount + 1} today (not a JJ) · ${alertTime(a)}`)), 'New buyers who reach the mine number today will appear here.');
  renderList('rtsAlerts', jj.returnAlerts.map((a) => entryRow(`${a.displayName} (${a.username})`, `${reasonText(a)} · ${a.item} · ${new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)), 'A watchlist match will appear here when the customer mines during TikTok LIVE.');
  for (const input of $$('[data-jj]')) {
    if (input.type === 'checkbox') input.checked = Boolean(jj.settings[input.dataset.jj]);
    else input.value = jj.settings[input.dataset.jj];
  }
}

/* Alert voice (any voice the browser has) and the words the app says. */
function fillJjVoices() {
  const select = $('jjVoice');
  if (!select || !('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices().slice();
  const rank = (v) => (/^(fil|tl)\b/i.test(v.lang) ? 0 : /^(id|in|ms)\b/i.test(v.lang) ? 1 : /^en\b/i.test(v.lang) ? 2 : 3);
  voices.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const key = voices.map((v) => v.name).join('|');
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(el('option', { value: '', text: 'Auto (Filipino voice first)' }), ...voices.map((v) => el('option', { value: v.name, text: `${v.name} (${v.lang})` })));
  }
  select.value = voices.some((v) => v.name === jj.settings.voiceName) ? jj.settings.voiceName : '';
  const filipino = voices.some((v) => /^(fil|tl)\b/i.test(v.lang));
  $('jjVoiceNote').textContent = !voices.length ? 'No voices found yet. Wait a moment, then click Enable / test alert sounds.' : filipino ? 'A Filipino voice is available.' : 'No Filipino voice found in this browser. Use Microsoft Edge with internet, or pick another voice.';
}
if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', fillJjVoices);
$('jjVoice').addEventListener('change', () => {
  jj.settings.voiceName = $('jjVoice').value;
  saveJj();
  sayAlert(spokenPhrase('jjPhrase', { name: 'Maria' })); // hear the voice right away
});
for (const input of $$('[data-jjtext]')) {
  input.value = jj.settings[input.dataset.jjtext] || '';
  input.addEventListener('input', () => { jj.settings[input.dataset.jjtext] = input.value; saveJj(); });
}
fillJjVoices();

for (const input of $$('[data-jj]')) {
  input.addEventListener('input', () => {
    jj.settings[input.dataset.jj] = input.type === 'checkbox' ? input.checked : Number(input.value);
    saveJj();
  });
}

/* ---------- rendering ---------- */

/** The printer the sticker goes to, as shown on the print button. Empty when not known yet. */
function printerLabel() {
  const mode = S.printerConnectionMode;
  if (mode === 'ble') return 'NIIMBOT';
  if (mode === 'flashble') return 'FLASH LABEL';
  if (mode === 'share') return '';
  if (mode !== 'system') return '';
  if (window.PHONE_APP) return '';
  const name = winPaper.printer || ''; // The default Windows printer.
  return /y41|flash\s*label/i.test(name) ? 'FLASH LABEL' : name.toUpperCase();
}

/** ₱150, or FREE for a ₱0 item. */
const priceText = (price) => (Number(price) > 0 ? money(price) : 'FREE');

function renderPrintBtn() {
  const parts = ['PRINT', printerLabel(), 'STICKER'];
  if (S.printerConnectionMode === 'demo') parts.push('- DEMO');
  if (buyer) parts.push(`(${priceText(buyer.price)})`);
  $('printBtnText').textContent = parts.filter(Boolean).join(' ');
}

function renderBuyer() {
  const has = Boolean(buyer);
  $('buyerStatus').textContent = has ? (buyer.status === 'edited' ? 'EDITED' : 'DETECTED') : 'WAITING';
  { const n = has ? mineNo(buyer) : 0; $('mineNoTag').textContent = n ? `#${n}` : ''; $('mineNoTag').hidden = !n; }
  $('buyerName').textContent = has ? (buyer.displayName || Label.nameFromHandle(buyer.username)) : 'No buyer yet';
  $('buyerHandle').textContent = has ? buyer.username : '@—';
  $('buyerMined').replaceChildren(...(has && buyer.username ? [minedTag(buyer.username)] : []));
  $('buyerEng').replaceChildren(...(has && buyer.username && buyer.platform !== 'facebook' ? [engTag(buyer.username, true), engMiss(buyer.username)] : []));
  $('buyerComment').textContent = has ? buyer.comment : 'Pin a comment to begin';
  if (document.activeElement !== $('buyerPrice')) $('buyerPrice').value = has ? buyer.price : '';
  $('qtyValue').textContent = has ? buyer.quantity : S.labelQuantity;
  renderPrintBtn();
  for (const id of ['printBtn', 'previewBtn', 'editBuyerBtn', 'pngBtn', 'copyBtn', 'buyerPrice', 'qtyDown', 'qtyUp']) $(id).disabled = !has;
  const presets = [...new Set([...S.pricePresets, ...itemCodes().map((c) => c.price)])].map((price) => el('button', {
    class: `pricePill${has && Number(buyer.price) === price ? ' active' : ''}`,
    text: money(price),
    disabled: undefined,
    onclick: () => {
      if (!buyer) return;
      buyer.price = price;
      warnPrinted();
      renderBuyer();
    },
  }));
  // FREE: for ayuda and giveaway items. The sticker says FREE and the sheet row gets MOP = FREE.
  const free = el('button', {
    class: `pricePill${has && !(Number(buyer.price) > 0) ? ' active' : ''}`,
    text: 'FREE',
    title: 'Free item (giveaway): ₱0, the sticker says FREE',
    onclick: () => {
      if (!buyer) return;
      Object.assign(buyer, { price: 0, pf: false, pfDiscount: 0, codPrice: undefined });
      warnPrinted();
      renderBuyer();
    },
  });
  $('quickPrices').replaceChildren(...presets, free, el('button', { class: 'pricePill', onclick: openManual }, icon('plus'), 'Manual'));
  drawIcons();
}

/* Dec 24: no wrong pins when many comments come at once. While the mouse is on the comment list, its rows stay
   where they are, so the PIN under the mouse is always the same buyer. New comments are NOT held back (holding them
   was rejected on Dec 21, they came late during a flex): each one shows at once in the NEW COMMENTS box, on the half
   of the list where the mouse is not, with its own PIN. Off the list, or resting on a comment's text for 5 seconds,
   everything goes back into one list. PIN still fires on mouse DOWN. Touch screens are not changed. */
let feedDrawn = []; // the comments now on screen in the list
let feedStill = null; // while the mouse is on the list: { rows, ids, x, y, anchor, moved, boxAt }
let feedLeaveTimer = 0;
let feedRestTimer = 0;
const FEED_REST_MS = 5000;

/** The row at the height of the mouse, and where it is on the screen. */
function feedAnchor() {
  if (!feedStill) return null;
  for (const list of [$('feedNewList'), $('feed')]) {
    const box = list.getBoundingClientRect();
    if (!box.height || feedStill.y < box.top || feedStill.y > box.bottom) continue;
    let best = null;
    for (const row of list.children) {
      const r = row.getBoundingClientRect();
      const away = Math.max(r.top - feedStill.y, feedStill.y - r.bottom, 0);
      if (!best || away < best.away) best = { list, id: row.dataset.cid, top: r.top, away };
      if (!away) break;
    }
    return best;
  }
  return null;
}
/** Puts that row back at the same place on the screen. */
function feedRealign(anchor) {
  if (!feedStill || !anchor) return;
  const { list, id, top } = anchor;
  const row = [...list.children].find((r) => r.dataset.cid === id);
  if (!row) return;
  const by = row.getBoundingClientRect().top - top;
  if (Math.abs(by) < 0.5) return;
  const was = list.scrollTop;
  list.scrollTop = was + by;
  const left = by - (list.scrollTop - was);
  if (list === $('feed')) feedStill.moved += list.scrollTop - was;
  // No room to scroll: a little space above the first row does the rest.
  if (Math.abs(left) >= 0.5) { feedStill.pad[list.id] = (feedStill.pad[list.id] || 0) - left; feedPad(list); }
}
function feedPad(list) {
  const pad = feedStill?.pad[list.id];
  if (pad && list.firstElementChild) list.firstElementChild.style.marginTop = `${pad}px`;
}
/** Runs a change of the rows (new tags, new comments) without moving the row under the mouse. */
function feedKeepStill(change) {
  const anchor = feedAnchor();
  change();
  feedRealign(anchor);
  if (feedStill) feedStill.anchor = feedAnchor();
}
function feedOnPin() {
  const row = feedStill?.anchor && [...feedStill.anchor.list.children].find((r) => r.dataset.cid === feedStill.anchor.id);
  const pin = row?.querySelector('.pinBtn');
  return Boolean(pin) && feedStill.x >= pin.getBoundingClientRect().left - 16;
}
function feedMouse(e) {
  if (e.pointerType !== 'mouse') return;
  // The browser also sends a "move" when only the page moved under a resting mouse.
  if (!feedStill && e.type === 'pointermove' && feedMouse.x === e.clientX && feedMouse.y === e.clientY) return;
  clearTimeout(feedLeaveTimer);
  feedMouse.x = e.clientX;
  feedMouse.y = e.clientY;
  if (!feedStill) feedStill = { rows: feedDrawn, ids: new Set(feedDrawn.map((c) => c.id)), moved: 0, pad: {}, boxAt: 0 };
  feedStill.x = e.clientX;
  feedStill.y = e.clientY;
  feedStill.anchor = feedAnchor();
  clearTimeout(feedRestTimer);
  feedRestTimer = setTimeout(() => { if (!feedOnPin()) feedLetGo(); }, FEED_REST_MS);
}
function feedLetGo() {
  clearTimeout(feedLeaveTimer);
  clearTimeout(feedRestTimer);
  if (!feedStill) return;
  const { moved } = feedStill;
  feedStill = null;
  $('feedNew').hidden = true;
  $('feedNewList').replaceChildren();
  renderFeed();
  if (moved) $('feed').scrollTop -= moved;
}
$('feedWrap').addEventListener('pointerenter', feedMouse);
$('feedWrap').addEventListener('pointermove', feedMouse);
// A short slip off the list does not count.
$('feedWrap').addEventListener('pointerleave', () => { clearTimeout(feedLeaveTimer); feedLeaveTimer = setTimeout(feedLetGo, 250); });
for (const id of ['feed', 'feedNewList']) $(id).addEventListener('scroll', () => { if (feedStill) feedStill.anchor = feedAnchor(); }, { passive: true });
// Something above the list opened or closed (live numbers, an error line).
if ('ResizeObserver' in window) new ResizeObserver(() => { if (feedStill) feedRealign(feedStill.anchor); }).observe($('feedWrap'));

/** The box opened right under a click that was meant for the row behind it: better no pin than a wrong one. */
function feedJustOpened(e) {
  if (!feedStill || Date.now() - feedStill.boxAt > 300 || !e.currentTarget?.closest?.('#feedNew')) return false;
  toast('Not pinned', 'The new comments box opened just as you clicked. Click PIN again.', 'info', 4000);
  return true;
}
/** The NEW COMMENTS box: oldest of them first, so a new one never moves the others. */
function renderFeedNew(fresh, row) {
  const box = $('feedNew');
  const list = $('feedNewList');
  if (!fresh.length) { box.hidden = true; list.replaceChildren(); return; }
  if (box.hidden) {
    const area = $('feed').getBoundingClientRect();
    const over = area.height >= 260; // a short list has no room: the box goes under it
    box.classList.toggle('feedNewUnder', !over);
    box.style.height = over ? `${Math.round(Math.min(area.height * 0.45, 260))}px` : '';
    box.classList.toggle('feedNewTop', over && feedStill.y > area.top + area.height / 2);
    box.hidden = false;
    feedStill.boxAt = Date.now();
  }
  const r = list.getBoundingClientRect();
  const inside = feedStill.y >= r.top && feedStill.y <= r.bottom && feedStill.x >= r.left && feedStill.x <= r.right;
  list.replaceChildren(...fresh.slice().reverse().map(row));
  drawIcons(); // the pin icon is part of a row's size: draw it before scrolling to the end
  if (!inside) list.scrollTop = list.scrollHeight; // the newest is always in view
  $('feedNewCount').textContent = fresh.length;
}
/** Instant print prints on PIN, so a price clicked afterwards does not change the sticker or the sheet row already out. */
function warnPrinted() {
  if (!buyer?.sheetKey || !sheetWritten.has(buyer.sheetKey)) return;
  const was = ledger.find((r) => !r.reprint && r.key === buyer.sheetKey);
  toast(`${buyer.displayName || buyer.username} was already printed${was ? ` at ${money(was.price)}` : ''}`,
    `The new price is only for a new sticker. Change AMOUNT in the sheet row by hand${Number(buyer.price) > 0 ? '' : ' (and MOP = FREE)'}.`, 'error', 9000);
}
function renderFeed() {
  saveFeedSoon();
  const mine = comments.filter((c) => isMineText(c.message));
  let shown = feedFilter === 'mine' ? mine : comments;
  if (feedStill && !shown.length) { feedStill = null; $('feedNew').hidden = true; $('feedNewList').replaceChildren(); } // the list was cleared
  let fresh = [];
  if (feedStill) {
    fresh = shown.filter((c) => !feedStill.ids.has(c.id));
    const now = new Map(comments.map((c) => [c.id, c]));
    shown = feedStill.rows.map((c) => now.get(c.id) || c); // past the last 100 they still stay until the mouse leaves
  } else feedDrawn = shown;
  $('allCount').textContent = comments.length;
  $('mineCount').textContent = mine.length;
  $('feedCount').textContent = comments.length;
  for (const button of $$('[data-filter]')) button.classList.toggle('active', button.dataset.filter === feedFilter);
  $('feedEmpty').hidden = shown.length > 0;
  const turns = feedTurns();
  const row = (c) => {
    const isFree = isFreeComment(c.message);
    const isMine = isFree || isMineText(c.message);
    const basePrice = isFree ? null : codePriceMode() ? codePrice(c.message)
      : S.fixedPrices || itemCode(c.message) ? (isMine ? commentPrice(c.message, 0) || null : null) : Label.priceTag(c.message);
    const pfOff = basePrice && isPfComment(c.message) ? pfDiscount(Number(basePrice)) : 0;
    const price = basePrice && isPfComment(c.message) ? `PF ${Number(basePrice) - (pfOff < Number(basePrice) ? pfOff : 0)}` : basePrice;
    const kindTag = isMine && basePrice ? stickerKind({ price: Number(basePrice), kind: commentKind(c.message) }) : '';
    const name = c.displayName || c.username;
    const initials = name.replace(/^@/, '').slice(0, 2).toUpperCase();
    const li = el('li', { class: `comment${c.isPinned ? ' pinned' : isMine ? ' mine' : ''}` },
      el('span', { class: 'avatar', text: initials }),
      el('div', { class: 'cBody' },
        el('div', { class: 'cTop' },
          el('b', { text: name }),
          c.platform === 'tiktok' ? el('span', { class: 'tag cyan mono tiny', text: c.username }) : null,
          c.username ? minedTag(c.username) : null,
          typeof nwTag === 'function' ? nwTag(c) : null,
          c.platform === 'tiktok' && c.username ? engTag(c.username) : null,
          el('span', { class: 'mono dim tiny', text: c.timestamp }),
          isFree ? el('span', { class: 'tag green tiny', text: '🎁 FREE' }) : isMine ? el('span', { class: 'tag amber tiny', text: '🔥 MINE' }) : null,
          price ? el('span', { class: 'tag green tiny', text: String(price).startsWith('PF ') ? `PF ${money(String(price).slice(3))}` : money(price) }) : null,
          kindTag ? el('span', { class: 'tag cyan tiny', text: kindTag }) : null,
          c.autoPinnedAt ? el('span', { class: 'tag green tiny', title: 'The app pinned this buyer by itself.', text: '📌 AUTO-PINNED' }) : autoPinWait.includes(c.id) ? el('span', { class: 'tag green tiny', title: 'Pins by itself once the buyer on screen is printed or closed.', text: 'AUTO-PIN NEXT' }) : null,
          turnTag(turns.get(c.id))),
        el('div', { class: 'cText', text: `“${c.message}”` }),
        c.platform === 'tiktok' && c.username ? engMiss(c.username) : null),
      el('button', { class: `pinBtn${c.isPinned ? ' on' : ''}`,
        onpointerdown: (e) => { if (e.button === 0) { e.preventDefault(); if (!feedJustOpened(e)) pinComment(c); } },
        onclick: (e) => { if (e.detail === 0) pinComment(c); } }, icon('pin'), c.isPinned ? 'PINNED' : 'PIN')); // keyboard Enter still works
    li.dataset.cid = c.id;
    return li;
  };
  feedKeepStill(() => {
    $('feed').replaceChildren(...shown.map(row));
    drawIcons(); // the pin icon is part of a row's size
    if (feedStill) { feedPad($('feed')); renderFeedNew(fresh, row); feedPad($('feedNewList')); }
  });
}

function renderLedger() {
  $('ledgerCount').textContent = ledger.length;
  if (AYUDA_ON) minedRefresh(); else topSoon();
  const labels = ledger.reduce((sum, r) => sum + (r.quantity || 1), 0);
  const total = ledger.reduce((sum, r) => sum + Number(r.price || 0) * (r.quantity || 1), 0);
  $('ledgerTotal').textContent = money(total.toLocaleString());
  $('ledgerLabels').textContent = `(${plural(labels, 'label')})`;
  $('ledgerEmpty').hidden = ledger.length > 0;
  if (typeof scheduleBuyersReload === 'function') scheduleBuyersReload(); // the live pin dashboard reads the sheet again a moment after each print
  $('ledger').replaceChildren(...ledger.slice(0, 200).map((record) => el('li', { class: 'ledgerRow' },
    icon('circle-check'),
    el('div', { class: 'grow1' },
      el('div', {}, el('b', { class: 'cyanText mono', text: record.username }), ' ', el('b', { class: 'amberText', text: money(record.price) }), record.quantity > 1 ? el('span', { class: 'dim tiny', text: ` × ${record.quantity}` }) : null, record.reprint ? el('span', { class: 'dim tiny', text: ' · reprint' }) : null),
      el('div', { class: 'dim tiny' }, `“${record.comment}” • `, el('span', { class: 'mono', text: record.printedAt }))),
    el('button', { class: 'chipBtn', title: 'Invoice for this buyer', onclick: () => openInvoice(record.username, '', liveTabFor(new Date(ledgerTime(record)))) }, icon('receipt'), 'Invoice'),
    el('button', {
      class: 'chipBtn',
      onclick: () => enqueue({
        buyer: { username: record.username, displayName: record.displayName, comment: record.comment, price: record.price, mineNo: record.mineNo, platform: record.platform, pf: record.pf, codPrice: record.codPrice, pfDiscount: record.pfDiscount, proofUrl: record.proofUrl, timestamp: Date.now() },
        quantity: record.quantity || 1,
        reprint: true,
      }),
    }, icon('rotate-ccw'), 'Reprint'))));
  drawIcons();
}

const live = { tiktok: { state: 'disconnected' }, facebook: { state: 'disconnected' } };

function refresh() {
  const isFb = S.platform === 'facebook';
  const paper = activePaper();
  const size = paper === '40x20' ? '40×20 mm' : '50×30 mm';
  const hi = printer.dpi() === 300;
  const px = paper === '40x20' ? (hi ? '472×236' : '320×160') : (hi ? '584×354' : '384×240');
  const qty = S.labelQuantity;
  const status = live[S.platform];

  // Choice buttons, toggles and inputs shared across the page.
  for (const b of $$('[data-set]')) b.classList.toggle('active', S[b.dataset.set] === b.dataset.value);
  renderRoll();
  renderProofBtn();
  for (const b of $$('[data-set-num]')) b.classList.toggle('active', Number(S[b.dataset.setNum]) === Number(b.dataset.value));
  for (const node of $$('[data-onoff]')) node.textContent = S[node.dataset.onoff] ? 'ON' : 'OFF';
  for (const b of $$('[data-toggle]')) b.classList.toggle('activeOn', Boolean(S[b.dataset.toggle]));
  for (const input of $$('[data-setting]')) {
    if (document.activeElement === input) continue;
    if (input.type === 'checkbox') input.checked = Boolean(S[input.dataset.setting]);
    else input.value = S[input.dataset.setting] ?? '';
  }
  if (document.activeElement !== $('presetsInput')) $('presetsInput').value = S.pricePresets.join(', ');
  renderPriceResult();
  renderPfResult();

  // Header.
  const fbFound = live.facebook?.state !== 'disconnected' && live.facebook?.username;
  const fbHandle = S.fbVideoId ? `Video ${S.fbVideoId}`
    : fbFound ? `Live ${live.facebook.username}` : `${S.fbPageName || 'FB Page'}: finds live`;
  $('handleText').textContent = isFb ? fbHandle : S.hostHandle;
  if ($('fbPageTag')) { // the Connect Facebook form is not in the Sale Version page
    $('fbPageTag').textContent = S.fbPageName ? `Page: ${S.fbPageName}` : S.fbAccessToken ? 'Token added' : 'Not connected';
    $('fbPageTag').className = `tag ${S.fbAccessToken ? 'green' : ''}`;
  }
  $('autoState').textContent = S.autoPrint ? 'ON' : 'OFF';
  $('autoBtn').classList.toggle('on', S.autoPrint);
  const labels = { connected: 'Live Connected', connecting: 'Connecting…', disconnected: 'Live Disconnected' };
  $('liveText').textContent = labels[status.state] ?? labels.disconnected;
  $('liveBtn').className = `hbtn live ${status.state}`;
  $('soundBtn').classList.toggle('off', !S.soundAlerts);

  const connected = printer.connected;
  const pairText = S.printerConnectionMode === 'demo' ? 'Demo Printer'
    : S.printerConnectionMode === 'share' ? (window.PHONE_APP ? 'Printer: app' : 'Printer app (Share)')
    : S.printerConnectionMode === 'system' ? (window.PHONE_APP ? 'Phone print' : 'System Print')
      : S.printerConnectionMode === 'flashble'
        ? (flash.connecting ? 'Connecting…' : flash.connected ? flash.name() : 'Pair FlashLabel')
        : printer.connecting ? 'Connecting…' : connected ? printer.name() : 'Pair Niimbot';
  $('pairText').textContent = pairText;
  $('pairBtn').classList.toggle('on', S.printerConnectionMode === 'ble' ? connected
    : S.printerConnectionMode === 'flashble' ? flash.connected : true);
  $('connectText2').textContent = connected ? 'Disconnect Niimbot' : 'Connect Niimbot Bluetooth';

  // Labels and summaries.
  $('platformWord').textContent = isFb ? 'FACEBOOK LIVE' : 'TIKTOK LIVE';
  $('handleMicro').textContent = isFb ? 'FACEBOOK NAME' : 'TIKTOK @USERNAME';
  $('feedTitle').textContent = isFb ? 'FACEBOOK LIVE COMMENTS' : 'TIKTOK LIVE COMMENTS';
  $('feedHandle').textContent = isFb ? (S.fbVideoId || (fbFound ? live.facebook.username : 'live found on connect')) : S.hostHandle;
  $('feedDot').className = `statusDot ${status.state}`;
  $('liveError').hidden = !status.error;
  $('liveErrorText').textContent = status.error ?? '';
  for (const node of $$('.cur')) node.textContent = S.currencySymbol;
  for (const node of $$('.qtyText')) node.textContent = plural(qty, 'label');
  for (const node of $$('.qtyPlain')) node.textContent = plural(qty, 'copy').replace('copys', 'copies');
  for (const node of $$('.activeSize')) node.textContent = size.replace(' mm', ' mm');
  for (const node of $$('.activeSizeRoll')) node.textContent = `${size.replace(' mm', 'mm')} Roll`;
  for (const node of $$('.sizePlain')) node.textContent = paper;
  for (const node of $$('.qrName')) node.textContent = { fb_page: 'FB PAGE', tiktok_profile: 'TIKTOK', custom: 'LINK' }[S.qrType];
  $('qrWord').textContent = { fb_page: 'FB PAGE', tiktok_profile: 'TIKTOK', custom: 'LINK' }[S.qrType];
  $('qrUrlText').textContent = Label.qrTarget(S).url;
  const dims = `${px} px (${hi ? 300 : 203} DPI)`;
  $('canvasText').textContent = dims;
  $('canvasText2').textContent = `Canvas: ${px} px`;
  $('rollText').textContent = paper === '40x20' ? 'Compact 40×20mm Roll' : 'Standard 50×30mm Roll';
  renderAutoPaper();
  $('dpiTag').textContent = `${hi ? 300 : 203} DPI`;
  $('dpiText').textContent = `${hi ? 300 : 203} DPI Head`;
  $('protocolText').textContent = `Protocol: ${connected ? (printer.client.getPrintTaskType() ?? 'B1') : 'Auto'}`;
  $('densityText').textContent = S.niimbotDensity;
  $('copyTag').textContent = plural(qty, 'Copy').replace('Copys', 'Copies');
  $('stepValue').textContent = qty;
  $('workflowText').textContent = `Workflow: ${S.autoPrint ? 'Auto-Print' : 'Manual Print'}`;
  $('autoTag').textContent = S.autoPrint ? 'ENABLED' : 'DISABLED';
  $('autoTag').className = `tag ${S.autoPrint ? 'green' : ''}`;
  $('offX').textContent = `${S.niimbotOffsetX}px`;
  $('offY').textContent = `${S.niimbotOffsetY >= 0 ? '+' : ''}${S.niimbotOffsetY}px`;
  for (const n of $$('[data-offx]')) n.textContent = `${S.niimbotOffsetX}px`;
  for (const n of $$('[data-offy]')) n.textContent = `${S.niimbotOffsetY >= 0 ? '+' : ''}${S.niimbotOffsetY}px`;
  for (const n of $$('[data-autotag]')) { n.textContent = S.autoPrint ? 'ENABLED' : 'DISABLED'; n.className = `tag ${S.autoPrint ? 'green' : ''}`; }
  const modelLabel = $$('[data-setting="niimbotModelKey"]')[0].selectedOptions[0]?.textContent ?? 'Auto-Detect (Any Niimbot)';
  $('setupText').textContent = `${modelLabel} · ${size} · ${plural(qty, 'copy').replace('copys', 'copies')}`;
  $('removeLogo').hidden = !S.customLogoUrl;

  $('printBar').hidden = !failedJob;
  $('printBtn').classList.toggle('busy', printing);
  renderBuyerQty();
  renderPrintBtn();
  if (!$('previewModal').hidden) renderPreview();
  drawIcons();
}

function renderBuyerQty() {
  $('qtyValue').textContent = buyer ? buyer.quantity : S.labelQuantity;
}

/* ---------- generic setting controls ---------- */

const PRICE_BOX_KEYS = ['priceBase', 'lockPrice', 'grabPrice', 'autoPrice'];

/** The prices the boxes give, such as { mine: 180, lock: 210, grab: 230 }, or null with no base. */
function boxPrices() {
  const base = Number(S.priceBase);
  if (!(base > 0)) return null;
  const price = (v) => (Number(v) > 0 ? Number(v) : null);
  return { mine: base, lock: price(S.lockPrice), grab: price(S.grabPrice), autolock: price(S.autoPrice) };
}

/** Turns the price boxes into the word prices and quick presets the rest of the app already uses. */
function applyPriceBoxes() {
  const p = boxPrices();
  if (!p) return;
  const other = wordPriceList().filter(({ word }) => !wordKind(word)); // words typed by hand stay
  const parts = [`mine=${p.mine}`];
  // Short spellings buyers type: "lak", "lok", "lck", "LK25" are a lock; "grb", "grabbed" are a grab.
  if (p.lock) parts.push(`lock=${p.lock}`, `lak=${p.lock}`, `lok=${p.lock}`, `lck=${p.lock}`, `lk=${p.lock}`);
  if (p.grab) parts.push(`grab=${p.grab}`, `grabbed=${p.grab}`, `grb=${p.grab}`);
  // "auto" alone, "auto 25", "AL25" and "A25" are an auto lock too.
  if (p.autolock) parts.push(`autolock=${p.autolock}`, `auto=${p.autolock}`, `al=${p.autolock}`);
  S.wordPrices = [...parts, ...other.map(({ word, price }) => `${word}=${price}`)].join(', ');
  S.fixedPrices = true;
  S.pricePresets = [...new Set([p.mine, p.lock, p.grab, p.autolock].filter((v) => v > 0))];
}

function renderPriceResult() {
  const node = $('priceResult');
  if (!node) return;
  const cur = S.currencySymbol || '₱';
  if (codePriceMode()) {
    const bits = ['MINE = the number in the comment'];
    if (String(S.addLock).trim() !== '') bits.push(`LOCK = number + ${cur}${Number(S.addLock) || 0}`);
    if (String(S.addGrab).trim() !== '') bits.push(`GRAB = number + ${cur}${Number(S.addGrab) || 0}`);
    if (String(S.addAuto).trim() !== '') bits.push(`AUTO LOCK = number + ${cur}${Number(S.addAuto) || 0}`);
    node.textContent = `Price from comment: ${bits.join(' · ')} (e.g. "180 lock" = ${cur}${180 + (Number(S.addLock) || 0)})`;
    return;
  }
  const p = boxPrices();
  if (!p) return;
  const bits = [`MINE ${cur}${p.mine}`];
  if (p.lock) bits.push(`LOCK ${cur}${p.lock}`);
  if (p.grab) bits.push(`GRAB ${cur}${p.grab}`);
  if (p.autolock) bits.push(`AUTO LOCK ${cur}${p.autolock}`);
  node.textContent = `Price now: ${bits.join(' · ')}`;
}

/** The roll switch in Printer settings: says where each kind of label goes. */
function renderRoll() {
  const shipping = S.rollLoaded === 'shipping';
  const how = {
    system: 'by USB to your default Windows printer (set to 50×30)',
    ble: 'to the Niimbot by Bluetooth',
    flashble: 'to the FlashLabel by Bluetooth (test)',
    share: "to your printer's own app, through the Share menu",
    demo: 'nowhere: Demo is on, nothing prints',
  }[S.printerConnectionMode] || 'to your printer';
  const note = $('rollStickerNote');
  if (note) {
    note.textContent = shipping
      ? 'Live stickers wait while the shipping roll is in. Switch back to Live stickers before the live.'
      : `Live stickers print ${how}. Change the sticker printer below.`;
    note.classList.toggle('warn', shipping);
  }
  const box = $('rollShipping');
  if (box) box.hidden = !shipping;
  const shipNote = $('rollShippingNote');
  if (shipNote) {
    shipNote.textContent = S.shipPrinter
      ? `Shipping labels go to "${S.shipPrinter}" by USB after the print preview checks its paper is 100×150.`
      : 'Pick the Windows printer set to 100×150, or pick it in the print preview when you print.';
  }
}

/** Fills the TICKED / NOT TICKED help under "Price by word" and highlights the mode in use. */
function renderWordHelp() {
  const box = document.getElementById('wordHelp');
  if (!box) return;
  const cur = S.currencySymbol || '\u20B1';
  const list = wordPriceList();
  for (const n of box.querySelectorAll('[data-wp]')) {
    const w = list.find((x) => x.word === n.dataset.wp);
    n.textContent = w ? cur + w.price : '-';
  }
  for (const r of box.querySelectorAll('.whRow')) r.classList.toggle('active', (r.dataset.on === '1') === !!S.fixedPrices);
}
window.addEventListener('load', () => setTimeout(renderWordHelp, 300));
function changeSetting(key, value) {
  setTimeout(renderWordHelp, 0);
  S[key] = value;
  if (PRICE_BOX_KEYS.includes(key)) { applyPriceBoxes(); renderBuyer(); }
  if (key === 'labelQuantity' && buyer) buyer.quantity = value;
  if (key === 'paperSizeMode' && value !== 'auto') S.activePaperSize = value;
  if (key === 'fbAccessToken') S.fbPageName = ''; // A pasted token may be for another Page.
  if (key === 'hostHandle' || key === 'qrCustomUrl' || key === 'qrLabel') { /* Picked up on next draw. */ }
  saveSettings();
  refresh();
  if (key === 'paperSizeMode' || key === 'printerConnectionMode') refreshWinPaper(true);
  if (key === 'currencySymbol' || key === 'labelQuantity') renderBuyer();
  if (key === 'rollLoaded') pumpQueue();
  if (key === 'codePrices') { renderBuyer(); renderFeed(); }
  if (key === 'currencySymbol') { renderFeed(); renderLedger(); }
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.set) changeSetting(target.dataset.set, target.dataset.value);
  else if (target.dataset.setNum) changeSetting(target.dataset.setNum, Number(target.dataset.value));
  else if (target.dataset.toggle) changeSetting(target.dataset.toggle, !S[target.dataset.toggle]);
  else if (target.dataset.step) changeSetting('labelQuantity', clampQty(S.labelQuantity + Number(target.dataset.step)));
  else if (target.dataset.filter) { feedFilter = target.dataset.filter; renderFeed(); } else if (target.dataset.nudge) {
    const [axis, delta] = target.dataset.nudge.split(':');
    const key = axis === 'x' ? 'niimbotOffsetX' : 'niimbotOffsetY';
    changeSetting(key, Math.max(-40, Math.min(40, Number(S[key]) + Number(delta))));
  } else if ('close' in target.dataset) closeModals();
});

for (const input of $$('[data-setting]')) {
  const handler = () => changeSetting(input.dataset.setting, input.type === 'checkbox' ? input.checked : input.value);
  input.addEventListener(input.tagName === 'SELECT' || input.type === 'checkbox' ? 'change' : 'input', handler);
}

$('presetsInput').addEventListener('input', () => {
  S.pricePresets = $('presetsInput').value.split(',').map((v) => Number(v.trim())).filter((v) => v > 0).slice(0, 12);
  saveSettings();
  renderBuyer();
});

for (const input of $$('.logoFile')) {
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      // Shrunk first: a phone photo would not fit in browser storage.
      const bitmap = await createImageBitmap(file);
      const fit = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
      const canvas = el('canvas', { width: Math.round(bitmap.width * fit), height: Math.round(bitmap.height * fit) });
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      S.customLogoUrl = canvas.toDataURL('image/png');
      S.logoType = 'custom_upload';
      saveSettings();
      refresh();
      toast('Logo updated');
    } catch {
      toast('Could not read that image', 'Try a PNG or JPG file.', 'error');
    }
  });
}
$('removeLogo').addEventListener('click', () => {
  S.customLogoUrl = '';
  S.logoType = 'brand_script';
  saveSettings();
  refresh();
});

/* ---------- preview window ---------- */

let countdown = null;
let previewVersion = 0;

function openPreview(withCountdown = false) {
  if (!buyer) return;
  pending = { ...buyer };
  $('pvName').value = pending.displayName || '';
  $('pvUser').value = pending.username;
  $('pvPrice').value = pending.price;
  $('pvQty').textContent = pending.quantity;
  $('previewModal').hidden = false;
  clearInterval(countdown);
  countdown = null;
  if (withCountdown) {
    let left = 3;
    pending.countdown = left;
    countdown = setInterval(() => {
      left -= 1;
      if (pending) pending.countdown = left;
      if (left <= 0) confirmPreview();
      else renderPreview();
    }, 1000);
  }
  renderPreview();
}

function collectPreview() {
  const username = $('pvUser').value.trim();
  const before = String(pending.username || '').replace(/^@+/, '').toLowerCase();
  pending.displayName = $('pvName').value.trim();
  pending.username = pending.platform === 'facebook' ? username : `@${username.replace(/^@+/, '')}`;
  // Typed in another buyer over the pinned one: that is a new sticker, so it gets its own sheet row
  // (the old key may already be used by the first buyer's printed sticker, which skipped the row).
  if (username && username.replace(/^@+/, '').toLowerCase() !== before) pending.sheetKey = `edit:${Date.now()}`;
  pending.price = Number($('pvPrice').value) || 0;
}

async function renderPreview() {
  if (!pending) return;
  const version = ++previewVersion;
  collectPreview();
  pending.mineNo = mineNo(pending); // before drawing, so ITEM # is on the sticker picture right away
  const canvas = await Label.draw(kindBuyer(pending), S, {
    paper: activePaper(), dpi: printer.dpi(), thermal: $('pvThermal').checked, date: new Date(), guides: S.showAlignmentGuides,
  });
  if (version !== previewVersion || !pending) return;
  const view = $('pvCanvas');
  view.width = canvas.width;
  view.height = canvas.height;
  view.getContext('2d').drawImage(canvas, 0, 0);
  $('pvOffset').textContent = `Offset: X=${S.niimbotOffsetX}px, Y=${S.niimbotOffsetY >= 0 ? '+' : ''}${S.niimbotOffsetY}px`;
  $('pvSummary').textContent = `${pending.quantity}x ${activePaper()} label for ${pending.username}`;
  { const n = mineNo(pending); pending.mineNo = n; $('pvMineNo').textContent = n ? `#${n}` : ''; $('pvMineNo').hidden = !n; }
  { const w = [watchNote(pending.username, pending.platform), typeof nwNote === 'function' && !pending.pf && !pending.reprint ? nwNote(pending.username, pending.displayName, pending.platform, pending.comment) : ''].filter(Boolean).join(' · '); $('pvWatch').textContent = w ? `🚨 ${w}` : ''; $('pvWatch').hidden = !w; }
  const ready = S.printerConnectionMode === 'ble' ? printer.connected
    : S.printerConnectionMode === 'flashble' ? flash.connected : true;
  $('pvReady').textContent = ready ? '✓ Live Ready:' : 'Printer not paired:';
  $('pvReady').className = ready ? 'okText' : 'amberText';
  $('pvConfirmText').textContent = countdown
    ? `PRINTING IN ${pending.countdown}s (${priceText(pending.price)})`
    : `CONFIRM & PRINT (${priceText(pending.price)})`;
}

function confirmPreview() {
  if (!pending) return;
  clearInterval(countdown);
  countdown = null;
  collectPreview();
  buyer = { ...buyer, ...pending, status: buyer?.status };
  delete buyer.countdown;
  printBuyer(buyer, pending.quantity);
  closeModals();
  renderBuyer();
}

function closeModals() {
  clearInterval(countdown);
  countdown = null;
  pending = null;
  // The print preview of the shipping labels opens from the To Ship check: closing it goes back there.
  if (!$('shipPrintModal').hidden && !$('toShipModal').hidden) $('shipPrintModal').hidden = true;
  else for (const modal of $$('.modal')) modal.hidden = true;
  refresh();
}

for (const id of ['pvName', 'pvUser', 'pvPrice']) $(id).addEventListener('input', () => { stopCountdown(); renderPreview(); });
$('pvThermal').addEventListener('change', renderPreview);
$('pvConfirm').addEventListener('click', confirmPreview);
$('pvQtyDown').addEventListener('click', () => { pending.quantity = clampQty(pending.quantity - 1); $('pvQty').textContent = pending.quantity; stopCountdown(); renderPreview(); });
$('pvQtyUp').addEventListener('click', () => { pending.quantity = clampQty(pending.quantity + 1); $('pvQty').textContent = pending.quantity; stopCountdown(); renderPreview(); });
$('pvReset').addEventListener('click', resetOffset);
$('resetOffset').addEventListener('click', resetOffset);
for (const b of $$('[data-reset-offset]')) b.addEventListener('click', resetOffset);
function resetOffset() {
  S.niimbotOffsetX = 0;
  S.niimbotOffsetY = 4;
  saveSettings();
  refresh();
}
function stopCountdown() {
  clearInterval(countdown);
  countdown = null;
}

async function exportCanvas() {
  return Label.draw(kindBuyer(buyer && { ...buyer, mineNo: mineNo(buyer) }), S, { paper: activePaper(), dpi: printer.dpi(), date: new Date() });
}
function downloadPng(canvas, name) {
  const link = el('a', { href: canvas.toDataURL('image/png'), download: `label-${handleKey(name) || 'buyer'}.png` });
  link.click();
}
async function copyPng(canvas) {
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Label copied', 'Paste it into any app.');
  } catch {
    toast('Could not copy the image', 'Use the PNG button instead.', 'error');
  }
}
$('pngBtn').addEventListener('click', async () => downloadPng(await exportCanvas(), buyer.username));
$('copyBtn').addEventListener('click', async () => copyPng(await exportCanvas()));
$('pvPng').addEventListener('click', () => downloadPng($('pvCanvas'), pending?.username));
$('pvCopy').addEventListener('click', () => copyPng($('pvCanvas')));

/* ---------- manual buyer window ---------- */

function openManual() {
  $('mPaste').value = '';
  $('mUser').value = '';
  $('mName').value = '';
  $('mComment').value = '';
  $('mPrice').value = AYUDA_ON ? 0 : pinPrice();
  const presets = S.pricePresets.map((price) => el('button', { type: 'button', class: 'pricePill', text: money(price), onclick: () => { $('mPrice').value = price; } }));
  const bump = (by) => el('button', { type: 'button', class: 'pricePill', text: `+${by}`, onclick: () => { $('mPrice').value = (Number($('mPrice').value) || 0) + by; } });
  $('mPresets').replaceChildren(...presets, bump(50), bump(100));
  $('manualModal').hidden = false;
  drawIcons();
  $('mPaste').focus();
}

function fillManual(text) {
  const parsed = Label.parseComment(text, S.platform, Number($('mPrice').value) || 280);
  parsed.comment = splitPf(parsed.comment);
  $('mUser').value = parsed.username;
  $('mName').value = parsed.displayName === 'Buyer' ? '' : parsed.displayName;
  $('mComment').value = parsed.comment;
  $('mPrice').value = commentPrice(parsed.comment, parsed.price);
}
$('mPaste').addEventListener('input', () => { if ($('mPaste').value.trim()) fillManual($('mPaste').value); });
$('mPasteBtn').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    $('mPaste').value = text;
    if (text.trim()) fillManual(text);
  } catch {
    toast('Paste it into the box', 'The browser did not allow reading the clipboard.', 'info');
  }
});

function manualBuyer() {
  const raw = $('mUser').value.trim();
  if (!raw) return null;
  const username = S.platform === 'facebook' ? raw.replace(/^@+/, '') : `@${raw.replace(/^@+/, '')}`;
  return {
    username,
    displayName: $('mName').value.trim() || Label.nameFromHandle(username),
    comment: $('mComment').value.trim() || 'mine',
    price: Number($('mPrice').value) || 0,
    platform: S.platform,
    status: 'edited',
  };
}
$('mSet').addEventListener('click', () => {
  const next = manualBuyer();
  if (!next) { $('mUser').focus(); return; }
  next.sheetKey = `manual:${Date.now()}`;
  setBuyer(next, false);
  closeModals();
});
$('manualForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const next = manualBuyer();
  if (!next) return;
  next.sheetKey = `manual:${Date.now()}`;
  setBuyer(next, false);
  printBuyer(buyer);
  closeModals();
});

/* ---------- buttons ---------- */

$('autoBtn').addEventListener('click', () => changeSetting('autoPrint', !S.autoPrint));
$('soundBtn').addEventListener('click', () => { audioContext(); changeSetting('soundAlerts', !S.soundAlerts); });
$('settingsBtn').addEventListener('click', () => { $('settingsModal').hidden = false; refreshWinPaper(true); });
refreshWinPaper(true);
$('previewBtn').addEventListener('click', () => openPreview());
$('alignBtn').addEventListener('click', () => {
  if (!buyer) { toast('Pin a buyer first', 'Click PIN on a comment, or Test PIN.', 'info'); return; }
  openPreview();
});
$('printBtn').addEventListener('click', () => printBuyer(buyer));
$('testPrintBtn').addEventListener('click', () => {
  enqueue({
    test: true,
    quantity: 1,
    buyer: { username: '@test_label', displayName: 'Test Label', comment: 'test print', price: 280, platform: 'tiktok', timestamp: Date.now() },
  });
});
$('pasteBtn').addEventListener('click', pasteFromClipboard);
$('pasteBtn2').addEventListener('click', pasteFromClipboard);
$('testLinkBtn').addEventListener('click', () => {
  const { url } = Label.qrTarget(S);
  if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener');
});
$('testPinBtn').addEventListener('click', () => {
  const sample = SAMPLE_PINS[Math.floor(Math.random() * SAMPLE_PINS.length)];
  setBuyer({ ...sample, platform: S.platform }, true);
});
function addSample() {
  const sample = SAMPLE_COMMENTS[Math.floor(Math.random() * SAMPLE_COMMENTS.length)];
  receiveComment({ ...sample, id: `sim_${crypto.randomUUID()}`, platform: S.platform });
}
$('simBtn').addEventListener('click', addSample);
$('sampleBtn').addEventListener('click', addSample);
$('debugBtn').addEventListener('click', () => { $('debugLog').hidden = !$('debugLog').hidden; });
$('clearFeedBtn').addEventListener('click', () => { comments = []; renderFeed(); });
$('qtyDown').addEventListener('click', () => { buyer.quantity = clampQty(buyer.quantity - 1); renderBuyerQty(); });
$('qtyUp').addEventListener('click', () => { buyer.quantity = clampQty(buyer.quantity + 1); renderBuyerQty(); });
/** COD or PF for one buyer: PF takes the PF discount off (PF badge even with no discount); COD restores the price (COD badge). */
function withPayment(b, kind) {
  if (kind === 'pf') {
    if (b.pf) return b;
    const base = Number(b.price) || 0;
    const off = pfDiscount(base);
    const use = off && off < base ? off : 0;
    return { ...b, pf: true, cod: false, codPrice: base, pfDiscount: use, price: base - use };
  }
  const base = b.pf ? (b.codPrice ?? (Number(b.price) + (Number(b.pfDiscount) || 0))) : b.price;
  return { ...b, pf: false, cod: true, codPrice: undefined, pfDiscount: 0, price: base };
}
/** Settings -> Sticker payment: Auto (PF only when the comment says PF, COD otherwise), All COD or All PF. */
function applyPayDefault(b) {
  const mode = S.payDefault || 'auto';
  if (mode === 'pf') return withPayment(b, 'pf');
  if (mode === 'cod') return withPayment(b, 'cod');
  return b.pf ? b : withPayment(b, 'cod');
}
$('buyerPrice').addEventListener('input', () => {
  if (!buyer) return;
  buyer.price = Number($('buyerPrice').value) || 0;
  renderBuyer();
});
$('editBuyerBtn').addEventListener('click', () => {
  $('editName').value = buyer.displayName || '';
  $('editUser').value = buyer.username;
  $('editComment').value = buyer.comment;
  $('buyerView').hidden = true;
  $('buyerEdit').hidden = false;
});
$('editCancel').addEventListener('click', () => { $('buyerView').hidden = false; $('buyerEdit').hidden = true; });
$('buyerEdit').addEventListener('submit', (event) => {
  event.preventDefault();
  let username = $('editUser').value.trim();
  username = buyer.platform === 'facebook' ? username.replace(/^@+/, '') : `@${username.replace(/^@+/, '')}`;
  Object.assign(buyer, { username, displayName: $('editName').value.trim(), comment: $('editComment').value.trim() || 'mine', status: 'edited' });
  $('buyerView').hidden = false;
  $('buyerEdit').hidden = true;
  renderBuyer();
});

$('addForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = $('addText').value.trim();
  if (!text) return;
  const typed = $('addUser').value.trim();
  const source = typed ? `${typed.startsWith('@') ? typed : `@${typed}`} ${text}` : text;
  const parsed = Label.parseComment(source, S.platform, pinPrice());
  parsed.comment = splitPf(parsed.comment);
  const username = typed ? (typed.startsWith('@') ? typed : `@${typed}`) : parsed.username;
  const comment = {
    id: `add_${crypto.randomUUID()}`, username, displayName: parsed.displayName, platform: S.platform, message: typed ? splitPf(text) : parsed.comment, timestamp: timeNow(), isPinned: false,
  };
  comments = [comment, ...comments].slice(0, 100);
  $('addText').value = '';
  $('addUser').value = '';
  if (parsed.detected || /\b(?:mine|kuha|get|avail\w*)\b/i.test(text)) pinComment(comment);
  else renderFeed();
});

$('ledgerExport').addEventListener('click', () => {
  const safe = (value) => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // A comment must not run as a spreadsheet formula.
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [['Printed', 'Username', 'Name', 'Comment', 'Price', 'Qty', 'Platform'],
    ...ledger.map((r) => [r.printedAt, r.username, r.displayName, r.comment, r.price, r.quantity || 1, r.platform])];
  const csv = rows.map((row) => row.map(safe).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
  el('a', { href: url, download: `stickers-ledger-${new Date().toISOString().slice(0, 10)}.csv` }).click();
  URL.revokeObjectURL(url);
});
let clearArmed = 0;
$('ledgerClear').addEventListener('click', () => {
  // Two clicks instead of a browser dialog, so printing never freezes behind one.
  if (Date.now() - clearArmed > 4000) {
    clearArmed = Date.now();
    toast('Click the trash again to clear the ledger', 'This removes every printed record.', 'info');
    return;
  }
  ledger = [];
  saveLedger();
  renderLedger();
});

async function toggleFlash() {
  if (!navigator.bluetooth) {
    toast('This browser has no Bluetooth', 'Open this page in Chrome or Edge.', 'error');
    return;
  }
  try {
    if (flash.connected) await flash.disconnect();
    else {
      await flash.connect();
      toast(`Connected to ${flash.name()}`, 'FlashLabel Bluetooth is a test mode: print a test label first.');
      pumpQueue();
    }
  } catch (err) {
    if (err?.name !== 'NotFoundError') toast('Could not connect to the FlashLabel', err?.message || String(err), 'error', 8000);
  }
  refresh();
}

async function togglePrinter() {
  if (S.printerConnectionMode === 'flashble') { await toggleFlash(); return; }
  if (S.printerConnectionMode !== 'ble') {
    const title = { demo: 'Demo mode is on', share: 'Printing through your printer app' }[S.printerConnectionMode] || (window.PHONE_APP ? 'Phone print is on' : 'System Print is on');
    const sub = S.printerConnectionMode === 'share'
      ? "Connect the printer in its own app first. Each label opens the Share menu: pick the printer app and print."
      : 'Switch to Niimbot Bluetooth in Settings to pair a Niimbot.';
    toast(title, sub, 'info', 6000);
    return;
  }
  if (!navigator.bluetooth) {
    const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
    toast('This browser has no Bluetooth', apple
      ? 'iPhone and iPad do not allow it. In Settings → Printer pick "Printer app (Share)" and print through the NIIMBOT app.'
      : 'Open this page in Chrome. Or pick "Printer app (Share)" in Settings → Printer.', 'error', 10000);
    return;
  }
  try {
    if (printer.connected) {
      await printer.client.disconnect();
    } else {
      await printer.connect();
      const name = printer.client.getModelMetadata()?.model ?? 'Niimbot';
      toast(`Connected to ${name}`);
      pumpQueue();
    }
  } catch (err) {
    if (err?.name !== 'NotFoundError') toast('Could not connect to the printer', err?.message || String(err), 'error', 8000);
  }
  refresh();
}
// On a phone the printer button opens a chooser first, so FlashLabel and other brands are easy to find.
function openPrinterPick() {
  const bt = Boolean(navigator.bluetooth);
  for (const b of $$('#printerPickModal [data-pick]')) {
    b.hidden = b.hasAttribute('data-needs-bt') && !bt;
    b.classList.toggle('on', b.dataset.pick === S.printerConnectionMode);
  }
  $('pickNoBt').hidden = bt;
  $('printerPickModal').hidden = false;
}
for (const b of $$('#printerPickModal [data-pick]')) {
  b.addEventListener('click', () => {
    const mode = b.dataset.pick;
    $('printerPickModal').hidden = true;
    changeSetting('printerConnectionMode', mode);
    if (mode === 'ble' && !printer.connected) togglePrinter();
    else if (mode === 'flashble' && !flash.connected) toggleFlash();
    else if (mode === 'share') toast('Printer app is set', 'Connect the printer in its own app (e.g. FlashLabel). For each sticker tap Send to printer app.', 'success', 8000);
  });
}
$('pairBtn').addEventListener('click', () => {
  const directOn = (S.printerConnectionMode === 'ble' && printer.connected) || (S.printerConnectionMode === 'flashble' && flash.connected);
  if (window.PHONE_APP && !directOn) openPrinterPick();
  else togglePrinter();
});
$('connectBtn2').addEventListener('click', togglePrinter);

/* ---------- account in the header ---------- */

$('handleBtn').addEventListener('click', () => {
  $('handleBtn').hidden = true;
  $('handleForm').hidden = false;
  $('handleInput').value = S.platform === 'facebook' ? S.fbVideoId : S.hostHandle;
  $('handleInput').placeholder = S.platform === 'facebook' ? 'Empty = find the Page live by itself' : '@yourshop';
  $('handleInput').focus();
});
$('handleForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $('handleInput').value.trim();
  if (S.platform === 'facebook') {
    changeSetting('fbVideoId', value);
  } else if (value) {
    changeSetting('hostHandle', value.startsWith('@') ? value : `@${value}`);
  }
  $('handleBtn').hidden = false;
  $('handleForm').hidden = true;
});

/* ---------- Connect Facebook (Settings) ---------- */

let fbPages = [];

function useFbPage(page) {
  S.fbAccessToken = page.token;
  S.fbPageName = page.name;
  saveSettings();
  refresh();
  $('fbSetupMsg').textContent = `Connected to ${page.name}. Go live as this Page, then click the live button on the FB LIVE tab.`;
}

$('fbSetupForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  $('fbSetupBtn').disabled = true;
  $('fbSetupText').textContent = 'Connecting…';
  $('fbSetupMsg').textContent = '';
  try {
    const response = await fetch('/api/facebook/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: $('fbAppId').value, appSecret: $('fbAppSecret').value, userToken: $('fbUserToken').value }),
    });
    const result = await response.json();
    if (!result.ok) {
      $('fbSetupMsg').textContent = result.error;
      return;
    }
    fbPages = result.pages;
    $('fbAppSecret').value = '';
    $('fbUserToken').value = '';
    $('fbPageSelect').replaceChildren(...fbPages.map((p, i) => el('option', { value: String(i) }, p.name)));
    $('fbPageChoice').hidden = fbPages.length < 2;
    useFbPage(fbPages[0]);
    if (fbPages.length > 1) $('fbSetupMsg').textContent += ' You manage several Pages: pick the right one above.';
  } catch {
    $('fbSetupMsg').textContent = 'Lost contact with the laptop app. Make sure its window is still open.';
  } finally {
    $('fbSetupBtn').disabled = false;
    $('fbSetupText').textContent = 'Connect Facebook';
  }
});
$('fbPageSelect')?.addEventListener('change', () => useFbPage(fbPages[Number($('fbPageSelect').value)]));

/* ---------- connection to the laptop app ---------- */

let socket = null;

function sendToServer(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function connectSocket() {
  socket = new WebSocket(`ws://${location.host}/ws`);
  socket.addEventListener('open', engLoad);
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    switch (message.type) {
      case 'status':
        live[message.platform] = message;
        log(`${message.platform} ${message.state}${message.error ? `: ${message.error}` : ''}`);
        refresh();
        if (message.platform === 'tiktok') autoConnect(message);
        break;
      case 'chat': receiveComment(message); break;
      case 'engage':
        if (!message.reset) hereMark([...Object.keys(message.users || {}), ...Object.keys(message.names || {})]);
        engUpdate(message.users, message.reset, message.names); break;
      case 'join': if (message.platform === 'tiktok') { hereMark([message.username]); watchArrival(message, 'join'); } break;
      case 'pin': receivePin(message); break;
      default:
    }
  };
  socket.onclose = ({ code }) => {
    if (code === 4001) {
      toast('Open in another tab', 'Close this tab so labels do not print twice.', 'error', 60000);
      return;
    }
    live.tiktok = { state: 'disconnected', error: 'Lost contact with the laptop app. Make sure its window is still open.' };
    live.facebook = { state: 'disconnected', error: live.tiktok.error };
    refresh();
    setTimeout(connectSocket, 2000);
  };
}

/**
 * Connects once when the page opens. It holds back after the seller disconnected on purpose,
 * and after a failure such as the daily limit, where retrying would only waste connections.
 */
let autoConnectChecked = false;
function autoConnect(status) {
  if (autoConnectChecked) return;
  autoConnectChecked = true;
  if (S.platform !== 'tiktok' || !S.liveAutoConnect) return;
  if (status.state === 'disconnected' && !status.error) {
    sendToServer({ type: 'connect', username: S.hostHandle, apiKey: S.eulerApiKey });
  }
}

function toggleLive() {
  const status = live[S.platform];
  const active = status.state === 'connected' || status.state === 'connecting';
  if (S.platform === 'facebook' && !active && typeof planAllows === 'function' && !planAllows('facebook')) { if (typeof openPlans === 'function') openPlans('facebook'); return; }
  if (S.platform === 'facebook') {
    sendToServer(active ? { type: 'fbDisconnect' } : { type: 'fbConnect', videoId: S.fbVideoId, token: S.fbAccessToken });
  } else {
    S.liveAutoConnect = !active;
    saveSettings();
    sendToServer(active ? { type: 'disconnect' } : { type: 'connect', username: S.hostHandle, apiKey: S.eulerApiKey });
  }
}
$('liveBtn').addEventListener('click', toggleLive);
$('liveRetry').addEventListener('click', toggleLive);

/* ---------- TAP/SHARE CONTRI minimum ---------- */
for (const [id, key] of [['mannTaps', 'mannTaps'], ['mannShares', 'mannShares']]) {
  $(id).value = S[key];
  $(id).addEventListener('input', () => { S[key] = Math.max(0, Math.floor(Number($(id).value) || 0)); saveSettings(); mannRefresh(); });
}
let mannByAyuda = false; // the FREE switch turned the check on
$('mannBtn').addEventListener('click', () => { mannByAyuda = false; S.mannOn = S.mannOn !== true; saveSettings(); mannRefresh(); });
S.mannOn = false; // always OFF when the app opens; only the two minimums are remembered
$('topBtn').addEventListener('click', () => topToggle(!TOP.open));
$('hereBtn').addEventListener('click', () => hereOnly(!HERE.only));
setInterval(() => { if (TOP.open && Date.now() - MINED.at > 55000) minedLoad(); }, 20000);

/* ---------- FREE switch ---------- */
$('freeMin').value = S.freeMin;
$('freeMin').addEventListener('input', () => { S.freeMin = Math.max(0, Math.floor(Number($('freeMin').value) || 0)); saveSettings(); minedRefresh(); });
$('ayudaBtn').addEventListener('click', () => {
  AYUDA_ON = !AYUDA_ON; // not saved, so it is always OFF when the app opens
  $('ayudaState').textContent = AYUDA_ON ? 'ON' : 'OFF';
  $('ayudaBtn').setAttribute('aria-pressed', String(AYUDA_ON));
  $('ayudaBtn').classList.toggle('on', AYUDA_ON);
  $('ayudaNote').hidden = !AYUDA_ON;
  // A freebie needs contri first: the check goes on with AYUDA, and off again with it unless the seller had it on already.
  if (AYUDA_ON) { mannByAyuda = S.mannOn !== true; S.mannOn = true; } else if (mannByAyuda) { mannByAyuda = false; S.mannOn = false; }
  mannRefresh();
  minedRefresh();
  if (AYUDA_ON) minedLoad();
});
setInterval(() => { if (AYUDA_ON) minedLoad(); }, 30000);
$('mannNo').addEventListener('click', () => { $('mannModal').hidden = true; });
mannRefresh();

/* ---------- keyboard ---------- */

// Dec 21: Enter or Space confirms the print preview wherever the focus is (also on a PIN button left focused
// behind the window). Space still types a space in a text box; Enter or Space on the window's own Cancel / X closes it.
window.addEventListener('keydown', (event) => {
  if (!$('mannModal').hidden && event.key !== 'Escape') return; // the TAP/SHARE CONTRI warning is on top: its own buttons take Enter and Space
  const previewOpen = !$('previewModal').hidden;
  if (event.key === 'Escape' && !$$('.modal').every((m) => m.hidden)) { closeModals(); return; }
  const isEnter = event.key === 'Enter';
  const isSpace = event.key === ' ' || event.code === 'Space';
  if (!previewOpen || !(isEnter || isSpace) || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
  const t = event.target;
  const inModal = $('previewModal').contains(t);
  const typing = t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range)$/i.test(t.type));
  if (isSpace && typing) return;
  if (inModal && t.tagName === 'BUTTON' && /cancel|close/i.test(`${t.id} ${t.className} ${t.textContent}`) && !/confirm/i.test(t.textContent)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return;
  confirmPreview();
}, true);
window.addEventListener('paste', (event) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!$$('.modal').every((m) => m.hidden)) return;
  const text = event.clipboardData?.getData('text');
  if (text?.trim()) pinPasted(text);
});

/* ---------- start ---------- */

renderBuyer();
restoreFeed();
renderFeed();
renderJj();
renderLedger();
refresh();
connectSocket();
syncSheet();
setInterval(syncSheet, SHEET_SYNC_MS);
refreshDayCounts();
setInterval(refreshDayCounts, DAY_COUNTS_MS);
renderSheetWrite();
sendSheetRows();
setInterval(sendSheetRows, SHEET_RETRY_MS);
printer.reconnectRemembered().then(pumpQueue);

/* ---------- move settings to another browser or laptop ---------- */

const STORE_PREFIX = 'mymp_';

$('exportSettings')?.addEventListener('click', () => {
  const data = {};
  for (const key of Object.keys(localStorage)) if (key.startsWith(STORE_PREFIX)) data[key] = localStorage.getItem(key);
  const blob = new Blob([JSON.stringify({ app: 'live-printer', exportedAt: new Date().toISOString(), data }, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `live-printer-settings-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Settings exported', 'Saved to your Downloads folder. It contains your sheet links and API key, so keep it private.', 'success', 8000);
});

$('importSettings')?.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const entries = Object.entries(parsed?.data || {}).filter(([key, value]) => key.startsWith(STORE_PREFIX) && typeof value === 'string');
    if (!entries.length) throw new Error('No settings in that file.');
    for (const [key, value] of entries) localStorage.setItem(key, value);
    toast('Settings imported', 'Reloading the app…', 'success', 3000);
    setTimeout(() => location.reload(), 800);
  } catch (err) {
    toast('Could not import settings', err?.message || 'Pick the file made by Export settings.', 'error', 8000);
  }
});

/* ---------- Invoice: copy-and-send list of what one buyer mined ---------- */
// There is one invoice window (search "One invoice window" below). This part reads the unpaid items and the payments.
const ledgerTime = (r) => r.at || Date.parse(r.printedAt) || 0;
function invoiceRecords(period) {
  const now = Date.now();
  const start = liveDayStart();
  return ledger.filter((r) => {
    if (r.reprint) return false;
    const t = ledgerTime(r);
    if (period === 'all') return true;
    if (period === 'today') return t >= start.getTime();
    return t >= now - 24 * 60 * 60 * 1000; // last 24 hours: tonight's live plus the morning checkout window
  });
}
/** The daily tab name for a moment, without the manual tab override. */
function liveTabFor(date) {
  const d = liveDayStart(date);
  return `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`;
}
// since: "2026-10" to read from that month on; '' = this month and last month. job: the read going on now.
var UNPAID = { rows: [], dp: [], loadedFor: '', loading: false, error: '', tabsRead: [], at: 0, since: '', job: null, jobSince: '' };
// Payment typed by hand in the invoice, per buyer (until the app is closed).
var INV_DP = {};
/* GCASH payments of the invoice's months: { username, amount, d }. Empty when not read (the invoice then shows the live's date). */
var GCASH = { rows: [], by: {}, ids: [], at: 0, twice: {} };
async function readGcash(ids) {
  await Promise.all(ids.map(async (id) => {
    try {
      const response = await fetch(`/api/sheet/gcash?id=${encodeURIComponent(id)}`);
      if (!response.ok) return;
      const data = await response.json(), seen = new Set(), copies = [];
      // Typed twice (same date, amount, reference number and username) = one payment. To Ship check lists it in Needs checking.
      for (const r of data.all || []) {
        const one = [r.date, r.amount, r.ref, handleKey(r.user)].join('|');
        if (r.ref && r.user && seen.has(one)) copies.push(r);
        seen.add(one);
      }
      GCASH.twice[id] = [...copies];
      GCASH.by[id] = (data.rows || []).filter((p) => {
        const i = copies.findIndex((r) => r.date === p.date && r.time === p.time && r.amount === p.amount && handleKey(r.user) === handleKey(p.username));
        if (i >= 0) copies.splice(i, 1);
        return i < 0;
      });
    } catch { /* What was read before is kept. Never read (an older server): the invoice shows no payment date. */ }
  }));
  GCASH.ids = ids;
  GCASH.at = Date.now();
  GCASH.rows = ids.flatMap((id) => GCASH.by[id] || []).map((r) => { const [y, m, d] = String(r.date).split('-').map(Number); return { key: handleKey(r.username), amount: Number(r.amount) || 0, d: new Date(y, m - 1, d), hour: gcashHour(r.time) }; });
}
/** "2:10 PM" as 14, -1 when the time is not known. */
function gcashHour(time) {
  const m = String(time || '').trim().match(/^(\d{1,2}):\d{2}(?::\d{2})?\s*([AP]M)?$/i);
  return m ? (m[2] ? (Number(m[1]) % 12) + (/^P/i.test(m[2]) ? 12 : 0) : Number(m[1])) : -1;
}
/** "December 21" for the daily tab 2112. */
function tabDateText(tab) {
  return /^\d{4}$/.test(tab || '') ? new Date(2000, Number(tab.slice(2)) - 1, Number(tab.slice(0, 2))).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : '';
}
/** "Payment received (December 22)": the DP of the live being billed, with the date of the buyer's newest GCASH payment of
    that same amount on or after the live day. Without such a payment: no date. The buyer never sees the word DP. */
function paymentReceived(key, liveDate, amount) {
  const day = liveDate ? expenseDate(liveDate) : null;
  let last = null;
  for (const p of day ? GCASH.rows : []) if (p.key === key && p.d >= day && Math.abs(p.amount - amount) < 0.005 && (!last || p.d > last)) last = p.d;
  return last ? `Payment received (${last.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })})` : 'Payment received';
}
/** The "Payment received" lines of an invoice: this live's DP, then each DP of an earlier live that covers more than its own items. */
function dpLines(key, bigDps, liveDate, liveDp, amount) {
  const lines = [];
  let left = amount;
  for (const x of [{ label: liveDate, amount: bigDps.length ? liveDp : amount, find: liveDp }, ...bigDps]) {
    const part = Math.min(left, x.amount);
    if (part <= 0.005) continue;
    left -= part;
    lines.push(`${paymentReceived(key, x.label, x.find ?? x.amount)}: -${peso(Math.round(part * 100) / 100)}`);
  }
  return lines;
}
/** "Balance from last payment (December 21)": the buyer's newest GCASH payment on or after that live day, except the one
    that is this live's own DP. Without such a payment: "Balance from December 17". */
function balanceFrom(key, label, liveDate, liveDp) {
  const day = liveDate ? expenseDate(liveDate) : null;
  let last = null;
  for (const p of day ? GCASH.rows : []) {
    if (p.key !== key || p.d < day || (liveDp > 0 && Math.abs(p.amount - liveDp) < 0.005)) continue;
    if (!last || p.d > last) last = p.d;
  }
  return last ? `Balance from last payment (${last.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })})` : `Balance from ${label}`;
}
/* Payments typed in the GCASH tab but not marked in the daily tab yet (PAID and DP still empty): they come off the invoice too.
   rows = every row of the daily tabs around the invoice's live, to know which payments are already used by other items. */
const GCPAY_BACK_DAYS = 14;
// Older lives paid late use up newer payments, so their rows are read too, back to the first payment written in the GCASH tab.
const GCPAY_MAX_BACK_DAYS = 45;
const GCPAY_LIVE_HOUR = 18; // a payment on the day of the live but before this hour came before the live, the same as in the To Ship check
/** Did this payment come after the live of day d started? A payment never pays for a live after it. */
const gcashAfterLive = (p, d) => p.d > d || (p.d.getTime() === d.getTime() && (p.hour < 0 || p.hour >= GCPAY_LIVE_HOUR));
var GCPAY = { tab: '', rows: [], days: new Map(), at: 0, loading: null, error: '' };
/** Reads those daily tabs and the GCASH tab (again after a minute, or when forced). Any tab that cannot be read = no payment is taken off. */
function loadGcashPaid(tab, force) {
  if (GCPAY.loading && GCPAY.loading.tab === tab && !force) return GCPAY.loading.job;
  if (!force && GCPAY.tab === tab && Date.now() - GCPAY.at < 60000) return Promise.resolve();
  const turn = { tab };
  turn.job = readGcashDays(tab).then((next) => {
    if (GCPAY.loading === turn) Object.assign(GCPAY, next, { at: Date.now(), loading: null });
  });
  GCPAY.loading = turn;
  return turn.job;
}
/** Every row of the daily tabs from GCPAY_BACK_DAYS before that live (more when the GCASH tab goes back further) up to today, and the GCASH tab: { tab, rows, days, error }. */
async function readGcashDays(tab) {
  const next = { tab, rows: [], days: new Map(), error: '' };
  try {
    if (!/^\d{4}$/.test(tab)) throw new Error('no daily tab');
    const today = liveDayStart();
    const live = new Date(today.getFullYear(), Number(tab.slice(2)) - 1, Number(tab.slice(0, 2)));
    if (live > today) live.setFullYear(live.getFullYear() - 1);
    const byId = new Map(), back = (n) => new Date(live.getFullYear(), live.getMonth(), live.getDate() - n);
    const monthId = (d) => (typeof monthSheetLink === 'function' ? monthSheetLink(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) : '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || sheetId();
    await readGcash([...new Set([...GCASH.ids, ...[back(GCPAY_MAX_BACK_DAYS), back(GCPAY_BACK_DAYS), live, today].map(monthId)].filter(Boolean))]);
    const firstPaid = GCASH.rows.reduce((t, p) => (p.d < t ? p.d : t), back(GCPAY_BACK_DAYS));
    for (const d = firstPaid > back(GCPAY_MAX_BACK_DAYS) ? new Date(firstPaid.getTime()) : back(GCPAY_MAX_BACK_DAYS); d <= today; d.setDate(d.getDate() + 1)) {
      const name = `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}`;
      const id = monthId(d);
      if (!id) throw new Error('no sheet link');
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(name);
      next.days.set(name, new Date(d.getTime()));
    }
    const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
    for (const [id, tabs] of byId) {
      const response = await fetch(`/api/sheet/orderrows?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(tabs.join(','))}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
      if (data.failed?.length) throw new Error(`could not read ${data.failed.join(', ')}`);
      for (const r of data.rows) next.rows.push({ ...r, sheet: id, key: handleKey(r.username), amount: num(r.amount), dp: num(r.dp), deduction: num(r.ded) });
    }
    if ([...byId.keys()].some((id) => !GCASH.ids.includes(id))) await readGcash([...new Set([...GCASH.ids, ...byId.keys()])]);
  } catch (err) { next.error = err?.message || String(err); }
  if (!next.error) try { partPayKeep(next); } catch (err) { console.warn('Part payments:', err); } // only the totals need it
  return next;
}
/** What the sheet already counts as received for a row: the price less PF discount when PAID (not COD), else its DP. */
function gcashMarked(r) {
  const words = `${r.order || ''} ${r.paid || ''} ${r.mop || ''}`;
  if (/\b(CANCELL?ED|JJ|RTS|FREE|REFUND(ED)?)\b/i.test(words)) return 0;
  if (/^YES$/i.test(String(r.paid || '').trim()) && !/\bCOD\b/i.test(r.mop || '')) return Math.max(0, (Number(r.amount) || 0) - (Number(r.deduction) || 0));
  return Number(r.dp) || 0;
}
/** A buyer's GCASH payments from a live day on that no row of the sheet has used yet. liveRows = the rows of that live as just
    read. Each PAID row or DP uses up the oldest payment made on or after its own live day. */
function gcashUnused(key, tab, liveRows, fromTab) {
  const none = { total: 0, list: [], others: [], before: [] };
  if (GCPAY.tab !== tab || GCPAY.error || !GCPAY.at) return none;
  const from = GCPAY.days.get(fromTab) || GCPAY.days.get(tab);
  const { rows, pays } = gcashLeft(key, GCPAY.days, [...GCPAY.rows.filter((r) => r.key === key && r.tab !== tab), ...liveRows.map((r) => ({ ...r, tab }))]);
  // Paid after this live started: all of it counts. Paid before it but after an earlier live billed here: only up to that live's own
  // unpaid items. What is left of those, and money that came before the live started, is only told to the seller.
  const list = [], before = [], now = GCPAY.days.get(tab);
  const older = rows.filter(({ r, d }) => d >= from && r.tab !== tab && gcashOpen(r)).map(({ r, d }) => ({ d, need: Math.max(0, r.amount - r.deduction - r.dp) }));
  for (const p of pays.filter((x) => x.d >= from && x.left > 0.005)) {
    if (gcashAfterLive(p, now)) { list.push(p); continue; }
    let part = 0;
    for (const o of older) {
      if (!gcashAfterLive(p, o.d)) continue;
      const x = Math.min(o.need, p.left - part);
      o.need -= x; part += x;
    }
    if (part > 0.005) list.push({ ...p, left: part });
    if (p.left - part > 0.005) before.push({ ...p, left: p.left - part });
  }
  // Other lives of this buyer with items still to pay: the payment may be for those.
  const open = rows.filter(({ r }) => r.tab !== tab && gcashOpen(r) && r.amount - r.deduction - r.dp > 0.005);
  return { total: Math.round(list.reduce((s, p) => s + p.left, 0) * 100) / 100, list, others: [...new Set(open.map(({ r }) => r.tab))], before };
}
/** Still to be paid direct: PAID empty and not JJ, RTS, CANCELLED, FREE or COD. */
const gcashOpen = (r) => paidBlank(r.paid) && !/\b(CANCELL?ED|JJ|RTS|FREE|COD)\b/i.test(`${r.order || ''} ${r.paid || ''} ${r.mop || ''}`);
/** A buyer's GCASH payments (oldest first) with what is left of each after the rows already marked in the sheet. */
function gcashLeft(key, days, buyerRows) {
  const rows = buyerRows.map((r) => ({ r, d: days.get(r.tab) })).filter((x) => x.d).sort((a, b) => a.d - b.d);
  const first = [...days.values()][0];
  const pays = GCASH.rows.filter((p) => p.key === key && p.d >= first).map((p) => ({ d: p.d, hour: p.hour, left: p.amount })).sort((a, b) => a.d - b.d || a.hour - b.hour);
  // Lives before the first payment written in the GCASH tab were paid outside of it: they use up nothing.
  const start = GCASH.rows.reduce((t, p) => Math.min(t, p.d.getTime()), Infinity);
  for (const { r, d } of rows) {
    if (d.getTime() < start) continue;
    let used = gcashMarked(r);
    for (const p of pays) {
      if (used <= 0) break;
      if (p.d < d) continue;
      const x = Math.min(used, p.left);
      p.left -= x; used -= x;
    }
  }
  return { rows, pays };
}
/** "Payment received (December 24): -P776" lines, one per date, for the part of the payments that is taken off. */
function gcashLines(list, amount) {
  const byDay = new Map();
  for (const p of list) {
    const x = Math.min(p.left, amount);
    if (x <= 0.005) break;
    amount -= x;
    byDay.set(p.d.getTime(), (byDay.get(p.d.getTime()) || 0) + x);
  }
  return [...byDay].map(([d, x]) => `Payment received (${new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}): -${peso(Math.round(x * 100) / 100)}`);
}
/* ---------- Part payments in the totals, from the GCASH tab ---------- */
// What a buyer paid for items that are not marked PAID comes off the unpaid totals by itself, so it does not have to be typed in DP.
// A DP that is typed still counts and uses up its payment, so nothing is counted twice. The sheet is not written.
// by: live day and buyer -> { paid: from the GCASH tab for the open items of that live, marked: what the sheet showed as received then }
var PARTPAY = { at: 0, tried: 0, busy: false, from: null, by: new Map(), asked: new Set() };
const PARTPAY_MIN = 10; // minutes until the tabs are read again
/** Matches each buyer's unused payments to their open items, the oldest live first. A payment never pays for a live after it. */
function partPayMatch(data) {
  const by = new Map();
  for (const key of new Set(GCASH.rows.map((p) => p.key))) {
    const { rows, pays } = gcashLeft(key, data.days, data.rows.filter((r) => r.key === key));
    for (const tab of new Set(rows.map(({ r }) => r.tab))) {
      const day = data.days.get(tab), mine = rows.filter(({ r }) => r.tab === tab).map(({ r }) => r);
      let need = partPayNeed(mine), paid = 0;
      for (const p of pays) {
        if (need <= 0.005) break;
        if (p.left <= 0.005 || !gcashAfterLive(p, day)) continue;
        const x = Math.min(need, p.left);
        p.left -= x; need -= x; paid += x;
      }
      if (paid > 0.005) by.set(`${tab} ${key}`, { paid: Math.round(paid * 100) / 100, marked: partPayMarked(mine) });
    }
  }
  return by;
}
/** What one buyer still has to pay direct for these rows of one live. */
const partPayNeed = (rows) => Math.max(0, rows.filter(gcashOpen).reduce((t, r) => t + (Number(r.amount) || 0) - (Number(r.deduction) || 0) - (Number(r.dp) || 0), 0));
const partPayMarked = (rows) => rows.reduce((t, r) => t + gcashMarked(r), 0);
/** Keeps the part payments of the days just read. Days outside of this read stay as they were. */
function partPayKeep(data) {
  const fresh = partPayMatch(data), before = JSON.stringify([...PARTPAY.by]);
  for (const id of [...PARTPAY.by.keys()]) if (data.days.has(id.split(' ')[0])) PARTPAY.by.delete(id);
  for (const [id, x] of fresh) PARTPAY.by.set(id, x);
  const first = [...data.days.values()][0];
  if (first && (!PARTPAY.from || first < PARTPAY.from)) PARTPAY.from = first;
  PARTPAY.at = Date.now();
  if (JSON.stringify([...PARTPAY.by].sort()) === JSON.stringify(JSON.parse(before).sort())) return;
  if (typeof BUYERS !== 'undefined' && BUYERS?.at) renderBuyers();
  if (typeof DASH !== 'undefined' && DASH?.at && !DASH.loading && !$('dashModal').hidden) renderDash();
}
/** Copies of the rows with those part payments added to dp. tabOf(row) = the daily tab of a row, such as "2412". Only for totals: an invoice lists the payments itself. */
function withPartPay(rows, tabOf) {
  if (!PARTPAY.by.size) return rows;
  const groups = new Map();
  rows.forEach((r, i) => {
    const id = `${tabOf(r)} ${handleKey(r.username || r.name)}`;
    if (PARTPAY.by.has(id)) groups.set(id, [...(groups.get(id) || []), i]);
  });
  const out = [...rows];
  for (const [id, list] of groups) {
    const { paid, marked } = PARTPAY.by.get(id), mine = list.map((i) => rows[i]);
    // Marked PAID or typed in DP since that read: it is in the sheet now, so it does not count again.
    let left = Math.min(partPayNeed(mine), paid - Math.max(0, partPayMarked(mine) - marked));
    for (const i of list) {
      if (left <= 0.005) break;
      if (!gcashOpen(rows[i])) continue;
      const x = Math.min(left, Math.max(0, rows[i].amount - (Number(rows[i].deduction) || 0) - (Number(rows[i].dp) || 0)));
      if (x <= 0) continue;
      out[i] = { ...rows[i], dp: Math.round(((Number(rows[i].dp) || 0) + x) * 100) / 100 };
      left -= x;
    }
  }
  return out;
}
/** The daily tab of a dashboard row: its own, or the one of its date in the month views. */
function dashRowTab(r) {
  if (/^\d{4}$/.test(r.tab || '')) return r.tab;
  if (/^\d{4}$/.test(DASH.tab || '')) return DASH.tab;
  const d = expenseDate(r.date);
  return d ? `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}` : '';
}
/** Reads the tabs for the part payments: every few minutes, or with tab for an older month that is opened (once). */
async function loadPartPay(tab = '') {
  if (PARTPAY.busy || !sheetId() || S.printerConnectionMode === 'demo') return;
  if (tab ? PARTPAY.asked.has(tab) : Date.now() - PARTPAY.at < PARTPAY_MIN * 60000 || Date.now() - PARTPAY.tried < 2 * 60000) return;
  Object.assign(PARTPAY, { busy: true, tried: Date.now() });
  if (tab) PARTPAY.asked.add(tab);
  try { await readGcashDays(tab || liveTabFor(new Date())); } finally { PARTPAY.busy = false; } // it keeps the part payments by itself
}
setTimeout(loadPartPay, 30000);
setInterval(() => { if (!document.hidden) loadPartPay(); }, 60000);
/** Unpaid items of every live. Two callers share one read; another range waits for its turn. */
function loadUnpaid(force) {
  if (UNPAID.job && UNPAID.jobSince === UNPAID.since) return UNPAID.job;
  const before = UNPAID.job;
  UNPAID.jobSince = UNPAID.since;
  const job = (async () => { await before; await readUnpaid(force); })().finally(() => { if (UNPAID.job === job) UNPAID.job = null; });
  UNPAID.job = job;
  return job;
}
async function readUnpaid(force) {
  const id = sheetId();
  if (!id) { UNPAID.error = 'Add the Google Sheet link in Settings → Live Connection first.'; return; }
  // This month and last month. Each tab is read from its own month's sales file (a file can hold
  // old copies of another month's tabs); a month with no file of its own uses the sheet in Settings.
  const today = liveDayStart();
  const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const since = /^\d{4}-\d{2}$/.test(UNPAID.since) ? new Date(Number(UNPAID.since.slice(0, 4)), Number(UNPAID.since.slice(5)) - 1, 1) : lastMonth;
  const from = since < lastMonth ? since : lastMonth;
  const byId = new Map();
  for (let d = new Date(today.getTime() + 3600000); liveDayStart(d) >= from; d = new Date(d.getTime() - 86400000)) {
    const day = liveDayStart(d);
    const tab = liveTabFor(d);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`;
    const link = typeof monthSheetLink === 'function' ? monthSheetLink(key) : '';
    const mid = link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || id;
    if (!byId.has(mid)) byId.set(mid, []);
    if (!byId.get(mid).includes(tab)) byId.get(mid).push(tab);
  }
  const loadedFor = [...byId].map(([k, list]) => `${k}|${list.join(',')}`).join(';');
  if (!force && UNPAID.loadedFor === loadedFor && !UNPAID.error) return;
  UNPAID.loading = true;
  try {
    const rows = [], dp = [], tabsRead = [];
    let lastError = '';
    for (const [sid, list] of byId) {
      for (let i = 0; i < list.length; i += 31) {
        const part = list.slice(i, i + 31);
        try {
          const response = await fetch(`/api/sheet/unpaid?id=${encodeURIComponent(sid)}&tabs=${encodeURIComponent(part.join(','))}`);
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
          rows.push(...(data.rows || []));
          dp.push(...(data.dp || []));
          tabsRead.push(...(data.tabsRead || []));
        } catch (err) { lastError = err?.message || String(err); }
      }
    }
    if (!tabsRead.length) throw new Error(lastError || 'Could not read the daily tabs.');
    UNPAID.rows = rows;
    UNPAID.dp = dp;
    await readGcash([...byId.keys()]);
    UNPAID.tabsRead = tabsRead;
    UNPAID.loadedFor = loadedFor;
    UNPAID.at = Date.now();
    UNPAID.error = '';
  } catch (err) {
    UNPAID.error = oldServerHint(err);
  }
  UNPAID.loading = false;
}
/** One sheet row as an invoice line. A PF row has the regular price in AMOUNT. DEDUCTION also holds
    TikTok fees, so the PF discount comes from Settings -> PF discount (DEDUCTION only when Settings has none). */
function sheetInvoiceEntry(r, tab = r.tab) {
  const qty = Math.max(1, Number(r.items) || 1);
  const price = Math.round((r.amount / qty) * 100) / 100;
  // Settings -> All PF: every row is PF, even with MOP empty or already GCASH / COD.
  // COD is never PF: its DEDUCTION is the TikTok fee, not a buyer discount (even with Settings -> All PF).
  const pf = !/\bCOD\b/i.test(r.mop || '') && (S.payDefault === 'pf' || /\bPF\b/i.test(r.mop) || /^PF$/i.test(r.order.trim()));
  // The less of that live, not today's Price Setup.
  let off = pf ? Number(pfDiscount(price, (tab ? pfDaySetting(tab) : undefined) ?? S.pfDiscounts)) || 0 : 0;
  if (pf && !off && r.deduction > 0) off = Math.round((r.deduction / qty) * 100) / 100;
  // ded: the DEDUCTION per item (a PF less, not COD) as it is in the sheet; co: already has an order number.
  const ded = /\bCOD\b/i.test(r.mop || '') ? 0 : Math.round(((Number(r.deduction) || 0) / qty) * 100) / 100;
  return { qty, price, pf, off: off > 0 && off < price ? off : 0, ded: ded < price ? ded : 0, co: /^\d{6,}$/.test(String(r.order || '').replace(/\s/g, '')) };
}
const peso = (n) => money(Number(n || 0).toLocaleString());
const itemsWord = (n) => `${n} ${n === 1 ? 'item' : 'items'}`;
/** "5 items x ₱100 = ₱500" lines; PF items are their own line. */
function priceLines(entries, free) {
  const groups = new Map();
  for (const e of entries) {
    const key = `${e.price}|${e.pf ? 'pf' : ''}|${e.cod ? 'cod' : ''}`;
    if (!groups.has(key)) groups.set(key, { price: e.price, pf: e.pf, cod: e.cod, qty: 0 });
    groups.get(key).qty += e.qty;
  }
  // Highest price first; "(PF)" only when the invoice mixes PF and non-PF items.
  const all = [...groups.values()].sort((a, b) => b.price - a.price || Number(b.pf) - Number(a.pf));
  const mixed = all.some((g) => g.pf) && all.some((g) => !g.pf);
  const lines = all.map((g) => `${itemsWord(g.qty)} x ${peso(g.price)}${mixed && g.pf ? ' (PF)' : mixed && g.cod ? ' (COD)' : ''} = ${peso(g.price * g.qty)}`);
  // FREE (giveaway) items of the same day: "1 item x P99 = FREE" in the list, never added to the totals.
  lines.push(...freeLines(free));
  // "PF discount (2 items x ₱20): -₱40", or "(3 items)" when the discounts differ.
  const disc = entries.filter((e) => e.off > 0);
  if (disc.length) {
    const qty = disc.reduce((s, e) => s + e.qty, 0);
    const amount = disc.reduce((s, e) => s + e.qty * e.off, 0);
    const same = disc.every((e) => e.off === disc[0].off);
    lines.push(`PF discount (${itemsWord(qty)}${same ? ` x ${peso(disc[0].off)}` : ''}): -${peso(amount)}`);
  }
  return lines;
}
/** "1 item x P99 = FREE" lines for giveaway items (or "1 item = FREE" when the sheet has no price): nothing is billed. */
function freeLines(entries) {
  const fg = new Map();
  for (const e of entries || []) fg.set(e.price, (fg.get(e.price) || 0) + e.qty);
  return [...fg].sort((a, b) => b[0] - a[0]).map(([price, qty]) => `${itemsWord(qty)}${price > 0 ? ` x ${peso(price)}` : ''} = FREE`);
}
/** The PF discount behind a PF price, using Settings: the discount d where the regular price (PF price + d) gets d off. */
function guessPfOff(pfPrice) {
  const text = String(S.pfDiscounts || '').trim();
  if (!pfPrice || !text) return 0;
  const offs = /^\d+$/.test(text) ? [Number(text)]
    : [...new Set(text.split(/[,;\n]+/).map((r) => Number(r.split('=')[1])).filter((n) => n > 0))].sort((a, b) => a - b);
  return offs.find((d) => pfDiscount(pfPrice + d) === d) || 0;
}
/* ---------- Paid, not checked out yet: buyers who paid (PAID = YES) but have no order number ---------- */
// Read from the daily tabs of the last 14 live days (the sheet is the source of truth).
// Not checked out = ORDER ID empty (or just "PF", a reservation) and DONE CO empty or NO.
// JJ, FREE, PERSONAL, CANCELLED and RTS rows are left out (dashStatus is not 'paid' for them).
var PAIDCO = { rows: [], tabsRead: [], failed: [], loading: false, error: '', at: 0 };
const PAIDCO_NOTE = 'Payment received, thank you! Please check out your items on TikTok Shop so we can ship them.';
function paidNotCheckedOut(r) {
  if (!r.tab || dashStatus(r) !== 'paid') return false;
  const order = String(r.order || '').trim();
  if (order && !/^PF$/i.test(order)) return false; // an order number (or anything else) = checked out
  const done = String(r.done || '').trim();
  return !done || /^NO/i.test(done); // DONE CO says YES once checked out
}
async function loadPaidCo() {
  const id = sheetId();
  if (!id) { PAIDCO = { ...PAIDCO, rows: [], error: 'Add the Google Sheet link in Settings first.' }; return; }
  PAIDCO.loading = true;
  renderPaidCo();
  try {
    const response = await fetch(`/api/sheet/month?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(dashTabs().join(','))}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    if (!data.found) throw new Error(data.error || 'Could not read the daily tabs.');
    PAIDCO = { rows: (data.rows || []).filter(paidNotCheckedOut), tabsRead: data.tabsRead || [], failed: data.failed || [], loading: false, error: '', at: Date.now() };
  } catch (err) {
    PAIDCO = { ...PAIDCO, rows: [], loading: false, error: oldServerHint(err) };
  }
}
function paidCoBuyers() {
  const map = new Map();
  for (const r of PAIDCO.rows) {
    const key = handleKey(r.username || r.name);
    if (!key) continue;
    if (!map.has(key)) map.set(key, { key, username: r.username || r.name, displayName: r.name, entries: [] });
    map.get(key).entries.push({ ...sheetInvoiceEntry(r), tab: r.tab, date: r.date });
  }
  for (const b of map.values()) {
    b.count = b.entries.reduce((s, e) => s + e.qty, 0);
    b.total = b.entries.reduce((s, e) => s + e.qty * (e.price - (e.off || 0)), 0);
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
}
// Newest daily tab first (tab names are DDMM).
const tabNewestFirst = (a, b) => (b.slice(2) + b.slice(0, 2)).localeCompare(a.slice(2) + a.slice(0, 2));
function paidCoText(b) {
  const out = [`@${String(b.username || '').replace(/^@+/, '')}${b.displayName && b.displayName !== b.username ? ` (${b.displayName})` : ''}`];
  out.push(`PAID, NOT CHECKED OUT YET: ${itemsWord(b.count)}`, '');
  const tabs = [...new Set(b.entries.map((e) => e.tab))].sort(tabNewestFirst);
  for (const tab of tabs) {
    const list = b.entries.filter((e) => e.tab === tab);
    out.push(`${list[0].date || tab}:`, ...priceLines(list).map((l) => `  ${l}`));
  }
  out.push('', `TOTAL PAID: ${peso(b.total)}`);
  const note = String(S.paidCoNote ?? PAIDCO_NOTE).trim();
  if (note) out.push('', note);
  return out.join('\n');
}
function renderPaidCo(selectKey) {
  if ($('paidCoModal').hidden) return;
  $('paidCoStatus').textContent = PAIDCO.loading ? 'Reading the sheet…'
    : PAIDCO.error ? PAIDCO.error
      : PAIDCO.at ? `Checked ${plural(PAIDCO.tabsRead.length, 'daily tab')} (last 14 days)${PAIDCO.failed.length ? ` · could not read ${PAIDCO.failed.join(', ')}, refresh` : ''} · read ${new Date(PAIDCO.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Listed: PAID = YES, ORDER ID empty (or PF), DONE CO empty or NO.` : '';
  const all = paidCoBuyers();
  const q = handleKey($('paidCoSearch').value);
  const buyers = q ? all.filter((b) => b.key.includes(q) || String(b.displayName || '').toLowerCase().includes(q)) : all;
  const pick = $('paidCoBuyer');
  const keep = selectKey ?? pick.value;
  pick.replaceChildren(...buyers.map((b) => el('option', { value: b.key, text: `@${b.username.replace(/^@+/, '')} · ${itemsWord(b.count)} · ${peso(b.total)} paid · ${[...new Set(b.entries.map((e) => e.tab))].sort(tabNewestFirst).join(', ')}` })));
  if (buyers.some((b) => b.key === keep)) pick.value = keep;
  const cur = buyers.find((b) => b.key === pick.value);
  $('paidCoText').value = cur ? paidCoText(cur) : '';
  $('paidCoEmpty').hidden = buyers.length > 0 || PAIDCO.loading;
  $('paidCoEmpty').textContent = all.length ? 'No buyer matches that search.' : PAIDCO.error ? '' : 'Nobody is waiting to check out. Everyone who paid has an order number. 🎉';
  $('paidCoCount').textContent = q ? `${buyers.length} of ${plural(all.length, 'buyer')}` : plural(all.length, 'buyer');
  $('paidCoSum').textContent = all.length ? `${itemsWord(all.reduce((s, b) => s + b.count, 0))} · ${peso(all.reduce((s, b) => s + b.total, 0))} paid, waiting for checkout` : '';
}
function openPaidCo() {
  $('paidCoModal').hidden = false;
  $('paidCoSearch').value = '';
  $('paidCoNote').value = S.paidCoNote ?? PAIDCO_NOTE;
  renderPaidCo();
  loadPaidCo().then(() => renderPaidCo());
  drawIcons();
  setTimeout(() => $('paidCoSearch').focus(), 50);
}
async function copyPaidCo(text, what) {
  if (!text.trim()) { toast('Nothing to copy', 'No paid buyers waiting to check out.', 'info'); return; }
  try { await navigator.clipboard.writeText(text); }
  catch { $('paidCoText').select(); document.execCommand('copy'); }
  toast(`Copied ${what}`, 'Paste it in the buyer\'s chat and send.');
}
$('ledgerPaidCo').addEventListener('click', openPaidCo);
$('paidCoRefresh').addEventListener('click', () => loadPaidCo().then(() => renderPaidCo()));
$('paidCoBuyer').addEventListener('change', () => renderPaidCo());
$('paidCoSearch').addEventListener('input', () => renderPaidCo(''));
$('paidCoNote').addEventListener('input', () => {
  S.paidCoNote = $('paidCoNote').value;
  saveSettings();
  renderPaidCo();
});
$('paidCoCopy').addEventListener('click', () => copyPaidCo($('paidCoText').value, 'message'));
$('paidCoCopyAll').addEventListener('click', () => copyPaidCo(paidCoBuyers().map(paidCoText).join('\n\n— — — — —\n\n'), 'all buyers'));

/* ---------- Screenshot proof: the sticker QR opens a picture of the live when the buyer was pinned ---------- */
// Settings -> Sticker QR code destination -> Screenshot Proof. Once per app start, click the header
// button and pick the window or tab showing the live. On each pin, one frame is captured, captioned with
// the buyer, comment, price and time, saved to Google Drive by the daily tab script, and the sticker QR
// opens it. If anything fails, the sticker prints with the normal QR instead.
var PROOF = { stream: null, video: null, starting: false, lastError: '' };
// Sale Version: there is no TikTok / Facebook LIVE screen panel here, so this stays unused. It is kept so that
// Update-LiveScreen.ps1 sees its marker and does not add live-screen code that this version cannot use.
// The Facebook "Read from screen" (function parseFbBubbles) is not part of the Sale Version for the same reason.
var LIVE_BY_PLATFORM = { tiktok: null, facebook: null };
function proofOn() { return S.qrType === 'proof' && !(typeof planAllows === 'function' && !planAllows('proof')); }
const PROOF_WAIT_MS = 12000;

function renderProofBtn() {
  const btn = $('proofBtn');
  if (!btn || !PROOF) return;
  btn.hidden = !proofOn();
  const live = Boolean(PROOF.stream);
  btn.classList.toggle('pink', !live);
  $('proofText').textContent = live ? 'Proof: ON' : 'Proof: choose live window';
  btn.title = live ? 'Screenshots are being taken of the window you picked. Click to pick another window.' : 'Click and pick the window or tab that shows your live.';
  const status = $('proofStatus');
  if (status) {
    status.textContent = !S.sheetWriteUrl.trim() ? 'Needs the Daily tab script link (Live Connection) to save screenshots.'
      : live ? `Capturing the window you picked${S.proofCrop ? ', cropped to the live' : ' (whole window)'}. Each pinned buyer gets a screenshot.`
        : 'Not capturing yet. Click "Proof: choose live window" at the top (needed each time the app opens).';
  }
}

/* Dec 23: the browser never lets a page start screen sharing again by itself after a refresh, so when the live was
   being shown before the refresh, a message and a yellow outline on the button remind the seller to click it. */
const LIVE_SHARE_KEY = 'live_share_on'; // kept for this window only, so a fresh start of the app does not remind
function liveShareMark(on) {
  try { if (on) sessionStorage.setItem(LIVE_SHARE_KEY, '1'); else sessionStorage.removeItem(LIVE_SHARE_KEY); } catch { /* no reminder */ }
  $('proofBtn').style.outline = '';
}
function liveShareRemind() {
  let was = false;
  try { was = sessionStorage.getItem(LIVE_SHARE_KEY) === '1'; } catch { /* no reminder */ }
  if (!was || PROOF.stream) return;
  $('proofBtn').style.outline = '3px solid #facc15';
  toast('Click "Proof: choose live window" again', 'The refresh stopped the live screen, so stickers have no live screenshot until you pick the live window again.', 'error', 20000);
}
setTimeout(liveShareRemind, 2500);

async function startProofCapture() {
  if (PROOF.starting) return;
  PROOF.starting = true;
  try {
    if (PROOF.stream) PROOF.stream.getTracks().forEach((t) => t.stop());
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    const video = PROOF.video || el('video', { muted: '', playsinline: '', style: 'position:fixed;left:-9999px;top:0;width:320px;height:180px;opacity:0;pointer-events:none' });
    video.muted = true;
    video.srcObject = stream;
    if (!video.isConnected) document.body.append(video);
    await video.play().catch(() => {});
    PROOF.stream = stream;
    liveShareMark(true);
    PROOF.video = video;
    PROOF.smallWarned = false; // a new window: warn again if it is too small
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (PROOF.stream === stream) PROOF.stream = null;
      liveShareMark(false);
      renderProofBtn();
      toast('Screenshot proof stopped', 'The shared window was closed or sharing was stopped. Click "Proof" at the top to pick it again.', 'info', 8000);
    });
    toast('Screenshot proof ON', S.proofCrop ? 'Using your saved crop. Click Crop live area in Settings to change it.' : 'Now drag a box around the live video.');
    if (!S.proofCrop) setTimeout(openCrop, 400);
  } catch (err) {
    if (err?.name !== 'NotAllowedError') toast('Could not capture the window', err?.message || String(err), 'error', 8000);
  } finally {
    PROOF.starting = false;
    renderProofBtn();
  }
}

/** One frame of the live, with a caption bar so the picture explains itself. */
function captureProofImage(b) {
  const video = PROOF.video;
  if (!PROOF.stream || !video || !video.videoWidth) return null;
  const c = S.proofCrop;
  const sx = c ? c.x * video.videoWidth : 0;
  const sy = c ? c.y * video.videoHeight : 0;
  const sw = c ? c.w * video.videoWidth : video.videoWidth;
  const sh = c ? c.h * video.videoHeight : video.videoHeight;
  // Up to 1280 px on the long side (a phone mirror is tall), never enlarged: a small window stays small.
  const scale = Math.min(1, 1280 / Math.max(sw, sh));
  if (Math.max(sw, sh) < 800 && !PROOF.smallWarned) {
    PROOF.smallWarned = true;
    toast('Proof picture will be blurry', `The live area is only ${Math.round(sw)}×${Math.round(sh)} pixels. Make the live window (or the iPhone mirroring window) bigger, then click Crop live area again.`, 'info', 10000);
  }
  const w = Math.max(320, Math.round(sw * scale));
  const h = Math.round(sh * (w / sw));
  const bar = 92;
  const canvas = el('canvas', { width: w, height: h + bar });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, h, w, bar);
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'top';
  const user = `@${String(b.username || '').replace(/^@+/, '')}`;
  const line1 = `${user}${b.displayName && b.displayName !== b.username ? ` (${b.displayName})` : ''}  •  ${b.pf ? 'PF ' : ''}${money(Number(b.price || 0).toLocaleString())}`;
  const line2 = `Comment: “${String(b.comment || '').slice(0, 80)}”`;
  const line3 = `${Label.formatDate(new Date(), 'full_date')}  •  ${S.hostHandle || ''}`;
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText(line1, 12, h + 8, w - 24);
  ctx.font = '20px Arial, sans-serif';
  ctx.fillText(line2, 12, h + 38, w - 24);
  ctx.fillStyle = '#BBBBBB';
  ctx.font = '16px Arial, sans-serif';
  ctx.fillText(line3, 12, h + 66, w - 24);
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** Proof picture with no live screenshot: the pinned comment, buyer, price and time on one card. */
function commentProofImage(b) {
  const w = 720, h = 460;
  const canvas = el('canvas', { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, w, 78);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText('LIVE PROOF', 24, 39, w / 2);
  ctx.textAlign = 'right';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillText(S.hostHandle || '', w - 24, 39, w / 2 - 40);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const user = `@${String(b.username || '').replace(/^@+/, '')}`;
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.fillText(user, 24, 104, w - 48);
  if (b.displayName && b.displayName !== b.username && b.displayName !== user) {
    ctx.fillStyle = '#555555';
    ctx.font = '26px Arial, sans-serif';
    ctx.fillText(b.displayName, 24, 154, w - 48);
  }
  ctx.fillStyle = '#F2F2F2';
  ctx.fillRect(24, 200, w - 48, 110);
  ctx.fillStyle = '#111111';
  ctx.font = '22px Arial, sans-serif';
  ctx.fillText('Comment:', 40, 212);
  ctx.font = 'bold 34px Arial, sans-serif';
  ctx.fillText(`“${String(b.comment || '').slice(0, 60)}”`, 40, 248, w - 80);
  ctx.font = 'bold 46px Arial, sans-serif';
  ctx.fillText(`${b.pf ? 'PF ' : ''}${money(Number(b.price || 0).toLocaleString())}`, 24, 334, w - 48);
  ctx.fillStyle = '#555555';
  ctx.font = '24px Arial, sans-serif';
  ctx.fillText(`Pinned on live: ${Label.formatDate(new Date(b.timestamp || Date.now()), 'full_date')}`, 24, 404, w - 48);
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** Starts the screenshot and upload for a newly pinned buyer; the print waits for the link (up to 12 s). */
function attachProof(b) {
  if (!proofOn() || !b || b.proofPromise || b.proofUrl) return b;
  if (S.printerConnectionMode === 'demo' || !S.sheetWriteUrl.trim()) return b;
  let image;
  try { image = captureProofImage(b); } catch (err) { console.error(err); }
  if (!image) {
    // No live window is being captured (always so on the phone app, or after a refresh on the laptop):
    // the proof is a picture of the pinned comment instead, so the QR still says LIVE PROOF, never FB PAGE.
    try { image = commentProofImage(b); } catch (err) { console.error(err); }
    if (!image) return b;
    if (!window.PHONE_APP && !PROOF.cardWarned) {
      PROOF.cardWarned = true;
      toast('Proof: comment picture only', 'No live window picked, so the QR opens a picture of the comment. Click "Proof: choose live window" at the top for a screenshot of the live.', 'info', 8000);
    }
  }
  const stamp = new Date();
  const pad = (v) => String(v).padStart(2, '0');
  const name = `${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())} ${String(b.username || '').replace(/^@+/, '')}.jpg`;
  b.proofPromise = fetch('/api/sheet/proof', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: S.sheetWriteUrl, name, image: image.split(',')[1] }),
  }).then((r) => r.json()).then((result) => {
    if (!result?.ok || !result.id) throw new Error(result?.error || 'No link came back.');
    b.proofUrl = `https://drive.google.com/open?id=${result.id}`;
    PROOF.lastError = '';
    // The preview window may already be open with the normal QR: redraw it with the proof QR.
    if (pending && pending.proofPromise === b.proofPromise && !$('previewModal').hidden) {
      pending.proofUrl = b.proofUrl;
      renderPreview();
    }
    return b.proofUrl;
  }).catch((err) => {
    PROOF.lastError = err?.message || String(err);
    if (!/version 5/i.test(PROOF.lastError)) log(`proof upload failed: ${PROOF.lastError}`);
    toast('Screenshot proof not saved', `${PROOF.lastError} The sticker prints with the normal QR.`, 'error', 8000);
    return '';
  });
  return b;
}

/** Called right before drawing a label to print. */
async function waitForProof(b) {
  if (!b || b.proofUrl || !b.proofPromise) return;
  const url = await Promise.race([b.proofPromise, new Promise((r) => setTimeout(() => r(''), PROOF_WAIT_MS))]);
  if (url) b.proofUrl = url;
}

$('proofBtn').addEventListener('click', startProofCapture);
$('proofPickBtn')?.addEventListener('click', startProofCapture);
renderProofBtn();

/* ---------- Screenshot proof: crop to the live video only ---------- */
// After a window is picked, drag a box around the live video. Saved as fractions of the window
// (Settings key proofCrop), so it still fits if the window is resized.
var CROP = { frame: null, sel: null, start: null };
function grabFullFrame() {
  const video = PROOF.video;
  if (!PROOF.stream || !video || !video.videoWidth) return null;
  const canvas = el('canvas', { width: video.videoWidth, height: video.videoHeight });
  canvas.getContext('2d').drawImage(video, 0, 0);
  return canvas;
}
async function openCrop() {
  if (!PROOF.stream) { toast('Pick the live window first', 'Click "Proof: choose live window" at the top.', 'info'); return; }
  for (let i = 0; i < 20 && !PROOF.video?.videoWidth; i++) await new Promise((r) => setTimeout(r, 150));
  CROP.frame = grabFullFrame();
  if (!CROP.frame) { toast('Could not see the window yet', 'Try Crop again in a moment.', 'error'); return; }
  CROP.sel = S.proofCrop ? { ...S.proofCrop } : null;
  $('settingsModal').hidden = true; // so the crop window is not hidden behind Settings
  $('cropModal').hidden = false;
  drawCrop();
  drawIcons();
}
function drawCrop() {
  const c = $('cropCanvas');
  const f = CROP.frame;
  if (!c || !f) return;
  c.width = f.width;
  c.height = f.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(f, 0, 0);
  const s = CROP.sel;
  if (!s) return;
  const x = s.x * f.width, y = s.y * f.height, w = s.w * f.width, h = s.h * f.height;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, f.width, y);
  ctx.fillRect(0, y + h, f.width, f.height - y - h);
  ctx.fillRect(0, y, x, h);
  ctx.fillRect(x + w, y, f.width - x - w, h);
  ctx.strokeStyle = '#FBBF24';
  ctx.lineWidth = Math.max(2, f.width / 300);
  ctx.strokeRect(x, y, w, h);
}
function cropPoint(e) {
  const r = $('cropCanvas').getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
}
$('cropCanvas').addEventListener('pointerdown', (e) => {
  CROP.start = cropPoint(e);
  CROP.sel = { ...CROP.start, w: 0, h: 0 };
  $('cropCanvas').setPointerCapture(e.pointerId);
});
$('cropCanvas').addEventListener('pointermove', (e) => {
  if (!CROP.start) return;
  const p = cropPoint(e);
  CROP.sel = { x: Math.min(p.x, CROP.start.x), y: Math.min(p.y, CROP.start.y), w: Math.abs(p.x - CROP.start.x), h: Math.abs(p.y - CROP.start.y) };
  drawCrop();
});
$('cropCanvas').addEventListener('pointerup', () => {
  CROP.start = null;
  if (CROP.sel && (CROP.sel.w < 0.03 || CROP.sel.h < 0.03)) CROP.sel = null;
  drawCrop();
});
$('cropSave').addEventListener('click', () => {
  if (!CROP.sel) { toast('Drag a box around the live first', 'Or click "Use whole window".', 'info'); return; }
  const r = (v) => Math.round(v * 10000) / 10000;
  S.proofCrop = { x: r(CROP.sel.x), y: r(CROP.sel.y), w: r(CROP.sel.w), h: r(CROP.sel.h) };
  saveSettings();
  $('cropModal').hidden = true;
  toast('Crop saved', 'Screenshots now show only the box you drew.');
  renderProofBtn();
});
$('cropWhole').addEventListener('click', () => {
  S.proofCrop = null;
  saveSettings();
  $('cropModal').hidden = true;
  toast('Whole window', 'Screenshots show the whole window.');
  renderProofBtn();
});
$('cropRefresh').addEventListener('click', () => { CROP.frame = grabFullFrame() || CROP.frame; drawCrop(); });
$('proofCropBtn').addEventListener('click', openCrop);

/* ---------- Live Dashboard: totals for one live day, read from its daily tab ---------- */
// Status of each row, from the sheet columns:
//  JJ        ORDER ID or PAID says JJ          (mined, not checked out: lost sale)
//  FREE      MOP or PAID says FREE, or ₱0       (freebie)
//  PERSONAL  ORDER ID or SOURCE says PERSONAL   (sold outside the live)
//  PAID      PAID says YES                      (money received; TOTAL = AMOUNT + EARNING - DEDUCTION)
//  CANCELLED / RTS in ORDER ID, MOP or PAID     (not counted)
//  WAITING   order number or DP in ORDER ID, PAID empty (checked out, payment not in yet)
//  UNPAID    no order number, PAID empty (also PF not paid yet)
/** A page answer instead of data means the app server was not restarted after an update. */
function oldServerHint(err) {
  const msg = err?.message || 'Could not read the sheet.';
  return /Unexpected token|not valid JSON|DOCTYPE/i.test(msg)
    ? 'The app server is out of date. Close the app and open Live Printer AUTO again.'
    : msg;
}
var DASH = { rows: [], capRows: null, capSource: '', tab: '', loading: false, error: '', at: 0, timer: null, view: 'day' };
/** PAID still empty: blank, or words that mean not paid yet ("UNPAID", "NO", "PENDING"), as in older months' tabs. */
function paidBlank(v) {
  const t = String(v || '').trim();
  return !t || /^(UNPAID|NOT\s*PAID|NO|PENDING)$/i.test(t);
}
function dashStatus(r) {
  const has = (v, w) => new RegExp(`\\b${w}\\b`, 'i').test(v);
  if (has(r.order, 'CANCELL?ED') || has(r.paid, 'CANCELL?ED') || has(r.mop, 'CANCELL?ED')) return 'cancelled';
  if (has(r.paid, 'RTS') || has(r.order, 'RTS') || has(r.mop, 'RTS')) return 'rts';
  if (has(r.order, 'JJ') || has(r.paid, 'JJ') || has(r.mop, 'JJ')) return 'jj';
  if (has(r.mop, 'FREE') || has(r.paid, 'FREE') || (!r.amount && !r.total)) return 'free';
  if (has(r.order, 'PERSONAL') || has(r.source, 'PERSONAL')) return 'personal';
  if (r.paid === 'YES') return 'paid';
  // Checked out = a real order number (or a downpayment). "PF" alone is a reservation not paid yet.
  if (/^\d{6,}$/.test(r.order.replace(/\s/g, '')) || has(r.order, 'DP')) return 'waiting';
  return 'unpaid';
}
/* ---------- COD: PENDING until the TikTok settlement ---------- */
// A checked-out COD order (MOP has COD + an ORDER ID) is PENDING, even with PAID = YES, until its ORDER ID is in an
// uploaded TikTok income report (Income Report → upload the Seller Center export: only settled orders are in it).
// Settled there = PAID. Matched by ORDER ID only. Orders older than the oldest order in the uploaded reports are
// taken as settled (they were paid before the first upload). With no report uploaded yet, COD stays as before.
const COD_CUT = { key: '', min: '' };
function codOrderId(r) { const id = String(r.order || '').replace(/\s/g, ''); return /^\d{6,}$/.test(id) ? id : ''; }
function codSettleState(r) {
  if (!/\bCOD\b/i.test(r.mop || '')) return '';
  const id = codOrderId(r);
  if (!id || typeof incomeData !== 'function') return '';
  const data = incomeData();
  const o = data.orders[id];
  if (o) { const k = incomeKind(o); return k === 'rts' || k === 'cancelled' ? k : 'settled'; }
  const ids = Object.keys(data.orders);
  if (!ids.length) return '';
  const key = `${ids.length}|${data.uploads[0]?.at || ''}`;
  if (COD_CUT.key !== key) {
    COD_CUT.key = key;
    COD_CUT.min = ids.filter((x) => /^\d{15,}$/.test(x) && (!data.orders[x].type || /^order$/i.test(data.orders[x].type)))
      .reduce((m, x) => (!m || x.length < m.length || (x.length === m.length && x < m) ? x : m), '');
  }
  const min = COD_CUT.min;
  if (min && (id.length < min.length || (id.length === min.length && id < min))) return 'settled';
  return 'pending';
}
/** Dashboard status with COD settlement: COD not settled yet = waiting (not paid); COD settled = paid. */
function codAdjustStatus(r, status) {
  const cod = codSettleState(r);
  if (status === 'paid' && cod && cod !== 'settled') return 'waiting';
  if (status === 'waiting' && cod === 'settled') return 'paid';
  return status;
}
// COD checkout with a DP typed on the row (user rule Dec 22): DP = the part the COD checkout covers, the rest is still to pay
// (e.g. edenrivas83 2112: ₱129 item, DP 99 → ₱99 in COD, ₱30 balance).
function codDpSplit(r) {
  const amt = Number(r.amount) || 0, dp = Number(r.dp) || 0;
  if (!(dp > 0) || !/\bCOD\b/i.test(r.mop || '') || !/^\d{6,}$/.test(String(r.order || '').replace(/\s/g, ''))) return null;
  const cod = Math.min(amt, dp);
  return { cod, bal: Math.max(0, amt - cod) };
}
const codPendingRow = (r) => { const c = codSettleState(r); return Boolean(c) && c !== 'settled'; };
/** Checked out (a real ORDER ID) with PAID still empty: still billed, at AMOUNT. COD is left out: the courier collects it. */
function checkedOutToPay(r) {
  return dashStatus(r) === 'waiting' && paidBlank(r.paid) && /^\d{6,}$/.test(String(r.order || '').replace(/\s/g, '')) && !/\bCOD\b/i.test(r.mop || '') && r.amount > 0;
}
/** What a checked-out row still owes is its AMOUNT: EARNING (in TOTAL) comes from TikTok, not from the buyer. */
const owedRow = (r) => ({ ...r, total: r.amount || r.total });
const pesoX = (n) => { const v = Math.abs(Number(n || 0)); const whole = Math.abs(v - Math.round(v)) < 0.005; return `${Number(n) < 0 ? '-' : ''}${money((whole ? Math.round(v) : v).toLocaleString(undefined, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }))}`; }; // ₱557.90, not ₱557.9
/** The daily tabs of this live day's month, from day 01 to today (such as 0111 … 1811). */
function monthTabs() {
  const today = liveDayStart();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  return Array.from({ length: today.getDate() }, (_, i) => `${String(i + 1).padStart(2, '0')}${mm}`);
}
function dashTabs() {
  const today = liveDayStart();
  return Array.from({ length: 14 }, (_, i) => liveTabFor(new Date(today.getTime() - i * 86400000 + 3600000)));
}
/* Expenses: the EXPENSES tab of the LIVE SELLING SALES workbook (the link in Bales -> Bale list).
   Only rows with a DATE count: this month's in the month view, the live day's in the day view. */
const MONTHS3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** "Nov 18, 2026", "Sept 9, 2026" or "November 18" as a date; null when there is no date. */
function expenseDate(text) {
  const m = String(text || '').trim().match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s*(\d{4})?/);
  if (m) {
    const mi = MONTHS3.indexOf(m[1].slice(0, 3).toUpperCase());
    if (mi >= 0) return new Date(Number(m[3]) || liveDayStart().getFullYear(), mi, Number(m[2]));
  }
  const t = Date.parse(text);
  return text && Number.isFinite(t) ? new Date(t) : null;
}
async function loadExpenses() {
  const id = String(S.baleCfg?.workbook || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
  if (!id) { DASH.exp = { rows: [], error: 'no-link' }; return; }
  try {
    const response = await fetch(`/api/sheet/expenses?id=${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the EXPENSES tab.');
    DASH.exp = { rows: (data.rows || []).map((r) => ({ ...r, d: expenseDate(r.date) })), error: '' };
  } catch (err) {
    DASH.exp = { rows: [], error: oldServerHint(err) };
  }
}
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/* Live seller fee: the GCASH tab of the same workbook. Dated rows count, like the expenses. */
async function loadLiveFee() {
  const id = String(S.baleCfg?.workbook || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
  if (!id) { DASH.fee = { rows: [], error: 'no-link' }; return; }
  try {
    const response = await fetch(`/api/sheet/livefee?id=${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the GCASH tab.');
    DASH.fee = { rows: (data.rows || []).map((r) => ({ ...r, d: expenseDate(r.date) })), error: '' };
  } catch (err) {
    DASH.fee = { rows: [], error: oldServerHint(err) };
  }
}
/** Expenses for the dashboard view: dated this month (month view) or on the live day of the tab (day view). */
function dashExpenses() { return dashDated(DASH.exp?.rows || []); }
/** Dated rows that belong to the dashboard view, with their total. */
function dashDated(rows) {
  const live = liveDayStart();
  let list;
  if (DASH.view === 'month') list = rows.filter((r) => r.d && r.d.getFullYear() === live.getFullYear() && r.d.getMonth() === live.getMonth());
  else {
    const tab = DASH.tab || '';
    const day = /^\d{4}$/.test(tab) ? new Date(live.getFullYear() - (Number(tab.slice(2)) > live.getMonth() + 1 ? 1 : 0), Number(tab.slice(2)) - 1, Number(tab.slice(0, 2))) : null;
    list = day ? rows.filter((r) => r.d && sameDay(r.d, day)) : [];
  }
  return { list, total: list.reduce((s, r) => s + r.amount, 0), undated: rows.filter((r) => !r.d).reduce((s, r) => s + r.amount, 0), undatedCount: rows.filter((r) => !r.d).length };
}
async function loadDash() {
  const id = sheetId();
  if (!id) { DASH.error = 'Add the Google Sheet link in Settings → Google Sheet first.'; renderDash(); return; }
  DASH.loading = true;
  renderDash();
  const expJob = Promise.all([loadExpenses(), loadLiveFee()]);
  try {
    if (DASH.view === 'month') {
      // This month: every daily tab of the month (the source of truth), so a new live and its DP count at once.
      const response = await fetch(`/api/sheet/month?id=${encodeURIComponent(id)}&tabs=${encodeURIComponent(monthTabs().join(','))}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
      DASH.rows = data.found ? data.rows : [];
      DASH.capRows = null;
      DASH.capSource = data.found && data.hasCapital ? (data.tabsRead ? 'daily tabs' : 'Summary tab') : '';
      DASH.monthTabs = data.tabsRead || null;
      DASH.monthFailed = data.failed || [];
      DASH.monthSummaryDays = data.summaryDays || [];
      DASH.tab = 'month';
      DASH.error = data.found ? '' : data.error;
      DASH.at = Date.now();
      await expJob;
      DASH.loading = false;
      renderDash();
      return;
    }
    const tab = $('dashTab').value;
    const response = await fetch(`/api/sheet/day?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    DASH.rows = data.found ? data.rows : [];
    DASH.capRows = data.capitalRows || null;
    DASH.capSource = data.found ? data.capitalSource || '' : '';
    DASH.tab = tab;
    DASH.error = data.found ? '' : `There is no tab ${tab} in the sheet yet.`;
    DASH.at = Date.now();
  } catch (err) {
    DASH.error = oldServerHint(err);
  }
  await expJob;
  DASH.loading = false;
  renderDash();
}
function sumBy(list, key) { return list.reduce((s, r) => s + (Number(r[key]) || 0), 0); }
function groupBuyers(list) {
  const map = new Map();
  for (const r of list) {
    const key = handleKey(r.username || r.name);
    if (!map.has(key)) map.set(key, { username: r.username, name: r.name, items: 0, amount: 0 });
    const b = map.get(key);
    b.items += r.items;
    b.amount += r.total || r.amount;
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}
/* ---------- Reminders: copy a message for one buyer and open their TikTok profile ---------- */
// TikTok has no way for an app to send DMs, so Remind copies the message and opens tiktok.com/@username:
// tap Message there, paste, send. Each reminder is noted per tab so the list shows who was already reminded.
/** Copy text right away, inside the tap (phones block a copy that comes later). */
function copyNow(text) {
  let ok = false;
  try {
    const t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.append(t); t.select(); t.setSelectionRange(0, text.length);
    ok = document.execCommand('copy'); t.remove();
  } catch { /* try the clipboard API below */ }
  if (!ok && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
}
const tiktokUrl = (who) => `https:\/\/www.tiktok.com/@${encodeURIComponent(String(who || '').replace(/^@+/, ''))}`;
/** A real link to the buyer's TikTok (on a phone it opens the TikTok app); the tap also copies the message. */
function tiktokSendLink(label, sent, onTap) {
  return (who, text) => el('a', { class: `chipBtn sm ${sent ? 'activeOn' : 'cyan'}`, href: tiktokUrl(who), target: '_blank', rel: 'noopener',
    title: 'Copy the message and open their TikTok', onclick: () => { copyNow(text()); setTimeout(onTap, 400); } }, icon(sent ? 'check' : 'send'), sent ? 'Again' : label);
}
function noteSent(key, who) {
  const now = Date.now(), keep = {};
  for (const [k, v] of Object.entries(S.reminded || {})) if (now - v < 40 * 864e5) keep[k] = v;
  keep[`${key}|${handleKey(who)}`] = now;
  S.reminded = keep;
  saveSettings();
}
const REMIND_DEFAULT = {
  pf: 'Hi @{username}! Salamat po sa payment ✅ Paki-checkout na lang po ng {items} sa TikTok Shop namin para ma-ship na namin. Thank you! 💛',
  cod: 'Hi @{username}! Reminder lang po: may {items} kayo na hindi pa naka-checkout ({amount}). Paki-checkout na po bago mag 9:00 AM bukas para hindi ma-cancel. Thank you! 💛',
};
function remindText(kind, b) {
  const tpl = (S.remindMsg && S.remindMsg[kind]) || REMIND_DEFAULT[kind];
  return tpl.replace(/\{username\}/g, String(b.username || b.name || '').replace(/^@/, '')).replace(/\{items\}/g, plural(b.items, 'item')).replace(/\{amount\}/g, pesoX(b.amount));
}
function remindedAt(tab, who) { return (S.reminded || {})[`${tab}|${handleKey(who)}`] || 0; }
function reminderTapped(b, tab) {
  const who = String(b.username || b.name || '').replace(/^@/, '');
  noteSent(tab, who);
  toast('Reminder copied', `In TikTok: tap Message, paste, send to @${who}.`);
  renderDash();
}
function initRemindEdit() {
  if (!$('remindPf') || initRemindEdit.done) return;
  initRemindEdit.done = true;
  const fill = () => { $('remindPf').value = S.remindMsg?.pf || REMIND_DEFAULT.pf; $('remindCod').value = S.remindMsg?.cod || REMIND_DEFAULT.cod; };
  fill();
  const save = () => { S.remindMsg = { pf: $('remindPf').value.trim() || REMIND_DEFAULT.pf, cod: $('remindCod').value.trim() || REMIND_DEFAULT.cod }; saveSettings(); };
  $('remindPf').addEventListener('change', save);
  $('remindCod').addEventListener('change', save);
  $('remindReset').addEventListener('click', () => { S.remindMsg = null; saveSettings(); fill(); toast('Reminder messages reset'); });
}
// NET INCOME has its own wide card at the top (user Dec 23: the most important number). Paid so far on the left,
// if everyone pays on the right, and a line on why it can be negative while COD is still pending.
// Design H (user pick Dec 23): the lower Live Dashboard as a statement, measured on total sales if everyone pays.
// lines: [label, amount] taken off; ₱0 ones go on one small line. plus: [label, amount] added. facts: [label, value, sub, cls].
const dashStatement = ({ hasCap, sales, lines, plus = [], net, notes = [], facts = [] }) => {
  // Design C (user pick Dec 24): NET INCOME if everyone pays big on the left, the costs as small boxes on the right.
  // lines: [label, amount, sub, other]; amount null = not read. Lines with other = true go in one "Other costs" box
  // that opens a short list on click. ₱0 lines are hidden. Every box adds up to the net income.
  const nz = (l) => l[1] !== null && Math.abs(l[1]) > 0.004;
  const unknown = lines.filter((l) => l[1] === null).map((l) => l[0]);
  const main = lines.filter((l) => nz(l) && !l[3]), other = lines.filter((l) => nz(l) && l[3]);
  const costs = [...main, ...other].reduce((t, l) => t + l[1], 0);
  const plusOn = plus.filter(nz), plusT = plusOn.reduce((t, l) => t + l[1], 0);
  const otherT = other.reduce((t, l) => t + l[1], 0);
  const per100 = sales > 0 && hasCap ? (net / sales) * 100 : null;
  const pct = (v) => (sales > 0 ? `${Math.round((v / sales) * 100)}% of sales` : '');
  const box = (label, amt, sub, cls = '', props = {}, tail = null) => el('div', { class: `dsBox ${cls}`, ...props },
    el('span', { class: 'dsBl' }, el('span', { text: label }), tail), el('b', { text: amt }), sub ? el('small', { text: sub }) : null);
  const open = Boolean(DASH.stmtOther);
  const list = el('div', { class: 'dsOther', style: open ? '' : 'display:none' },
    ...other.map(([label, v]) => el('div', { class: 'dsOl' }, el('span', { text: label }), el('b', { text: `−${pesoX(v)}` }))));
  const more = el('span', { class: 'dsMore', text: open ? 'Hide ▾' : 'Show ▸' });
  const boxes = [
    ...main.map(([label, v, sub]) => box(label, `−${pesoX(v)}`, sub || pct(v))),
    other.length ? box('Other costs', `−${pesoX(otherT)}`, `${other.length} small ${other.length === 1 ? 'cost' : 'costs'}, click Show to see them`, 'dsClick', {
      title: 'Click to see what is in it',
      onclick: () => { DASH.stmtOther = !DASH.stmtOther; list.style.display = DASH.stmtOther ? '' : 'none'; more.textContent = DASH.stmtOther ? 'Hide ▾' : 'Show ▸'; },
    }, more) : null,
    ...plusOn.map(([label, v, sub]) => box(label, `+${pesoX(v)}`, sub || '', 'plus')),
    unknown.length ? box('Not counted', '—', `not read: ${unknown.join(', ')}`, 'zero') : null,
  ];
  const sign = hasCap ? (net < 0 ? 'neg' : 'pos') : '';
  return el('div', { class: 'dashStmt', style: 'grid-column:1/-1' },
    el('div', { class: 'dsCard dsC' },
      el('div', { class: 'dsNet' },
        el('span', { class: 'dsLbl', text: 'Net income if everyone pays' }),
        el('b', { class: `dsBig ${sign}`, text: hasCap ? pesoX(net) : '—' }),
        el('span', { class: 'dsSub' }, 'Total sales ', el('b', { text: pesoX(sales) }), ' − costs ', el('b', { text: hasCap ? pesoX(costs) : '—' }),
          ...(plusT ? [' + ', el('b', { text: pesoX(plusT) })] : [])),
        per100 !== null ? el('span', { class: 'dsSub', text: `${pesoX(Math.abs(per100))} ${per100 < 0 ? 'lost' : 'kept'} from every ₱100` }) : null,
        ...notes.filter(Boolean).map((t) => el('span', { class: 'dsNote', text: t }))),
      el('div', { class: 'dsBoxes' }, ...boxes.filter(Boolean), list)),
    el('div', { class: 'dsFacts' }, ...facts.map(([label, value, sub, cls]) => el('div', {},
      el('span', { class: 'dsLbl', text: label }), el('b', { class: cls || '', text: value }), el('small', { text: sub })))));
};
const netHero = (hasCap, net, netAll, pendCod, paidSales, allSales, unpaidAmt = 0, balAmt = 0) => {
  // Design D (user pick Dec 23): TOTAL SALES big on the left with a colour bar of what it is made of,
  // NET INCOME if everyone pays big on the right, NET INCOME now (paid only) under it. Few boxes, the amounts carry it.
  const val = (v) => (hasCap ? pesoX(v) : '—');
  const other = allSales - paidSales - pendCod - balAmt - unpaidAmt; // anything else still waiting, so the parts add up
  const parts = [
    ['paid', 'Paid', paidSales, true],
    ['cod', 'COD PENDING (SETTLEMENT)', pendCod, pendCod > 0.004],
    ['bal', 'Checked out, balance to pay', balAmt, balAmt > 0.004],
    ['unpaid', 'Unpaid', unpaidAmt, true],
    ['other', 'Other, still waiting', other, Math.abs(other) > 0.5],
  ].filter((x) => x[3]);
  const base = parts.reduce((t, x) => t + Math.max(0, x[2]), 0);
  const sign = (v) => (hasCap ? (v < 0 ? 'neg' : 'pos') : '');
  return el('div', { class: 'netD', style: 'grid-column:1/-1' },
    el('div', { class: 'ndL' },
      el('span', { class: 'ndLbl', text: 'Total sales if everyone pays' }),
      el('b', { class: 'ndTot', text: pesoX(allSales) }),
      el('div', { class: 'ndBar' }, ...parts.map(([k, , v]) => (base > 0 && v > 0 ? el('i', { class: `nd-${k}`, style: `width:${((v / base) * 100).toFixed(2)}%` }) : null))),
      el('div', { class: 'ndLeg' }, ...parts.map(([k, label, v]) => el('div', { class: `nd-${k}` }, el('span', { text: label }), el('b', { text: pesoX(v) }))))),
    el('div', { class: 'ndR' },
      el('span', { class: 'ndLbl', text: 'Net income if everyone pays' }),
      el('b', { class: `ndNet ${sign(netAll)}`, text: val(netAll) }),
      el('span', { class: 'ndNote', text: 'What you keep after capital, fees and expenses' }),
      el('div', { class: 'ndNow' }, el('span', { text: 'Now (paid only)' }), el('b', { class: sign(net), text: val(net) })),
      hasCap ? null : el('span', { class: 'ndNote', text: 'No CAPITAL found: add a Summary tab with a CAPITAL column' })));
};
function renderDash() {
  if (!$('dashModal') || $('dashModal').hidden) return;
  $('dashStatus').textContent = DASH.loading ? 'Reading the sheet…'
    : DASH.error ? DASH.error
      : `${DASH.view === 'month' ? (DASH.monthTabs ? `This month (${plural(DASH.monthTabs.length, 'daily tab')}: ${DASH.monthTabs.join(', ')}${DASH.monthSummaryDays?.length ? ` + Summary tab for ${DASH.monthSummaryDays.join(', ')}` : ''})${DASH.monthFailed?.length ? ` · could not read ${DASH.monthFailed.join(', ')}, refresh` : ''}` : 'This month (Summary tab)') : `Tab ${DASH.tab}`} · updated ${new Date(DASH.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · refreshes every minute`;
  const rows = withPartPay(DASH.rows, dashRowTab).map((r) => ({ ...r, status: codAdjustStatus(r, dashStatus(r)) }));
  const of = (s) => rows.filter((r) => r.status === s);
  const paid = of('paid'), waiting = of('waiting'), unpaid = of('unpaid'), jj = of('jj'), free = of('free'), personal = of('personal');
  const cancelled = of('cancelled'), rts = of('rts');
  const live = rows.filter((r) => !['personal', 'cancelled', 'rts'].includes(r.status));
  const sales = [...paid, ...waiting, ...unpaid];
  const items = (l) => sumBy(l, 'items');
  const buyers = new Set(live.map((r) => handleKey(r.username || r.name))).size;
  const collected = sumBy(paid, 'total');
  // DP already received on items not fully paid yet (DP column of unpaid / waiting rows). It is money in hand,
  // so it shows as collected and comes off what is still owed. NET INCOME stays on fully paid items.
  const dpOf = (l) => Math.min(sumBy(l, 'total'), sumBy(l, 'dp'));
  const codDpRows = waiting.filter((r) => codDpSplit(r)), codBal = codDpRows.reduce((t, r) => t + codDpSplit(r).bal, 0);
  const dpUnpaid = dpOf(unpaid), dpWaiting = dpOf(waiting.filter((r) => !codDpSplit(r))), dpIn = dpUnpaid + dpWaiting; // a DP on a COD row is not money in
  // Checked out (order number), PAID still empty, not COD: part paid. What is left = AMOUNT - DP, billed on the invoice as the balance.
  const coDue = waiting.filter((r) => !/\bCOD\b/i.test(r.mop || '') && /^\d{6,}$/.test(String(r.order || '').replace(/\s/g, '')));
  const coDueDp = Math.min(sumBy(coDue, 'amount'), sumBy(coDue, 'dp'));
  const coDueLeft = Math.max(0, sumBy(coDue, 'amount') - coDueDp);
  /** Buyers with what they still owe after their DP, largest first. */
  const owedBy = (l) => {
    const dp = new Map();
    for (const r of l) { const k = handleKey(r.username || r.name); dp.set(k, (dp.get(k) || 0) + (Number(r.dp) || 0)); }
    return groupBuyers(l).map((b) => ({ ...b, amount: Math.max(0, b.amount - (dp.get(handleKey(b.username || b.name)) || 0)) })).sort((a, b) => b.amount - a.amount);
  };
  const expected = collected + sumBy(waiting, 'total') + sumBy(unpaid, 'total');
  // Each " · " part of the note goes on its own line, so the boxes are easy to read.
  const tile = (label, value, sub, cls = '', style) => el('div', { class: `dashTile ${cls}`, style }, el('span', { class: 'dashLabel', text: label }), el('b', { text: value }),
    sub ? el('span', { class: 'dashSub' }, ...String(sub).split(' · ').map((t) => el('span', { class: 'dashSubLine', text: t }))) : null);
  // Net income = collected - capital of the paid items - capital of free items - admin fee - live seller fee - expenses.
  const capList = DASH.capSource === 'daily tab' || DASH.view === 'month' ? rows : (DASH.capRows || []).map((r) => ({ ...r, status: codAdjustStatus(r, dashStatus(r)) }));
  const hasCap = Boolean(DASH.capSource);
  const capOf = (...st) => capList.filter((r) => st.includes(r.status)).reduce((s, r) => s + (Number(r.capital) || 0), 0);
  const adminFee = sumBy(live, 'adminFee');
  const capPaid = capOf('paid'), capFree = capOf('free'), capOpen = capOf('waiting', 'unpaid');
  // Expenses (EXPENSES tab of the LIVE SELLING SALES workbook) also come off the net income.
  const exp = dashExpenses();
  const fee = dashDated(DASH.fee?.rows || []);
  // RTS loss, extra shipping and tax from the uploaded TikTok income report (Dashboard → TikTok report).
  const report = typeof incomeLists === 'function' ? incomeLists() : { has: false, charges: [], shipping: [], tax: [] };
  const rtsFee = dashDated(report.charges || []), ship = dashDated(report.shipping || []), tax = dashDated(report.tax || []);
  const reportOff = rtsFee.total + ship.total + tax.total;
  const net = collected - capPaid - capFree - adminFee - fee.total - exp.total - reportOff;
  const netAll = expected - capPaid - capOpen - capFree - adminFee - fee.total - exp.total - reportOff;
  const reportSub = (n) => (report.has ? plural(n, 'order') : 'Upload the TikTok report');
  const netStyle = 'background:rgba(16,185,129,.12);border:2px solid rgba(52,211,153,.7)';
  // DEDUCTION and EARNING by payment type: COD goes through TikTok, any other MOP was paid direct (PF).
  const codPaid = paid.filter((r) => /\bCOD\b/.test(r.mop));
  // COD checked out but not in the TikTok settlement yet (waiting): PENDING.
  const codPend = waiting.filter(codPendingRow);
  const pfPaid = paid.filter((r) => r.mop && !/\bCOD\b/.test(r.mop));
  const directPaid = paid.filter((r) => !/\bCOD\b/.test(r.mop || ''));
  const pfOff = sumBy(pfPaid, 'deduction'), pfEarn = sumBy(pfPaid, 'earning'), codEarn = sumBy(codPaid, 'earning');
  const noMopDed = sumBy(paid.filter((r) => !r.mop), 'deduction');
  $('dashTiles').replaceChildren(
    netHero(hasCap, net, netAll, sumBy(codPend, 'total') - codPend.reduce((t, r) => t + (codDpSplit(r)?.bal || 0), 0), collected + dpIn, expected, sumBy(unpaid, 'total') - dpUnpaid, coDueLeft + codBal),
    // Split of Collected: paid direct (GCash, bank, any MOP but COD) vs COD marked PAID = YES (the rider collects it, TikTok pays later).
    tile('Paid · GCash / direct', pesoX(sumBy(directPaid, 'total') + dpIn), `${plural(groupBuyers(directPaid).length, 'buyer')} · ${plural(items(directPaid), 'item')}${dpIn ? ` + part payments ${pesoX(dpIn)}` : ''} · money you already received`, 'good'),
    tile('COD · PAID (settled)', pesoX(sumBy(codPaid, 'total')), `${plural(groupBuyers(codPaid).length, 'buyer')} · ${plural(items(codPaid), 'item')} · TikTok already paid you, amount after fees`, 'good'),
    tile('COD PENDING (SETTLEMENT)', pesoX(sumBy(codPend, 'total') - codPend.reduce((t, r) => t + (codDpSplit(r)?.bal || 0), 0)), `${plural(groupBuyers(codPend).length, 'buyer')} · ${plural(items(codPend), 'item')} · ordered, TikTok has not paid you yet · upload a new TikTok report to update`, 'cod'),
    tile('Unpaid (not checked out)', pesoX(sumBy(unpaid, 'total') - dpUnpaid), `${plural(groupBuyers(unpaid).length, 'buyer')} · ${plural(items(unpaid), 'item')} · mined, but no order yet`, 'warn'),
    tile('Checked out, balance to pay', pesoX(coDueLeft + codBal), `${plural(groupBuyers([...coDue, ...codDpRows.filter((r) => codDpSplit(r).bal > 0)]).length, 'buyer')} · ${plural(items(coDue), 'item')}${coDueDp ? ` · less part payments ${pesoX(coDueDp)}` : ''}${codBal ? ` · COD short ${pesoX(codBal)}` : ''} · ordered, but not fully paid yet`, 'warn'),
    dashStatement({ hasCap, sales: expected, net: netAll,
      lines: [
        ['Capital (sold items)', hasCap ? capPaid + capOpen : null],
        ...(DASH.fee?.error ? [['Admin fee', adminFee], ['Live seller fee', null]] : [['Admin + live seller fee', adminFee + fee.total]]),
        ['Expenses', DASH.exp?.error ? null : exp.total],
        [`Free items (${items(capList.filter((r) => r.status === 'free'))})`, hasCap ? capFree : null, 'capital of free items'],
        ['RTS fee', rtsFee.total, '', true],
        ['Extra shipping fee', ship.total, '', true],
        ['Tax & adjustments', tax.total, '', true]],
      notes: [hasCap ? '' : 'Capital unknown: add a CAPITAL column', 'COD sales are after TikTok fees.',
        DASH.fee?.error === 'no-link' || DASH.exp?.error === 'no-link' ? 'Add your LIVE SELLING SALES link in Bales → Bale list to take off the live seller fee and expenses.' : ''],
      facts: [
        ['Items mined', String(items(live)), plural(buyers, 'buyer')],
        ['Gross sales', pesoX(sumBy(sales, 'amount')), 'all items sold, without JJ and free'],
        ['JJ (lost)', pesoX(sumBy(jj, 'amount')), `${plural(items(jj), 'item')} · ${plural(groupBuyers(jj).length, 'buyer')}`, 'neg'],
        ['PF discount', pesoX(pfOff), `${plural(items(pfPaid.filter((r) => r.deduction)), 'item')} · taken off for buyers who pay first`],
        ['PF extra earnings', `+${pesoX(pfEarn)}`, `${plural(items(pfPaid.filter((r) => r.earning)), 'item')} · extra TikTok paid on orders already paid to you`, 'pos']] }),
  );
  fitDashTiles();
  // Progress bar: share of the expected money by status.
  const parts = [['Paid', collected + dpIn, 'good'], ['Waiting', Math.max(0, sumBy(waiting.map(owedRow), 'total') - dpWaiting), 'info'], ['Unpaid', sumBy(unpaid, 'total') - dpUnpaid, 'warn'], ['JJ', sumBy(jj, 'amount'), 'bad']];
  const whole = parts.reduce((s, p) => s + p[1], 0) || 1;
  $('dashBar').replaceChildren(...parts.filter((p) => p[1] > 0).map(([label, v, cls]) => el('span', { class: `seg ${cls}`, style: `width:${(v / whole) * 100}%`, title: `${label}: ${pesoX(v)}` })));
  $('dashLegend').replaceChildren(...parts.map(([label, v, cls]) => el('span', { class: 'row' }, el('i', { class: `dot ${cls}` }), `${label} ${pesoX(v)} (${Math.round((v / whole) * 100)}%)`)));
  // Payment method of the paid money.
  const mops = new Map();
  for (const r of paid) { const m = r.mop || 'OTHER'; mops.set(m, (mops.get(m) || 0) + r.total); }
  if (dpIn) mops.set('PART PAYMENTS', dpIn);
  $('dashMop').replaceChildren(...([...mops.entries()].sort((a, b) => b[1] - a[1]).map(([m, v]) => el('span', { class: 'tag', text: `${m} ${pesoX(v)}` }))), ...(mops.size ? [] : [el('span', { class: 'dim tiny', text: 'No paid rows yet.' })]));
  const tabNow = DASH.tab || 'all';
  const list = (id, l, empty, opt = {}) => {
    const sumEl = $(`${id}Sum`);
    if (sumEl) sumEl.textContent = l.length ? `${plural(l.length, 'buyer')} · ${pesoX(l.reduce((t, b) => t + b.amount, 0))}` : '';
    $(id).replaceChildren(...(l.length ? l.map((b) => {
      const who = b.username || b.name || '?';
      const sent = opt.remind ? remindedAt(tabNow, who) : 0;
      return el('li', {},
        el('span', { class: 'bAv', text: who.replace(/^@/, '').slice(0, 1).toUpperCase() }),
        el('span', { class: 'bWho' }, el('b', { text: `@${who.replace(/^@/, '')}` }),
          el('small', { text: `${b.name && b.name !== b.username ? b.name + ' · ' : ''}${plural(b.items, 'item')}${sent ? ` · reminded ${new Date(sent).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}` })),
        el('b', { class: 'bAmt', text: pesoX(b.amount) }),
        el('span', { class: 'bActs' },
          opt.remind ? tiktokSendLink('Remind', sent, () => reminderTapped(b, tabNow))(who, () => remindText(opt.remind, b)) : null,
          (typeof opt.invoice === 'function' ? opt.invoice(b) : opt.invoice) ? el('button', { class: 'chipBtn sm', onclick: () => { $('dashModal').hidden = true; openInvoice(b.username); } }, icon('receipt'), 'Invoice') : null));
    }) : [el('li', { class: 'bEmpty', text: empty })]));
  };
  initRemindEdit();
  const noCo = paid.filter((r) => /^(PF)?$/i.test(String(r.order || '').trim()) && (!String(r.done || '').trim() || /^NO/i.test(String(r.done || '').trim())));
  list('dashPaidNoCo', groupBuyers(noCo), 'No paid items waiting for checkout. 🎉', { remind: 'pf' });
  list('dashUnpaid', owedBy(unpaid), 'No unpaid items. 🎉', { invoice: true, remind: 'cod' });
  // Invoice button only for buyers with something to bill (a COD order is paid to the courier).
  const waitDue = new Set(waiting.filter(checkedOutToPay).map((r) => handleKey(r.username || r.name)));
  list('dashWaiting', owedBy(waiting.map(owedRow)), 'Nobody is waiting for payment.', { invoice: (b) => waitDue.has(handleKey(b.username || b.name)) });
  list('dashJj', groupBuyers(jj).map((b) => ({ ...b, amount: b.amount })), 'No JJ in this tab.');
  renderDashDays(rows);
  // This app's printed stickers for the same live day, to spot rows missing from the sheet.
  if (DASH.view === 'month') { $('dashCheck').textContent = `${plural(new Set(rows.map((r) => r.date)).size, 'live day')} this month${personal.length ? ` · personal sales: ${personal.length}, ${pesoX(sumBy(personal, 'total'))}` : ''}`; drawIcons(); return; }
  const printed = invoiceRecords('all').filter((r) => liveTabFor(new Date(ledgerTime(r))) === DASH.tab);
  $('dashCheck').textContent = DASH.tab ? `Printed in this app for tab ${DASH.tab}: ${plural(printed.reduce((s, r) => s + (r.quantity || 1), 0), 'sticker')} · rows in the sheet from the live: ${live.length}${free.length ? ` (incl. ${free.length} free)` : ''}${personal.length ? ` · personal sales: ${personal.length}, ${pesoX(sumBy(personal, 'total'))}` : ''}` : '';
  drawIcons();
}
/** A long amount gets a smaller font, so it stays inside its box. */
function fitDashTiles() {
  for (const value of $('dashTiles').querySelectorAll('.dashTile > b')) {
    value.style.fontSize = '';
    value.style.whiteSpace = 'nowrap';
    const box = getComputedStyle(value.parentElement);
    const room = value.parentElement.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
    const text = document.createRange();
    text.selectNodeContents(value);
    const width = text.getBoundingClientRect().width;
    if (room > 0 && width > room) value.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(value).fontSize) * (room / width) * 0.97 * 10) / 10}px`;
  }
}
window.addEventListener('resize', () => { if ($('dashModal') && !$('dashModal').hidden) fitDashTiles(); });
/** Month view: one row per live day (items, collected, unpaid, JJ, net income), with a bar for the net. */
function renderDashDays(rows) {
  const box = $('dashDays');
  box.hidden = DASH.view !== 'month';
  if (box.hidden) return;
  const days = new Map();
  for (const r of rows) {
    if (['personal', 'cancelled', 'rts'].includes(r.status)) continue;
    if (!days.has(r.date)) days.set(r.date, []);
    days.get(r.date).push(r);
  }
  const cap = (l, ...st) => l.filter((r) => st.includes(r.status)).reduce((s, r) => s + (Number(r.capital) || 0), 0);
  const stats = [...days.entries()].map(([date, l]) => {
    const of = (st) => l.filter((r) => r.status === st);
    const collected = sumBy(of('paid'), 'total');
    // Expenses dated on this live day come off its net income too.
    const day = expenseDate(date);
    const spent = day ? (DASH.exp?.rows || []).filter((r) => r.d && sameDay(r.d, day)).reduce((s, r) => s + r.amount, 0) : 0;
    const liveFee = day ? sumBy((DASH.fee?.rows || []).filter((r) => r.d && sameDay(r.d, day)), 'amount') : 0;
    const rep = typeof incomeLists === 'function' ? incomeLists() : { charges: [], shipping: [], tax: [] };
    const repOff = day ? [...rep.charges, ...rep.shipping, ...rep.tax].filter((r) => r.d && sameDay(r.d, day)).reduce((s, r) => s + r.amount, 0) : 0;
    const net = collected - cap(l, 'paid') - cap(l, 'free') - sumBy(l, 'adminFee') - liveFee - spent - repOff;
    // DP on rows not paid yet: collected, and off the unpaid (net income stays on fully paid items).
    const open = [...of('unpaid'), ...of('waiting').map(owedRow)];
    const dp = Math.min(sumBy(open, 'total'), sumBy(open, 'dp'));
    return { date, items: sumBy(l, 'items'), collected: collected + dp, unpaid: sumBy(open, 'total') - dp, jj: sumBy(of('jj'), 'amount'), net };
  });
  const max = Math.max(1, ...stats.map((s) => Math.abs(s.net)));
  const hasCap = Boolean(DASH.capSource);
  $('dashDayRows').replaceChildren(...stats.map((s) => el('tr', {},
    el('td', { text: s.date }), el('td', { text: String(s.items) }), el('td', { class: 'okText', text: pesoX(s.collected) }),
    el('td', { class: 'amberText', text: pesoX(s.unpaid) }), el('td', { class: 'pinkText', text: pesoX(s.jj) }),
    el('td', { class: s.net < 0 ? 'pinkText' : 'okText', text: hasCap ? pesoX(s.net) : '—' }),
    el('td', {}, el('span', { class: `dayBar ${s.net < 0 ? 'neg' : ''}`, style: `width:${hasCap ? Math.round((Math.abs(s.net) / max) * 100) : 0}%` })))));
}
function setDashView(view) {
  DASH.view = view;
  for (const b of $$('[data-dashview]')) b.classList.toggle('active', b.dataset.dashview === view);
  $('dashTabWrap').hidden = view === 'month';
  $('dashTitle').textContent = view === 'month' ? 'Month Dashboard' : 'Live Dashboard';
  $('dashSub').textContent = view === 'month'
    ? 'Your sales, costs and net income for the whole month, all lives added up. Open it to see how the month is going.'
    : 'Your sales, unpaid buyers and net income for one live. Open it after each live. It follows what you type in the Google Sheet.';
  DASH.rows = [];
  loadDash();
}
function openDash() {
  const pick = $('dashTab');
  const keep = pick.value;
  pick.replaceChildren(...dashTabs().map((t, i) => el('option', { value: t, text: i === 0 ? `${t} (this live day)` : t })));
  if (keep && [...pick.options].some((o) => o.value === keep)) pick.value = keep;
  $('dashModal').hidden = false;
  loadDash();
  clearInterval(DASH.timer);
  DASH.timer = setInterval(() => { if ($('dashModal').hidden) { clearInterval(DASH.timer); return; } loadDash(); }, 60000);
}
$('dashBtn').addEventListener('click', openDash);
for (const b of $$('[data-dashview]')) b.addEventListener('click', () => setDashView(b.dataset.dashview));
$('dashTab').addEventListener('change', loadDash);
$('dashRefresh').addEventListener('click', loadDash);

/* ---------- Live pin dashboard: everyone who mined, with their items and total ---------- */
// Reads the daily tab of the Google Sheet (the source of truth: duplicates you fixed there are fixed here),
// adds up every buyer's items and amount, and opens that buyer's invoice when the username is clicked.
var BUYERS = { tab: '', rows: [], loading: false, error: '', at: 0, turn: 0, timer: null };
function buyerList() {
  const map = new Map();
  for (const r of withPartPay(BUYERS.rows, () => BUYERS.tab)) {
    const key = handleKey(r.username || r.name);
    if (!key) continue; // CANCELLED rows stay in, like JJ: shown in the JJ / CANCELLED box, never billed
    const b = map.get(key) || { key, username: String(r.username || r.name).replace(/^@+/, ''), name: '', items: 0, amount: 0, unpaid: 0, paid: 0, jj: 0, waiting: 0, co: 0, cod: 0, coAmt: 0, codAmt: 0, paidAmt: 0, unpaidAmt: 0, unpaidDp: 0, balAmt: 0, cancel: 0, lostAmt: 0 };
    const qty = Math.max(1, Number(r.items) || 1);
    b.items += qty;
    const st0 = dashStatus(r);
    if (st0 === 'cancelled') b.cancel += qty;
    if (st0 === 'jj' || st0 === 'rts' || st0 === 'cancelled') b.lostAmt += Number(r.amount) || 0; // value of what was mined, not received
    const st = st0 === 'cancelled' ? 'jj' : st0; // a cancelled row counts like JJ below
    // Checked out = a real TikTok order number in ORDER ID. COD (MOP says COD) is never counted as paid: the courier still collects it.
    // COD is PENDING until its ORDER ID is in an uploaded TikTok settlement report; settled COD counts as paid.
    const codDone = codSettleState(r) === 'settled';
    const isCod = /\bCOD\b/i.test(r.mop || '') && !codDone;
    const hasOrder = /^\d{6,}$/.test(String(r.order || '').replace(/\s/g, ''));
    // Same money as the Live Dashboard: COD = AMOUNT (its DEDUCTION is the TikTok fee); paid direct / PF = AMOUNT less the PF discount in DEDUCTION.
    // FREE (MOP or PAID says FREE) = giveaway: ₱0 in every box and card, whatever AMOUNT says; still counted as an item (same as the Live Dashboard).
    const rowAmt = st === 'jj' || st === 'rts' || st === 'free' ? 0 : (() => {
      const e = sheetInvoiceEntry(r);
      const ded = Number(r.deduction) || 0;
      if (e.off || /\bCOD\b/i.test(r.mop || '') || !(ded > 0)) return e.qty * (e.price - (e.off || 0));
      return Math.max(0, (Number(r.amount) || 0) - ded);
    })();
    if (hasOrder && st !== 'jj' && st !== 'rts') { b.co += qty; b.coAmt += rowAmt; if (isCod) { const sp = codDpSplit(r); b.cod += qty; b.codAmt += sp ? Math.min(rowAmt, sp.cod) : rowAmt; if (sp) b.balAmt += Math.max(0, rowAmt - sp.cod); } }
    // For the box colour: paid (PAID = YES, not COD), JJ / RTS, checked out but PAID still empty.
    if (st === 'jj' || st === 'rts') b.jj += qty;
    else if (st === 'free') { /* FREE item: not a paid sale */ }
    else if (codDone || (!isCod && (st === 'paid' || String(r.paid || '').trim().toUpperCase() === 'YES'))) { b.paid += qty; b.paidAmt += rowAmt; }
    else if (st === 'waiting' || st === 'paid') b.waiting += qty;
    if (st !== 'jj' && st !== 'rts') b.amount += rowAmt; // after the PF discount
    const personalDue = typeof personalToPay === 'function' && personalToPay(r);
    if ((dashStatus(r) === 'unpaid' || personalDue) && paidBlank(r.paid)) { b.unpaid += qty; b.unpaidAmt += rowAmt; b.unpaidDp += Number(r.dp) || 0; } // DP comes off per buyer below
    if (r.name && !b.name) b.name = r.name;
    map.set(key, b);
  }
  // A DP is for the buyer's whole unpaid order, not one row (a ₱127 DP typed on a ₱99 row).
  for (const b of map.values()) b.unpaidAmt = Math.max(0, b.unpaidAmt - b.unpaidDp);
  return [...map.values()];
}
/** Taptap, shares and reposts of one buyer on this live day; null when nothing was recorded that day. */
const buyerEngage = (b) => (BUYERS.engage ? BUYERS.engage[b.key] || [0, 0, 0] : null);
async function loadEngage(tab) {
  try {
    const res = await fetch(`/api/engage?tab=${encodeURIComponent(tab)}&hour=${Number(S.liveDayStartHour) || 0}`, { cache: 'no-store' });
    const data = await res.json();
    return data.found ? data.users : null;
  } catch { return null; } // the app was not restarted yet, or no record
}
function renderBuyers() {
  const body = $('buyersBody');
  if (!body) return;
  const all = buyerList();
  const q = $('buyersSearch').value.trim().toLowerCase().replace(/^@+/, '');
  const sort = $('buyersSort').value;
  // Clicking a summary box shows only that group (click it again, or TOTAL, to show everyone).
  const groupOf = { co: (b) => b.co, paid: (b) => b.paid, cod: (b) => b.cod, notco: (b) => b.unpaid || b.balAmt, lost: (b) => b.jj, sales: (b) => b.items > b.jj };
  const pick = groupOf[BUYERS.filter] || (() => true);
  const lostView = BUYERS.filter === 'lost';
  // One word per card: violet (checked out) = cancelled, red = JJ (or cancelled when the sheet marks all of them CANCELLED).
  // Everything lost (nothing checked out or paid) = JJ, even if the sheet says CANCELLED (user rule Dec 22).
  const lostWord = (b, cls) => (cls === 'bcCo' ? 'cancelled' : 'JJ');
  for (const box of $$('.buyersSum [data-bfilter]')) box.classList.toggle('on', (BUYERS.filter || 'all') === box.dataset.bfilter);
  const list = all.filter((b) => pick(b) && (!q || b.key.includes(q) || b.name.toLowerCase().includes(q)));
  const eng = (b, i) => buyerEngage(b)?.[i] || 0;
  list.sort(sort === 'likes' ? (a, b) => eng(b, 0) - eng(a, 0) || b.amount - a.amount
    : sort === 'shares' ? (a, b) => (eng(b, 1) + eng(b, 2)) - (eng(a, 1) + eng(a, 2)) || eng(b, 0) - eng(a, 0)
    : sort === 'name' ? (a, b) => a.key.localeCompare(b.key)
    : sort === 'items' ? (a, b) => b.items - a.items || b.amount - a.amount
      : lostView ? (a, b) => b.lostAmt - a.lostAmt || b.jj - a.jj
      : (a, b) => b.amount - a.amount || b.items - a.items);
  const totalItems = all.reduce((sum, b) => sum + b.items - b.jj, 0); // TOTAL SALES: JJ / RTS / CANCELLED pieces are not counted
  const totalAmount = all.reduce((sum, b) => sum + b.amount, 0);
  const active = all.filter((b) => b.items > b.jj); // buyers with at least one item sold
  $('buyersCount').textContent = all.length;
  $('buyersTotal').textContent = peso(Math.round(totalAmount * 100) / 100);
  $('buyersItems').textContent = `(${plural(totalItems, 'item')})`;
  // Header boxes: checked out = has an order number; paid = PAID = YES and not COD (COD is collected by the rider).
  const sumOf = (arr, k) => arr.reduce((t, b) => t + b[k], 0);
  const money2 = (n) => peso(Math.round(n * 100) / 100);
  const sumLine = (buyers, items) => `${plural(buyers, 'buyer')} · ${plural(items, 'item')}`;
  const coBuyers = all.filter((b) => b.co), paidBuyers = all.filter((b) => b.paid), codBuyers = all.filter((b) => b.cod);
  if ($('buyersCo')) {
    $('buyersCo').textContent = money2(sumOf(coBuyers, 'coAmt'));
    $('buyersCoSub').textContent = sumLine(coBuyers.length, sumOf(coBuyers, 'co'));
    $('buyersPaidN').textContent = money2(sumOf(paidBuyers, 'paidAmt'));
    $('buyersPaidSub').textContent = sumLine(paidBuyers.length, sumOf(paidBuyers, 'paid'));
    $('buyersCod').textContent = money2(sumOf(codBuyers, 'codAmt'));
    $('buyersCodSub').textContent = sumLine(codBuyers.length, sumOf(codBuyers, 'cod'));
    const notCo = all.filter((b) => b.unpaid || b.balAmt), balAll = sumOf(all, 'balAmt');
    $('buyersNotCo').textContent = money2(sumOf(notCo, 'unpaidAmt') + balAll);
    $('buyersNotCoSub').textContent = sumLine(notCo.length, sumOf(notCo, 'unpaid')) + (balAll ? ` · incl. ${money2(balAll)} COD short` : '');
    $('buyersAllSub').textContent = sumLine(active.length, totalItems);
    const lost = all.filter((b) => b.jj);
    if ($('buyersLost')) { $('buyersLost').textContent = money2(sumOf(lost, 'lostAmt')); $('buyersLostSub').textContent = sumLine(lost.length, sumOf(lost, 'jj')); }
  }
  const clock = BUYERS.at ? new Date(BUYERS.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '';
  $('buyersStatus').textContent = BUYERS.loading && !BUYERS.at ? 'Reading the daily tab…'
    : BUYERS.error ? BUYERS.error
      : BUYERS.at ? `Tab ${BUYERS.tab} · ${plural(BUYERS.rows.length, 'row')} · read ${clock}${BUYERS.loading ? ' · reading again…' : ''}. Click a buyer's box to open the invoice.` : '';
  // Box colour: green = everything paid, amber = part paid, grey = JJ only; unpaid boxes stay as they are.
  // Checked out (order number for everything mined) = violet box, whether paid, COD or still waiting.
  const look = (b) => (b.jj && b.jj === b.items ? ['bcJj', 'JJ']
    : b.co && !b.unpaid ? ['bcCo', b.paid && b.paid === b.items - b.jj ? '✓ CO · PAID' : b.cod ? 'CO · COD PENDING' : 'CHECKED OUT']
    : !b.unpaid && b.paid ? ['bcPaid', '✓ PAID']
      : b.unpaid && b.paid ? ['bcPart', `${b.unpaid} UNPAID`]
        : !b.unpaid && b.waiting ? ['bcWait', 'CHECKED OUT']
          : ['', b.unpaid ? `${b.unpaid} UNPAID` : '']);
  body.replaceChildren(...(list.length ? list.map((b) => { const [cls, badge] = look(b); return el('button', { class: `buyerCard ${cls}`, type: 'button', title: `Open the invoice for @${b.username}`, onclick: () => openQuickInvoice(b) },
    el('div', { class: 'bcTop' },
      el('span', { class: 'bcAva', text: (b.username.replace(/[^a-z0-9]/gi, '')[0] || '?').toUpperCase() }),
      badge ? el('span', { class: 'bcUnpaid', text: badge }) : null),
    el('div', { class: 'bcWho' },
      el('span', { class: 'bcUser', text: `@${b.username}` }),
      el('div', { class: 'bcName', text: b.name && handleKey(b.name) !== b.key ? b.name : '' })),
    el('div', { class: 'bcStats' },
      // JJ / CANCELLED filter on: the card shows only the lost part (its items and their price), so the cards add up to the box.
      lostView ? el('div', { class: 'bcStat' }, el('b', { text: String(b.jj) }), el('small', { text: `${b.jj === 1 ? 'item' : 'items'} ${lostWord(b, cls)}` }))
        : el('div', { class: 'bcStat' }, el('b', { text: String(b.items) }), el('small', { text: b.items === 1 ? 'item mined' : 'items mined' })),
      lostView ? el('div', { class: 'bcStat amt' }, el('b', { text: peso(Math.round(b.lostAmt * 100) / 100) }), el('small', { text: 'not sold' }))
        : el('div', { class: 'bcStat amt' }, el('b', { text: peso(Math.round(b.amount * 100) / 100) }), el('small', { text: 'total amount' }))),
    buyerEngage(b) ? el('div', { class: 'bcEng', title: 'Recorded from the TikTok live. TikTok does not send every like on a busy live, so the real taptap can be higher.' },
      el('span', { text: `❤ ${eng(b, 0).toLocaleString('en-US')} ${eng(b, 0) === 1 ? 'tap' : 'taps'}` }),
      el('span', { text: `↗ ${plural(eng(b, 1), 'share')}` }),
      eng(b, 2) ? el('span', { text: `🔁 ${plural(eng(b, 2), 'repost')}` }) : null) : null,
    el('div', { class: 'bcBar', title: `${b.paid} of ${b.items} paid` }, el('i', { style: `width:${b.items ? Math.round(b.paid / b.items * 100) : 0}%` })),
    el('div', { class: 'bcFoot' }, el('span', { text: lostView ? `${b.jj} ${lostWord(b, cls)}` : `${b.paid} of ${b.items} paid${b.cod ? ` · ${b.cod} COD pending` : ''}` }), el('span', { class: 'bcHint', text: 'Open invoice →' })),
  ); }) : [el('div', { class: 'buyersEmpty', text: all.length ? (BUYERS.filter ? 'No buyer in this group. Click the box again to show everyone.' : 'No buyer matches your search.') : 'No mined items in this tab yet.' })]));
}
function fillBuyersTabs() {
  const pick = $('buyersTab');
  const tabs = dashTabs();
  const keep = pick.value;
  if (pick.dataset.key !== tabs.join(',')) {
    pick.dataset.key = tabs.join(',');
    pick.replaceChildren(...tabs.map((t, i) => el('option', { value: t, text: i === 0 ? `${t} (this live day)` : t })));
  }
  pick.value = keep && tabs.includes(keep) ? keep : tabs[0];
}
async function loadBuyers() {
  fillBuyersTabs();
  const id = sheetId();
  const tab = $('buyersTab').value;
  const turn = ++BUYERS.turn;
  if (!id) { Object.assign(BUYERS, { tab, rows: [], loading: false, error: 'Add the Google Sheet link in Settings → Live Connection first.', at: 0 }); renderBuyers(); return; }
  if (BUYERS.tab !== tab) Object.assign(BUYERS, { rows: [], at: 0, engage: null }); // another tab picked: do not show the old tab's buyers
  Object.assign(BUYERS, { tab, loading: true });
  renderBuyers();
  const engageRead = loadEngage(tab);
  const readAt = Date.now();
  try {
    const response = await fetch(`/api/sheet/day?id=${encodeURIComponent(id)}&tab=${encodeURIComponent(tab)}`);
    const data = await response.json();
    const users = await engageRead;
    if (turn !== BUYERS.turn) return;
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    BUYERS.engage = users;
    Object.assign(BUYERS, { tab, rows: data.found ? data.rows : [], loading: false, error: data.found ? '' : `There is no tab ${tab} in the sheet yet.`, at: Date.now() });
    minedSet(tab, BUYERS.rows, readAt);
  } catch (err) {
    if (turn !== BUYERS.turn) return;
    Object.assign(BUYERS, { loading: false, error: `${oldServerHint(err)} (showing the last list)` }); // the last good list stays on screen
  }
  renderBuyers();
}
/** After each print the sheet is written a moment later, so read it again shortly after. */
function scheduleBuyersReload() {
  if (typeof BUYERS === 'undefined' || !BUYERS || !$('buyersBody')) return;
  clearTimeout(BUYERS.timer);
  BUYERS.timer = setTimeout(() => loadBuyers(), 6000);
}
/* ---------- One invoice window: a buyer card, the Invoice buttons and the dashboards all open it ---------- */
// Everything the buyer mined in one live, what is already paid and what is left (with the unpaid items of earlier lives),
// ready to copy. The search on top picks any buyer; "More options" has the live day, a payment typed by hand and all buyers.
var QI = { key: '', username: '', name: '' };
/* The live being billed: the daily tab of the LIVE PIN DASHBOARD (BUYERS), or this when another day or the printed stickers are picked. */
var QIDAY = { tab: '', rows: [], at: 0, loading: false, error: '', stickers: false, turn: 0 };
const qiDay = () => (QIDAY.tab ? QIDAY : BUYERS);
/** This app's printed stickers of one live as sheet rows, for a shop without a sheet. Reprints are left out: an item is billed once. */
function stickerRows(tab) {
  return ledger.filter((r) => !r.reprint && !r.cancel && Date.now() - ledgerTime(r) < 100 * 86400e3 && liveTabFor(new Date(ledgerTime(r))) === tab).reverse().map((r) => {
    // Older stickers did not save PF: a comment with "PF" (such as "100 PF") still counts as PF.
    const pf = r.pf ?? isPfComment(r.comment), printed = Number(r.price || 0), items = r.quantity || 1;
    // A sticker printed at ₱0: the price comes from the comment (such as "100" or "L180") when it can. A FREE code stays free.
    const typed = !printed && !isFreeComment(r.comment) ? Number(commentPrice(String(r.comment || ''), 0)) || 0 : 0;
    const off = !pf ? 0 : typed ? pfDiscount(typed) || 0 : r.pfDiscount === undefined ? guessPfOff(printed) : Number(r.pfDiscount) || 0;
    const price = typed || (pf && off ? Number(r.codPrice) || printed + off : printed);
    return { username: String(r.username || '').replace(/^@+/, ''), name: r.displayName || '', items, amount: price * items, total: price * items, deduction: off < price ? off * items : 0, dp: 0, order: '', source: '', mop: pf ? 'PF' : '', paid: '', done: '' };
  });
}
/** Everyone the window can open: the buyers of this live, and with "earlier lives" ticked also who still owes from before. */
function qiBuyers() {
  const map = new Map();
  const add = (username, name) => {
    const key = handleKey(username);
    if (!key) return;
    const b = map.get(key) || { key, username: String(username).replace(/^@+/, ''), name: '' };
    if (name && !b.name) b.name = name;
    map.set(key, b);
  };
  for (const r of qiDay().rows) if (dashStatus(r) !== 'cancelled') add(r.username || r.name, r.name);
  if ($('qiEarlier').checked && !UNPAID.error) for (const r of UNPAID.rows) add(r.username, r.name);
  return [...map.values()];
}
function quickInvoice(who = QI) {
  const key = who.key, day = qiDay();
  const rows = day.rows.filter((r) => handleKey(r.username || r.name) === key && dashStatus(r) !== 'cancelled');
  const billed = [], paid = [], due = [], free = [], codCo = [];
  let skipped = 0, dp = 0, dpToday = 0;
  let fullOwed = 0, pfOwed = 0; // everything still to pay: all as COD (full price), and all as PF (each live's own less)
  const dpByTab = new Map(); // earlier lives: DP per daily tab, so each day shows its own balance
  // PF tick box: "less per item" on the PF items. Per price, the buyer's PF count says how many are PF
  // (all of them unless changed); the rest are COD. Items that already have a PF discount are left alone.
  // The less is the one of each live (pfDays): Price Setup in that live, or the amount typed in the box. Blank = no less.
  const pfSt = qiPfStore(), pfOn = Boolean((pfSt.buyers || {})[key]);
  const lessOf = (price) => pfDayLess(day.tab, price);
  // All PF: every item is PF. May COD at PF: the per-price PF counts below decide.
  const pfWant = (pfSt.mix || {})[key] ? ((pfSt.counts || {})[key] || {}) : {};
  const pfLeft = new Map(), pfGroups = new Map(), nlLeft = new Map();
  const pfCnt = (pfSt.counts || {})[key] || {};
  const pfSplit = (e) => {
    if (!pfOn || (e.off > 0 && e.ded > 0)) return [e];
    const less = lessOf(e.price);
    pfGroups.set(e.price, (pfGroups.get(e.price) || 0) + e.qty);
    if (!pfLeft.has(e.price)) pfLeft.set(e.price, pfWant[e.price] ?? Infinity);
    const k = Math.min(pfLeft.get(e.price), e.qty);
    pfLeft.set(e.price, pfLeft.get(e.price) - k);
    // "PF, no less" boxes (key "nl<price>", set by hand, both modes): of the PF items, how many get no less.
    if (!nlLeft.has(e.price)) nlLeft.set(e.price, Number(pfCnt['nl' + e.price]) || 0);
    const n = less ? Math.min(nlLeft.get(e.price), k) : 0;
    nlLeft.set(e.price, nlLeft.get(e.price) - n);
    const parts = [];
    if (n > 0) parts.push({ ...e, qty: n, pf: true, off: 0 });
    if (k - n > 0) parts.push({ ...e, qty: k - n, pf: true, off: less });
    if (e.qty - k > 0) parts.push({ ...e, qty: e.qty - k, pf: false, cod: true, off: 0 });
    return parts;
  };
  for (const r of rows) {
    const st = dashStatus(r);
    if (st === 'jj' || st === 'rts') { skipped += Math.max(1, Number(r.items) || 1); continue; }
    if (st === 'free') { free.push(sheetInvoiceEntry(r, day.tab)); continue; } // giveaway: shown, not billed, not paid
    const raw = sheetInvoiceEntry(r, day.tab), parts = pfSplit(raw);
    billed.push(...parts);
    const toPay = (st === 'unpaid' || checkedOutToPay(r) || (typeof personalToPay === 'function' && personalToPay(r))) && paidBlank(r.paid);
    // Checked out as COD (order number + MOP COD) is not paid yet, even with PAID = YES: the rider collects it.
    // Once TikTok has settled the order (its ORDER ID is in an uploaded TikTok report), it counts as paid.
    const codOut = !toPay && /\bCOD\b/i.test(r.mop || '') && /^\d{6,}$/.test(String(r.order || '').replace(/\s/g, '')) && codSettleState(r) !== 'settled';
    const sp = codOut && codDpSplit(r);
    if (sp && sp.bal > 0) { const e = sheetInvoiceEntry(r, day.tab); codCo.push({ ...e, price: sp.cod / e.qty, off: 0 }); due.push({ ...e, price: sp.bal / e.qty, off: 0, cod: false }); fullOwed += sp.bal; pfOwed += sp.bal; }
    else {
      (toPay ? due : codOut ? codCo : paid).push(...parts);
      if (toPay) { fullOwed += raw.qty * raw.price; pfOwed += raw.qty * (raw.price - (raw.off || raw.ded || lessOf(raw.price))); }
    }
    if (toPay && r.dp > 0) { dp += r.dp; dpToday += r.dp; }
  }
  const earlier = [];
  const oldItems = [];
  if ($('qiEarlier').checked && !UNPAID.error) {
    for (const row of UNPAID.rows) {
      if (row.tab === day.tab || handleKey(row.username) !== key) continue;
      // PF, with the less that was set in that live (no less when none was); the "Earlier lives" boxes can change it.
      // A PF less already in the sheet: full price and its own less, never taken off twice. A row with another
      // deduction, or read by an older server (no "ded"), stays at the price as read.
      const e = { qty: row.items || 1, price: row.price, pf: true, off: 0, tab: row.tab, date: row.date };
      if (row.dedPf) Object.assign(e, { price: Math.round((row.price + row.ded) * 100) / 100, off: row.ded, locked: true });
      else if (row.ded !== 0) e.locked = true;
      oldItems.push(e);
      fullOwed += e.qty * e.price; pfOwed += e.qty * (e.price - (e.locked ? e.off : pfDayLess(e.tab, e.price)));
      if (row.dp > 0) { dp += row.dp; dpByTab.set(row.tab, (dpByTab.get(row.tab) || 0) + row.dp); }
    }
  }
  // Typed by hand in More options: it replaces what the sheet and the GCASH tab say.
  const typedPay = String(INV_DP[key] ?? '').trim(), dpSheet = dp;
  if (typedPay !== '') { dp = dpToday = Math.max(0, Number(typedPay) || 0); dpByTab.clear(); }
  const old = pfOldSplit(oldItems, pfOn ? lessOf(Infinity) || 10 : 0, pfCnt, !!(pfSt.mix || {})[key]);
  earlier.push(...old.items);
  const sum = (list) => list.reduce((s, e) => s + e.qty * (e.price - (e.off || 0)), 0);
  const count = (list) => list.reduce((s, e) => s + e.qty, 0);
  const total = sum(billed), paidSum = sum(paid), codSum = sum(codCo), earlierSum = sum(earlier);
  const owed = sum(due) + earlierSum;
  const dpOff = Math.min(owed, dp);
  // Payments in the GCASH tab that the daily tab does not show yet (PAID and DP still empty).
  const oldTabs = earlier.map((e) => e.tab).filter((x) => GCPAY.days.has(x)).sort((a, b) => GCPAY.days.get(a) - GCPAY.days.get(b));
  const gcFound = gcashUnused(key, day.tab, rows, oldTabs[0]);
  const gc = typedPay === '' ? gcFound : { total: 0, list: [], others: [], before: [] };
  const gcOff = Math.min(owed - dpOff, gc.total);
  const balance = Math.round((owed - dpOff - gcOff) * 100) / 100;
  const name = who.name && handleKey(who.name) !== key ? ` (${who.name})` : '';
  // The date of this live, from the daily tab name (DDMM), such as "December 6".
  const liveDate = /^\d{4}$/.test(day.tab) ? new Date(2000, Number(day.tab.slice(2)) - 1, Number(day.tab.slice(0, 2))).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : day.tab;
  // Items mined: this live, plus the unpaid items of earlier lives when they are added.
  const todayItems = count(billed) + count(free) + skipped;
  const earlierItems = count(earlier);
  const allItems = todayItems + earlierItems;
  const out = [`@${who.username}${name}`, earlierItems ? `Items mined: ${allItems}` : `Items mined: ${todayItems}`, ''];
  // FREE items sit in this live's list ("1 item x P99 = FREE"), not counted in any total.
  if (billed.length) out.push(`${liveDate}:`, ...priceLines(billed, free).map((l) => `  ${l}`), `${earlier.length ? 'Subtotal' : 'TOTAL'}: ${peso(total)}`);
  else if (free.length) out.push(`${liveDate}:`, ...freeLines(free).map((l) => `  ${l}`));
  else if (!earlier.length) out.push('No items in this live.');
  if (paidSum > 0) out.push(`Paid: -${peso(paidSum)} (${itemsWord(count(paid))})`);
  if (codSum > 0) out.push(`Checked out (COD, pay the rider): -${peso(codSum)} (${itemsWord(count(codCo))})`);
  if (skipped) out.push(`Not billed (JJ / RTS): ${itemsWord(skipped)}`);
  // With a downpayment (DP column), every day shows its own DP and balance: "Payment received" under the day it was
  // paid for, then "Balance" (this live) or "Balance from <date>" (earlier live). Without DP: as before.
  const dpMode = dpOff > 0;
  let dpShown = 0;
  const bigDps = [];
  const noLessTag = (list) => (pfOn && list.length && list.every((e) => !e.cod && !e.off) ? ' (PF, no less)' : '');
  if (earlier.length) {
    if (out.at(-1) !== '') out.push('');
    const days = [...new Set(earlier.map((e) => e.tab))].sort((a, b) => (b.slice(2) + b.slice(0, 2)).localeCompare(a.slice(2) + a.slice(0, 2)));
    for (const tab of days) {
      const list = earlier.filter((e) => e.tab === tab);
      const label = list[0].date || tab;
      // An earlier day with a DP shows only what is left ("Balance from December 17: P28"): that DP is often
      // typed by the seller just to leave the right balance, so its amount is not shown to the buyer.
      // A DP bigger than that day's items is a real payment that also covers the other days: the items stay in the list
      // and the whole payment comes off at the end, with its date.
      const bigDp = (dpByTab.get(tab) || 0) - sum(list) > 0.005 ? dpByTab.get(tab) : 0;
      if (bigDp) bigDps.push({ label, amount: bigDp });
      const dayDp = dpMode && !bigDp ? Math.min(sum(list), dpByTab.get(tab) || 0) : 0;
      dpShown += dayDp;
      if (dayDp > 0) { out.push(`Balance from ${label}: ${peso(sum(list) - dayDp)}`); continue; }
      out.push(`${label}:`, ...priceLines(list).map((l) => `  ${l}`));
      if (dpMode) out.push(`Balance from ${label}: ${peso(sum(list))}${noLessTag(list)}`);
    }
    if (!dpMode) out.push(`${billed.length || free.length ? 'Subtotal' : 'TOTAL'}: ${peso(earlierSum)}${noLessTag(earlier)}`);
  }
  if (!dpMode && dpOff > 0) out.push(`Payment received: -${peso(dpOff)}`);
  // This live's payment comes off once, after the total of everything still owed (Dec 22 layout):
  // "Total balance: P206", "Payment received (December 22): -P127". No payment on this live: straight to BALANCE TO PAY.
  if (dpMode && dpOff - dpShown > 0.005) out.push('', `Total balance: ${peso(balance + gcOff + dpOff - dpShown)}`, ...dpLines(key, bigDps, tabDateText(day.tab), dpToday, dpOff - dpShown));
  else if (gcOff > 0 && Math.abs(owed - dpShown - total) > 0.005) out.push('', `Total balance: ${peso(balance + gcOff)}`);
  if (gcOff > 0) out.push(...gcashLines(gc.list, gcOff));
  const owedAll = [...due, ...earlier];
  const codDue = owedAll.filter((e) => e.cod), pfDue = owedAll.filter((e) => !e.cod);
  if (codDue.length && pfDue.length) {
    // A GCASH payment bigger than the PF items also covers part of the COD ones.
    const pfLeftToPay = sum(pfDue) - dpOff - gcOff, gcOver = gcOff > 0 ? Math.max(0, -pfLeftToPay) : 0;
    out.push('', `PF (send payment): ${peso(pfLeftToPay + gcOver)} (${itemsWord(count(pfDue))})`, `COD (check out on TikTok): ${peso(sum(codDue) - gcOver)} (${itemsWord(count(codDue))})`);
  }
  // Both ways to pay, so the buyer can choose: PF with each live's own less, COD at the full price. Not when the PF / COD items are already split.
  const left = (owedNow) => Math.max(0, Math.round((owedNow - dp - gc.total) * 100) / 100);
  if ($('qiBoth').checked && balance > 0 && !(codDue.length && pfDue.length)) out.push('', 'BALANCE TO PAY:', `If PF (GCash): ${peso(pfOn ? balance : left(pfOwed))}${!pfOn && balance - left(pfOwed) > 0.005 ? ` (less ${peso(balance - left(pfOwed))})` : ''}`, `If COD: ${peso(left(fullOwed))}`);
  else out.push('', `BALANCE TO PAY: ${peso(balance)}`);
  if (balance <= 0 && billed.length) out.push(codSum > 0 && paidSum + gcOff <= 0 ? 'All checked out (COD). Please pay the rider on delivery. Thank you!'
    : codSum > 0 ? 'All paid or checked out (COD). Thank you!' : 'Fully paid. Thank you!');
  if (pfSt.proof) {
    const proofs = ledger.filter((r) => r.proofUrl && !r.reprint && !r.cancel && handleKey(r.username) === key && Date.now() - ledgerTime(r) < 100 * 86400e3 && liveTabFor(new Date(ledgerTime(r))) === day.tab).map((r) => r.proofUrl);
    if (proofs.length) out.push('', 'Proof photos:', ...proofs);
  }
  // Estimated TikTok fees if every billed item (this live + earlier unpaid when added) checks out as COD.
  // For the seller only: shown under the invoice box, not put in the copied text.
  const codFees = qiCodFees([...billed, ...earlier]);
  return { text: out.join('\n'), items: allItems, balance, paidSum, received: Math.round((paidSum + gcOff + dpOff - dpShown) * 100) / 100, gc, gcOff, typedPay, foundPay: Math.round((dpSheet + gcFound.total) * 100) / 100, hasEarlier: earlier.length > 0, codSum, pfOn, pfLessOf: lessOf, pfGroups, old, pfCounts: pfWant, nlCounts: pfCnt, codFees };
}
/** TikTok fees per COD order (1 piece per order, ₱0 buyer shipping), with the rates of Bales → Calculator. */
function qiFeeRates() {
  const def = { comm: 7.3, svc: 5.5, grow: 1.5, txn: 2.24, proc: 0 };
  const c = S.baleCfg && S.baleCfg.ft ? S.baleCfg : null;
  const r = { ...def, ...((c && c.rates) || {}) };
  if (c && !c.procFeeNov2026 && Number(r.proc) === 5) r.proc = 0; // no order processing fee since Nov 1, 2026
  const n = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  return { comm: n(r.comm) / 100, svc: n(r.svc) / 100, grow: n(r.grow) / 100, txn: n(r.txn) / 100, proc: n(r.proc) };
}
function qiCodFees(list) {
  // Like TikTok: one checkout with all the items. Commission, shipping service and seller growth are on the
  // price before TikTok's own vouchers (platform discounts do not lower them); the transaction fee is also
  // on that price (plus the buyer's shipping fee, not known here). Rounded once per order, then shared out
  // per price by weight (line amount / order amount).
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  const s = qiFeeRates();
  const byPrice = new Map();
  for (const e of list) if (e.price > 0) byPrice.set(e.price, (byPrice.get(e.price) || 0) + e.qty);
  const lines = [...byPrice].sort((x, y) => y[0] - x[0]).map(([price, qty]) => ({ price, qty, sales: price * qty }));
  const sales = lines.reduce((t, x) => t + x.sales, 0);
  const parts = sales > 0 ? { comm: r2(sales * s.comm), svc: r2(sales * s.svc), grow: r2(sales * s.grow), txn: r2(sales * s.txn), proc: r2(s.proc) } : { comm: 0, svc: 0, grow: 0, txn: 0, proc: 0 };
  const fees = r2(parts.comm + parts.svc + parts.grow + parts.txn + parts.proc);
  let left = fees;
  const rows = lines.map((x, i) => {
    const share = i === lines.length - 1 ? r2(left) : r2(fees * x.sales / sales);
    left = r2(left - share);
    return { ...x, weight: sales ? x.sales / sales : 0, fees: share, each: r2(share / x.qty) };
  });
  return { rows, items: lines.reduce((t, x) => t + x.qty, 0), sales, fees, parts, net: r2(sales - fees), pct: s.comm + s.svc + s.grow + s.txn, txnPct: s.txn, proc: s.proc };
}
function renderQiFees(f) {
  const box = $('qiFees');
  if (!box) return;
  box.hidden = !f.items;
  if (!f.items) return;
  const p2 = (n) => money(Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const pc = (n) => `${(n * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
  const rate = `${pc(f.pct)}${f.proc ? ` + ${p2(f.proc)}/order` : ''}`;
  box.replaceChildren(
    el('div', { class: 'qiFeesHead' }, el('b', { text: 'ESTIMATED TIKTOK FEES' }), el('span', { class: 'dim tiny', text: `if all ${itemsWord(f.items)} check out as COD in one order` })),
    ...f.rows.map((x) => el('div', { class: 'qiFeeRow' }, el('span', { text: `${x.qty} × ${peso(x.price)} = ${peso(x.sales)}` }), el('span', { class: 'dim tiny', text: `${pc(x.weight)} · ${p2(x.each)} each` }), el('b', { text: `−${p2(x.fees)}` }))),
    el('div', { class: 'qiFeeRow sum' }, el('span', { text: 'Total TikTok fees' }), el('span', { class: 'dim tiny', text: `${rate} of ${peso(f.sales)}` }), el('b', { class: 'neg', text: `−${p2(f.fees)}` })),
    el('div', { class: 'qiFeeRow sum' }, el('span', { text: 'You get (after fees)' }), el('span'), el('b', { class: 'pos', text: p2(f.net) })),
    el('p', { class: 'dim tiny', text: `For you only, not in the copied invoice. Commission ${p2(f.parts.comm)}, shipping service ${p2(f.parts.svc)}, seller growth ${p2(f.parts.grow)}, transaction ${p2(f.parts.txn)}${f.parts.proc ? `, processing ${p2(f.parts.proc)}` : ''} (rates from Bales → Calculator). TikTok vouchers do not lower the fees or your earnings. The buyer's shipping fee adds ${pc(f.txnPct)} more; TikTok's "Estimated earnings" also adds that shipping fee back, but it goes to the courier. Before RTS and extra shipping.` }));
}
/** The per-price PF cards of an invoice (this app and the phone page). save(key, value) gets undefined for "as usual". */
function pfCards(box, o, save) {
  const cards = [];
  const group = (map, old) => [...map].sort((x, y) => y[0] - x[0]).map(([price, qty]) => {
    const k = (old ? 'old' : '') + price, nk = (old ? 'oldnl' : 'nl') + price;
    const pfN = o.mix ? Math.min(qty, o.want[k] ?? qty) : qty;
    const c = { price, qty, inputs: [] };
    if (o.mix) c.inputs.push({ k, label: 'PF', max: qty, val: pfN, def: qty });
    if (old ? o.on : o.on && o.lessOf(price)) c.inputs.push({ k: nk, label: 'no less', max: qty, val: old ? o.old.nl.get(price) : Math.min(pfN, Number(o.want[nk]) || 0), def: old ? o.old.nlDef.get(price) : 0 });
    if (!c.inputs.length) return null; // no less in this live and all PF: nothing to pick
    cards.push(c);
    return c;
  }).filter(Boolean);
  const now = group(o.now, false), old = group(o.old.groups || new Map(), true);
  box.hidden = !cards.length;
  box.pfState = Object.fromEntries(cards.flatMap((c) => c.inputs).map((i) => [i.k, i]));
  const sig = JSON.stringify([o.key, o.mix, o.on, ...[now, old].map((g) => g.map((c) => [c.price, c.qty, c.inputs.length]))]);
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    const card = (c) => el('div', { class: o.cls }, el('b', { text: peso(c.price) }), ...c.inputs.flatMap((i) => {
      const inp = el('input', { type: 'number', min: '0', max: String(i.max), step: '1', inputmode: 'numeric', 'data-pfk': i.k, 'aria-label': `${i.label}: items at ${peso(c.price)}` });
      inp.addEventListener('input', () => {
        if (inp.value === '') return;
        const v = Math.max(0, Math.min(i.max, Math.floor(Number(inp.value) || 0)));
        save(i.k, v === box.pfState[i.k].def ? undefined : v);
      });
      inp.addEventListener('blur', () => { inp.value = String(box.pfState[i.k]?.val ?? ''); });
      return [el('span', { class: 'dim tiny', text: i.label }), inp];
    }), el('span', { class: 'dim tiny', text: `of ${c.qty}` }));
    const note = (text) => el('span', { class: 'dim tiny', text });
    box.replaceChildren(note([o.mix && 'PF = how many pay first (the rest are COD).', cards.some((c) => c.inputs.some((i) => i.label === 'no less')) && 'No less = PF items without the less.'].filter(Boolean).join(' ')),
      ...(now.length ? [note('This live:'), ...now.map(card)] : []),
      ...(old.length ? [note('Earlier lives (the less set in that live, unless you change it):'), ...old.map(card)] : []));
  }
  // The box being typed in is left alone; the others follow (fewer PF items = fewer without less).
  for (const inp of box.querySelectorAll('[data-pfk]')) if (inp !== document.activeElement) inp.value = String(box.pfState[inp.dataset.pfk].val);
}
/** What is still being read for the first time. Until then the amount can be too high or too low, so nothing can be copied. */
function qiWaiting() {
  if (qiDay().loading && !qiDay().at) return 'Reading the daily tab…';
  if ($('qiEarlier').checked && !UNPAID.at && !UNPAID.error) return 'Reading earlier lives…';
  if (GCPAY.tab !== qiDay().tab) return 'Checking payments…';
  return '';
}
/** Draws the window: the search, the picked buyer (none yet: only the search) and the open options. */
function renderQuickInvoice() {
  const wait = qiWaiting(), day = tabDateText(qiDay().tab);
  if (QI.key && !QI.name) QI.name = qiBuyers().find((b) => b.key === QI.key)?.name || '';
  $('qiTitle').textContent = QI.key ? `Invoice: @${QI.username}` : 'Invoice';
  $('qiSub').textContent = QI.key ? [QI.name && handleKey(QI.name) !== QI.key ? QI.name : '', day && `Live of ${day}`].filter(Boolean).join(' · ') : 'Pick a buyer, check the amount, then copy and send it.';
  $('qiOne').hidden = !QI.key;
  $('qiCopy').disabled = $('invCopyAll').disabled = Boolean(wait);
  $('qiCopy').disabled ||= !QI.key;
  $('qiCopyText').textContent = (QI.key && wait) || 'Copy Invoice';
  renderQiHits(wait);
  renderQiMore();
  renderInvAll(wait);
  if (!QI.key) {
    $('qiFees').hidden = true;
    $('qiNote').textContent = wait || (qiDay().error ? qiDay().error : '');
    return;
  }
  const r = quickInvoice();
  renderQiPay(r);
  $('qiText').value = r.text;
  renderQiFees(r.codFees);
  // One card per price: "PF" (May COD at PF only; the rest are COD) and "no less" (PF items without the PF less).
  const box = $('qiPfItems');
  const mix = !!(qiPfStore().mix || {})[QI.key];
  $('qiPfMode').hidden = !$('qiPf').checked;
  for (const m of document.getElementsByName('qiPfMode')) m.checked = m.value === (mix ? 'mix' : 'all');
  pfCards(box, { key: QI.key, mix, on: r.pfOn, lessOf: r.pfLessOf, now: r.pfGroups, old: r.old, want: r.nlCounts, cls: 'qiPfItem' }, (k, v) => {
    const st = qiPfStore(); st.counts = st.counts || {}; const mine = st.counts[QI.key] = st.counts[QI.key] || {};
    if (v === undefined) delete mine[k]; else mine[k] = v;
    try { localStorage.setItem(QI_PF_KEY, JSON.stringify(st)); } catch {}
    renderQuickInvoice();
  });
  $('qiStats').replaceChildren(
    el('div', { class: 'qiStat' }, el('b', { text: String(r.items) }), el('small', { text: r.items === 1 ? 'item mined' : 'items mined' })),
    el('div', { class: `qiStat ${r.balance > 0 ? 'due' : 'ok'}` }, el('b', { text: peso(r.balance) }), el('small', { text: 'to pay' })),
    el('div', { class: 'qiStat' }, el('b', { text: peso(r.received) }), el('small', { text: r.codSum > 0 ? `paid · ${peso(r.codSum)} COD pending settlement` : 'paid' })));
  const src = qiDay(), read = src.at ? `, read ${new Date(src.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
  $('qiNote').textContent = $('qiEarlier').checked && UNPAID.loading ? 'Reading earlier lives…'
    : src.error && !src.rows.length ? src.error
      : `${$('qiEarlier').checked && UNPAID.error && sheetId() ? `Earlier lives not added: ${UNPAID.error} ` : ''}From ${src.stickers ? 'the printed stickers of this app' : `daily tab ${src.tab}${read}`}. You can edit the text before copying.${qiGcashNote(r)}`;
}
/** Search results: username, name and what is left to pay. No search and no buyer yet: who still has the most to pay. */
function renderQiHits(wait) {
  const box = $('qiHits'), q = handleKey($('qiSearch').value), SHOW = 6;
  box.hidden = !q && Boolean(QI.key);
  if (box.hidden) return;
  if (wait && !q) { box.replaceChildren(el('p', { class: 'dim tiny', text: wait })); return; }
  const found = qiBuyers().filter((b) => !q || b.key.includes(q) || b.name.toLowerCase().includes(q)).map((b) => ({ b, r: quickInvoice(b) }));
  const first = (x) => (q && x.b.key.startsWith(q) ? 0 : 1);
  const list = found.filter((x) => q || x.r.balance > 0).sort((x, y) => first(x) - first(y) || y.r.balance - x.r.balance || x.b.key.localeCompare(y.b.key));
  const more = list.length - SHOW;
  const head = q ? (list.length ? '' : 'No buyer matches in this live. For someone who paid in another live, pick the day in More options.')
    : list.length ? `${plural(list.length, 'buyer')} still to pay · ${peso(Math.round(list.reduce((t, x) => t + x.r.balance, 0) * 100) / 100)}. Type a name, or click one:` : qiDay().error || 'Nobody has a balance here. 🎉';
  box.replaceChildren(...(head ? [el('p', { class: 'dim tiny', text: head })] : []),
    ...list.slice(0, SHOW).map(({ b, r }) => el('button', { type: 'button', class: 'qiHit', onclick: () => pickQiBuyer(b) },
      el('span', {}, el('b', { text: `@${b.username}` }), el('small', { text: `${b.name && handleKey(b.name) !== b.key ? `${b.name} · ` : ''}${itemsWord(r.items)}` })),
      el('b', { class: r.balance > 0 ? 'due' : 'ok', text: r.balance > 0 ? peso(r.balance) : 'Nothing to pay' }))),
    ...(more > 0 ? [el('p', { class: 'dim tiny', text: q ? `${more} more. Type more letters.` : `${more} more. Type a name, or use Send to all in More options.` })] : []));
}
function pickQiBuyer(b) {
  Object.assign(QI, { key: b.key, username: b.username, name: b.name || '' });
  $('qiSearch').value = '';
  $('qiPfItems').dataset.sig = '';
  $('invAllWrap').hidden = true;
  qiPfLoad();
  renderQuickInvoice();
  $('quickInvModal').querySelector('.sheetBody').scrollTop = 0;
}
/** More options: the live day (a few newest first) and where the items come from. */
function renderQiMore() {
  if ($('qiMoreBox').hidden) return;
  const now = qiDay(), tabs = [...new Set([...dashTabs(), now.tab])].filter(Boolean);
  const open = $('qiDays').dataset.all === '1' || tabs.indexOf(now.tab) >= 5;
  $('qiDays').replaceChildren(...(open ? tabs : tabs.slice(0, 5)).map((t, i) => el('button', { type: 'button', class: `chipBtn sm ${t === now.tab ? 'cyan' : 'quiet'}`, 'aria-pressed': String(t === now.tab), text: `${tabDateText(t).replace(/^(\w{3})\w*/, '$1')}${i ? '' : ' (this live)'}`, onclick: () => setQiDay(t) })),
    ...(open ? [] : [el('button', { type: 'button', class: 'chipBtn sm quiet', text: 'Older days', onclick: () => { $('qiDays').dataset.all = '1'; renderQiMore(); } })]));
  for (const b of $$('#qiFrom button')) b.classList.toggle('active', (b.dataset.from === 'stickers') === Boolean(now.stickers));
  $('qiPay').hidden = !QI.key;
  $('qiProof').checked = Boolean(qiPfStore().proof);
}
/** The payment box: blank = found by the app, a number = typed for this buyer. */
function renderQiPay(r) {
  const box = $('invDp');
  if (document.activeElement !== box) box.value = r.typedPay;
  box.placeholder = String(r.foundPay || 0);
  $('invDpHint').textContent = r.typedPay !== '' ? `Typed by you. Clear the box to use what the app found: ${peso(r.foundPay)}.`
    : r.foundPay > 0 ? `${peso(r.foundPay)} found in the sheet and the GCASH tab, already taken off. Type only if it is different (0 = none).` : 'Nothing found. Type the amount if this buyer already paid a part.';
}
/* ---------- Send to all: every buyer with a balance, one by one ---------- */
// The same invoice as in the window. Send copies one invoice and opens tiktok.com/@username;
// each send is noted so the list shows who already got theirs.
const invAllKey = () => `${qiDay().stickers ? 'invl' : 'inv'}-${qiDay().tab}`;
const qiOwing = () => qiBuyers().map((b) => ({ b, r: quickInvoice(b) })).filter((x) => x.r.balance > 0).sort((x, y) => y.r.balance - x.r.balance);
function renderInvAll(wait = qiWaiting()) {
  if ($('invAllWrap').hidden) return;
  if (wait) { $('invAllHead').textContent = wait; $('invAllList').replaceChildren(); return; }
  const key = invAllKey(), list = qiOwing();
  const sent = list.filter((x) => remindedAt(key, x.b.username)).length;
  $('invAllHead').textContent = list.length ? `${plural(list.length, 'buyer')} with a balance · ${peso(Math.round(list.reduce((t, x) => t + x.r.balance, 0) * 100) / 100)} · ${sent} sent` : 'Nobody has a balance here. 🎉';
  $('invAllList').replaceChildren(...list.map(({ b, r }) => {
    const at = remindedAt(key, b.username);
    return el('li', {},
      el('span', { class: 'bAv', text: b.username.slice(0, 1).toUpperCase() }),
      el('span', { class: 'bWho' }, el('b', { text: `@${b.username}` }), el('small', { text: `${itemsWord(r.items)}${r.hasEarlier ? ' · has earlier unpaid' : ''}${at ? ` · sent ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}` })),
      el('b', { class: 'bAmt', text: peso(r.balance) }),
      el('span', { class: 'bActs' }, tiktokSendLink('Send', at, () => invoiceTapped(b.username, key))(b.username, () => quickInvoice(b).text)));
  }));
  drawIcons();
}
function invoiceTapped(who, key) {
  noteSent(key, who);
  toast('Invoice copied', `In TikTok: tap Message, paste, send to @${who}.`);
  renderInvAll();
}
/** Seller only: where the "Payment received" comes from, and what to check. */
function qiGcashNote(r) {
  if (r.typedPay !== '') return ' The payment is the one typed in More options.';
  if (GCPAY.loading) return ' Checking the GCASH tab…';
  if (GCPAY.tab === qiDay().tab && GCPAY.error) return ` GCASH tab not checked (${GCPAY.error}): a payment not marked in the sheet is not taken off.`;
  const early = r.gc.before.map((p) => `${peso(p.left)} on ${p.d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`).join(', ');
  const twice = Object.values(GCASH.twice).flat().filter((p) => handleKey(p.user) === QI.key).map((p) => ` ${peso(p.amount)} (ref ${p.ref}) is written twice in the GCASH tab and counted once: delete one row there.`).join('');
  const before = twice + (early ? ` Not taken off: ${early}, paid before the live started. If it is for these items, mark them PAID or type it in More options.` : '');
  if (!(r.gc.total > 0)) return before;
  const days = GCPAY.days, other = r.gc.others.filter((x) => !r.hasEarlier || days.get(x) > days.get(qiDay().tab)).map(tabDateText);
  const extra = Math.round((r.gc.total - r.gcOff) * 100) / 100;
  return ` GCASH tab: ${peso(r.gc.total)} received, not marked in the daily tab yet.${extra > 0 ? ` That is ${peso(extra)} more than what is left to pay here.` : ''}${other.length ? ` This buyer also has unpaid items from ${other.join(', ')}: check which items the payment is for.` : ''}${before}`;
}
/** Reads what the invoice needs besides the daily tab: earlier unpaid items, then the GCASH payments. Drawn again as each comes in. */
function qiRead() {
  const tab = qiDay().tab;
  const redraw = () => { if (qiDay().tab === tab && !$('quickInvModal').hidden) renderQuickInvoice(); };
  const pays = () => { const job = loadGcashPaid(tab); redraw(); return job.then(redraw); };
  if ($('qiEarlier').checked) loadUnpaid(Date.now() - UNPAID.at > 2 * 60000).then(() => pays());
  else pays();
  redraw();
}
/** The sheet file of a daily tab: its own month's file, else the sheet in Settings. */
function tabSheetId(tab) {
  const today = liveDayStart(), d = new Date(today.getFullYear(), Number(tab.slice(2)) - 1, Number(tab.slice(0, 2)));
  if (d > today) d.setFullYear(d.getFullYear() - 1);
  const link = typeof monthSheetLink === 'function' ? monthSheetLink(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) : '';
  return link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || sheetId();
}
async function loadQiDay() {
  const turn = ++QIDAY.turn, tab = QIDAY.tab;
  if (QIDAY.stickers) { Object.assign(QIDAY, { rows: stickerRows(tab), at: Date.now(), loading: false, error: '' }); return; }
  QIDAY.loading = true;
  try {
    const response = await fetch(`/api/sheet/day?id=${encodeURIComponent(tabSheetId(tab))}&tab=${encodeURIComponent(tab)}`);
    const data = await response.json();
    if (turn !== QIDAY.turn) return;
    if (!response.ok) throw new Error(data.error || 'Could not read the sheet.');
    Object.assign(QIDAY, { rows: data.found ? data.rows : [], at: Date.now(), loading: false, error: data.found ? '' : `There is no tab ${tab} in the sheet yet.` });
  } catch (err) {
    if (turn === QIDAY.turn) Object.assign(QIDAY, { at: Date.now(), loading: false, error: oldServerHint(err) });
  }
}
/** Bills another live, or the printed stickers of that live. The dashboard's own day needs no second read. */
async function setQiDay(tab, stickers = QIDAY.stickers) {
  QIDAY.turn++;
  Object.assign(QIDAY, { tab: !stickers && tab === BUYERS.tab ? '' : tab, stickers, rows: [], at: 0, loading: false, error: '' });
  if (QIDAY.tab) {
    const job = loadQiDay(), turn = QIDAY.turn;
    renderQuickInvoice();
    await job;
    if (turn !== QIDAY.turn) return;
  }
  if (QI.key) qiPfLoad();
  qiRead();
}
/** A fresh window: the dashboard's day, options closed. Earlier unpaid items are added unless they were unticked before. */
function openQiWindow(b) {
  QIDAY.turn++;
  Object.assign(QIDAY, { tab: '', stickers: false, rows: [], at: 0, loading: false, error: '' });
  UNPAID.since = '';
  $('qiEarlier').checked = S.invIncludeUnpaid !== false;
  $('qiDays').dataset.all = '';
  qiMoreShow(false);
  $('quickInvModal').hidden = false;
  if (b) pickQiBuyer(b);
  else { Object.assign(QI, { key: '', username: '', name: '' }); $('qiSearch').value = ''; }
}
/** From a LIVE PIN DASHBOARD box. */
function openQuickInvoice(b) {
  openQiWindow(b);
  qiRead();
  drawIcons();
}
/** From an Invoice button: that buyer, or only the search when no name is given. month ("2026-10") = every unpaid item from
    that month on (never less than this month and last month); tab = the live to bill, the dashboard's when not given. */
function openInvoice(username, month, tab) {
  openQiWindow(username ? { key: handleKey(username), username: String(username).replace(/^@+/, ''), name: '' } : null);
  if (month) { $('qiEarlier').checked = true; UNPAID.since = month; }
  const day = tab && dashTabs().includes(tab) ? tab : BUYERS.tab || dashTabs()[0];
  setQiDay(day, !sheetId() || (!month && S.invSource === 'ledger'));
  drawIcons();
}
function qiMoreShow(on) {
  $('qiMoreBox').hidden = !on;
  $('qiMore').textContent = on ? 'Fewer options' : 'More options';
  $('qiMore').setAttribute('aria-expanded', String(on));
  if (!on) $('invAllWrap').hidden = true;
}
function openInvAll() {
  qiMoreShow(true);
  $('invAllWrap').hidden = false;
  renderQuickInvoice();
  $('invAllWrap').scrollIntoView({ block: 'nearest' });
}
$('ledgerInvoice').addEventListener('click', () => { openInvoice(); setTimeout(() => $('qiSearch').focus(), 50); });
$('dashInvAll')?.addEventListener('click', () => {
  $('dashModal').hidden = true;
  openInvoice(undefined, DASH.view === 'month' ? monthKey(dashMonthStart()) : undefined);
  openInvAll();
});
$('qiSearch').addEventListener('input', () => renderQiHits(qiWaiting()));
$('qiSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('qiHits').querySelector('.qiHit')?.click(); } });
for (const b of $$('#qiFrom button')) b.addEventListener('click', () => {
  const stickers = b.dataset.from === 'stickers';
  if (!stickers && !sheetId()) { toast('No Google Sheet yet', 'Add the Google Sheet link in Settings → Live Connection first.', 'info'); return; }
  S.invSource = stickers ? 'ledger' : 'sheet';
  saveSettings();
  setQiDay(qiDay().tab, stickers);
});
$('invDp').addEventListener('input', () => {
  const v = $('invDp').value.trim();
  if (v === '') delete INV_DP[QI.key]; else INV_DP[QI.key] = v;
  renderQuickInvoice();
});
$('qiProof').addEventListener('change', () => {
  const st = qiPfStore(); st.proof = $('qiProof').checked ? 1 : 0;
  try { localStorage.setItem(QI_PF_KEY, JSON.stringify(st)); } catch {}
  renderQuickInvoice();
});
$('invAllOpen').addEventListener('click', openInvAll);
$('invAllClose').addEventListener('click', () => { $('invAllWrap').hidden = true; });
$('invCopyAll').addEventListener('click', async () => {
  const list = qiOwing(), text = list.map((x) => x.r.text).join('\n\n— — — — —\n\n');
  if (!list.length) { toast('Nothing to copy', 'Nobody has a balance here.', 'info'); return; }
  try { await navigator.clipboard.writeText(text); } catch { copyNow(text); }
  toast('Copied all invoices', `${plural(list.length, 'buyer')} with a balance.`);
});
$('qiPaidCo').addEventListener('click', () => { $('quickInvModal').hidden = true; openPaidCo(); });
// Read once in the background after the app opens, so the first invoice does not wait for the earlier lives.
setTimeout(() => {
  if (!sheetId() || S.printerConnectionMode === 'demo' || S.invIncludeUnpaid === false || !$('quickInvModal').hidden) return;
  loadUnpaid(false).then(() => { if (BUYERS.tab && $('quickInvModal').hidden) loadGcashPaid(BUYERS.tab); });
}, 45000);
// PF tick box: remembered per buyer. "Less per item": the less of this live (Price Setup in that live, blank = no less);
// an amount typed here is kept for this live only, for every buyer.
const QI_PF_KEY = 'lpp.qiPf';
function qiPfStore() { try { return JSON.parse(localStorage.getItem(QI_PF_KEY)) || {}; } catch { return {}; } }
function qiPfSave() {
  const st = qiPfStore();
  st.buyers = st.buyers || {};
  if ($('qiPf').checked) st.buyers[QI.key] = 1; else delete st.buyers[QI.key];
  try { localStorage.setItem(QI_PF_KEY, JSON.stringify(st)); } catch {}
}
/** An amount typed in the less box: for this live only. Emptied, or the same as Price Setup: back to Price Setup. */
function qiPfType() {
  const tab = qiDay().tab, old = (S.pfDays || {})[tab], typed = $('qiPfLess').value.trim();
  const v = old ? (old.box ? '' : old.v ?? '') : tab === liveTabFor(new Date()) ? String(S.pfDiscounts || '').trim() : '';
  const b = typed === '' ? undefined : String(Math.max(0, Number(typed) || 0));
  setPfDay(tab, { v, at: old ? old.at : Date.now(), ...(b !== undefined && b !== (v || '0') ? { b } : {}) });
}
function qiPfLoad() {
  const st = qiPfStore();
  $('qiPf').checked = !!(st.buyers && st.buyers[QI.key]);
  $('qiPfLess').disabled = !$('qiPf').checked;
  const v = pfDaySetting(qiDay().tab) ?? '';
  $('qiPfLess').value = v === '' ? '0' : /^\d+(\.\d+)?$/.test(v) ? v : ''; // a discount by price (200-299=20): empty box
  qiPfHint();
}
/** Next to the box: where the less of this live comes from. */
function qiPfHint() {
  const d = (S.pfDays || {})[qiDay().tab], v = pfDaySetting(qiDay().tab), box = $('qiPfLess').closest('.qiPfRow')?.lastElementChild;
  if (box) box.textContent = `per item · ${pfDayTyped(d) !== undefined ? 'typed for this live' : v === undefined ? 'no less saved for this live' : v === '' ? 'no PF discount set in this live' : /^\d+$/.test(v) ? 'from Price Setup in this live' : `Price Setup in this live: ${v}`}`;
}
$('qiPf').addEventListener('change', () => { $('qiPfLess').disabled = !$('qiPf').checked; qiPfSave(); renderQuickInvoice(); });
$('qiPfLess').addEventListener('input', () => { qiPfType(); qiPfHint(); renderQuickInvoice(); });
$('qiPfLess').addEventListener('blur', qiPfLoad);
for (const r of document.getElementsByName('qiPfMode')) r.addEventListener('change', () => {
  const st = qiPfStore(); st.mix = st.mix || {};
  if (r.value === 'mix' && r.checked) st.mix[QI.key] = 1; else delete st.mix[QI.key];
  try { localStorage.setItem(QI_PF_KEY, JSON.stringify(st)); } catch {}
  $('qiPfItems').dataset.sig = '';
  renderQuickInvoice();
});
// Show both amounts: on unless turned off, remembered for every buyer.
$('qiBoth').checked = !qiPfStore().one;
$('qiBoth').addEventListener('change', () => {
  const st = qiPfStore(); st.one = $('qiBoth').checked ? 0 : 1;
  try { localStorage.setItem(QI_PF_KEY, JSON.stringify(st)); } catch {}
  renderQuickInvoice();
});
// Earlier lives: on unless turned off, remembered for every buyer.
$('qiEarlier').addEventListener('change', () => {
  S.invIncludeUnpaid = $('qiEarlier').checked;
  saveSettings();
  qiRead();
});
$('qiCopy').addEventListener('click', async () => {
  const text = $('qiText').value;
  if (!text.trim()) return;
  try { await navigator.clipboard.writeText(text); }
  catch { $('qiText').select(); document.execCommand('copy'); }
  toast('Copied the invoice', `Paste it in @${QI.username}'s chat and send.`);
});
$('qiMore').addEventListener('click', () => { qiMoreShow($('qiMoreBox').hidden); renderQuickInvoice(); if (!$('qiMoreBox').hidden) $('qiMoreBox').scrollIntoView({ block: 'nearest' }); });
// Refresh: read the buyer's daily tab again (and earlier lives, when ticked), then rebuild the invoice.
$('qiRefresh').addEventListener('click', async () => {
  const btn = $('qiRefresh');
  if (btn.disabled) return;
  btn.disabled = true;
  $('qiNote').textContent = 'Reading the sheet again…';
  try {
    await (QIDAY.tab ? loadQiDay() : loadBuyers());
    if ($('qiEarlier').checked) await loadUnpaid(true);
    await loadGcashPaid(qiDay().tab, true);
  } finally {
    btn.disabled = false;
    renderQuickInvoice();
    if (qiDay().error) $('qiNote').textContent = `Could not refresh: ${qiDay().error}`;
  }
});
$('buyersSearch').addEventListener('input', renderBuyers);
$('buyersSort').addEventListener('change', renderBuyers);
for (const box of $$('.buyersSum [data-bfilter]')) {
  box.addEventListener('click', () => { const f = box.dataset.bfilter; BUYERS.filter = f === 'all' || BUYERS.filter === f ? '' : f; renderBuyers(); });
}
$('buyersTab').addEventListener('change', () => loadBuyers());
$('buyersReload').addEventListener('click', () => loadBuyers());
$('buyersInvoice').addEventListener('click', () => $('ledgerInvoice').click());
$('buyersPaidCo').addEventListener('click', () => $('ledgerPaidCo').click());
setInterval(() => { if (!document.hidden) loadBuyers(); }, 45000);
fillBuyersTabs();
renderBuyers();
loadBuyers();
/* ---------- GCASH tab -> daily tab: a full, exact payment is marked by itself (MOP = GCASH, PAID = YES) ---------- */
// For rows with no ORDER ID yet, such as PF. ORDER ID and DONE CO stay empty: the buyer has not checked out. Rows with an
// ORDER ID are left to the To Ship check. A payment that is short, too much, or could be for another live is only listed.
const GCAUTO_DAYS = 4; // the lives looked at: today's and the 3 days before
var GCAUTO = { sig: '', busy: false, tries: 0, stop: '', marked: [], check: [] };
const gcashCents = (n) => Math.round(n * 100);
/** The PF less of its live for a row with a blank DEDUCTION, 0 when that live had none. */
const pfRowLess = (r) => (r.deduction > 0 ? 0 : pfDayLess(r.tab, r.amount));
/** What to mark and what to list, from the rows of the daily tabs and GCASH.rows. */
function gcashPlan(data) {
  const lives = [...data.days.entries()].slice(-GCAUTO_DAYS);
  const fill = [], check = [];
  for (const key of new Set(GCASH.rows.filter((p) => p.d >= lives[0][1]).map((p) => p.key))) {
    const mine = data.rows.filter((r) => r.key === key);
    // The DP of a row still to pay is part of the same payment, so here it does not use any of it up.
    const { pays } = gcashLeft(key, data.days, mine.map((r) => (gcashOpen(r) ? { ...r, dp: 0 } : r)));
    const open = mine.filter((r) => gcashOpen(r) && r.amount - r.deduction > 0.005);
    const tabs = lives.map(([tab]) => tab).filter((tab) => open.some((r) => r.tab === tab));
    for (const tab of tabs) {
      const rows = open.filter((r) => r.tab === tab);
      const day = data.days.get(tab), sum = (list) => list.reduce((s, p) => s + p.left, 0);
      // Same day with no time written down is not sure either.
      const sure = (p) => gcashAfterLive(p, day) && !(p.hour < 0 && p.d.getTime() === day.getTime());
      const got = sum(pays.filter(sure)), early = sum(pays.filter((p) => p.d >= day && !sure(p)));
      const owed = rows.reduce((s, r) => s + r.amount - r.deduction, 0), net = owed - rows.reduce((s, r) => s + pfRowLess(r), 0);
      if (got + early <= 0.005) continue;
      const item = { key, tab, rows, got: Math.round((gcashCents(got) < gcashCents(net) ? got + early : got) * 100) / 100, owed: Math.round(net * 100) / 100, why: '' };
      if (tabs.length > 1 || open.some((r) => r.tab !== tab)) {
        // Listed once, with everything still unpaid.
        const all = open.reduce((x, r) => x + r.amount - r.deduction - pfRowLess(r), 0);
        check.push({ ...item, owed: Math.round(all * 100) / 100, why: 'has unpaid items in more than one live' });
        break;
      }
      if (rows.some((r) => String(r.order || '').trim() && !/^PF$/i.test(String(r.order).trim()))) item.why = 'already has an Order ID, see To Ship check';
      else if (early > 0.005 && gcashCents(got) < gcashCents(net)) item.why = `${pesoX(early)} was paid on the day of the live but not surely after it started, it may be for older items`;
      else if (gcashCents(got) < gcashCents(net)) item.why = `${pesoX(net - got)} short`;
      else if (gcashCents(got) > gcashCents(owed)) item.why = `${pesoX(got - owed)} too much`;
      else if (rows.some((r) => !/^(PF|GCASH)?$/i.test(String(r.mop || '').trim()))) item.why = 'MOP has something else typed';
      else if (gcashCents(got) === gcashCents(net) && gcashCents(net) < gcashCents(owed)) item.less = true; // exact with the PF less: it goes in DEDUCTION too
      else if (gcashCents(got) !== gcashCents(owed)) item.why = `it is ${pesoX(net)} with the PF less, ${pesoX(owed)} without`;
      (item.why ? check : fill).push(item);
    }
  }
  return { fill, check };
}
/** What decides if the tabs must be read again: the payments of these days, and the open rows of their buyers in the tab on screen. */
function gcashAutoSig() {
  const from = new Date(liveDayStart().getTime() - GCAUTO_DAYS * 86400000);
  const pays = GCASH.rows.filter((p) => p.d >= from), keys = new Set(pays.map((p) => p.key));
  const rows = BUYERS.rows.filter((r) => gcashOpen(r) && keys.has(handleKey(r.username))).map((r) => `${handleKey(r.username)} ${r.amount} ${r.deduction || 0} ${r.order || ''} ${r.mop || ''}`).sort();
  return JSON.stringify([liveTabFor(new Date()), pays.map((p) => [p.key, p.amount, p.d.getTime()]), rows]);
}
async function gcashAuto() {
  if (GCAUTO.busy || GCAUTO.stop || !S.sheetWriteUrl.trim() || S.printerConnectionMode === 'demo' || !BUYERS.at) return;
  GCAUTO.busy = true;
  try {
    const tab = liveTabFor(new Date()), today = liveDayStart();
    const link = typeof monthSheetLink === 'function' ? monthSheetLink(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`) : '';
    const id = link.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || sheetId();
    if (!id) return;
    await readGcash([...new Set([...GCASH.ids, id])]);
    const sig = gcashAutoSig();
    if (sig === GCAUTO.sig) return;
    if (!GCASH.rows.length) { GCAUTO.sig = sig; return; }
    const data = await readGcashDays(tab);
    if (data.error) return; // a tab could not be read: nothing is marked, tried again next time
    const { fill, check } = gcashPlan(data);
    GCAUTO.check = check;
    let left = 0;
    const bySheet = new Map();
    for (const item of fill) for (const r of item.rows) {
      const to = `${item.less ? 'pfless' : 'gcashpaid'} ${r.sheet}`;
      if (!bySheet.has(to)) bySheet.set(to, []);
      bySheet.get(to).push({ tab: r.tab, row: r.row, who: r.key, amount: r.amount, ded: r.deduction, ...(item.less ? { less: pfRowLess(r), pay: true } : {}) });
    }
    for (const [to, changes] of bySheet) {
      const [route, sheet] = to.split(' ');
      const response = await fetch(`/api/sheet/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: S.sheetWriteUrl, sheet, changes }) });
      if (response.status === 404) { GCAUTO.stop = 'Close the app and open it again, so payments in the GCASH tab can be marked.'; break; }
      const result = await response.json();
      if (!result.ok && /Missing tab/i.test(result.error || '')) { GCAUTO.stop = 'The sheet script needs its update before payments can be marked.'; break; }
      if (!result.ok) { left += changes.length; continue; }
      const skipped = new Set((result.skipped || []).map(String));
      left += skipped.size;
      for (const item of fill.filter((x) => x.rows[0].sheet === sheet && !!x.less === (route === 'pfless') && !x.rows.some((r) => skipped.has(`${r.tab}-${r.row}`)))) {
        GCAUTO.marked.unshift({ key: item.key, tab: item.tab, items: item.rows.length, got: item.got });
        toast('Marked PAID from the GCASH tab', `@${item.key}: ${pesoX(item.got)}, ${plural(item.rows.length, 'item')} in tab ${item.tab}.`);
      }
    }
    // Rows that moved or changed while writing: read again next time, three times at most.
    GCAUTO.tries = left ? GCAUTO.tries + 1 : 0;
    if (!left || GCAUTO.tries >= 3) { GCAUTO.sig = sig; GCAUTO.tries = 0; }
    renderGcashAuto();
    if (fill.length) loadBuyers();
  } catch { /* no internet or the app server is closed: tried again next time */ } finally { GCAUTO.busy = false; }
}
/* ---------- PF less -> DEDUCTION of the daily tab, by itself ---------- */
// A PF item (PF in MOP) of a finished live gets the less that live had in Price Setup. Only blank DEDUCTION cells; a live with
// no less stays blank. A sticker printed as PF already fills it; this is for items that became PF after the sticker.
// An item that was PF but is checked out as COD is full price again, so its less goes out (never after TikTok settled it).
var PFLESS = { busy: false, stop: false, at: 0, tried: new Map() };
/** What to put in and what to take out, from the rows of the daily tabs. */
function pfLessPlan(rows, nowTab) {
  const out = [];
  for (const r of rows) {
    if (r.tab === nowTab || !(r.amount > 0)) continue;
    const change = { sheet: r.sheet, tab: r.tab, row: r.row, who: r.key, amount: r.amount, ded: r.deduction };
    if (gcashOpen(r) && /^PF$/i.test(String(r.mop || '').trim()) && /^(PF)?$/i.test(String(r.order || '').trim())) {
      const less = pfRowLess(r);
      if (less > 0 && !String(r.ded || '').trim()) out.push({ ...change, less });
    } else if (/\bCOD\b/i.test(r.mop || '') && /^\d{15,20}$/.test(String(r.order || '')) && r.deduction > 0
      && gcashCents(r.deduction) === gcashCents(pfDayLess(r.tab, r.amount)) && codSettleState(r) !== 'settled') out.push({ ...change, less: 0, clear: true });
  }
  return out;
}
async function pfLessAuto() {
  // Not while an invoice is open: its less may still be being typed.
  if (PFLESS.busy || PFLESS.stop || Date.now() - PFLESS.at < 10 * 60000 || !S.sheetWriteUrl.trim() || S.printerConnectionMode === 'demo' || !$('quickInvModal').hidden) return;
  if (!Object.keys(S.pfDays || {}).some((tab) => pfDayLess(tab, 1e6) > 0 || /\d/.test(pfDaySetting(tab) || ''))) return;
  PFLESS.busy = true;
  try {
    const nowTab = liveTabFor(new Date()), data = await readGcashDays(nowTab);
    if (data.error) return; // a tab could not be read: tried again next time
    PFLESS.at = Date.now();
    const bySheet = new Map();
    const from = new Date(liveDayStart().getTime() - GCPAY_BACK_DAYS * 86400000);
    for (const { sheet, ...c } of pfLessPlan(data.rows.filter((r) => data.days.get(r.tab) >= from), nowTab)) {
      const id = JSON.stringify([sheet, c]), n = PFLESS.tried.get(id) || 0;
      if (n >= 2) continue; // refused twice (another EARNING, a formula): left to the seller
      PFLESS.tried.set(id, n + 1);
      if (!bySheet.has(sheet)) bySheet.set(sheet, []);
      bySheet.get(sheet).push(c);
    }
    let put = 0, amount = 0, cleared = 0;
    for (const [sheet, changes] of bySheet) {
      const response = await fetch('/api/sheet/pfless', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: S.sheetWriteUrl, sheet, changes }) });
      const result = response.status === 404 ? { error: 'Missing tab' } : await response.json();
      if (!result.ok) { if (/Missing tab/i.test(result.error || '')) PFLESS.stop = true; continue; } // an older server or sheet script: until the app is opened again
      const skipped = new Set((result.skipped || []).map(String));
      for (const c of changes) if (!skipped.has(`${c.tab}-${c.row}`)) { if (c.clear) cleared++; else { put++; amount += c.less; } }
    }
    if (put) toast('PF less put in the sheet', `${plural(put, 'PF item')}, ${pesoX(amount)} in DEDUCTION, from Price Setup of that live.`);
    if (cleared) toast('PF less taken off', `${plural(cleared, 'item')} checked out as COD, back to the full price.`);
    if (put || cleared) loadBuyers();
  } catch { /* no internet or the app server is closed: tried again next time */ } finally { PFLESS.busy = false; }
}
setTimeout(pfLessAuto, 45000);
setInterval(pfLessAuto, 60000);
/** One closed line under the dashboard status; a click opens the names. */
function renderGcashAuto() {
  let box = $('gcashAuto');
  if (!box) { box = el('details', { id: 'gcashAuto', class: 'dim tiny' }); $('buyersStatus').after(box); }
  const { marked, check, stop } = GCAUTO;
  box.hidden = !marked.length && !check.length && !stop;
  const name = (x) => `@${x.key} (${tabDateText(x.tab)})`;
  box.replaceChildren(
    el('summary', { text: stop || `GCASH tab: ${plural(marked.length, 'buyer')} marked PAID, ${check.length} to check`, style: 'cursor:pointer' }),
    el('p', { text: 'A full and exact payment in the GCASH tab puts GCASH in MOP and YES in PAID by itself. The rest is only listed here.' }),
    ...marked.map((x) => el('div', { text: `✓ ${name(x)}: ${pesoX(x.got)}, ${plural(x.items, 'item')} marked PAID` })),
    ...check.map((x) => el('div', { text: `• ${name(x)}: ${pesoX(x.got)} received of ${pesoX(x.owed)}, ${x.why}` })));
}
setTimeout(gcashAuto, 20000);
setInterval(gcashAuto, 2 * 60 * 1000);

/* ---------- Google Sheet window ---------- */
const SHEETVIEW = { sheet: '', src: '' };

/** Shows the chosen tab; leaves the sheet alone when nothing changed, so typing in progress is not lost. */
function showSheetTab(force = false) {
  const id = sheetId();
  const gid = $('sheetViewTab').value;
  // A different query, not only #gid, so the frame really loads the other tab.
  const src = `https://docs.google.com/spreadsheets/d/${id}/edit${gid ? `?gid=${gid}#gid=${gid}` : ''}`;
  if (force || SHEETVIEW.src !== src) {
    $('sheetViewFrame').src = src;
    SHEETVIEW.src = src;
  }
}

/** Reads the sheet's tabs and shows today's daily tab (or the one picked before). */
async function loadSheetView(force = false) {
  const id = sheetId();
  for (const node of ['sheetViewFrame', 'sheetViewHelp', 'sheetViewActions']) $(node).hidden = !id;
  $('sheetViewEmpty').hidden = Boolean(id);
  if (!id) {
    $('sheetViewFrame').removeAttribute('src');
    SHEETVIEW.src = '';
    return;
  }
  $('sheetViewOpen').href = `https://docs.google.com/spreadsheets/d/${id}/edit`;
  let tabs = [];
  try {
    tabs = (await (await fetch(`/api/sheet/tabs?id=${encodeURIComponent(id)}`)).json()).tabs ?? [];
  } catch { /* the sheet still opens, on its first tab */ }
  const pick = $('sheetViewTab');
  const keep = SHEETVIEW.sheet === id ? pick.value : '';
  const today = dailyTabName();
  pick.replaceChildren(...tabs.map((t) => el('option', { value: t.gid, text: t.name === today ? `${t.name} (this live day)` : t.name })));
  const todayTab = tabs.find((t) => t.name === today);
  if (keep && tabs.some((t) => t.gid === keep)) pick.value = keep;
  else if (todayTab) pick.value = todayTab.gid;
  $('sheetViewTabWrap').hidden = !tabs.length;
  SHEETVIEW.sheet = id;
  showSheetTab(force);
}

$('sheetViewBtn').addEventListener('click', () => {
  $('sheetViewModal').hidden = false;
  loadSheetView();
});
$('sheetViewTab').addEventListener('change', () => showSheetTab());
$('sheetViewReload').addEventListener('click', () => loadSheetView(true));
// Back from another tab (such as signing in to Google): load the sheet again so it shows signed in.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('sheetViewModal').hidden && SHEETVIEW.src) showSheetTab(true);
});
