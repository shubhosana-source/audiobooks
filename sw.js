// Keeps the player itself available offline. Books are never cached or uploaded.
// Change this number with every update: all files then switch over together.
const CACHE = 'player-v147', LIBS = 'player-libs-v1';
const SHELL = ['./', 'index.html', 'local.js', 'ear-task.js', 'hunt.js', 'sections.js', 'shlok.js', 'songs.js', 'songs.json', 'dohas.json', 'ashtavakra-en.json', 'talk.js', 'osho.json', 'extras.js', 'diogenes.js', 'shelve.js', 'tidy.js', 'clock.js', 'sections.json', 'engines.js', 'refs.js', 'voice-task.js', 'fast-task.js', 'voice/tokenizer.json', 'vedanta.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
// Code and fonts from these hosts are kept after first use, so everything keeps working offline.
const KEEP = /^(cdn\.jsdelivr\.net|cdn\.tailwindcss\.com|unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;
const FIRST = ['https://cdn.tailwindcss.com/3.4.17', 'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => caches.open(LIBS)).then(c => Promise.allSettled(FIRST.map(async u => c.put(u, await fetch(u, { mode: 'no-cors' }))))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('player-') && k !== CACHE && k !== LIBS).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// The offline test asks for this: for a few minutes nothing from the internet reaches the page.
let cut = 0; self.addEventListener('message', e => { if (e.data && 'cut' in e.data) cut = Date.now() + e.data.cut; });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (Date.now() < cut && !/^(?:192\.168|10|172)\./.test(u.hostname)) return e.respondWith((async () => { for (const n of await caches.keys()) { const h = await (await caches.open(n)).match(e.request, { ignoreSearch: u.origin === location.origin }); if (h) return u.origin === location.origin ? apart(h) : h; } return Response.error(); })());
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'oshoworld.com') { if (u.searchParams.has('saved')) e.respondWith(caches.open('osho-saved').then(c => c.match(u.origin + u.pathname)).then(r => r || Response.error())); return; }
  if (KEEP.test(u.hostname)) return e.respondWith((async () => {
    const c = await caches.open(LIBS), hit = await c.match(e.request.url);
    if (hit && !(hit.type === 'opaque' && e.request.mode === 'cors')) return hit;
    const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request.url, r.clone()); return r;
  })());
  if (u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), hit = await c.match(e.request, { ignoreSearch: true }) || await (await caches.open(LIBS)).match(e.request.url);
    if (u.searchParams.has('plain') && hit) return hit; // saved Osho talks play only in a page without the headers below
    if (hit) return apart(hit); const r = await fetch(e.request);
    if (r.ok && r.status === 200 && u.pathname.includes('/voice/lib/')) (await caches.open(LIBS)).put(e.request.url, r.clone());
    return apart(r);
  })());
});
// These headers let the offline voice use several processor cores, which makes it several times faster.
function apart(r) {
  if (r.status !== 200) return r; const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'credentialless'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: 200, statusText: r.statusText, headers: h });
}
