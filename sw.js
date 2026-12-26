// Keeps the app's own files on the phone. Pages and files try the internet first, then the saved copy.
const CACHE = 'livepin-1.1.0-1798258971062';
const FILES = ["./","app-icons/app-icon-192.png","app-icons/app-icon-512.png","app-icons/app-icon.ico","app-icons/apple-touch-icon.png","app.js","bales.js","codsettle.js","handpick.js","income.js","index.html","label.js","manifest.webmanifest","manual/01-setup-guide.jpg","manual/02-license.jpg","manual/03-tiktok.jpg","manual/04-label.jpg","manual/05-printer.jpg","manual/06-finish.jpg","manual/07-main-screen.jpg","manual/08-comments-pin.jpg","manual/09-buyer-pinned.jpg","manual/10-preview.jpg","manual/11-autoprint.jpg","manual/12-pf-label.jpg","manual/13-jj-list.jpg","manual/14-jj-alert.jpg","manual/15-printer-settings.jpg","manual/16-help-button.jpg","manual/17-main-screen.jpg","manual/18-comments-pin.jpg","manual/19-buyer-pinned.jpg","manual/20-preview.jpg","manual/21-autoprint.jpg","manual/22-top10.jpg","manual/23-jj-alert.jpg","manual/24-pin-warning.jpg","manual/25-pin-dashboard.jpg","manual/26-live-dashboard.jpg","manual/27-to-ship-check.jpg","manual/28-not-checked-out.jpg","manual/29-my-bales.jpg","manual/30-bale-report.jpg","manual/31-calculator.jpg","manual/32-invoice.jpg","manual/33-jj-list.jpg","manual/34-printer-settings.jpg","manual/35-help-button.jpg","manual.html","needs-check.js","newminer.js","phone.js","quick-answers.js","sale-extras.js","server-routes.js","shipping.js","style.css","toship.js","trends.js","vendor/lucide.js","vendor/niimbluelib.js","vendor/pdf-lib.js","vendor/pdf.mjs","vendor/pdf.worker.mjs","vendor/qrcode.js"];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
