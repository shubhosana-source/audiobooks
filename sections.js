'use strict';
/* Osho World, folders, Shloka Studio and Create. Loaded after index.html's own script. */
const row = (...k) => el('div', { className: 'row' }, ...k), btn = (t, f, pri) => el('button', { type: 'button', textContent: t, onclick: f, className: pri ? 'pri' : '' });

/* ---------- Osho World: free talks, streamed from oshoworld.com ---------- */
let OSHO = [], oLang = load('oshoLang', 'hi');
const oshoReady = fetch('osho.json').then(r => r.json()).then(j => {
  OSHO = j.series.map(x => ({
    key: `osho/${x.l}/${x.t}`, title: x.t.replace(/\s0?\d+\s*-\s*\d+$/, '').replace(/^Maha Geeta$/, 'Ashtavakra Maha Geeta'), shelf: 'Osho World', kind: 'audio', online: 'Osho World', lang: x.l,
    parts: x.e.map(([f, s], i) => ({ name: `Talk ${i + 1}${s ? ', ' + fmt(s) : ''}`, f: { path: x.p + f, ext: 'mp3', url: 'https://oshoworld.com' + encodeURI(decodeURI(x.p + f)) } }))
  })); extras(); if (books.length || view !== 'home') draw();
}).catch(() => { });
/** Online books that were played before, so Continue works for them too. */
function extras() { extraBooks = OSHO.concat(load('streamed', []).map(libriBook)); }
const libriBook = s => ({ key: 'online/' + s.id, title: s.title, shelf: s.by || 'LibriVox', kind: 'audio', online: 'LibriVox', id: s.id, parts: s.parts.map(([n, u]) => ({ name: n, f: { path: u, ext: 'mp3', url: u } })) });
/** One spelling for the many ways Hindi names are written: Geeta, Gita and Ghita become the same. */
const COUNT = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const fold = w => COUNT[w] || (w === 'volume' ? 'vol' : w.replace(/ee|ii/g, 'i').replace(/oo/g, 'u').replace(/([bcdgjkpt])h/g, '$1').replace(/aa/g, 'a').replace(/w/g, 'v').replace(/(.)\1+/g, '$1'));
function oshoFind(q) { const w = norm(q).filter(x => !FILL.has(x) && x !== 'osho').map(fold); return OSHO.filter(b => { const t = norm(b.title).map(fold); return w.every(x => t.some(y => y.startsWith(x))); }); }
const POPULAR = [/^Geeta Darshan Vol-1 /, /^Geeta Darshan Vol-3/, /Maha ?Geeta/i, /^Bhaj Govindam/i, /^Dhammapada/i, /^Vigyan Bhairav/i, /^Tao Upanishad/i, /^The Art of Dying/, /^Kaivalya/i, /^Sambhog/i];
function paintOsho(lib) {
  const bar = row(...[['hi', 'Hindi'], ['en', 'English']].map(([l, n]) => { const b = btn(n, () => { oLang = l; store('oshoLang', l); draw(); }); if (l === oLang) b.className = 'pri'; b.setAttribute('aria-pressed', l === oLang); return b; }));
  const list = OSHO.filter(b => b.lang === oLang), box = el('div'), inp = el('input', { type: 'search', placeholder: 'Find a series, such as Geeta', ariaLabel: 'Find an Osho series' });
  const paint = () => { const q = inp.value.trim(), l = q ? oshoFind(q).filter(b => b.lang === oLang) : list; box.replaceChildren(l.length ? shelf(q ? `${l.length} found` : `All ${l.length} series`, l, false, true) : el('p', { className: 'dim', textContent: 'No series with that name in this language.' })); };
  inp.oninput = paint; paint();
  const kept = OSHO.filter(b => OshoSave.count(b));
  lib.append(el('div', { className: 'box' }, el('h2', { textContent: 'Osho World' }), el('p', { className: 'dim' }, 'Free talks, played straight from ', el('a', { href: 'https://oshoworld.com/audio', target: '_blank', rel: 'noopener', textContent: 'oshoworld.com' }), '. Playing needs internet. To listen offline, open a series and press Save.'), bar, el('div', { style: 'margin-top:12px' }, inp)), kept.length ? shelf('Saved on this device', kept, false, true) : '', OSHO.length ? box : el('p', { className: 'dim', textContent: 'Loading the list...' }));
}
/** Streams a LibriVox recording without downloading it first. */
async function streamBook(d) {
  const m = await (await fetch('https://archive.org/metadata/' + d.identifier)).json(); let fs = (m.files || []).filter(f => f.format === '64Kbps MP3'); if (!fs.length) fs = (m.files || []).filter(f => f.format === 'VBR MP3'); if (!fs.length) throw Error('No recording to play was found');
  fs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const s = { id: d.identifier, title: String(d.title), by: [d.creator].flat().filter(Boolean)[0] || '', parts: fs.map((f, i) => [`${i + 1}. ${f.title || 'Part'}`, `https://archive.org/download/${d.identifier}/${f.name.split('/').map(encodeURIComponent).join('/')}`]) };
  store('streamed', [s, ...load('streamed', []).filter(x => x.id !== s.id)].slice(0, 12)); extras(); await openBook(extraBooks.find(b => b.key === 'online/' + s.id), undefined, undefined, true);
}
/** Saves streamed talks: the laptop downloads and shrinks them, and a paired phone then fetches them. */
async function keep(b, only) {
  if (!await Lap.connect()) { try { if (b.id) { say('Downloading'); await getBook({ identifier: b.id, kind: 'audio', title: b.title }, say); } else { await Local.saveTalks(b, only); say('Saving. Progress is on the main page.'); } } catch (e) { say(e.message); } return; } const ps = only == null ? b.parts : [b.parts[only]];
  try {
    if (b.id) await Lap.call('api/archive', { body: { id: b.id, kind: 'audio', title: b.title } });
    else follow1(await Lap.call('api/osho', { body: { title: b.title.replace(/\s*\([^)]*[^\x00-\x7F][^)]*\)/, ''), items: ps.map(p => [`Talk ${String(b.parts.indexOf(p) + 1).padStart(3, '0')}`, p.f.path]) } }), b.title);
    say(`Saving ${ps.length > 1 ? ps.length + ' talks' : 'this talk'}. Progress is under Create.`); PC ? watch() : sync();
  } catch (e) { say(e.message); }
}
const follow1 = (r, name) => { if (!PC) store('pending', [...load('pending', []), ...r.refs.map(ref => ({ name, ref }))]); };

/* ---------- folders ---------- */
let dirAt = load('dirAt', '');
const dirOf = b => { const p = (b.parts.length > 1 || b.key !== b.parts[0].f.path ? b.key : b.parts[0].f.path).split('/'); p.pop(); return p.join('/'); };
async function paintDirs(lib) {
  const tree = {}; for (const b of books) (tree[dirOf(b)] ??= []).push(b);
  if (dirAt && !Object.keys(tree).some(d => d === dirAt || d.startsWith(dirAt + '/'))) dirAt = '';
  const open = d => { dirAt = d; store('dirAt', d); draw(); scrollTo(0, 0); }, pre = dirAt ? dirAt + '/' : '', kids = {};
  for (const [d, l] of Object.entries(tree)) if (d.startsWith(pre) && d !== dirAt) { const k = d.slice(pre.length).split('/')[0]; if (k) kids[k] = (kids[k] || 0) + l.length; }
  const trail = el('nav', { className: 'trail', ariaLabel: 'Folder path' }, btn('All folders', () => open(''))); let at = ''; for (const s of dirAt.split('/').filter(Boolean)) { at += (at ? '/' : '') + s; const to = at; trail.append(' / ', btn(s, () => open(to))); }
  lib.append(trail);
  lib.append(el('div', { className: 'dirs' }, ...Object.keys(kids).sort().map(k => { const i = el('span'); icon(i, 'folder'); return el('button', { type: 'button', onclick: () => open(pre + k) }, i, el('span', {}, el('b', { textContent: k }), el('small', { textContent: kids[k] === 1 ? '1 book' : kids[k] + ' books' }))); })));
  const here = tree[dirAt] || []; if (here.length) lib.append(shelf(dirAt ? 'In this folder' : 'Not in a folder', here, false, true));
  const box = el('div', { className: 'box' }, el('h2', { textContent: 'Where your books are' })), list = el('div'); lib.append(box);
  const line = (a, b, ...k) => list.append(el('div', { className: 'row sp hit' }, el('span', {}, el('b', { textContent: a }), el('br'), el('small', { className: 'dim', textContent: b })), ...k));
  box.append(list);
  if (PC) {
    if (!PC.remote) box.append(row(btn('Add a folder', async e => { e.target.disabled = true; say('Choose the folder in the window that opened'); try { const r = await Lap.call('api/folder', { body: {}, wait: 600000 }); if (r.name) { await refresh(); say('Added ' + r.name); } } catch (x) { say(x.message); } e.target.disabled = false; }, true)));
    try { const j = await Lap.call('api/folders'); line('Main library', j.home); for (const x of j.extra) line(x.name, x.on ? x.path : x.path + ', not connected now', PC.remote ? '' : btn('Remove', async () => { await Lap.call('api/folder', { body: { remove: x.name } }); refresh(); say('Removed from the list. The files are still in their folder.'); })); } catch { }
  } else {
    dirs.forEach((h, i) => line(h.name, 'On this device', btn('Remove', async () => { dirs.splice(i, 1); await idb('kv', 'readwrite', s => s.put(dirs, 'dirs')); refresh(); say('Removed from the list. The files are still in their folder.'); })));
    if (books.some(b => b.own)) line('Saved in the app', 'Works offline');
    box.append(row(btn('Add a folder', pickDir, true), btn('Choose files', () => $('fMany').click())));
  }
}

/* ---------- Vedanta Studio: shlok.js draws it, this hidden page keeps the verses ---------- */
let gFrame = null;
async function verses() { if (!gFrame) { gFrame = el('iframe', { src: 'vedanta.html', hidden: true, title: 'Scriptures' }); document.body.append(gFrame); } for (let i = 0; i < 150; i++) { if (gFrame.contentWindow?.Eng && gFrame.contentWindow.findVerses) return gFrame.contentWindow; await new Promise(r => setTimeout(r, 100)); } gFrame.remove(); gFrame = null; throw Error('The scriptures did not open'); }
const openVerse = id => Shl.open(id), quiet = () => { if (Shl.on || Shl.held) Shl.hush(); };
function verseCard(v, why) {
  const lib = Refs.books(v, books.map(brief).concat(OSHO.map(brief))).slice(0, 2);
  return el('div', { className: 'box verse' }, el('b', { textContent: `${v.scripture} ${v.ref}` }), v.devanagari ? el('p', { lang: 'sa', className: 'deva', textContent: v.devanagari }) : '', el('p', { textContent: v.translation || '' }), why ? el('p', { className: 'dim', textContent: why }) : '',
    row(btn('Open verse', () => openVerse(v.id), true), ...lib.map(f => btn('Listen: ' + (f.title.length > 44 ? f.title.slice(0, 42) + '...' : f.title), () => openBook(books.concat(OSHO).find(b => b.key === f.key), f.part ?? undefined, undefined, true)))));
}

/* ---------- Create: ebook to audiobook, and links to audiobooks ---------- */
let allMake = false;
function paintMake() {
  const box = $('mkBooks'), tx = books.filter(b => b.kind === 'text'); box.textContent = '';
  for (const b of tx.slice(0, allMake ? 300 : 4)) { const done = books.some(x => x.kind === 'audio' && x.key.startsWith('Narrated ebooks/' + clean(clean(b.title).slice(0, 80)))); box.append(el('div', { className: 'row sp hit' }, el('span', {}, el('b', { textContent: split(b)[0] }), el('br'), el('small', { className: 'dim', textContent: done ? 'Audiobook made' : b.shelf })), row(btn('Play now', () => openBook(b, undefined, undefined, true)), btn(done ? 'Make again' : 'Make audiobook', e => { const t = e.target; t.disabled = true; narrateBook(b).finally(() => t.disabled = false); }, !done)))); }
  if (tx.length > 4 && !allMake) box.append(btn(`Show all ${tx.length} ebooks`, () => { allMake = true; paintMake(); }));
  if (!tx.length) box.append(el('p', { textContent: 'You have no ebooks yet. Get a free one, open a file, or paste a link above.' }));
}
function quick() { return el('div', { className: 'quick' }, ...[['book', 'Ebook to audiobook', () => openAdd('mk1')], ['link', PC || Lap.cfg ? 'YouTube or link to audiobook' : 'Link to audiobook', () => openAdd('yt')], ['folder', 'Folders', () => go('dirs')], ['mic', 'Talk to the assistant', () => Talk.open()]].map(([i, t, f]) => { const s = el('span'); icon(s, i); return el('button', { type: 'button', onclick: f }, s, el('span', { textContent: t })); })); }
const SECT = { osho: paintOsho, dirs: paintDirs, make: paintMake, shlok: () => Shl.paint() };
