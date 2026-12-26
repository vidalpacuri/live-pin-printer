'use strict';
// Sale Version only: license, first-run setup guide, help videos, Simple / Full view and buyer feedback.
// Runs after app.js and uses its helpers ($, $$, S, toast, saveSettings, closeModals, sendToServer, ledger).

/* ---------- license and plans ---------- */
// The plan in the license key decides which tools open: Basic < Standard < Pro < Premium (the free trial = Premium).
// A locked tool shows its plan on a small tag, and clicking it opens the plans and prices.

let licenseInfo = { active: false, level: 0, status: 'none' };
const PLANS = [
  { id: 'basic', name: 'Basic', level: 1, price: 399, what: 'Live sticker printer', items: ['TikTok LIVE comments, pin and auto-print', 'Sticker design, QR and PF tag', 'Niimbot and Windows printers', 'Phone, tablet and iPad app'] },
  { id: 'standard', name: 'Standard', level: 2, price: 699, what: 'Google Sheet and invoices', items: ['Everything in Basic', 'Printed buyers to the Google Sheet', 'JJ and RTS alerts with voice', 'Live pin dashboard and invoices', 'Shipping labels with username'] },
  { id: 'pro', name: 'Pro', level: 3, price: 1199, what: 'Money, bales and reminders', items: ['Everything in Standard', 'Live Dashboard and net income', 'TikTok income report', 'Bale Profit Calculator and Bale report', 'Remind and Send invoices to all', 'Screenshot proof QR'] },
  { id: 'premium', name: 'Premium', level: 4, price: 1799, what: 'Trends and reports', items: ['Everything in Pro', 'Live Stats, Trends and the Sales and Live Report'] },
];
const planByLevel = (level) => PLANS.find((p) => p.level === level);
// Which tools need which plan (1 Basic, 2 Standard, 3 Pro, 4 Premium).
const FEATURE_LEVEL = { sheet: 2, alerts: 2, invoices: 2, shipping: 2, sheetView: 2, dashboard: 3, bales: 3, income: 3, remind: 3, proof: 3, facebook: 4, trends: 4 };
const GATES = [
  ['#sheetViewBtn', 'sheetView'], ['#buyersInvoice, #buyersPaidCo, #ledgerInvoice, #ledgerPaidCo, #buyersBody', 'invoices'],
  ['#shipDrop, #shipFile', 'shipping'], ['#dashBtn', 'dashboard'], ['#baleBtn, #hpBtn', 'bales'], ['#incomeOpen, #toShipOpen', 'income'],
  ['#invAllOpen, #dashInvAll, .buyerList a.chipBtn', 'remind'], ['[data-set="qrType"][data-value="proof"], #proofBtn, #proofPickBtn', 'proof'],
  ['#trendBtn', 'trends'], ['[data-set="platform"][data-value="facebook"]', 'facebook'],
];
const planPeso = (n) => `₱${Number(n).toLocaleString("en-PH")}`;
function planLevel() { return Number(licenseInfo.level) || 0; }
/** Whether the plan opens this tool. Used by app.js too. */
function planAllows(feature) { return planLevel() >= (FEATURE_LEVEL[feature] || 1); }
window.planAllows = planAllows;

function planWord() {
  const st = licenseInfo;
  if (!st.active) return 'Not activated. Demo mode works; going live needs a license key. Ask for a 7-day free trial.';
  const left = st.daysLeft === 0 ? 'last day today' : `${st.daysLeft + 1} days left`; // today counts
  if (st.status === 'clock') return `${st.planName} · this device's date looks wrong, so the plan is paused. Fix the date and time.`;
  if (st.status === 'expired') return `${st.planName} ended on ${st.expires}. Demo mode only until you ${st.trial ? 'choose a plan' : 'renew'}.`;
  if (st.status === 'grace') return `${st.planName} ended on ${st.expires}. ${GRACE_LEFT()} to renew before going live stops.`;
  return `${st.planName}${st.trial ? ' (every Premium tool)' : ''} · ${st.name} · until ${st.expires} (${left})${st.handles?.length ? ` · for @${st.handles.join(', @')}` : ''} · ID ${st.id}`;
}
const GRACE_LEFT = () => { const d = 3 + Number(licenseInfo.daysLeft); return d <= 0 ? 'Today is the last day' : `${d + 1} days left`; };

function renderLicense() {
  const st = licenseInfo;
  const warn = !st.active || st.status !== 'active' || (st.trial ? st.daysLeft <= 2 : st.daysLeft <= 3);
  for (const node of $$('.licenseStatus')) {
    node.textContent = planWord();
    node.className = `tiny licenseStatus ${warn ? (st.status === 'active' ? 'amberText' : 'pinkText') : 'okText'}`;
  }
  for (const box of $$('.licenseBox')) {
    const msg = box.querySelector('.licenseMsg');
    if (msg && st.active && !msg.dataset.error) msg.textContent = `✓ ${st.planName} · ${st.name}`;
    if (!box.querySelector('.plansOpen')) {
      box.append(el('button', { type: 'button', class: 'chipBtn amber plansOpen', onclick: openPlans }, 'Plans and prices'));
    }
  }
  renderPlanBar();
  markLocks();
}

/** A thin bar at the top during a trial, near the end of a plan, or after it ended. */
function renderPlanBar() {
  let bar = $('planBar');
  if (!bar) {
    bar = el('button', { id: 'planBar', type: 'button', class: 'planBar', onclick: openPlans });
    document.body.prepend(bar);
  }
  const st = licenseInfo;
  let text = '';
  let cls = 'amber';
  if (!st.active) text = '';
  else if (st.status === 'expired' || st.status === 'clock') { text = `${planWord()} Tap to see the plans.`; cls = 'pink'; }
  else if (st.status === 'grace') { text = `${planWord()} Tap to see how to pay.`; cls = 'pink'; }
  else if (st.trial) text = `Free trial: ${st.daysLeft === 0 ? 'last day today' : `${st.daysLeft + 1} days left`}. Every Premium tool is open. Tap to see the plans.`;
  else if (st.daysLeft <= 3) text = `Your ${st.planName} plan ends on ${st.expires}. Tap to see how to renew.`;
  bar.hidden = !text;
  bar.textContent = text;
  bar.className = `planBar ${cls}`;
}

/** A small plan tag on each locked tool. */
function markLocks() {
  // The shipping labels are in the To Ship check, which needs Pro. A plan without it keeps them on the live page.
  const labels = $$('.card.shipping')[0], inside = planAllows('income');
  if (labels && inside !== Boolean(labels.closest('#toShipModal'))) {
    labels.classList.toggle('adv', !inside);
    if (inside) $('toShipModal').querySelector('.sheetBody').append(labels); else $$('.buyersBoard')[0].before(labels);
  }
  for (const [selector, feature] of GATES) {
    const need = FEATURE_LEVEL[feature];
    for (const node of $$(selector)) {
      const locked = planLevel() < need;
      node.classList.toggle('planLocked', locked);
      if (locked) node.dataset.plan = planByLevel(need).name;
      else delete node.dataset.plan;
    }
  }
}

function lockedFeature(target) {
  for (const [selector, feature] of GATES) {
    if (target.closest?.(selector) && !planAllows(feature)) return feature;
  }
  return '';
}
// Clicks (and dropped files) on a locked tool open the plans instead.
for (const type of ['click', 'drop']) {
  document.addEventListener(type, (event) => {
    const feature = lockedFeature(event.target);
    if (!feature) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openPlans(feature);
  }, true);
}
// Lists drawn later (buyer boxes, Remind links) get their tags too.
new MutationObserver(() => { clearTimeout(markLocks.t); markLocks.t = setTimeout(markLocks, 200); }).observe(document.body, { childList: true, subtree: true });

const FEATURE_TEXT = {
  sheet: 'Writing printed buyers to the Google Sheet', alerts: 'JJ and RTS alerts', invoices: 'The live pin dashboard and invoices', shipping: 'Shipping labels with username',
  sheetView: 'The Google Sheet window', dashboard: 'The Live Dashboard', bales: 'The Bale Profit Calculator', income: 'The TikTok income report',
  remind: 'Remind and Send invoices to all', proof: 'Screenshot proof QR', facebook: 'Facebook live', trends: 'Live Trends and reports',
};
function openPlans(feature) {
  closeModals();
  let modal = $('plansModal');
  if (!modal) {
    modal = el('div', { class: 'modal', id: 'plansModal' },
      el('div', { class: 'sheet wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'plansTitle' },
        el('div', { class: 'sheetHead' }, el('span', { class: 'roundIcon' }, '💳'),
          el('div', {}, el('h2', { id: 'plansTitle', text: 'Plans and prices' }), el('div', { class: 'dim tiny', id: 'plansSub' })),
          el('button', { class: 'close', 'data-close': '', 'aria-label': 'Close' }, '✕')),
        el('div', { class: 'sheetBody' }, el('div', { class: 'planGrid', id: 'planGrid' }), el('p', { class: 'tiny', id: 'plansHow' }))));
    document.body.append(modal);
  }
  const prices = sellerInfo.prices || {};
  const st = licenseInfo;
  const need = feature && typeof feature === 'string' ? FEATURE_LEVEL[feature] : 0;
  $('plansSub').textContent = need
    ? `${FEATURE_TEXT[feature]} is in ${planByLevel(need).name} and up. ${st.active ? `Your plan now: ${st.planName}${st.status === 'expired' ? ' (ended)' : ''}.` : 'You have no plan yet.'}`
    : `Monthly plans. Each plan has everything in the plan before it. Your plan now: ${st.active ? `${st.planName} (${planWord().split(' · ')[0] === st.planName ? `until ${st.expires}` : planWord()})` : 'none (Demo mode)'}.`;
  $('planGrid').replaceChildren(...PLANS.map((p) => {
    const price = Number(prices[p.id]) || p.price;
    const mine = st.active && st.status !== 'expired' && !st.trial && st.plan === p.id;
    return el('div', { class: `planCard ${mine ? 'mine' : ''} ${need && p.level === need ? 'needed' : ''}` },
      el('b', { class: 'planName', text: p.name }), el('span', { class: 'dim tiny', text: p.what }),
      el('div', { class: 'planPrice' }, el("b", { text: planPeso(price) }), el('span', { class: 'dim tiny', text: ' / month' })),
      el('span', { class: 'dim tiny', text: `${planPeso(price * 10)} a year (2 months free)` }),
      el('ul', {}, ...p.items.map((t) => el('li', { text: t }))),
      mine ? el('span', { class: 'tag green', text: 'Your plan' }) : null);
  }));
  const contact = sellerInfo.supportContact ? ` Message ${sellerInfo.supportContact}` : ' Message the seller who gave you the app';
  $('plansHow').textContent = `How to get a plan:${contact} with your shop name, TikTok username and the plan you want${sellerInfo.payTo ? `, then pay by ${sellerInfo.payTo}` : ''}. You get a license key: paste it in Settings → License → Activate. `
    + 'New shops can ask for a 7-day free trial with every Premium tool. When a plan ends, the app goes to Demo mode: your settings, JJ and RTS lists and Google Sheet stay.';
  modal.hidden = false;
}

/** Once a day near the end: a reminder that the trial or the plan is ending. */
function remindPlanEnd() {
  const st = licenseInfo;
  if (!st.active) return;
  const today = new Date().toDateString();
  if (S.planNoteDay === today) return;
  let title = '';
  if (st.status === 'grace') title = `Your ${st.planName} plan has ended`;
  else if (st.status === 'expired') title = st.trial ? 'Your free trial has ended' : `Your ${st.planName} plan has ended`;
  else if (st.trial && st.daysLeft <= 2) title = st.daysLeft === 0 ? 'Last day of your free trial' : `Free trial: ${st.daysLeft + 1} days left`;
  else if (!st.trial && st.daysLeft <= 3) title = `Your ${st.planName} plan ends on ${st.expires}`;
  if (!title) return;
  S.planNoteDay = today;
  saveSettings();
  toast(title, 'Tap the bar at the top to see the plans and how to pay.', 'info', 10000);
}

async function loadLicense() {
  try {
    licenseInfo = await (await fetch('/api/license')).json();
  } catch { /* The app is not reachable; the live button shows that. */ }
  renderLicense();
  remindPlanEnd();
}
setInterval(loadLicense, 30 * 60000); // a plan that ends while the app is open

for (const box of $$('.licenseBox')) {
  const input = box.querySelector('.licenseInput');
  const msg = box.querySelector('.licenseMsg');
  const btn = box.querySelector('.licenseBtn');
  if (!input || !msg || !btn) continue;
  btn.addEventListener('click', async () => {
    const key = input.value.trim();
    if (!key) { msg.textContent = 'Paste the key first.'; return; }
    msg.textContent = 'Checking…';
    delete msg.dataset.error;
    try {
      const result = await (await fetch('/api/license', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }),
      })).json();
      if (result.error) {
        msg.textContent = result.error;
        msg.dataset.error = '1';
        return;
      }
      licenseInfo = result;
      input.value = '';
      toast('License activated', `${result.planName} until ${result.expires}. Thank you, ${result.name}!`, 'success');
      renderLicense();
    } catch {
      msg.textContent = window.PHONE_APP ? 'Could not check the key. Try again.' : 'Could not reach the laptop app. Make sure its window is still open.';
      msg.dataset.error = '1';
    }
  });
}

/* ---------- first-run setup guide ---------- */

function openSetup() {
  closeModals();
  $('setupModal').hidden = false;
}

$('setupPair')?.addEventListener('click', () => {
  changeSetting('printerConnectionMode', 'ble');
  togglePrinter();
});

$('setupDone')?.addEventListener('click', () => {
  if (!S.hostHandle.trim()) {
    toast('Add your TikTok username', 'Type the account that goes live, such as @yourshop.', 'error');
    return;
  }
  S.hostHandle = S.hostHandle.trim() && !S.hostHandle.trim().startsWith('@') ? `@${S.hostHandle.trim()}` : S.hostHandle.trim();
  S.setupDone = true;
  saveSettings();
  closeModals();
  toast('All set!', licenseInfo.active ? 'Go live, then tap the live button at the top to connect.' : 'Try Test PIN to see a label. Activate your license to connect to a live.', 'success', 8000);
  if (licenseInfo.active && S.eulerApiKey) {
    S.liveAutoConnect = true;
    saveSettings();
    sendToServer({ type: 'connect', username: S.hostHandle, apiKey: S.eulerApiKey });
  }
});

$('rerunSetup')?.addEventListener('click', openSetup);

/* ---------- how-to videos ---------- */

function playVideo(name) {
  for (const tab of $$('.helpTab')) tab.classList.toggle('active', tab.dataset.video === name);
  const video = $('helpVideo');
  if (!video) return;
  video.src = `tutorials/${name}.mp4`;
  video.play().catch(() => { /* The seller taps play. */ });
}

function openVideo(name) {
  closeModals();
  $('helpModal').hidden = false;
  playVideo(name);
}
for (const tab of $$('.helpTab[data-video]')) tab.addEventListener('click', () => playVideo(tab.dataset.video));
$('helpBtn')?.addEventListener('click', () => openVideo('setup'));
$('setupVideoBtn')?.addEventListener('click', () => openVideo('setup'));

/* ---------- Simple / Full view ---------- */

function applyViewMode() {
  document.body.classList.toggle('simple', Boolean(S.simpleMode));
  const label = $('modeBtn')?.querySelector('span');
  if (label) label.textContent = S.simpleMode ? 'Full view' : 'Simple view';
}
$('modeBtn')?.addEventListener('click', () => {
  S.simpleMode = !S.simpleMode;
  saveSettings();
  applyViewMode();
  toast(S.simpleMode ? 'Simple view' : 'Full view', S.simpleMode ? 'Only what you need during a live.' : 'All tools are shown.', 'info', 2500);
});
applyViewMode();

/* ---------- feedback and support contact ---------- */

let sellerInfo = { supportContact: '', feedback: false, version: '', payTo: '', prices: null };
fetch('/api/seller').then((r) => r.json()).then((info) => {
  sellerInfo = info;
  if (info.supportContact && $('helpContact')) {
    $('helpContact').textContent = `Need help? ${info.supportContact}`;
    $('helpContact').hidden = false;
  }
}).catch(() => { /* Unreachable app: the live button shows that. */ });

let feedbackStars = 0;
function renderStars() {
  for (const b of $$('[data-star]')) b.classList.toggle('on', Number(b.dataset.star) <= feedbackStars);
}
for (const b of $$('[data-star]')) b.addEventListener('click', () => { feedbackStars = Number(b.dataset.star); renderStars(); });

function openFeedback() {
  closeModals();
  $('fbkMsg').textContent = '';
  $('feedbackModal').hidden = false;
  renderStars();
}
$('feedbackOpen')?.addEventListener('click', openFeedback);

$('feedbackForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = {
    stars: feedbackStars,
    liked: $('fbkLiked').value.trim(),
    problems: $('fbkProblems').value.trim(),
    ideas: $('fbkIdeas').value.trim(),
    contact: $('fbkContact').value.trim(),
    printer: S.printerConnectionMode,
    labels: ledger.length,
  };
  if (!form.stars && !form.liked && !form.problems && !form.ideas) {
    $('fbkMsg').textContent = 'Pick some stars or write a few words first.';
    return;
  }
  $('fbkSend').disabled = true;
  $('fbkMsg').textContent = 'Sending…';
  try {
    const result = await (await fetch('/api/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
    })).json();
    if (result.ok) {
      S.feedbackSent = true;
      saveSettings();
      for (const id of ['fbkLiked', 'fbkProblems', 'fbkIdeas']) $(id).value = '';
      feedbackStars = 0;
      closeModals();
      toast('Thank you!', 'Your feedback was sent. It really helps us improve the app.', 'success', 6000);
      return;
    }
    if (result.error === 'not_set') {
      const text = `Live Pin Printer feedback\nStars: ${form.stars}/5\nLike: ${form.liked}\nHard: ${form.problems}\nIdeas: ${form.ideas}`;
      try { await navigator.clipboard.writeText(text); } catch { /* Shown below anyway. */ }
      $('fbkMsg').textContent = `Copied. Please paste it in a message to the seller${sellerInfo.supportContact ? `: ${sellerInfo.supportContact}` : '.'}`;
    } else {
      $('fbkMsg').textContent = result.error || 'Could not send. Try again later.';
    }
  } catch {
    $('fbkMsg').textContent = 'Could not send. Check the internet connection and try again.';
  } finally {
    $('fbkSend').disabled = false;
  }
});

// Asked once, when the app opens (never during a live), after the seller has printed 30 labels.
function maybeAskFeedback() {
  if (!S.setupDone || S.feedbackAsked || S.feedbackSent || ledger.length < 30) return;
  S.feedbackAsked = true;
  saveSettings();
  setTimeout(openFeedback, 1500);
}

/* ---------- start ---------- */

loadLicense();
if (!S.setupDone) openSetup();
else maybeAskFeedback();
