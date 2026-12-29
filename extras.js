'use strict';
/* Laptop link, free book search, assistant, sound controls and verse search. Loaded after index.html's own script. */
const SITE = 'https://shubhosana-source.github.io/audiobooks/'; // web address of the published player, used in the phone pairing code

/* ---------- laptop link (same Wi-Fi or USB tethering) ---------- */
const Lap = {
  info: null, at: '', get cfg() { return load('laptop', null); },
  async call(path, { body, type = 'application/json', raw, wait = 30000, head, stop } = {}) {
    const near = !!PC, url = (near ? '' : `http://${this.at}/`) + path, o = { headers: { ...head }, signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(wait)]) : AbortSignal.timeout(wait) };
    if (!near) { o.headers['X-Key'] = this.cfg.k; o.targetAddressSpace = 'local'; }
    if (body !== undefined) { o.method = 'POST'; o.headers['Content-Type'] = type; o.headers['X-Player'] = '1'; o.body = type === 'application/json' ? JSON.stringify(body) : body; }
    const r = await fetch(url, o); this.ok = Date.now(); if (raw && r.ok) return r.blob();
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'The laptop reported an error'); return j;
  },
  ok: 0, miss: 0,
  /** Whether the laptop is really still there. Asked before someone waits for it: a phone that left the house must not keep hoping. */
  async alive() {
    if (PC) return true; if (!this.info) return false; if (Date.now() - this.ok < 15000) return true;
    return this.asking ??= fetch(`http://${this.at}/api/hello`, { headers: { 'X-Key': this.cfg?.k }, targetAddressSpace: 'local', signal: AbortSignal.timeout(1200) }).then(r => { if (!r.ok) throw 0; this.ok = Date.now(); return true; }).catch(() => { this.info = null; this.miss = Date.now(); paintLap(); return false; }).finally(() => this.asking = null);
  },
  async connect() {
    if (PC) { this.info = PC; return true; } const brief = typeof Talk !== 'undefined' && Talk.engaged(); if (brief && !this.info && Date.now() - this.miss < 45000) return false; // it was looked for a moment ago
    const c = this.cfg; if (!c) { this.info = null; return false; }
    const probe = async a => { const r = await fetch(`http://${a}/api/hello`, { headers: { 'X-Key': c.k }, targetAddressSpace: 'local', signal: AbortSignal.timeout(brief ? 1500 : 4000) }); const j = await r.json(); if (!r.ok || j.app !== 'audiobook-player') throw Error(); return [a, j]; };
    try { const [a, j] = await Promise.any(c.a.map(probe)); this.at = a; this.info = j; this.ok = Date.now(); store('laptop', { ...c, a: [...new Set([a, ...j.addresses, ...c.a])].slice(0, 8) }); }
    catch { this.info = null; this.miss = Date.now(); }
    paintLap(); return !!this.info;
  },
  async need() {
    if (await this.connect()) return true;
    say(this.cfg ? 'Laptop not connected. Open the player on the laptop, then use the same Wi-Fi or USB tethering.' : 'Pair your laptop first, under Create.'); return false;
  }
};
function paintLap() { Linking.paint(); if (!PC) $('lapState').textContent = Lap.info ? 'Connected to your laptop.' : Lap.cfg ? 'Laptop not connected. Generating new audio needs the same Wi-Fi or a USB cable with tethering on.' : 'Not paired yet. On the laptop, open the player, open Create, turn on Phone link and scan the code.'; }
/** A scanned code opens in the device's default browser. The books and their folder live in Chrome, so the link can be handed over with one tap. */
const otherBrowser = () => /Android/.test(navigator.userAgent) && !(navigator.userAgentData?.brands || []).some(b => b.brand === 'Google Chrome');
const chromeLink = c => `intent://${location.host}${location.pathname}#link=${btoa(JSON.stringify({ a: c.a, k: c.k })).replace(/\+/g, '-').replace(/\//g, '_')}#Intent;scheme=https;package=com.android.chrome;end`;
function paintMove() {
  $('toChrome')?.remove(); const c = Lap.cfg; if (PC || !c || location.protocol !== 'https:' || !otherBrowser()) return;
  const b = el('div', { className: 'box' }, el('h2', { textContent: 'One more step: open Chrome' }), el('p', { className: 'dim', textContent: 'This is not Chrome, so your audiobook folder cannot be used here. Tap the button and Chrome opens, already linked to your laptop. If Chrome asks about devices on your network, tap Allow.' }), el('a', { className: 'glink', href: chromeLink(c), textContent: 'Open in Chrome' })); b.id = 'toChrome'; document.querySelector('main')?.prepend(b);
}
function pair(code) {
  try { const c = JSON.parse(atob(code.trim().replace(/^.*#link=/, '').replace(/-/g, '+').replace(/_/g, '/'))); if (!Array.isArray(c.a) || !c.k || !c.a.every(a => /^[a-z0-9.-]+:\d+$/i.test(a))) throw 0; store('laptop', { a: c.a, k: c.k }); paintMove(); Lap.connect().then(ok => { say(ok ? 'Laptop connected' : 'Code saved, but the laptop did not answer yet'); }); }
  catch { say('That pairing code is not valid'); }
}
$('lapPair').onclick = () => { if ($('lapCode').value.trim()) { pair($('lapCode').value); $('lapCode').value = ''; } else Lap.connect().then(ok => say(ok ? 'Laptop connected' : 'Laptop not found')); };
async function paintLink(j) {
  $('lapState').textContent = j.on ? 'Phone link is on. Scan this with your phone camera. Anyone with this code can use your library, so keep it private.' : 'Phone link is off. Turning it on lets your phone reach this laptop over your own Wi-Fi or USB cable. Windows may ask you to allow it on private networks.';
  $('lapOn').textContent = j.on ? 'Turn off' : 'Turn on phone link'; $('lapQr').textContent = '';
  if (!j.on) return;
  await qrInto($('lapQr'), j);
}
async function qrInto(box, j) {
  const link = SITE ? SITE + '#link=' + j.code : j.pages[0];
  try { if (!window.qrcode) await new Promise((ok, no) => document.head.append(el('script', { src: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js', onload: ok, onerror: no }))); const q = qrcode(0, 'M'); q.addData(link); q.make(); box.append(el('img', { src: q.createDataURL(5, 4), alt: 'Pairing code', style: 'max-width:100%;border-radius:8px' })); } catch { }
  box.append(el('p', {}, el('button', { type: 'button', textContent: 'Copy the code', onclick: () => navigator.clipboard.writeText(j.code).then(() => say('Copied')) })));
}
$('lapOn').onclick = async () => { try { const j = await Lap.call('api/link'); paintLink(await Lap.call('api/link', { body: { on: !j.on } })); } catch (e) { say(e.message); } };
$('lapBooks').onclick = async () => {
  if (!await Lap.need()) return; const box = $('lapList'); box.textContent = 'Loading...';
  try {
    const { files } = await Lap.call('api/books'), have = new Set([...(await ownFiles()).map(f => f.path), ...books.flatMap(b => b.parts.flatMap(p => [p.f.path, ...Object.values(p.subs || {}).map(s => s.path)]))]); box.textContent = '';
    for (const b of group(files.map(p => ({ path: p })))) { const fs = b.parts.flatMap(p => [...Object.values(p.subs || {}), p.f]).map(f => f.path), all = fs.every(p => have.has(p));
      box.append(el('div', { className: 'row sp hit' }, el('span', { textContent: b.title }), el('button', { textContent: all ? 'Saved' : 'Save', disabled: all, onclick: async e => { const t = e.target; t.disabled = true; try { let n = 0; for (const p of fs) { if (!have.has(p)) await grab(p); t.textContent = `${++n} of ${fs.length}`; } t.textContent = 'Saved'; refresh(); } catch (x) { t.textContent = 'Try again'; t.disabled = false; say(x.message); } } }))); }
    if (!box.childNodes.length) box.textContent = 'The laptop library is empty.';
  } catch (e) { box.textContent = e.message; }
};
async function grab(p, stop) { const b = await Lap.call('media/' + p.split('/').map(encodeURIComponent).join('/'), { raw: true, wait: 900000, stop }); await navigator.storage?.persist?.(); await idb('files', 'readwrite', s => s.put(b, p)); }

/* ---------- ebook to audiobook with the laptop voice ---------- */
/** Cuts a sentence that is too long for one breath, at a comma or a joining word if there is one. */
function breath(t, max = 230) { const out = []; while (t.length > max) { const h = t.slice(0, max); let n = Math.max(...[...h.matchAll(/[;:,\u2014\u060c]\s/g)].map(m => m.index + 1), 0); if (n < 60) n = Math.max(...[...h.matchAll(/\s(?=(?:and|but|or|which|who|that|because|while|\u0914\u0930|\u0932\u0947\u0915\u093f\u0928|\u091c\u094b|\u0915\u093f)\s)/gi)].map(m => m.index), 0); if (n < 60) n = h.lastIndexOf(' '); if (n < 1) n = max; out.push(t.slice(0, n).trim()); t = t.slice(n).trim(); } if (t) out.push(t); return out; }
function toParts(ss, max = 24000) {
  const paras = []; for (const s of ss) { if (s.p || !paras.length) paras.push([]); const q = paras.at(-1); for (const t of breath(s.t)) { const last = q.length - 1; if (last >= 0 && (q[last] + ' ' + t).length <= 200) q[last] += ' ' + t; else q.push(t); } }
  const parts = []; let cur = [], n = 0;
  for (const p of paras) { const len = p.join(' ').length, head = /^(chapter|book|part|act|canto|letter|section)\b/i.test(p[0]) && len < 120; if (cur.length && (n + len > max || head && n > max / 4)) { parts.push(cur); cur = []; n = 0; } cur.push(p); n += len; }
  if (cur.length) parts.push(cur); return parts.map((q, i) => ({ name: 'Part ' + String(i + 1).padStart(2, '0'), paras: q }));
}
const share = (t, re) => (t.match(re) || []).length / (t.match(/\p{L}/gu)?.length || 1);
const SCRIPT = [['hi', /[\u0900-\u097F]/g], ['bn', /[\u0980-\u09FF]/g], ['pa', /[\u0A00-\u0A7F]/g], ['gu', /[\u0A80-\u0AFF]/g], ['ta', /[\u0B80-\u0BFF]/g], ['te', /[\u0C00-\u0C7F]/g], ['kn', /[\u0C80-\u0CFF]/g], ['ml', /[\u0D00-\u0D7F]/g], ['ru', /[\u0400-\u04FF]/g], ['el', /[\u0370-\u03FF]/g], ['he', /[\u0590-\u05FF]/g], ['ar', /[\u0600-\u06FF]/g], ['ja', /[\u3040-\u30FF]/g], ['ko', /[\uAC00-\uD7AF]/g], ['zh', /[\u4E00-\u9FFF]/g]];
const NAMES = { Danish: 'da', Dutch: 'nl', Finnish: 'fi', French: 'fr', German: 'de', Italian: 'it', Malay: 'ms', Norwegian: 'no', Polish: 'pl', Portuguese: 'pt', Spanish: 'es', Swahili: 'sw', Swedish: 'sv', Turkish: 'tr', Marathi: 'mr', Urdu: 'ur' };
/** Language of a text: a name in the title such as "(French)" wins, then the script. */
function langOf(title, t) { const m = title.match(/\((\w+)\)/g)?.map(x => NAMES[x.slice(1, -1)]).find(Boolean); return m || SCRIPT.find(([, re]) => share(t, re) > .3)?.[0] || 'en'; }
async function bookText(b) {
  if (b.kind === 'text') { if (cur?.b === b && segs.length) return segs; const p = b.parts[0], f = await p.f.get(); return toSegs(await fileText(f, p.f.ext)); } const all = [];
  for (const p of b.parts) { const k = p.subs && SUB.find(x => p.subs[x]); if (!k) throw Error(b.parts.length > 1 ? `"${p.name}" has no subtitles yet. Make subtitles first.` : 'This audiobook has no subtitles yet. Make subtitles first.'); all.push(...whole(parseSubs(await (await p.subs[k].get()).text(), k))); }
  return all;
}
/** What a translation is named after: a recording's title without its old language and labels, so the new language is never cut off the end. */
const bareTitle = b => b.kind !== 'audio' ? b.title : split(b)[0].replace(new RegExp(`\\s*\\((?:${TONGUES.split(' ').join('|')})\\)`, 'gi'), '').trim() || b.title;
async function narrateBook(b, to) {
  if (!await Lap.connect()) return Local.ask(b, to); const d = $('mk'); let ss; try { ss = await bookText(b); } catch (e) { return say(e.message); } if (!ss.length) return say('This book has no text to read');
  const from = langOf(b.title, ss.slice(0, 300).map(s => s.t).join(' ')), { voice, langs, ai } = Lap.info, parts = toParts(ss), secs = ss.reduce((a, s) => a + s.t.length, 0) / 15.5, sel = $('mkLang'); sel.textContent = '';
  const add = (c, t) => sel.append(el('option', { value: c, textContent: t })); if (b.kind === 'text') add(from, `${langs[from]} (original)`);
  if (ai) for (const [c, n] of Object.entries(langs).sort((a, b) => (b[0] === 'en') - (a[0] === 'en') || (b[0] === 'hi') - (a[0] === 'hi') || voice.includes(b[0]) - voice.includes(a[0]))) if (c !== from) add(c, 'Translate to ' + n); // English first, then Hindi, then what the laptop can also speak
  if (!sel.options.length) return say('Start Ollama on the laptop to translate'); $('mkName').textContent = b.title;
  const paint = () => { const c = sel.value, tr = c !== from, can = voice.includes(c), len = secs < 5400 ? Math.max(1, Math.round(secs / 60)) + ' minutes' : (secs / 3600).toFixed(1) + ' hours';
    $('mkGo').disabled = !can && !tr; $('mkInfo').textContent = `This book is already in ${langs[from]}. ` + (can ? `Laptop voice, about ${len}, ${parts.length} part${parts.length > 1 ? 's' : ''}.` : tr ? `Voice Studio cannot speak ${langs[c]} yet. The translation is saved as an ebook that this device's own voice reads.` : `Voice Studio cannot speak ${langs[c]} yet. Press Play to hear this device's own voice.`) + (tr ? ' The translation is made by AI and can contain mistakes.' : '') + ' Keep the laptop on.'; };
  if (to && [...sel.options].some(o => o.value === to)) sel.value = to; $('mkTry').checked = false; const wh = $('mkWhere'); $('mkWhereL').hidden = PC; wh.value = 'laptop'; wh.lastElementChild.textContent = `${Work.me()[0].toUpperCase() + Work.me().slice(1)}, slower`; const both = () => { paint(); if (wh.value === 'here') { $('mkGo').disabled = false; $('mkInfo').textContent = 'Made on this device with its own quick voice. It takes about as long as the book itself. Keep this page open and the charger in. You can already listen while it is being made.'; } }; sel.onchange = wh.onchange = both; both(); d.showModal();
  $('mkGo').onclick = async () => { d.close(); const lang = sel.value; if (wh.value === 'here' && !PC) { try { await Local.start(b, { to: lang, first: $('mkTry').checked }); say('Started. Progress is on the main page.'); } catch (e) { say(e.message); } return; } try { const r = await Lap.call('api/narrate', { body: { title: lang !== from ? bareTitle(b) : b.title, parts: $('mkTry').checked ? parts.slice(0, 1) : parts, lang, translate: lang !== from } }); if (!PC) store('pending', [...load('pending', []).filter(p => p.name !== r.name), { name: r.name, n: $('mkTry').checked ? 1 : parts.length, text: !r.audio, base: r.base }]); say('The laptop has started. Progress is shown ' + (PC ? 'under Create.' : 'on the main page.')); PC ? watch() : sync(); } catch (e) { say(e.message); } };
}
/** The ebook that is being read into an audiobook. */
const here1 = n => books.find(b => b.kind === 'text' && clean(clean(b.title).slice(0, 80)) === n);
let syT; async function sync() {
  clearTimeout(syT); const todo = load('pending', []); $('making').textContent = ''; if (PC || !todo.length) return;
  let next = 10000;
  if (!await Lap.connect()) { $('making').append(el('p', { textContent: `Waiting for the laptop: ${todo.map(p => p.name).join(', ')}. Connect to the same Wi-Fi or by USB tethering.` })); next = 30000; }
  else try {
    const { files } = await Lap.call('api/books'), jobs = await Lap.call('api/jobs'), own = new Set([...(await ownFiles()).map(f => f.path), ...books.flatMap(b => b.parts.map(p => p.f.path))]); let got = false;
    for (const p of todo) {
      if (p.ref) { // links and talks: the job itself lists the files it made
        const job = jobs.find(j => j.ref === p.ref), fs = job?.files || []; for (const f of fs.filter(f => !own.has(f))) { await grab(f); own.add(f); got = true; }
        const end = job?.done && !/^failed/.test(job.state); if (end && after[p.ref]) { Work.done(job.name, 'your laptop', job.was, job.now); const f = after[p.ref]; delete after[p.ref]; store('pending', load('pending', []).filter(x => x.ref !== p.ref)); f(job); continue; } if (end) { Work.done(job.name, 'your laptop', job.was, job.now); store('pending', load('pending', []).filter(x => x.ref !== p.ref)); say(job.name + ' is ready offline'); continue; }
        $('making').append(el('div', { className: 'row sp hit' }, el('span', {}, `${job?.name || p.name}: ${job ? job.state : 'the laptop was restarted. Add it again to continue.'}`, el('br'), Work.line('your laptop', job?.was, job?.now)), el('button', { textContent: !job || job.done ? 'Dismiss' : 'Stop', onclick: async () => { if (job && !job.done) await Lap.call('api/stop', { body: { id: job.id } }).catch(() => { }); store('pending', load('pending', []).filter(x => x.ref !== p.ref)); sync(); } }))); continue;
      }
      const pre = p.base ? p.base + (p.text ? '.' : '/') : p.text ? `Translated ebooks/${p.name}.` : `Narrated ebooks/${p.name}/`, ext = p.text ? '.txt' : '.opus', mine = files.filter(f => f.startsWith(pre)), job = jobs.filter(j => j.name === p.name).at(-1);
      if (!p.text || job?.done) for (const f of mine.filter(f => f.endsWith(ext) && !own.has(f))) { const v = f.replace(/opus$/, 'vtt'); if (!p.text && mine.includes(v)) await grab(v); await grab(f); own.add(f); got = true; }
      const n = [...own].filter(f => f.startsWith(pre) && f.endsWith(ext)).length;
      if (n >= p.n) { if (!p.text) Work.done(p.name, 'your laptop', 0, job?.now); store('pending', load('pending', []).filter(x => x.name !== p.name)); say(p.name + ' is ready offline'); }
      else { const over = !job || job.done; $('making').append(el('div', { className: 'row sp hit' }, el('span', {}, `${p.name}: ${n} of ${p.n} parts saved. ` + (job ? job.state : 'Not running. Open the ebook and make it again to continue.'), el('br'), Work.line('your laptop', 0, job?.now)), n ? btn('Play', () => { const b = books.find(b => b.key === p.base || b.key === 'Narrated ebooks/' + p.name); b ? openBook(b, undefined, undefined, true) : say('The first part is still on its way.'); }, true) : '', over || !here1(p.name) ? '' : btn(`Use ${Work.me()}`, async () => { await Lap.call('api/stop', { body: { id: job.id } }).catch(() => { }); store('pending', load('pending', []).filter(x => x.name !== p.name)); try { await Local.start(here1(p.name)); } catch (e) { say(e.message); } sync(); }), el('button', { textContent: over ? 'Dismiss' : 'Stop', onclick: async () => { if (!over) await Lap.call('api/stop', { body: { id: job.id } }).catch(() => { }); store('pending', load('pending', []).filter(x => x.name !== p.name)); sync(); } }))); }
    }
    if (got) refresh();
  } catch (e) { $('making').append(el('p', { textContent: 'Laptop: ' + e.message })); next = 30000; }
  if (load('pending', []).length) syT = setTimeout(sync, next);
}

/* ---------- tools for the open book ---------- */
$('pTools').onclick = () => {
  const box = $('tools'), b = cur?.b; $('snd').hidden = true; if (!b || !box.hidden) { box.hidden = true; return; } box.textContent = ''; box.hidden = false;
  const add = (t, f) => box.append(el('button', { textContent: t, onclick: () => { box.hidden = true; f(); } }));
  const job = (api, t) => async () => { try { await Lap.call('api/' + api, { body: { title: b.title, lang: Words.lang(b), paths: b.parts.map(p => p.f.path) } }); say(t); watch(); } catch (e) { say(e.message); } };
  if (b.online) { const u = b.parts[cur.i].f.url; if (!b.id && OshoSave.has(u)) add('Remove the saved copy of this talk', () => OshoSave.drop(b, cur.i)); else add('Save this part offline', () => keep(b, b.id ? null : cur.i)); if (!b.id && !PC && Lap.info && !OshoSave.has(u)) add('Save it on this device without the laptop', () => Shrink.ask(b, cur.i)); if (b.parts.length > 1 && !b.id) add(`Save all ${b.parts.length} talks`, () => confirm(`Save all ${b.parts.length} talks? This downloads several hundred MB and can take a while.`) && keep(b)); add('Open the audio file', () => open(b.parts[cur.i].f.url, '_blank', 'noopener')); return; }
  if (b.kind === 'audio') add('Save its words as an ebook', () => wordsToBook(b).catch(e => say(e.message)));
  const foreign = segs.length && langOf(b.title, segs.slice(0, 300).map(s => s.t).join(' ')) !== 'en'; if (foreign) add('Translate to English', () => narrateBook(b, 'en')); add(b.kind === 'text' ? 'Make audiobook or translate' : foreign ? 'Translate to another language' : 'Translate this audiobook', () => narrateBook(b)); if (!PC && Lap.info) add('Make it on this device instead', () => Local.ask(b)); if (!PC && b.kind === 'audio' && !segs.length) add('Write the words of this part', () => Local.subs().catch(e => say(e.message)));
  if (b.kind === 'audio' && PC && !b.own) { if (PC.voice.length || PC.words) add(`Make subtitles (${Words.lang(b) === 'hi' ? 'Hindi' : 'English'})`, job('subtitles', 'Making subtitles. See progress under Create.')); add('Save a cleaned-up copy', job('repair', 'Cleaning the sound. See progress under Create.')); }
  if (PC && PC.remote) add('Download to this phone', () => b.parts.flatMap(p => [p.f, ...Object.values(p.subs || {})]).forEach((f, i) => setTimeout(() => el('a', { href: f.url, download: f.path.split('/').pop() }).click(), i * 1200)));
  if (PC && PC.phone && !b.own) add('Send to phone', () => $('pPhone').click());
  if (b.own) add('Delete from this device', () => $('pDel').click()); if (!b.online) box.append(Pics.choose(b));
  if (!box.childNodes.length) box.append(el('p', { className: 'dim', textContent: 'No extra tools for this book here. Subtitles and sound cleaning run on the laptop.' }));
};

/* ---------- sound ---------- */
const BANDS = [['gain', 'Volume boost', 0, 12], ['bass', 'Bass', -12, 12], ['voice', 'Voice clarity', -6, 12], ['treble', 'Treble', -15, 9], ['even', 'Even out loudness', 0, 10]];
const PRESET = { Off: [0, 0, 0, 0, 0], 'Clear voice': [2, -3, 5, 1, 5], 'Old recording': [3, -6, 5, -9, 6], 'Noisy places': [6, -5, 6, 2, 9], 'Bedtime': [0, 2, -2, -7, 7], 'Warm and full': [1, 5, 2, -1, 4] };
let ctx = null, nodes = null, snd = load('sound', PRESET.Off);
function chain() {
  if (ctx) return; ctx = new AudioContext(); const f = (type, frequency, Q = .8) => new BiquadFilterNode(ctx, { type, frequency, Q });
  nodes = { cut: f('highpass', 60), bass: f('lowshelf', 180), voice: f('peaking', 2800, .9), treble: f('highshelf', 6000), even: new DynamicsCompressorNode(ctx, { attack: .02, release: 1, knee: 24 }), gain: new GainNode(ctx), lim: new DynamicsCompressorNode(ctx, { threshold: 0, ratio: 1, attack: .001, release: .12, knee: 0 }), soft: new WaveShaperNode(ctx) };
  Object.values(nodes).reduce((a, b) => (a.connect(b), b)).connect(ctx.destination);
  for (const e of [AUS[0], Natural.out]) ctx.createMediaElementSource(e).connect(nodes.cut);
}
// Unchanged up to 70% level, then gently rounded so peaks stay below the maximum.
const SOFT = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1, a = Math.abs(x); return Math.sign(x) * (a < .7 ? a : .7 + .25 * Math.tanh((a - .7) / .25)); });
function tune() {
  if (!nodes && !snd.some(Boolean)) return; chain(); if (ctx.state === 'suspended') ctx.resume();
  const [g, b, v, t, e] = snd, set = (p, x) => p.setTargetAtTime(x, ctx.currentTime, .03), on = snd.some(Boolean);
  set(nodes.cut.frequency, on ? 75 : 10); set(nodes.bass.gain, b); set(nodes.voice.gain, v); set(nodes.treble.gain, t); set(nodes.even.threshold, -4 * e); set(nodes.even.ratio, 1 + e * .5);
  // The browser's evening-out adds its own volume; take most of that back so the sound never overloads and crackles.
  const extra = .6 * 4 * e * (1 - 1 / (1 + e * .5)); set(nodes.gain.gain, 10 ** ((g - extra * .3) / 20)); set(nodes.lim.threshold, on ? -4 : 0); set(nodes.lim.ratio, on ? 20 : 1); nodes.soft.curve = on ? SOFT : null;
}
/** The player's own volume. It works for every recording and with every headphone, also when the volume buttons do not. */
let vol = Math.max(.05, Math.min(1, +load('vol', 1) || 1)); if (vol !== load('vol', 1)) store('vol', vol);
function loudness(v) { vol = Math.max(0, Math.min(1, v)); store('vol', vol); Songs.loud(vol); { const y = $('volY'); if (y) y.value = Math.round(vol * 100); } for (const a of [...AUS, Natural.out]) a.volume = vol; const r = $('volR'); if (r) r.value = Math.round(vol * 100); }
for (const a of [...AUS, Natural.out]) a.volume = vol;
const far = () => cur?.b.kind === 'audio' && !!cur.b.online && au === AUS[1];
function paintSound() {
  const box = $('snd'); box.textContent = ''; const s = el('select', { ariaLabel: 'Sound preset' }); for (const k of [...Object.keys(PRESET), 'My own']) s.append(el('option', { textContent: k }));
  s.value = Object.keys(PRESET).find(k => PRESET[k].every((x, i) => x === snd[i])) || 'My own'; s.onchange = () => { if (PRESET[s.value]) { snd = [...PRESET[s.value]]; store('sound', snd); tune(); paintSound(); } };
  box.append(el('div', { className: 'row sp' }, el('b', { textContent: 'Adjust the sound' }), el('button', { type: 'button', textContent: 'Close', onclick: () => { box.hidden = true; $('bSound').focus({ preventScroll: true }); } })), el('label', {}, 'Volume', el('input', { id: 'volR', type: 'range', min: 0, max: 100, step: 1, value: Math.round(vol * 100), oninput: e => loudness(e.target.value / 100) })), el('label', {}, 'Preset', s));
  if (far()) {
    const { b, i } = cur, tw = Clock.twin(b, i); s.disabled = true;
    box.append(el('div', { className: 'row sp' }, el('p', { className: 'dim', textContent: tw ? 'This talk is also saved on this device. Play the saved copy to use the settings below.' : `This plays straight from ${b.online}, and that site lets the player change only the volume. Save it to use the settings below too.` }),
      tw ? btn('Play the saved copy', () => openBook(b, i, au.currentTime, playing())) : btn('Save this talk', e => { e.target.disabled = true; keep(b, b.id ? null : i); })));
  }
  BANDS.forEach(([, n, lo, hi], i) => { const r = el('input', { type: 'range', min: lo, max: hi, step: 1, value: snd[i], disabled: far() }); r.oninput = () => { snd = snd.map((x, k) => k === i ? +r.value : x); store('sound', snd); tune(); s.value = 'My own'; }; box.append(el('label', {}, n, r)); });
}
$('bSound').onclick = () => { $('tools').hidden = true; $('snd').hidden = !$('snd').hidden; if (!$('snd').hidden) paintSound(); };
for (const e of [AUS[0], Natural.out]) e.addEventListener('play', tune);
for (const e of AUS) e.addEventListener('loadedmetadata', () => { if (!$('snd').hidden) setTimeout(paintSound); });

/* ---------- free books online: LibriVox recordings and Project Gutenberg texts, both public domain ---------- */
const safeQ = q => q.replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/'/g, ' ').trim().split(/\s+/).filter(w => !/^(the|a|an|of|by|and|book|audiobook|ebook)$/i.test(w)).slice(0, 8);
async function findOnline(q, topic) {
  const ws = safeQ(q); if (!ws.length) return [];
  const f = ws.map(w => `(title:"${w}" OR creator:"${w}"${topic ? ` OR subject:"${w}"` : ''})`).join(' AND ');
  const ask = async (col, kind) => { const u = 'https://archive.org/advancedsearch.php?' + new URLSearchParams([['q', `${col} AND ${f}`], ['fl[]', 'identifier'], ['fl[]', 'title'], ['fl[]', 'creator'], ['fl[]', 'downloads'], ['fl[]', 'subject'], ['sort[]', 'downloads desc'], ['rows', '30'], ['output', 'json']]); const r = await fetch(u, { signal: AbortSignal.timeout(25000) }); return (await r.json()).response.docs.map(d => ({ ...d, kind })); };
  // Anyone can upload to the Archive and call it free, so only books from before 1930, whose copyright has ended in the US, are taken from there.
  const got = await Promise.allSettled([ask('collection:librivoxaudio', 'audio'), ask('collection:gutenberg', 'text'), ask('mediatype:texts AND format:"DjVuTXT" AND -collection:gutenberg AND -access-restricted-item:true AND date:[1500-01-01 TO 1929-12-31]', 'text').then(l => l.map(d => ({ ...d, scan: true })))]); if (got.every(x => x.status === 'rejected')) throw Error('Book search needs internet'); return got.flatMap(x => x.value || []).filter(d => !/[\u0370-\u03FF\u0400-\u04FF\u3040-\u9FFF]/.test(d.title)); // no voice for these scripts
}
const pickText = fs => fs.filter(f => /\.txt$/i.test(f.name) && !/readme/i.test(f.name)).sort((a, b) => (/_djvu/i.test(a.name) - /_djvu/i.test(b.name)) || (/-0\.txt$/i.test(b.name) - /-0\.txt$/i.test(a.name)) || b.size - a.size)[0];
async function getBook(d, note) {
  if (PC) { await Lap.call('api/archive', { body: { id: d.identifier, kind: d.kind, title: String(d.title) } }); watch(); note('Downloading'); return; }
  const get = f => `https://archive.org/download/${d.identifier}/${f.name.split('/').map(encodeURIComponent).join('/')}`, meta = await (await fetch('https://archive.org/metadata/' + d.identifier)).json(), title = clean(String(d.title));
  await navigator.storage?.persist?.();
  if (d.kind === 'text') { const f = pickText(meta.files); if (!f) throw Error('This book has no plain text version'); const buf = await (await fetch(get(f))).arrayBuffer(); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1252').decode(buf); } await idb('files', 'readwrite', s => s.put(new Blob([t]), `Free ebooks/${title}.txt`)); }
  else {
    let fs = meta.files.filter(f => f.format === '64Kbps MP3'); if (!fs.length) fs = meta.files.filter(f => f.format === 'VBR MP3'); if (!fs.length) throw Error('No recordings found');
    fs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); const mb = Math.round(fs.reduce((a, f) => a + +f.size, 0) / 1e6); if (!confirm(`Download "${title}"? ${fs.length} parts, ${mb} MB.`)) return note('Get');
    let n = 0; for (const f of fs) { const p = `LibriVox/${title}/${String(++n).padStart(2, '0')} ${clean(f.title || 'Part')}.mp3`, small = p.replace(/mp3$/, 'opus'); note(`${n} of ${fs.length}`); if (await idb('files', 'readonly', s => s.getKey(p)) || await idb('files', 'readonly', s => s.getKey(small))) continue; const r = await fetch(get(f)); if (!r.ok) throw Error('Download stopped. Try again to continue.'); const b = await r.blob(), o = await shrink(b, clean(f.title || 'Part')).catch(() => null); await idb('files', 'readwrite', s => s.put(o || b, o ? small : p)); }
  }
  note('Saved'); await refresh();
}
/** The same small format as the rest of the library, made on this device. Nothing when it would not help or the recording is too long for its memory. */
async function shrink(b, title) {
  if (b.size > 45e6 || !window.AudioEncoder) return null; const m = Ogg.mono(await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await b.arrayBuffer())); if (!m.length) return null;
  const w = Ogg.writer(24000, { TITLE: title }); try { for (let i = 0; i < m.length; i += 240000) await w.add(m.slice(i, i + 240000)); } catch (e) { w.drop(); throw e; } const o = await w.end(); return o.size > 1000 && o.size < b.size * .85 ? o : null;
}
function paintFound(list, box) {
  list = [...new Map(list.map(d => [d.identifier, d])).values()]; box.textContent = ''; if (!list.length) return;
  for (const [kind, name] of [['audio', 'Free audiobooks, read by people'], ['text', 'Free ebooks, read aloud by this app']]) {
    const l = list.filter(d => d.kind === kind); if (!l.length) continue;
    box.append(el('section', { className: 'shelf fnd' }, el('header', {}, el('h2', { textContent: name })), el('div', { className: 'grid' }, ...l.map(d => {
      const by = [d.creator].flat().filter(Boolean).slice(0, 2).join(', ') || 'Unknown author', btn = el('button', { textContent: 'Get', ariaLabel: 'Get ' + d.title }), note = t => { btn.textContent = t; btn.disabled = t !== 'Get' && t !== 'Try again'; };
      btn.onclick = async () => { note('Starting'); try { await getBook(d, note); } catch (e) { note('Try again'); say(e.message); } };
      const play = kind === 'audio' ? el('button', { textContent: 'Play', className: 'pri', ariaLabel: 'Play ' + d.title, onclick: async e => { const t = e.target; t.disabled = true; try { await streamBook(d); } catch (x) { say(x.message); } t.disabled = false; } }) : '';
      return el('div', { className: 'bk' }, cover({ title: String(d.title), kind, shelf: by, parts: [{}] }), el('b', { className: 'n', textContent: String(d.title) }), el('span', { textContent: by }), play, btn);
    }))));
  }
}

/* ---------- assistant ---------- */
const norm = t => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f']/g, '').match(/[\p{L}\p{N}\p{M}]+/gu) || [], FILL = new Set('the a an of by and to me my please book audiobook audio some something'.split(' '));
const best = (q, min) => bestOf(q, books, min);
/** How well one spoken word fits one word of a title: spelling and sound both count, so "saptashati" finds "Saptshati". */
function fits(x, y) {
  if (x === y) return 1; if (/^\d+$/.test(x) || /^\d+$/.test(y)) return +x === +y ? 1 : 0; const a = fold(x), b = fold(y); if (a === b) return .98; if (x.length > 3 && y.startsWith(x)) return .95; if (x.length < 4 || y.length < 4) return 0;
  const l = alike(a, b), k = bySound(x), n = bySound(y); return Math.max(l >= .7 ? l : 0, k.length > 2 && k === n ? .85 : 0);
}
const TONGUES = 'hindi english sanskrit bengali marathi tamil telugu gujarati punjabi urdu kannada malayalam spanish french german italian portuguese russian japanese chinese korean arabic', INLANG = new RegExp(`\\s*(?:\\bin (?:the )?(${TONGUES.replace(/ /g, '|')})(?: language)?|\\b(${TONGUES.replace(/ /g, '|')}) (?:version|translation|audio))\\b`, 'i');
/** "Seneca in Hindi": the language that was asked for, and the title without it. */
const inLang = q => { q = q.replace(/\s*(?:हिंदी|हिन्दी) में\s*/, ' in hindi ').trim(); const m = q.match(INLANG); return m ? { lang: (m[1] || m[2]).toLowerCase(), q: q.replace(m[0], ' ').replace(/\s+/g, ' ').trim() } : { q }; };
const isIn = (b, lang) => { const t = b.title.toLowerCase(), named = TONGUES.split(' ').filter(l => new RegExp(`\\b${l}\\b`).test(t)); return named.length ? named.includes(lang) : /[\u0900-\u097F]/.test(t) || /osho|ओशो/i.test(b.shelf + b.title) && b.online ? lang === 'hindi' : lang === 'english'; };
/** The book that was asked for, how sure that is (0 to 1), and the part when one was named: "Fountainhead part 3". */
function pickBook(q, list) {
  let part = 0; const said = q.toLowerCase().replace(/\bvolume\b/g, 'vol').replace(/[a-z]+/g, w => SPELT.indexOf(w) > 0 ? SPELT.indexOf(w) : w).replace(/\b(?:part|chapter|talk|episode|number) (?:number )?0*(\d+)\b/g, (_, n) => { part = +n; return ' '; });
  const w = norm(said).filter(x => !FILL.has(x) && !/^(?:stories|story|full|complete|from|book|books)$/.test(x)), use = w.length ? w : norm(said).filter(x => !FILL.has(x)); if (!use.length) return null; let top = null;
  for (const b of list) {
    const t = norm(b.title), h = norm(b.shelf), names = b.parts.length > 1 ? [] : t; let s = use.reduce((a, x) => a + Math.max(0, ...t.map(y => fits(x, y)), ...h.map(y => fits(x, y) * .9)), 0) / use.length;
    if (use.length > 1 && Math.max(...use.map(x => Math.max(0, ...t.map(y => fits(x, y)), ...h.map(y => fits(x, y))))) < .9) s -= .2; // two near-sounds and no real word is only a coincidence
    if (use.length > 1 && s < .9) { const one = alike(fold(use.join('')), fold(t.slice(0, use.length).join(''))); if (one > .8) s = Math.max(s, one); }
    if (part && b.parts.length < 2) { const n = names.filter(x => /^\d+$/.test(x)).map(Number); s += n.includes(part) ? .04 : n.length ? -.12 : 0; } s -= b.title.length / 5000; if (b.kind === 'audio') s += .01; if (!top || s > top.s) top = { b, s };
  }
  if (!top || top.s < .97) for (const b of list) if (b.parts.length > 1) b.parts.forEach((p, i) => {
    const t = norm(p.name || p), s = use.reduce((a, x) => a + Math.max(0, ...t.map(y => fits(x, y))), 0) / use.length - t.length / 500; if (s >= .75 && s > (top?.s || 0) + .03) top = { b, s, i, own: true };
  });
  if (top && part && !top.own && top.b.parts.length > 1) { const P = top.b.parts, k = P.findIndex(p => new RegExp('(?:part|ch|chapter|vol|\\s)\\W*0*' + part + '\\b', 'i').test((p.name || p).replace(/\d+\s*k\b/gi, ''))); top.i = k >= 0 ? k : part <= P.length ? part - 1 : undefined; }
  return top;
}
function bestOf(q, books, min = .6) { const m = pickBook(q, books); return m && m.s >= Math.max(min, .8) - .02 ? m.b : undefined; }
// "a free book about stoicism" -> "stoicism"
const subject = q => q.replace(/^(?:(?:an?|some|any|the)\s+)?(?:(?:free|good|new|online)\s+)*(?:(?:(?:audio\s?|e-?)?books?|something|anything)\s+(?:about|on|by|of|called|named)\s+)/i, '') || q;
const NUM = { half: .5, one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
const PLACES = [[/\b(?:songs?|dohas?|bhajans?|sangeet|baul|bhatiyali)\b/i, 'songs', 'songs and dohas'], [/osho/i, 'osho', 'Osho World'], [/shlok|gita|vedant|scriptur/i, 'shlok', 'the scriptures'], [/folder/i, 'dirs', 'your folders'], [/ebook/i, 'text', 'your ebooks'], [/audio ?book|library/i, 'audio', 'your audiobooks'], [/create|make/i, 'make', 'Create'], [/free/i, 'find', 'free books'], [/home|main/i, 'home', 'the main page']];
const THIS = /^(?:(?:this|that|the|what (?:he|she|it) (?:just )?said)(?: (?:last|current|same))?(?: (?:phrase|line|sentence|quote|passage|part|verse|words?))?|it)$/i;
/** Turns a spoken or typed request into a command. Hindi requests for the common controls work too. */
/** "look for all the books or videos about stoicism on google": what is wanted, and of which kind. */
function wantAll(t) {
  if (!/^(?:search|find|look|get|give|show|bring|check|download|fetch)\b/i.test(t)) return null; const KIND = /\b(?:e-?books?|pdfs?|audio ?books?|books?|videos?|recordings?|lectures?)\b/gi, k = (t.match(KIND) || []).join(' ').toLowerCase(); if (!k || /\b(?:verses?|shlok\w*|scriptures?)\b/i.test(t)) return null;
  if (!/\b(?:google|internet|web|online|all|every|youtube)\b|\bpdfs?\b|\bvideos?\b|\b(?:books|ebooks|audiobooks|recordings|lectures)\b/i.test(t) || /\b(?:my|our)\b/i.test(t)) return null;
  let q = t.replace(/\b(?:on|in|from|at|through|using|with)?\s*(?:the )?(?:google|you ?tube|internet|web)\b/gi, ' ').replace(/\bonline\b/gi, ' ').replace(/^\W*(?:(?:search|find|look|get|give|show|bring|check|download|fetch|for|up|me|all|every|any|some|the|of|and|or|free|good|an?)\b\s*)+/i, ' ');
  q = q.replace(/^\s*(?:(?:e-?books?|pdfs?|audio ?books?|books?|videos?|recordings?|lectures?|and|or|the|full|free|version|file|copy|all|any)\b[\s,]*)+(?:(?:about|on|of|by|for|called|named|related to|from)\b\s*)?/i, ' ').replace(/^\s*(?:and|or|for|about|on|of)\b/i, ' ').replace(/\b(?:e-?books?|pdfs?|audio ?books?|videos?)\b\s*$/i, ' ').replace(/^(?:\s*(?:the|an?))\b/i, ' ').replace(/\s+(?:and|or|for|on|in)\s*$/i, '').replace(/\s+/g, ' ').trim(); if (!q) return null;
  const vid = /video|lecture/.test(k), text = /pdf|e-?book/.test(k), aud = /audio|recording/.test(k), plain = /(?:^| )books?\b/.test(k); return { do: 'hunt', q, all: true, vid, topic: /\b(?:about|on|related to)\b/i.test(t.replace(/\bon (?:google|you ?tube|the)\b/gi, '')), where: vid && !text && !aud && !plain || /you ?tube/i.test(t) && !text && !/\b(?:google|internet|web|online|everywhere)\b/i.test(t) ? 'youtube' : '', kind: vid || plain || text && aud ? '' : text ? 'text' : aud ? 'audio' : '' };
}
function rule(t) {
  let m; t = t.trim().replace(/[.!?,\u0964]+$/, '').replace(/^(?:please|can you|could you|would you|okay|ok|now|just)[ ,]+/i, '').replace(/[ ,]+(?:please|for me|now)$/i, '');
  t = t.replace(/half an? hour/i, '30 minutes').replace(/\b(?:an? )?hour and a half\b|\bone and a half hours?\b/i, '90 minutes').replace(/\b(one|two) and a half\b/i, (_, n) => n.toLowerCase() === 'one' ? '1.5' : '2.5').replace(/\b(one|two) point (two five|seven five|five|two)\b/i, (_, n, d) => (n.toLowerCase() === 'one' ? 1 : 2) + { 'two five': .25, 'seven five': .75, five: .5, two: .2 }[d.toLowerCase()]).replace(new RegExp('\\b(' + Object.keys(NUM).sort((a, b) => b.length - a.length).join('|') + ')(?= (?:an? )?(?:min|sec|hour|hr|part|chapter|talk|x\\b|times))', 'gi'), w => NUM[w.toLowerCase()]).replace(/\btwo x\b|\bdouble\b/i, '2');
  const secs = (n, u) => +n * (/^h/i.test(u) ? 3600 : /^m/i.test(u) ? 60 : 1);
  if (/^(pause|stop|shut up|quiet|wait|be quiet)(?: (?:it|the )?(?:book|audiobook|playing|reading|audio))?$/i.test(t) || /^(रुको|रोको|बंद करो|रुक जाओ|पॉज)/.test(t)) return { do: 'pause' };
  if (/^(resume|continue|play|go on|keep going|carry on|unpause)(?: (?:it|the )?(?:book|audiobook|playing|reading))?$/i.test(t) || /^(चलाओ|चालू करो|जारी रखो|आगे पढ़ो)$/.test(t)) return { do: 'resume' };
  if (/^(?:restart|start over|start again|begin again|from the (?:start|beginning|top)|शुरू से.*)(?: (?:it|this|the|this) ?(?:book|audiobook|recording|talk|chapter|part)?)?$/i.test(t) || /^(?:(?:start|play|begin|read|go|take me|go back|jump|skip|rewind)\b ?(?:back )?(?:it |this |that |me )?(?:(?:the |this )?(?:book|audiobook|recording|talk|chapter|part) )?(?:over |again )?)(?:from|to|at) the (?:very )?(?:start|beginning|top)(?: again)?(?: of (?:it|(?:the|this) (?:book|audiobook|recording|talk|chapter|part)))?$/i.test(t)) return { do: 'top', part: /\b(?:chapter|part|talk)\b/i.test(t) };
  if (m = t.match(/^(?:play|start|read|begin|open) (.+?) (?:again )?from the (?:very )?(?:start|beginning|top)(?: again)?$/i)) return { do: 'play', q: m[1], top: true };
  if (/^(?:cancel|stop|turn off|switch off|remove|clear|end|no)\b.*\b(?:sleep|timer)\b|\b(?:sleep|timer)\b.*\b(?:off|cancel)$/i.test(t) && !/\d/.test(t)) return { do: 'sleep', off: true };
  if (/^(?:(?:set|start|turn on|put on)\b.*)?\b(?:sleep|sleep timer)$/i.test(t)) return { do: 'sleep', n: 30 };
  if (/\bsleep\b|turn off|stop (?:in|after)/i.test(t) && (m = t.match(/(\d+)\s*(min|hour|hr)?/i))) return { do: 'sleep', n: +m[1] * (/^h/i.test(m[2]) ? 60 : 1) };
  if (/^(?:no|nope|nah|never ?mind|cancel(?: that| it)?|forget it|no thanks?|नहीं|yes|yeah|yep|ok|okay|हाँ|हां)$/i.test(t)) return { do: 'late', no: !/^(?:y|ok|हा)/i.test(t) }; // the question it answers is over
  if (!/\b(?:gita|geeta|upanishad\w*|vedas?|krishna|krsna|kabir|shankara\w*|ashtavakra|astavakra|janaka)\b.*\babout\b/i.test(t) && /what (?:did|was|has)\b.*\b(?:say|said)|repeat (?:that|what|this)|say that again|क्या कहा/i.test(t)) return { do: 'said' };
  if (/^(?:what(?:'s)?|which)\b.*\b(?:playing|(?:book|audiobook) (?:is|was) (?:this|it)|am i (?:listening|hearing|reading)|are we (?:listening|hearing|reading))\b/i.test(t)) return { do: 'what' };
  if (m = t.match(/^(?:turn |switch |go |use |put |set )*(?:on |off |to |the |it )*(dark|night|light|day|white|black)(?: (?:mode|look|theme|screen))(?: (on|off))?$/i)) return { do: 'look', dark: /dark|night|black/i.test(m[1]) !== /\boff\b/i.test(t) };
  if (m = t.match(/^translate (?:(?:this|the|it|my)?(?: (?:audio ?book|book|ebook|one))?|(.+?))(?: (?:in)?to ([a-z]+))?$/i)) return { do: 'translate', q: m[1] || '', to: m[2] || '' };
  if (m = wantAll(t)) return m;
  if ((m = t.match(/^(?:open |show |ask |search |look )*(?:on |in )?google(?: search)?(?: for| about)? ?(.*)$/i)) || (m = t.match(/^(?:search|look up|look for|find)(?: for)? (.+?) (?:on|in|with|using) (?:google|the (?:web|internet))$/i)) || (m = t.match(/^look up (.+)$/i))) return { do: 'google', q: THIS.test(m[1].trim()) || !m[1].trim() ? '' : m[1].trim() };
  if (/\b(?:related|cross.?ref\w*|similar|connect\w*|match\w*)\b/i.test(t) && /\b(?:scriptur\w*|shlok\w*|verses?|gita|upanishad\w*|vedas?|vedant\w*|this|that|it)\b/i.test(t) || /^(?:which|what|find|show|any|tell me|give me)\b.*\b(?:scriptures?|verses?|shlok\w*)\b.*\b(?:about|say|on)\b/i.test(t) || /what (?:do|does|did|has|have) (?:the |lord |shri |sri |saint |guru )*(?:scriptures?|gita|geeta|upanishads?|vedas?|vedanta|krishna|krsna|shiva|ram|rama|ashtavakra|astavakra|shankara\w*|kabir|janaka)\b.{0,12}\b(?:say|said|says|teach|taught|tell|told|think|write|wrote)\b/i.test(t) || /(संबंधित|मिलते).*(श्लोक|शास्त्र)/.test(t)) { m = t.match(/\b(?:about|on|to|with|for)\s+(.+)$/i); const q = m?.[1].trim() || ''; return { do: 'related', q: THIS.test(q) || /^(?:this|that|it)\b/i.test(q) ? '' : q }; }
  if ((!/^(?:play|read|find|search|get|download)\b/i.test(t) || /^(?:play|read) (?:(?:it|this|that) )?(?:at|with|on)?\s*(?:\d(?:\.\d+)?|half|normal|full)?\s*(?:x|times|speed|faster|slower)\b/i.test(t)) && /speed|faster|slower|slow down|तेज|धीरे/i.test(t)) { m = t.match(/(\d(?:\.\d+)?)/); return m ? { do: 'speed', n: +m[1] } : { do: 'speed', by: /slow|down|धीरे|reduce|less/i.test(t) ? -1 : /normal/i.test(t) ? 0 : 1 }; }
  if (!/^(?:play|read|open|find|search|listen|get)\b/i.test(t) && /\bvolume\b|louder|quieter|softer/i.test(t)) { m = t.match(/(\d+)/) || t.match(/\b(ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half|full|max(?:imum)?)\b/i); const v = m && (+m[1] || { half: 50, full: 100, max: 100, maximum: 100 }[m[1].toLowerCase()] || NUM[m[1].toLowerCase()]); return { do: 'volume', n: m ? v / 100 : null, by: /down|quiet|soft|lower|less/i.test(t) ? -.2 : .2 }; }
  if (m = t.match(/^(?:go |skip |jump |move |rewind |fast )*(back|backward|forward|ahead|rewind|skip)?(?: by)? ?(\d+(?:\.\d+)?) ?(sec|min|hour|hr)\w*(?: (back|backward|forward|ahead))?$/i)) return { do: 'skip', n: secs(m[2], m[3]) * (/back|rewind/i.test(t) ? -1 : 1) };
  if (/^(?:go |skip |jump )*(?:back|rewind)(?: a (?:bit|little))?$|^पीछे/i.test(t)) return { do: 'skip', n: -30 }; if (/^(?:skip|(?:go |skip |jump )*(?:forward|ahead)(?: a (?:bit|little))?)$/i.test(t)) return { do: 'skip', n: 30 };
  if (/^(?:play |go to |skip to |the )*next(?: (?:part|chapter|talk|one|episode))?$|^अगला/i.test(t)) return { do: 'part', by: 1 }; if (/^(?:play |go to |go back to |the )*(?:previous|last)(?: (?:part|chapter|talk|one|episode))?$|^पिछला/i.test(t)) return { do: 'part', by: -1 };
  if (m = t.match(/^(?:play |go to |open |skip to )?(?:part|chapter|talk|episode) (\d+)$/i)) return { do: 'part', n: +m[1] };
  if (/youtube|यूट्यूब/i.test(t)) { m = t.replace(/\b(?:on|in|from|at)?\s*you ?tube\b/i, ' ').replace(/^\s*(?:(?:please|search|find|look|go|check|get|download|play|and|me|up|for|an?|the audiobook|audiobook|some)\s+)*(?:(?:audiobook|book|video)s?\s+)?(?:(?:for|of|about|called|named)\s+)?/i, '').replace(/\s+/g, ' ').trim(); if (m) return { do: 'hunt', q: m, where: 'youtube' }; }
  if (m = t.match(/^(?:make|create|generate|turn|convert|voice)\s+(?:me\s+)?(?:an?\s+|the\s+)?(?:audio ?book|audio|voice)?\s*(?:of|from|for|out of)?\s*(.+?)(?:\s+(?:in)?to (?:an? )?audio ?(?:book)?)?$/i)) return { do: 'voice', q: subject(m[1]) };
  if (/^(?:save|download|keep) (?:this|it)(?: (?:part|talk|book|offline))*$/i.test(t)) return { do: 'save' };
  if ((m = t.match(/^(?:open|go to|show)(?: me)?(?: the| my)? (.+)$/i)) && m[1].split(' ').length < 4) { const p = PLACES.find(p => p[0].test(m[1])); if (p && !/\d/.test(m[1])) return { do: 'goto', v: p[1], name: p[2] }; }
  if (m = t.match(/\b(?:gita|geeta)(?: chapter)? (\d+)(?:[ ,.:]+(?:verse |shlok\w* )?)(\d+)$/i)) return { do: 'verse', id: `bg-${m[1]}-${m[2]}`, name: `Bhagavad Gita ${m[1]}.${m[2]}` };
  if (m = t.match(/^(?:find|search(?: online)?(?: for)?|download|get|look for)\s+(?:me\s+)?(?:for\s+)?(.+?)(?:\s+(?:online|on the internet))?$/i)) return { do: 'find', q: subject(m[1].replace(/^(?:(?:the|an?|some)\s+)?(?:audio ?book|e-?book|book)\s+(?!of |about |on |by )/i, '')), kind: /\be-?book/i.test(m[1]) ? 'text' : /audio/i.test(m[1]) ? 'audio' : '' };
  if (m = t.match(/^(?:play|read|open|continue|resume|listen to|start|put on)\s+(?:me\s+)?(.+?)(?:\s+(online|from (?:the internet|osho world|librivox)))?$/i) || t.match(/^(.+?)\s*(?:चलाओ|सुनाओ|बजाओ)$/)) return { do: 'play', q: m[1], online: !!m[2] }; return null;
}
const RATES = () => [...$('rate').options].map(x => +x.value);
const byOsho = q => { const l = oshoFind(q); if (!l.length) return null; const hindi = l.filter(b => b.lang === oLang); return (hindi.length ? hindi : l).sort((a, b) => a.title.length - b.title.length)[0]; };
const left1 = m => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60, p = (n, w) => n ? `${n} ${w}${n > 1 ? 's' : ''}` : ''; return Number.isFinite(m) ? `, ${[p(h, 'hour'), p(r, 'minute')].filter(Boolean).join(' ') || 'under a minute'} left` : ''; };
/** Runs a command. Answers {text, go: play afterwards, keep: false when the book should stay paused, more: listen again}. */
/** The first whole sentences of a text, never a sentence cut in half. */
const wholeBit = (t, n) => { t = String(t).trim(); if (t.length <= n) return t; const c = t.slice(0, n), e = Math.max(...['. ', '? ', '! ', '\u0964 '].map(x => c.lastIndexOf(x))); return e > 40 ? c.slice(0, e + 1) : c.replace(/\s+\S*$/, '') + '...'; };
async function act(c, o) {
  const note = o.note, hits = o.hits; hits.textContent = '';
  const play = async (b, i, extra = '') => { if (b.online) note(`Connecting to ${b.online}. This can take a moment on slow internet...`); await openBook(b, i, undefined, !o.talk); if (!cur?.ready) return { text: $('tx').textContent || 'That could not be opened.' }; const nm = i != null && b.parts.length > 1 ? clean1(b.parts[i].name) : ''; return { text: `${extra}Playing ${nm || split(b)[0]}${b.online ? ', from ' + b.online : ''}.`, go: o.talk }; };
  const open1 = () => { if (!cur?.ready) throw Error('Nothing is open. Tell me what to play.'); };
  switch (c.do) {
    case 'pause': stop(); tick(); return { text: 'Paused.', keep: false };
    case 'resume': { if (cur?.ready) { if (!o.talk && !playing()) toggle(); return { text: '', go: o.talk }; } const b = books.concat(extraBooks).filter(b => prog[b.key]).sort((a, b) => prog[b.key].at - prog[a.key].at)[0]; return b ? play(b) : { text: 'Nothing to continue yet.' }; }
    case 'sleep': { if (c.off) { clearTimeout(slT); $('sleep').value = '0'; return { text: 'No timer. I will go on until you stop me.', dio: 1 }; } const n = Math.max(1, Math.min(600, c.n | 0)); clearTimeout(slT); slT = setTimeout(() => { stop(); tick(); $('sleep').value = '0'; }, n * 60000); { const s = $('sleep'); s.querySelector('.own')?.remove(); if (![...s.options].some(o => +o.value === n)) s.append(el('option', { className: 'own', value: n, textContent: n + ' min' })); s.value = String(n); } return { text: `Okay, I will stop in ${n} minute${n > 1 ? 's' : ''}.` }; }
    case 'speed': { const now = +$('rate').value, all = RATES().sort((a, b) => a - b), v = c.n ? all.reduce((a, x) => Math.abs(x - c.n) < Math.abs(a - c.n) ? x : a) : c.by === 0 ? 1 : all[Math.max(0, Math.min(all.length - 1, all.indexOf(now) + (c.by || 1)))]; $('rate').value = v; $('rate').onchange(); return { text: `Speed ${v}.` }; }
    case 'volume': { loudness(c.n ?? vol + c.by); const v = vol; return { text: `Volume ${Math.round(v * 100)} percent.` }; }
    case 'skip': { open1(); if (cur.b.kind === 'text') { jump(si + (c.n > 0 ? 1 : -1) * Math.max(1, Math.round(Math.abs(c.n) / 5))); return { text: '' }; } au.currentTime = Math.max(0, Math.min((au.duration || 1e9) - 1, au.currentTime + c.n)); const n = Math.abs(c.n), t = n % 60 ? `${n} seconds` : n >= 3600 ? `${n / 3600} hour` : `${n / 60} minute${n > 60 ? 's' : ''}`; return { text: `${c.n < 0 ? 'Back' : 'Forward'} ${t}.` }; }
    case 'top': { open1(); const b = cur.b, i = c.part ? cur.i : 0; await openBook(b, i, 0, !o.talk); return { text: `From the beginning${c.part && b.parts.length > 1 ? ' of ' + b.parts[i].name.split(',')[0] : ''}.`, go: o.talk }; }
    case 'part': { open1(); const b = cur.b, i = c.n ? c.n - 1 : cur.i + c.by; if (i < 0 || i >= b.parts.length) return { text: b.parts.length < 2 ? 'This one has only one part.' : `There are ${b.parts.length} parts, and that is not one of them.` }; await openBook(b, i, 0, !o.talk); return { text: b.parts[i].name.split(',')[0] + '.', go: o.talk }; }
    case 'look': { if ((document.documentElement.dataset.look === 'dark') !== c.dark) $('bLook').click(); return { text: c.dark ? 'The light is out.' : 'There is your daylight.', dio: 1 }; }
    case 'translate': {
      const b = c.q ? best(c.q) : cur?.b; if (!b) return { text: c.q ? 'I could not find that book here.' : 'Open the book first, then ask me to translate it.' }; await narrateBook(b, c.to ? undefined : 'en'); if (!$('mk').open) return { text: $('msg').textContent || 'This book has no words to translate yet.' };
      const s = $('mkLang'), o = c.to && [...s.options].find(o => o.textContent.toLowerCase().includes(c.to.toLowerCase())); if (o) { s.value = o.value; s.onchange(); } return { text: c.to && !o ? 'I cannot translate into that here. Choose from the list.' : `Check it and press Start, and I will put ${split(b)[0]} into ${s.selectedOptions[0].textContent.replace(/^Translate to /, '')}.`, keep: false };
    }
    case 'late': return { text: c.no ? 'All right. I leave it.' : 'Yes to what? My question has gone cold. Ask me again.', dio: 1 };
    case 'what': { open1(); const b = cur.b; return { text: `${split(b)[0]}${b.parts.length > 1 ? ', ' + b.parts[cur.i].name.split(',')[0] : ''}${b.kind === 'audio' ? left1((au.duration - au.currentTime) / 60) : ''}.` }; }
    case 'said': { note('Listening to that part again...'); const t = await justSaid(); return { text: t }; }
    case 'save': { open1(); if (!cur.b.online) return { text: 'This book is already in your library.' }; await keep(cur.b, cur.b.id ? null : cur.i); return { text: 'Saving it for offline listening.' }; }
    case 'goto': $('player').hidden = true; go(c.v); return { text: `Here ${/^(?:your|the scriptures|free books)/.test(c.name) ? 'are' : 'is'} ${c.name}.` };
    case 'verse': { if (!await Shl.has(c.id)) { go('shlok'); if (!await Shl.gita(...c.id.match(/\d+/g).map(Number))) return { text: `${c.name} is not on this device yet. Open Shlokas, then Get more.` }; } await openVerse(c.id); return { text: `${c.name}.`, keep: false }; }
    case 'google': {
      if (!navigator.onLine && c.q) { const l = await related(c.q, note, '').catch(() => []); hits.append(...l.map(x => verseCard(x.v, x.why))); return { text: `Google needs internet, and this device is offline.${l.length ? ` From the scriptures here, the closest is ${l[0].v.scripture} ${l[0].v.ref.replace('.', ', verse ')}. ${wholeBit(l[0].v.translation, 220)}` : ''}` }; }
      const q = c.q || await justSaid(), url = 'https://www.google.com/search?q=' + encodeURIComponent((c.q ? '' : '"') + q.split(/\s+/).slice(0, 30).join(' ') + (c.q ? '' : '"')), w = o.talk ? null : open(url, '_blank', 'noopener'), k = await webSays(q).catch(() => ({ text: '', from: [] }));
      hits.append(el('p', {}, el('a', { href: url, target: '_blank', rel: 'noopener', className: 'glink', textContent: 'Open the Google results' })), ...k.from.map(([t, u]) => el('p', {}, el('a', { href: u, target: '_blank', rel: 'noopener', textContent: t })))); return { text: k.text || `I found no free page that explains ${c.q ? c.q : 'that phrase'}. Tap the link to see what Google shows.` };
    }
    case 'related': {
      const here = !c.q && view === 'shlok' && $('player').hidden && Shl.E?.shlokas.find(s => s.id === Shl.E.state.activeId), q = c.q || here?.translation || here?.hindiMeaning || await justSaid(), l = await related(q, note, c.q ? o.said : '', here?.id); if (!l.length) return { text: 'I found no verse that truly matches that.' };
      hits.append(...l.map(x => verseCard(x.v, x.why))); if (!c.q) hits.prepend(el('q', { textContent: q.slice(0, 260) }));
      return { text: `The closest is ${l[0].v.scripture} ${l[0].v.ref.replace('.', ', verse ')}. ${wholeBit(l[0].v.translation, 260)}${l.length > 1 ? ` I also found ${l.slice(1).map(x => x.v.scripture + ' ' + x.v.ref.replace('.', ', verse ')).join(' and ')}.` : ''}` };
    }
    case 'play': {
      if (c.top) { const r = await act({ ...c, top: false }, o); if (r.go && cur?.ready) await openBook(cur.b, 0, 0, !o.talk); return r; }
      if (!c.b) { // a language was asked for: that version, or an offer to make it
        const w = inLang(c.q || ''); if (w.lang && w.q) { const mine = books.filter(b => b.kind === 'audio'), a = pickBook(w.q, mine.filter(b => isIn(b, w.lang))); if (a && a.s >= .8) return play(a.b, a.i);
          const x = pickBook(w.q, mine); if (x && x.s >= .8) { if (o.talk) return { ...choose(`You have ${split(x.b)[0]}, but not in ${w.lang[0].toUpperCase() + w.lang.slice(1)}. Shall I translate it?`, () => act({ do: 'translate', q: split(x.b)[0], to: w.lang }, o), () => ({ text: 'Okay, leaving it.' }), o) }; } } }
      if (c.b) return play(c.b, undefined, c.say ? c.say + ' ' : '');
      // "play a book", "play something": the last one heard, or any of the listener's own.
      if (/^(?:(?:an?|any|some|my|the|another|random|good|new|different|other)\s+)*(?:audio ?books?|books?|something|anything|it|this|that|one)(?: else)?$/i.test(c.q.trim())) { const mine = books.filter(b => b.kind === 'audio' && b !== cur?.b), last = cur?.b || mine.find(b => prog[b.key]); if (locked.length && !navigator.userActivation?.isActive && (!mine.length || (last || mine[0]).parts[0].f.shut)) return shutAway(c, o, last ? { b: last, i: prog[last.key]?.i || 0 } : null); if (/another|random|new|different|other|else/i.test(c.q) || !last) return mine.length ? play(mine[Math.floor(Math.random() * mine.length)]) : { text: 'There are no audiobooks on this device yet. Choose your folder on the main page.' }; return play(last); }
      const osho = /osho|ओशो/i.test(c.q) || c.online, m = c.online ? null : pickBook(c.q, books.filter(b => b.kind === 'audio').length ? books : []), b = m && m.s >= .8 ? m.b : null, t = byOsho(c.q.replace(/ओशो/, 'osho'));
      // The listener's own copy comes first: it starts at once and needs no internet.
      if (b && !(locked.length && b.parts[m.i || 0]?.f.shut && !navigator.userActivation?.isActive)) return play(b, m.i); if (!navigator.onLine && !locked.length && !(m && m.s >= .76)) return { text: `${c.q} is not on this device, and there is no internet to look for it.` }; if (locked.length && !c.online) { const k = pickBook(c.q, load('libIndex', [])); if (k && k.s >= .8) return shutAway(c, o, k); }
      if (t && (osho || norm(c.q).filter(x => !FILL.has(x)).length > 1 || !b)) return play(t); if (b) return play(b);
      const online = async () => { note(`"${c.q}" is not in your library. Looking online...`); const r = (await findOnline(subject(c.q))).filter(d => d.kind === 'audio' || !o.talk); paintFound(r, hits);
      const a = r.find(d => d.kind === 'audio'); if (a) { note('Found it. Starting...'); $('tk').hidden || 0; await streamBook1(a, o); return { text: `Playing ${a.title}, a free LibriVox recording.`, go: o.talk }; } if (o.talk) { const l = await hunt(subject(c.q), 'free', 'text', note).catch(() => []); if (l.length) { const a = await offer(l, o); return a.more ? { ...a, text: 'There is no free recording. ' + a.text } : a; } } return { text: `I found no free recording or ebook of ${c.q}.` };
      };
      if (!osho && o.talk && m && m.s >= .76) return choose(`Did you mean ${split(m.b)[0]}?`, () => play(m.b, m.i), () => online(), o); if (locked.length && !c.online) return shutAway(c, o, null);
      return online();
    }
    case 'hunt': { if (!navigator.onLine) return { text: 'Looking for new books needs internet. Offline, I can play what is on this device.' }; return huntAll(c, o); }
    case 'voice': { const b = THIS.test(c.q) || /^(?:this|it)\b/i.test(c.q) ? cur?.b : books.find(b => b.kind === 'text' && b === bestOf(c.q, books.filter(x => x.kind === 'text'))); if (!b) return act({ do: 'hunt', q: c.q, kind: 'text' }, o); if (b.kind !== 'text') return { text: 'That is already an audiobook.' }; asking = { yes: async () => { asking = null; const j = await voiceBook(b); return { text: `It is in line${Lap.info ? ' on the laptop, and you can follow it under Create' : ' on this device, and you can follow it on the main page'}. The audiobook will be about ${j.hours < 1 ? Math.max(1, Math.round(j.hours * 60)) + ' minutes' : j.hours.toFixed(1) + ' hours'} long. ${Lap.info ? 'Keep the laptop on.' : 'Keep this page open.'}` }; }, no: () => { asking = null; return { text: 'Okay, leaving it.' }; } }; return { text: `Shall I make ${split(b)[0]} into an audiobook?`, more: true }; }
    case 'find': { if (o.talk) { const mine = best(c.q); if (mine && !c.kind) { asking = { yes: () => { asking = null; return play(mine); }, no: () => { asking = null; return act({ do: 'hunt', q: c.q, kind: c.kind }, o); } }; return { text: `You already have ${split(mine)[0]}. Shall I play it?`, more: true }; } return act({ do: 'hunt', q: c.q, kind: c.kind }, o); } c.q = subject(c.q); note(`Searching free books for "${c.q}"...`); if (!o.talk) draw(); const mine = o.talk ? books.filter(b => best(c.q) === b) : [], os = o.talk ? oshoFind(c.q).slice(0, 4) : [], r = await findOnline(c.q).catch(e => { if (mine.length || os.length) return []; throw e; }); paintFound(r, hits); if (mine.length + os.length) hits.prepend(shelf('Ready to play', [...mine, ...os], false, true));
      const n = r.length + mine.length + os.length; return { text: !n ? `No free books found for "${c.q}". Try fewer words, or just the author's name.` : o.talk ? `I found ${n}. ${mine[0] ? 'You already have ' + split(mine[0])[0] : 'The first is ' + (os[0]?.title || r[0].title)}.` : '' }; }
    default: return { text: c.say || 'I did not understand that. Try "play Cosmos" or "find Sherlock Holmes".' };
  }
}
async function streamBook1(d, o) { await streamBook(d); if (o.talk) { stop(); tick(); } }
/** Understands one request, typed or spoken, and carries it out. */
/** Small mishearings of the listener on this device, put right before a command is read. */
function mend(t) { t = t.replace(/^(\W*(?:play|open|start) )(?:store|stores|oh so|usher|oshu|ocean|oshin|a show|the show|show)(?= (?:g|k)[ie]+th?a\b|\W*$)/i, '$1Osho'); t = t.replace(/\bs(?:h|c|ch)?l[aeiou]+c?k[aeiou]*(?:s|rs|r)?\b/gi, w => /^(?:slack|slacks|slick|sleek|slicker|slicks)$/i.test(w) ? w : 'shlokas');
  t = t.replace(/\b(?:osha|ocho|oshow|oh ?show|oso|asho|osh oh)\b/gi, 'Osho').replace(/\b(?:geetha|gitah|keeta|guitar) (?=darshan)/gi, 'Geeta ').replace(/\b(?:sloka|shlok|shloker|schloker|schloka|shlocker|slowka|sholka)s?\b/gi, 'shlokas').replace(/\bu ?tube\b/gi, 'YouTube');
  if (t.trim().split(/\s+/).length <= 4) t = t.replace(/^\W*(?:paws|paz|pass|pons|pores|pours|pose|pas|paus|pawse|cause)\b/i, 'pause').replace(/^\W*(?:resumed|rezoom|the zoom)\b/i, 'resume').replace(/^\W*(?:plate|played|clay|pray)\b/i, 'play').replace(/^\W*(?:speed app|speeder|speed of)\b/i, 'speed up').replace(/^\W*(?:slowed|slow) (?:town|done)\b/i, 'slow down');
  return t;
}
/* ---- names of scriptures, found by how they sound ---- */
const SCR = [['ashtavakra', 'Ashtavakra Gita', 'Ashtavakra Gita', 'ashtavakra_all'], ['avadhuta', 'Avadhuta Gita', 'Avadhuta Gita', 'avadhuta_all'], ['ribhu', 'Ribhu Gita', 'Ribhu Gita', 'ribhu_all'], ['bhagavad', 'Bhagavad Gita', 'Bhagavad Gita', 'gita_all'], ['bhagwat', 'Bhagavad Gita', 'Bhagavad Gita', 'gita_all'], ['kabir', 'Kabir', 'Kabir Vani (Hindi)', 'kabir_all'], ...['Isha', 'Kena', 'Katha', 'Mundaka', 'Mandukya', 'Taittiriya', 'Aitareya', 'Chandogya', 'Shvetashvatara'].map(n => [n.toLowerCase(), n + ' Upanishad', 'Upanishads', 'upanishads_mukhya', n])];
const bySound = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '').replace(/sh|ch|z|x/g, 's').replace(/ph/g, 'f').replace(/[wb]/g, 'v').replace(/[gcq]/g, 'k').replace(/d/g, 't').replace(/m/g, 'n').replace(/[aeiouyh]/g, '').replace(/(.)\1+/g, '$1');
function alike(a, b) { if (!a || !b) return 0; let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return 1 - p[b.length] / Math.max(a.length, b.length); }
/** What the small listener tends to write for these names. */
const ODD = { 'a secret': 0, 'asthma': 0, 'asthma cre': 0, 'astra vacuum': 0, 'avenue de guida': 1, 'avit you to': 1, 'average ure': 1, 'other duta': 1, 'bag of ed': 3, 'bag of it': 3, 'bug of it': 3, 'bag of': 3, 'cabular': 5, 'caveat': 5, 'cabin': 5, 'cover': 5, 'cabinet': 5, 'cathar': 8, 'catholic': 8 };
const SPELT = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
/** "open Ashtavakra Gita chapter 2": which scripture was meant, where in it, and how sure that is. */
function named(t) {
  t = t.trim().replace(/[.!?,\u0964]+$/, '').replace(/^(?:please|can you|could you|okay|ok|now)[ ,]+/i, '').replace(/^open(?=[a-z]{4})/i, 'open ').replace(/\be?up[aeiou]*n[aeiou]*sh?[aeiou]* ?[aeiou]?ds?\b|\by?up[ai]n[aeiou]*sh?[aeiou]*ds?\b/gi, 'upanishad').replace(/([a-z])(g[ie]+ta)\b/gi, '$1 $2'); const m = t.match(/^(open|opened|show|go to|take me to|read|play|start|recite|chant)\s+(?:me\s+|up\s+|the\s+|my\s+)*(.+)$/i); if (!m) return null;
  let q = m[2].toLowerCase().replace(/\b(twenty|thirty|forty|fifty|sixty|seventy)(?:[ -](one|two|three|four|five|six|seven|eight|nine))?\b/g, (_, a, b) => ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy'].indexOf(a) * 10 + 20 + (b ? SPELT.indexOf(b) : 0)).replace(/[a-z]+/g, w => SPELT.includes(w) ? SPELT.indexOf(w) : w); const n = q.match(/\d+/g)?.map(Number) || [];
  q = q.replace(/\d+/g, ' ').replace(/\b(?:chapter|verse|shlokas?|sloka|part|and|from|number|dohas?|vani|scripture)\b/g, ' '); const key = q.replace(/[^\p{L}\p{M}]+/gu, ' ').trim(), out = (s, how) => ({ s, how, n, verb: m[1].toLowerCase(), key }), known = load('heardAs', {})[key];
  if (known) { const s = SCR.find(s => s[1] === known); if (s) return out(s, 1); }
  const git = /\b(?:g[ie]+th?a|g[ie]+ta|k[ie]+ta|geetha|gitah)\b/, upa = /\bu?pan[ie]*sh?[aeiou]*[dt]s?\b/, tail = git.test(key) || upa.test(key), core = key.replace(git, ' ').replace(upa, ' ').trim();
  if (!core) return git.test(key) ? out(SCR[3], 1) : upa.test(key) ? out(['upanishads', 'the Upanishads', 'Upanishads', 'upanishads_mukhya'], 1) : null;
  const near = /^(?:h?a(?:sh?|c|z)?th?[aeiou]*[ -]?[vwb][aeiou]*[krcg]?[aeiou]*[krcg]?r?[a-z]{0,4}|ashta?v[a-z]*)$/.test(core) && /^h?a(?:s|z)/.test(core) ? 0 : /^a[vb][aeiou]*[ -]?[dt]h?[aeou]+[td]h?[aeiou]*$/.test(core) ? 1 : /^bh?ag[aeiou]*[vw][aeiou]*[dt]?h?$/.test(core) ? 3 : null; if (near != null) return out(SCR[near], .92);
  const odd = ODD[core] ?? (/^av(?:er|en|it|id|ad|at)/.test(core) ? 1 : null); if (odd != null && (tail || /^(?:open|show|go|take)/i.test(m[1]))) return out(SCR[odd], tail ? .85 : .7);
  if (core.length > 24 || /^(?:settings?|menu|page|home)$/.test(core)) return null; const a = bySound(core); let top = null; if (/^(?:about|abed|above|abide|avoid|edit|audio)$/.test(core)) return null;
  for (const s of SCR) { const b = bySound(s[0]), up = !!s[4]; let how = core === s[0] ? 1 : b.length < 4 || a.length < 3 ? (b === a && (tail || !up) ? .9 : 0) : Math.max(alike(a, b), tail ? 0 : alike(a, b + (up ? 'pnst' : 'kt'))); if (tail && up !== upa.test(key)) how *= .8; if (Math.min(a.length, b.length) < 5 && !tail && a !== b) how = Math.min(how, .7); if (!top || how > top.how) top = { s, how }; }
  return top.how >= .55 ? out(top.s, top.how) : null;
}
/** True when a line that was heard makes sense as a command here. The listener offers several guesses. */
function sure(t) { t = mend(t.trim()); const r = rule(t); return /^(?:next|previous|save|explain|read|play|recite) (?:this |the )?(?:verse|shlokas?)\W*$/i.test(t) || !!(r && !['play', 'find', 'voice'].includes(r.do)) || named(t)?.how >= .75 || !!(r?.do === 'play' && best(r.q, .75)); }
async function openScripture(x, o) {
  const [, name, scripture, key, up] = x.s; $('player').hidden = true; go('shlok'); await Shl.has(''); const E = Shl.E, mine = () => E.shlokas.filter(s => s.scripture === scripture && (!up || s.ref.startsWith(up + ' '))), num = s => (s.ref.match(/[\d.]+$/) || [''])[0], [ch, no] = x.n;
  const pick = l => { const w = ch ? no ? `${ch}.${no}` : `${ch}` : ''; return w ? l.find(s => num(s) === w) || (!no && l.find(s => num(s).startsWith(w + '.'))) : l.find(s => !E.state.masteredIds?.includes?.(s.id)) || l[0]; };
  const show = () => { const s = pick(mine()); if (!s) return { text: ch ? `I could not find that verse in ${name}.` : `${name} is not on this device yet.` }; Shl.show(s.id); if (/^(?:read|play|recite|chant|start)$/.test(x.verb)) { Shl.hold(true); return { text: `${`${name} ${num(s)}`.trim()}.`, go: true }; } return { text: `${name} ${num(s)}.`, keep: false }; };
  if (key === 'gita_all' && ch) { if (await Shl.gita(ch, no || 1)) return /^(?:open|opened|show|go|take)/.test(x.verb) ? { text: `${name} ${ch}.${no || 1}.`, keep: false } : (Shl.hold(true), { text: '', go: true }); return { text: 'That verse is not on this device yet.' }; }
  const r = show(), few = mine().length < (up ? 8 : 25); if (!few) return r; if (!navigator.onLine) return { text: `${mine().length ? 'Only a few verses' : 'No verses'} of ${name} are on this device. Connect to the internet once to get the rest.`, keep: false };
  const verb = /^(?:read|play|recite|chant|start)$/.test(x.verb);
  if (verb && !mine().length) { o.note(`Getting ${name}. This is needed only once...`); try { await E.catalog.find(c => c.key === key).download(); } catch { } const s = show(); return s.go ? s : { text: `${name} could not be downloaded now. Try again in a moment.`, keep: false }; }
  if (r.go && mine().length) { const c = E.catalog.find(c => c.key === key); Promise.resolve(c?.download()).catch(() => { }); return r; }
  return choose(`${mine().length ? 'Only a few verses' : 'No verses'} of ${name} are on this device. Shall I download the rest?`, async () => { o.note(`Getting ${name}...`); const c = E.catalog.find(c => c.key === key); await c.download(); return show().text ? { ...show(), text: `${name} is ready.` } : { text: 'It could not be downloaded now. Try again later.' }; }, () => r.go ? r : { text: 'Okay.', keep: false }, o);
}
/** Asks a yes or no question, by voice and with two buttons. */
/** Android locks the chosen folder whenever the page has been closed. Only a tap can open it, so this asks for one and then plays. */
const clean1 = n => n.replace(/\(.*?\)|[_|]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 9).join(' ');
function shutAway(c, o, k) {
  const b1 = el('button', { type: 'button', className: 'pri', textContent: 'Open my library', onclick: async () => { if (!await unlock()) return; o.hits.textContent = ''; const b = k && books.find(b => b.key === k.b.key); if (b) { await openBook(b, k.i, undefined, true); $('tkSay').textContent = `Playing ${split(b)[0]}.`; } else Talk.run('play ' + c.q, true); } });
  o.hits.replaceChildren(el('div', { className: 'row' }, b1)); return { text: k ? `${split(k.b)[0]} is in your folder, but Android has locked the folder. Tap Open my library and it will play.` : 'Android has locked your book folder since the page was closed. Tap Open my library, then I can play your books.', keep: false };
}
function choose(text, yes, no, o) {
  asking = { yes: () => { asking = null; o.hits.textContent = ''; return yes(); }, no: () => { asking = null; o.hits.textContent = ''; return no(); } };
  o.hits.replaceChildren(el('div', { className: 'row' }, ...['Yes', 'No'].map((t, i) => el('button', { type: 'button', className: i ? '' : 'pri', textContent: t, onclick: () => { Talk.hush(); Talk.run(t, true); } })))); return { text, more: true };
}
async function command(t, o) {
  const care = Dio.care(t); if (care) return care;
  if (o.talk) t = mend(t);
  if (asking?.pick) { const p = asking.pick(t); if (p) return p; if (!o.talk) asking = null; }
  if (asking && o.talk) { const a = asking; if (QUIT.test(t.trim())) { asking = null; o.hits.textContent = ''; return { text: 'Okay.' }; } if (YES.test(t.trim())) return surely(t) ? a.yes() : { text: 'Was that a yes for me? Say "yes, do it", or "next".', more: true }; if (NO.test(t.trim())) return a.no(); asking = null; }
  { const s = await Songs.ask(t, o); if (s) return s; }
  o.said = t; const r = rule(t), vs = await Shl.ask(t, r, o); if (vs) return vs;
  const x = (!r || ['play', 'goto', 'verse'].includes(r.do)) && !(r?.do === 'play' && /^(?:play|listen|start)/i.test(t) && best(r.q, .75)) && !(r?.do === 'goto' && r.v !== 'shlok') && named(t);
  if (x && x.how >= .75) return openScripture(x, o);
  if (x && o.talk && r?.do !== 'goto' && !(r?.do === 'play' && best(r.q, .75)) && (x.how >= .65 || /^(?:open|show|go|take)/.test(x.verb))) return x.verb === 'play' && x.how < .75 ? act(r, o) : choose(`Did you mean ${x.s[1]}?`, () => { store('heardAs', { ...load('heardAs', {}), [x.key]: x.s[1] }); return openScripture(x, o); }, () => r ? act(r, o) : { text: 'Okay. Please say it again.', more: true }, o); if (r && !(r.do === 'play' && !best(r.q) && !byOsho(r.q) && !r.online && await AI.ready() && r.q.split(' ').length > 6)) return act(r, o);
  if (!r && !o.talk && t.split(/\s+/).length < 5 && !/\?$/.test(t)) { draw(); return act({ do: 'find', q: t }, o); } // plain title or author: library above, free books below
  if (o.talk && Talk.dio) { const me = Dio.self(t); if (me) return { text: me, dio: true }; }
  if (o.talk ? !await AI.ready() : !await AI.ensure(o.note)) { if (o.talk) { const b = best(t, .75) || byOsho(t); if (b) return act({ do: 'play', b }, o); if (navigator.onLine && /^(?:who|what|when|where|why|how|tell me about|क्या|कौन)\b/i.test(t)) return act({ do: 'google', q: t.replace(/^(?:who|what) (?:is|was|are|were) |^tell me about |\?$/gi, '') }, o); return { text: 'I know commands like play, pause, faster, find, Google and related scriptures. For open questions, set up the offline AI in my settings, or connect the laptop.' }; } return act({ do: 'find', q: r?.q || t }, o); }
  o.note('Thinking...');
  const near = books.map(b => ({ b, s: norm(t).filter(w => norm(b.title + ' ' + b.shelf).includes(w)).length })).sort((a, b) => b.s - a.s).slice(0, PC ? 150 : 45).map(x => x.b);
  // The small AI on a phone picks "play" far too easily, so it only chooses a book when the request is about one; anything else gets a plain answer.
  const bookish = /\b(?:play|listen|hear|read|start|put on|open|books?|audiobooks?|ebooks?|story|stories|novels?|recommend|suggest|library|recordings?|lectures?|talks? (?:by|on|about))\b|सुन|चला|बजा|पढ़|किताब|कहानी/i.test(t) || !!best(t, .75);
  if ((!PC && !bookish) || o.talk && Dio.hurt(t)) { const a = (await AI.ask([{ role: 'system', content: (Dio.hurt(t) ? Dio.GENTLE : Talk.dio ? Dio.WHO + Dio.VARY : 'You are a warm, witty friend who knows philosophy.') + ' Answer in one to three short spoken sentences. No lists, no symbols. If you are not sure, say so.' }, ...Dio.past(Dio.hurt(t) ? 0 : Lap.info ? 3 : 1), { role: 'user', content: t }], { max: Lap.info ? 130 : 90, live: o.live })).replace(/[*_#`]+/g, '').replace(/\s+/g, ' ').trim(), end = Math.max(...['.', '!', '?', '।'].map(x => a.lastIndexOf(x))); const out = Dio.anew(end > 20 ? a.slice(0, end + 1) : a, t); if (!Dio.hurt(t)) Dio.heard(t, out); return { text: out, dio: true }; }
  let j; try { j = await AI.json([{ role: 'system', content: `You control an audiobook player${o.talk ? ' and talk with its listener. ' + (Talk.dio ? Dio.WHO + Dio.VARY : 'You are a witty, cheeky, warm friend') + ' Be brief and stay truthful' : ''}. Reply only with JSON: {"do":"play"|"find"|"google"|"related"|"answer","n":number,"q":"search words","say":"one or two short sentences"}.\n"play": pick the one book from the list that fits the request and give its number n.\n"find": the user wants a book that is not in the list; put title or author words in q.\n"google": the user wants current or factual information you are not sure about; put the search in q.\n"related": the user wants verses or scriptures about a subject; put the subject in q.\n"answer": anything else; answer in say.\nNever invent a book number.${cur ? '\nNow open: ' + cur.b.title : ''}\nBooks:\n${near.map((b, i) => `${i + 1}. ${b.title} (${b.shelf})`).join('\n')}` }, ...(o.talk ? Dio.past(3).map(m => m.role === 'assistant' ? { ...m, content: JSON.stringify({ do: 'answer', say: m.content }) } : m) : []), { role: 'user', content: t }], 220); } catch (e) { const b = best(t, .75) || byOsho(t); if (b) return act({ do: 'play', b }, o); if (o.talk && /^(?:who|what|when|where|why|how|tell me|क्या|कौन)/i.test(t)) return act({ do: 'google', q: t.replace(/^(?:who|what) (?:is|was|are|were) |^tell me about |\?$/gi, '') }, o); throw e; }
  const b = near[Math.round(j.n) - 1]; if (j.do === 'play' && b) return act({ do: 'play', b, say: j.say }, o); if ((j.do === 'find' || j.do === 'play') && (j.q || r?.q)) return act({ do: 'find', q: j.q || r.q }, o); if (['google', 'related'].includes(j.do) && j.q) return act({ do: j.do, q: j.q }, o); if (o.talk && j.say) { j.say = Dio.anew(String(j.say), t); Dio.heard(t, j.say); } return { ...await act({ do: 'answer', say: j.say }, o), dio: true };
}
$('ask').onsubmit = async e => {
  e.preventDefault(); const t = $('askQ').value.trim(), out = $('askOut'); if (!t) return; out.textContent = '';
  try { const r = await command(t, { talk: false, hits: $('askHits'), note: x => out.textContent = x }); out.textContent = r.text || ''; } catch (x) { out.textContent = x.message; }
};

/* ---------- where a verse appears in the library ---------- */
async function verseSearch(v) {
  const box = $('refs'); box.hidden = false; box.textContent = ''; $('player').hidden = true; const list = el('div'), state = el('p', { className: 'dim', textContent: 'Checking your books...' });
  box.append(el('div', { className: 'row sp' }, el('h2', { textContent: `${v.scripture} ${v.ref} in your library` }), el('button', { textContent: 'Close', onclick: () => box.hidden = true })), el('p', {}, el('a', { href: 'vedanta.html#verse=' + encodeURIComponent(v.id), textContent: 'Back to the verse' })), state, list); scrollTo(0, 0);
  const row = (title, why, quote, go) => list.append(el('button', { className: 'book', onclick: go }, el('b', { textContent: title }), el('span', { className: 'dim', textContent: why }), quote ? el('q', { textContent: quote }) : ''));
  for (const f of Refs.books(v, books.map(brief))) row(f.title, f.why, '', () => openBook(books.find(b => b.key === f.key), f.part ?? 0));
  const found = []; let n = 0, unread = 0; const all = books.flatMap(b => b.parts.map((p, i) => ({ b, p, i })));
  for (const { b, p, i } of all) {
    state.textContent = `Reading ${++n} of ${all.length}...`; if (box.hidden) return; const k = p.subs && SUB.find(x => p.subs[x]); if (b.kind === 'audio' && !k) { unread++; continue; }
    try { const ss = b.kind === 'audio' ? parseSubs(await (await p.subs[k].get()).text(), k) : toSegs(await fileText(await p.f.get(), p.f.ext)), r = Refs.passage(v, ss, Refs.about(v, b.title + ' ' + p.name)); if (r) found.push({ b, i, r, t: b.kind === 'audio' ? ss[r.i].s : r.i, q: ss.slice(r.i, r.i + 3).map(s => s.t).join(' ').slice(0, 180) }); } catch { }
  }
  found.sort((a, b) => b.r.score - a.r.score).slice(0, 20).forEach(f => row(f.b.title + (f.b.parts.length > 1 ? ', ' + f.b.parts[f.i].name : ''), f.r.why + (f.b.kind === 'audio' ? ', at ' + fmt(f.t) : ''), f.q, () => openBook(f.b, f.i, f.t)));
  state.textContent = (found.length ? `${found.length} exact passage${found.length > 1 ? 's' : ''} found.` : 'No exact passage found in books that have text.') + (unread ? ` ${unread} recordings have no subtitles, so their words could not be checked.` : '');
}

/* ---------- Samsung's browser: listening, folders and the offline AI are made for Chrome ---------- */
if (/SamsungBrowser/i.test(navigator.userAgent) && !load('stayHere', 0)) {
  const box = el('div', { className: 'box' }, el('h2', { textContent: 'Open this in Chrome' }), el('p', { textContent: 'You are using the Samsung browser. Talking to the assistant and choosing your book folder work properly in Chrome.' }),
    el('div', { className: 'row' }, el('a', { className: 'glink', href: `intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end`, textContent: 'Open in Chrome', onclick: e => {
      // The laptop link goes along after the #, which stays on this device and is never sent to the website.
      const c = Lap.cfg, code = c ? 'link=' + btoa(JSON.stringify({ a: c.a, k: c.k })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';
      e.currentTarget.href = `intent://${location.host}${location.pathname}${code && '#' + code}#Intent;scheme=https;package=com.android.chrome;end`;
    } }), el('button', { type: 'button', textContent: 'Stay here', onclick: () => { store('stayHere', 1); box.remove(); } })));
  $('tabs').after(box);
}

/* ---------- start ---------- */
async function route() {
  const m = location.hash.match(/^#(open|ref|link)=(.+)/); if (!m) return; history.replaceState(null, '', location.pathname);
  try { if (m[1] === 'link') return pair(m[2]); const j = JSON.parse(decodeURIComponent(m[2])); if (m[1] === 'ref') return await verseSearch(j); const b = books.find(b => b.key === j.k); if (b) await openBook(b, j.i); else say('Open your library folder first, then try that link again'); } catch { say('That link could not be opened'); }
}
addEventListener('hashchange', route);
(async () => {
  if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r, { once: true })); // on a slow line the last files are not there yet
  const k = location.protocol === 'http:' && location.hash.match(/^#k=(.+)/); // opened straight from the laptop
  if (k) { await fetch('api/login', { method: 'POST', headers: { 'X-Key': k[1], 'X-Player': '1', 'Content-Type': 'application/json' }, body: '{}' }).catch(() => { }); history.replaceState(null, '', location.pathname); }
  PC = await (k ? fetch('api/hello').then(r => r.ok ? r.json() : null, () => null) : PCINFO) || false;
  $('lapPhone').hidden = !!PC; $('lapPc').hidden = !PC || PC.remote; $('lapBox').hidden = !!(PC && PC.remote);
  if (PC) { $('bFolder').hidden = true; $('tScan').hidden = !PC.ocr; watch(); if (!PC.remote) Lap.call('api/link').then(paintLink).catch(() => { }); }
  else { try { dirs = await idb('kv', 'readonly', s => s.get('dirs')) || []; const old = !dirs.length && await idb('kv', 'readonly', s => s.get('dir')); if (old) dirs = [old]; } catch { } if ('serviceWorker' in navigator && isSecureContext) { const sw = navigator.serviceWorker, had = !!sw.controller; sw.register('sw.js').then(r => { r.update().catch(() => { }); document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => { }); }); }).catch(() => { });
    // A new version starts by itself when nothing is playing or being said.
    if (had) sw.addEventListener('controllerchange', () => { const go = () => { if (playing() || Shl.on || Songs.on() || Talk.mode !== 'idle' || !$('tk').hidden || !$('player').hidden || document.activeElement?.matches('input,textarea')) return setTimeout(go, 5000); location.reload(); }; go(); }); } paintLap(); }
  paintMove(); ytSetup(); try { await refresh(); } catch (e) { say('Could not load the library: ' + e.message); }
  await route(); if (!PC && Lap.cfg) (load('pending', []).length ? sync() : Lap.connect());
})();

// Finds the linked laptop again by itself, so that its voice takes over whenever it is near.
if (!PC) { const find = async () => { if (document.hidden || !Lap.cfg || Lap.info) return; if (await Lap.connect() && await Natural.lapWarm()) say('Your laptop is connected and does the reading voice now.'); }; setTimeout(find, 2500); setInterval(find, 60000); let kind = navigator.connection?.type; const gone = () => { if (Lap.info) { Lap.info = null; paintLap(); } Lap.miss = 0; }; addEventListener('offline', gone); addEventListener('online', () => setTimeout(find, 1500)); navigator.connection?.addEventListener?.('change', () => { const k = navigator.connection.type; if (k !== kind) { kind = k; gone(); setTimeout(find, 1500); } }); const net = {}; for (const name of ['local-network', 'local-network-access']) navigator.permissions?.query({ name }).then(q => { const see = () => { net[name] = q.state; const v = Object.values(net); Lap.ask = !v.includes('granted') && (v.includes('denied') ? 'denied' : 'prompt'); Linking.paint(); if (q.state === 'granted') find(); }; q.onchange = see; see(); }).catch(() => { }); /* links the moment Allow is tapped */ document.addEventListener('visibilitychange', () => setTimeout(find, 800)); }

// Ask the browser not to clear saved books when the phone runs low on space.
if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});

if (location.protocol === 'file:') { const s = $('start'); setTimeout(() => { s.hidden = false; s.prepend(el('div', {}, el('h2', { textContent: 'Open this with "Open Player (PC)"' }), el('p', { textContent: 'You opened the page as a plain file. Natural voices, downloads and your laptop library only work when you double-click "Open Player (PC)" in the Audiobooks (small) folder.' }))); }, 800); }
/** Pressing a button while the keyboard is open: the keyboard may only close after the press, or the button moves away from under the finger. */
const typing = () => document.activeElement?.matches?.('input, textarea');
document.addEventListener('mousedown', e => { if (typing() && e.target.closest?.('button')) e.preventDefault(); }, true);
document.addEventListener('click', e => { const b = e.target.closest?.('button'), a = document.activeElement; if (b && typing() && matchMedia('(pointer: coarse)').matches) setTimeout(() => { if (document.activeElement === a) a.blur(); }); }, true);
