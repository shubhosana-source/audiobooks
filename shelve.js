'use strict';
/* Puts every new book into the audiobook folder itself, in the right section. A book is first finished safely inside the app, then copied, checked, and only then removed from the app. */
let SECTIONS = []; const sectionsReady = fetch('sections.json').then(r => r.json()).then(j => { SECTIONS = j.map(([n, w]) => [n, new RegExp('(?<![\\p{L}\\p{N}])(?:' + w + ')(?![\\p{L}\\p{N}\\p{M}])', 'giu')]); }).catch(() => { });
/** The section for a title: the same author's shelf first, then the subject words. */
function sectionOf(title) {
  const t = String(title), by = split({ title: t, shelf: '' })[1].toLowerCase(); if (by.length > 5) { const b = books.find(b => !Shelve.TEMP.test(b.key) && b.key.includes('/') && split(b)[1].toLowerCase() === by); if (b && !/^(?:Other books|Osho World)$/.test(b.shelf)) return b.shelf; }
  let best = '', top = 0; for (const [n, re] of SECTIONS) { const s = new Set((t.match(re) || []).map(x => x.toLowerCase())).size; if (s > top) { top = s; best = n; } } return best || 'Other books';
}
/** True when an audiobook of this ebook exists already. */
const narrated = title => { const n = clean(clean(title).slice(0, 80)); return books.some(x => x.kind === 'audio' && (x.key.startsWith('Narrated ebooks/' + n) || x.key.includes('/' + n) && / - read aloud$/.test(x.key))); };
const Shelve = (() => {
  const TEMP = /^(?:Narrated ebooks|My reading|Free ebooks|LibriVox|From YouTube|From links|Translated ebooks|Words of recordings|Picked files)\//; let busy = false, told = false;
  const can = async h => await h.queryPermission({ mode: 'readwrite' }).catch(() => '') === 'granted';
  /** Asks to add books to the folder; reading alone is still fine when that is refused. */
  async function ask(h) { if (await can(h)) return true; try { if (await h.requestPermission({ mode: 'readwrite' }) === 'granted') return true; } catch { } if (await h.queryPermission({ mode: 'read' }) !== 'granted') await h.requestPermission({ mode: 'read' }); return false; }
  /** Where a file of this book belongs. */
  function dest(path, title) {
    if (!TEMP.test(path)) return path; const p = path.split('/'), first = p.shift(); let sec = sectionOf(title || p[0].replace(/\.[^.]+$/, ''));
    if (first === 'Narrated ebooks') p[0] += ' - read aloud'; if (first === 'Translated ebooks') p[0] = p[0].replace(/(\.\w+)$/, ' - translated$1'); return sec + '/' + p.join('/');
  }
  async function dirOf(path, make) { const root = dirs.slice(1).find(h => path.startsWith(h.name + '/')), p = (root ? path.slice(root.name.length + 1) : path).split('/'), name = p.pop(); let d = root || dirs[0]; for (const s of p) d = await d.getDirectoryHandle(s, { create: make }); return [d, name]; }
  async function write(path, blob) {
    const [d, name] = await dirOf(path, true); let h = await d.getFileHandle(name).catch(() => null); if (h) { const f = await h.getFile(); if (f.size === blob.size) return true; if (f.size > 0) return false; } // never writes over a different file
    h = await d.getFileHandle(name, { create: true }); const w = await h.createWritable(); try { await w.write(blob); await w.close(); } catch (e) { await w.abort?.().catch(() => { }); await d.removeEntry(name).catch(() => { }); throw e; } if ((await h.getFile()).size !== blob.size) { await d.removeEntry(name).catch(() => { }); throw Error('The folder did not keep the whole file'); } return true;
  }
  /** The shared folder of a book in several parts; empty for a single file. */
  const sectionless = to => { const ds = new Set(to.map(t => t.split('/').slice(0, -1).join('/'))), stems = new Set(to.map(t => t.replace(/\.[^.\/]+$/, ''))); return ds.size === 1 && stems.size > 1 ? [...ds][0] + '/' : '\0'; };
  async function taken(path, blob) { try { const [d, name] = await dirOf(path, false), f = await (await d.getFileHandle(name)).getFile(); return f.size > 0 && f.size !== blob.size; } catch { return false; } }
  async function run(tell) {
    if (PC || busy || !dirs.length || locked.includes(dirs[0]) || !await can(dirs[0])) return 0; busy = true; let n = 0;
    try {
      await sectionsReady; const own = await ownFiles(), wait = [...load('pending', []).map(p => p.name), ...Local.jobs.filter(j => j.kind !== 'subs').map(j => j.name)].filter(Boolean), live = cur?.b?.key, sets = new Map();
      for (const f of own) { const p = f.path.split('/'), base = f.path.replace(/\.[^.\/]+$/, ''), key = p.length > 2 ? p.slice(0, -1).join('/') : base; (sets.get(key) || sets.set(key, []).get(key)).push(f.path); }
      for (const [key, paths] of sets) {
        const name = key.split('/').at(-1); if (Auto.waiting(paths)) continue; if (wait.some(w => key.includes(w) || w.includes(name)) || Local.jobs.some(j => j.kind !== 'subs' && (j.paths || [j.path]).some(x => x && paths.includes(x))) || live && (live === key || paths.includes(live))) continue;
        const words = paths.every(p => SUB.includes(p.split('.').pop().toLowerCase())); if (words && !books.some(b => !b.own && b.parts.some(p => paths.some(x => x.replace(/\.[^.\/]+$/, '') === p.f.base)))) continue;
        const to = paths.map(p => dest(p, key.split('/')[1])), done = [], blobs = await Promise.all(paths.map(p => idb('files', 'readonly', s => s.get(p)))); let ok = blobs.every(Boolean);
        // a different book with this name is there already: the whole new book, sound and words together, gets a number
        const named = (t, k) => k < 2 ? t : t.split('/').length > 2 && t.startsWith(sectionless(to)) ? t.replace(/\/([^\/]+)$/, ` (${k})/$1`) : t.replace(/(\.[^.\/]+)$/, ` (${k})$1`); let k = 1; for (; ok && k < 10; k++) { let clash = false; for (let i = 0; i < to.length; i++) if (await taken(named(to[i], k), blobs[i])) { clash = true; break; } if (!clash) break; }
        for (let i = 0; i < paths.length && ok; i++) { const t = named(to[i], k); if (k > 9 || !await write(t, blobs[i])) { ok = false; break; } done.push([paths[i], t]); }
        if (!ok) continue; if (!words && TEMP.test(done[0][0]) && !/^Picked files\//.test(done[0][0]) && done.some(([, t]) => /\.(?:opus|ogg|mp3|m4a|aac|wav|flac)$/i.test(t))) Both.made(done.map(d => d[1])); else if (words) { const mine = load('madeHere', []); if (done.some(([, t]) => mine.includes(t.replace(/\.[^.\/]+$/, '')))) Both.made(done.map(d => d[1])); }
        if (!words && TEMP.test(done[0][0])) store('madeHere', [...load('madeHere', []), ...done.map(([, t]) => t.replace(/\.[^.\/]+$/, ''))].slice(-400)); await Local.moved(new Map(done)); await idb('files', 'readwrite', s => { for (const p of paths) s.delete(p); }); const was = load('movedTo', {}); for (const [a, b] of done) was[a] = b; store('movedTo', was);
        const a = paths[0], b = done[0][1], ka = a.split('/').length > 2 ? a.split('/').slice(0, -1).join('/') : a, kb = b.split('/').length > 2 && !TXT.includes(b.split('.').pop()) ? b.split('/').slice(0, -1).join('/') : b; if (prog[ka]) { prog[kb] = prog[ka]; delete prog[ka]; store('prog', prog); } n++; tell?.(`${n} saved`);
      }
      if (n) { await refresh(); say(n === 1 ? 'Saved in your audiobook folder' : `${n} books saved in your audiobook folder`); }
    } catch (e) { if (!told || tell) { told = true; say('Could not save into the folder: ' + e.message); } } finally { busy = false; } return n;
  }
  /** A file already in the folder, or nothing. */
  async function read(path) { try { const [d, name] = await dirOf(path, false); return await (await d.getFileHandle(name)).getFile(); } catch { return null; } }
  /** Shown until the folder may be written to. */
  async function card(box) { if (PC || !dirs.length || locked.length || await can(dirs[0])) return; box.append(el('div', { className: 'box' }, el('b', { textContent: 'Save new books into your audiobook folder' }), el('p', { className: 'dim', textContent: 'New audiobooks and ebooks then go into the matching section, such as Philosophy or Fiction. Your existing files are never changed.' }), el('button', { className: 'pri', textContent: 'Allow saving into ' + dirs[0].name, onclick: async e => { e.target.disabled = true; if (await ask(dirs[0])) { e.target.closest('.box').remove(); say('New books will be saved there'); run(); } else { e.target.disabled = false; say('The folder can still be read. Books stay inside the app.'); } } }))); }
  setInterval(() => { if (!document.hidden) run(); }, 45000); setTimeout(run, 20000);
  return { TEMP, ask, can, run, card, dest, read };
})();
/* Every finished audiobook ends up in the folder of the phone and of the tablet. The laptop passes them on; a book deleted here later stays deleted. */
const Both = (() => {
  let busy = false; const mark = f => f.path + '|' + f.size;
  function made(paths) { store('bothOut', [...new Set([...load('bothOut', []), ...paths])]); setTimeout(run, 1500); }
  async function run() {
    if (PC || busy || document.hidden || !Lap.cfg || !dirs.length || locked.includes(dirs[0]) || !await Shelve.can(dirs[0])) return 0; busy = true; let n = 0;
    try {
      if (!Lap.info && !await Lap.connect()) return 0;
      const drop = p => store('bothOut', load('bothOut', []).filter(x => x !== p));
      for (const p of load('bothOut', [])) {
        const f = await Shelve.read(p); if (!f?.size) { drop(p); continue; } const r = await Lap.call('api/has', { body: { path: p } }); if (!r.ok || r.size) { drop(p); continue; } // the laptop has it, or another book of that name
        await Lap.call('api/keep?path=' + encodeURIComponent(p), { body: f, type: 'application/octet-stream', wait: 900000 }); drop(p);
      }
      if (load('pending', []).length) return 0; // this device is still collecting its own order
      const { files } = await Lap.call('api/shared'), got = new Set(load('bothGot', [])), own = new Set((await ownFiles()).map(f => f.path));
      for (const f of files) {
        if (got.has(mark(f))) continue; const here = await Shelve.read(f.path);
        if (here?.size !== f.size && !own.has(f.path)) { say('Saving a new audiobook on this device'); await grab(f.path); n++; } got.add(mark(f)); store('bothGot', [...got].slice(-5000));
      }
      if (n) { await refresh(); await Shelve.run(); }
    } catch { Lap.info = null; } finally { busy = false; } return n; // the laptop went away: the next round carries on
  }
  setInterval(run, 60000); setTimeout(run, 12000); document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(run, 3000); });
  return { made, run };
})();
