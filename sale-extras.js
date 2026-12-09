'use strict';
// Sale Version only: license, first-run setup guide, help videos, Simple / Full view and buyer feedback.
// Runs after app.js and uses its helpers ($, $$, S, toast, saveSettings, closeModals, sendToServer, ledger).

/* ---------- license ---------- */

let licenseInfo = { active: false };

function renderLicense() {
  for (const node of $$('.licenseStatus')) {
    node.textContent = licenseInfo.active
      ? `Licensed to ${licenseInfo.name} · ID ${licenseInfo.id} · updates until ${licenseInfo.updatesUntil}`
      : 'Not activated. Demo mode works; connecting to a live needs a license key.';
    node.className = `tiny licenseStatus ${licenseInfo.active ? 'okText' : 'amberText'}`;
  }
  for (const box of $$('.licenseBox')) {
    const msg = box.querySelector('.licenseMsg');
    if (msg && licenseInfo.active && !msg.dataset.error) msg.textContent = `✓ Licensed to ${licenseInfo.name}`;
  }
}

async function loadLicense() {
  try {
    licenseInfo = await (await fetch('/api/license')).json();
  } catch { /* The app is not reachable; the live button shows that. */ }
  renderLicense();
}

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
      toast('License activated', `Thank you, ${result.name}!`, 'success');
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

let sellerInfo = { supportContact: '', feedback: false, version: '' };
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
