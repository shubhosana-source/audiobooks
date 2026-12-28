'use strict';
/* Puts every new book into the audiobook folder itself, in the right section. A book is first finished safely inside the app, then copied, checked, and only then removed from the app. */
let SECTIONS = []; const sectionsReady = fetch('sections.json').then(r => r.json()).then(j => { SECTIONS = j.map(([n, w]) => [n, new RegExp('(?<![\\p{L}\\p{N}])(?:' + w + ')(?![\\p{L}\\p{N}\\p{M}])', 'giu')]); }).catch(() => { });
/** The section for a title: the same author's shelf first, then the subject words. */
function sectionOf(title) {
  const t = String(title), by = split({ title: t, shelf: '' })[1].toLowerCase(); if (by.length > 5) { const b = books.find(b => !Shelve.TEMP.test(b.key) && b.key.includes('/') && split(b)[1].toLowerCase() === by); if (b && !/^(?:Other books|Osho World)$/.test(b.shelf)) return b.shelf; }
  let best = '', top = 0; for (const [n, re] of SECTIONS) { const s = new Set((t.match(re) || []).map(x => x.toLowerCase())).size; if (s > top) { top = s; best = n; } } return best || 'Other books';
}
/** True when an audiobook of this ebook exists already. */
const recordingOf = title => { const n = clean(clean(title).slice(0, 80)); return books.find(x => x.kind === 'audio' && (x.key.startsWith('Narrated ebooks/' + n) || x.key.includes('/' + n) && / - read aloud$/.test(x.key))); };
const narrated = title => !!recordingOf(title);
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
  /** Takes a file out of the folder, and its own folder too when nothing is left in it. Sections stay. */
  async function del(path) { const p = path.split('/'); await (await dirOf(path, false))[0].removeEntry(p.pop()); while (p.length > 1 || p.length && p[0] !== 'Other books' && !SECTIONS.some(s => s[0].split('/')[0] === p[0])) { if (SECTIONS.some(s => s[0] === p.join('/'))) return; try { await (await dirOf(p.join('/'), false))[0].removeEntry(p.at(-1)); } catch { return; } p.pop(); } }
  /** A file already in the folder, or nothing. */
  async function read(path) { try { const [d, name] = await dirOf(path, false); return await (await d.getFileHandle(name)).getFile(); } catch { return null; } }
  /** Shown until the folder may be written to. */
  async function card(box) { if (PC || !dirs.length || locked.length || await can(dirs[0])) return; box.append(el('div', { className: 'box' }, el('b', { textContent: 'Save new books into your audiobook folder' }), el('p', { className: 'dim', textContent: 'New audiobooks and ebooks then go into the matching section, such as Philosophy or Fiction. Your existing files are never changed.' }), el('button', { className: 'pri', textContent: 'Allow saving into ' + dirs[0].name, onclick: async e => { e.target.disabled = true; if (await ask(dirs[0])) { e.target.closest('.box').remove(); say('New books will be saved there'); run(); } else { e.target.disabled = false; say('The folder can still be read. Books stay inside the app.'); } } }))); }
  setInterval(() => { if (!document.hidden) run(); }, 45000); setTimeout(run, 20000);
  return { TEMP, ask, can, run, card, dest, read, write, del };
})();
/* Every finished audiobook ends up in the folder of the phone and of the tablet. The laptop passes them on; a book deleted here later stays deleted. */
const Both = (() => {
  let busy = false, fault = ''; const mark = f => f.path + '|' + f.size;
  function made(paths) { store('bothOut', [...new Set([...load('bothOut', []), ...paths])]); setTimeout(run, 1500); }
  async function run() {
    if (PC || busy || document.hidden || Songs.on() || !Lap.cfg || !dirs.length || locked.includes(dirs[0]) || !await Shelve.can(dirs[0])) return 0; busy = true; fault = ''; let n = 0;
    try {
      if (!Lap.info && !await Lap.connect()) { fault = 'The laptop did not answer. Keep it on, with the player open, on the same Wi-Fi.'; return 0; }
      if (!load('bothSeed', 0)) { // audiobooks made here before the laptop was linked are sent once too
        const all = []; await walk(dirs[0], '', all); store('bothOut', [...new Set([...load('bothOut', []), ...all.map(f => f.path).filter(p => / - read aloud\/[^\/]+\.\w+$/.test(p))])]); store('bothSeed', 1);
      }
      const drop = p => store('bothOut', load('bothOut', []).filter(x => x !== p));
      for (const p of load('bothOut', [])) {
        const f = await Shelve.read(p); if (!f?.size) { drop(p); continue; } const r = await Lap.call('api/has', { body: { path: p } }); if (!r.ok || r.size) { drop(p); continue; } // the laptop has it, or another book of that name
        await Lap.call('api/keep?path=' + encodeURIComponent(p), { body: f, type: 'application/octet-stream', wait: 900000 }); drop(p);
      }
      const wait = load('pending', []), refs = wait.filter(p => p.ref).map(p => p.ref), jobs = refs.length ? await Lap.call('api/jobs') : [], theirs = new Set(jobs.filter(j => refs.includes(j.ref)).flatMap(j => j.files || []));
      const bases = wait.filter(p => !p.ref).map(p => p.base || (p.text ? 'Translated ebooks/' : 'Narrated ebooks/') + p.name), ordered = f => theirs.has(f) || bases.some(x => f.startsWith(x + '/') || f.startsWith(x + '.')); // its own order is collected by sync()
      const { files } = await Lap.call('api/shared'), got = new Set(load('bothGot', [])), own = new Set((await ownFiles()).map(f => f.path));
      for (const f of files) {
        if (Songs.on()) break; // a song is playing and needs the Wi-Fi: the next round carries on
        if (got.has(mark(f)) || ordered(f.path)) continue; const here = await Shelve.read(f.path);
        if (here?.size !== f.size && !own.has(f.path)) { say('Saving a new audiobook on this device'); const ac = new AbortController(), eye = setInterval(() => { if (Songs.on()) ac.abort(); }, 500); try { await grab(f.path, ac.signal); n++; } catch (e) { if (ac.signal.aborted) break; throw e; } finally { clearInterval(eye); } } got.add(mark(f)); store('bothGot', [...got].slice(-5000));
      }
      if (n) { await refresh(); await Shelve.run(); } store('bothAt', Date.now());
    } catch { Lap.info = null; fault = 'The laptop stopped answering. The rest follows by itself when it is back.'; } finally { busy = false; } return n; // the laptop went away: the next round carries on
  }
  setInterval(run, 60000); setTimeout(run, 12000); document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(run, 3000); });
  /** The Sync now button: the same round, and an answer in words. */
  async function now() {
    if (!Lap.cfg) { Linking.open(); return ''; } if (!dirs.length) return 'Choose your audiobook folder first, on the main page.';
    if (locked.includes(dirs[0]) && !await unlock()) return 'Android needs you to press Allow, so the folder can be opened.'; if (!await Shelve.can(dirs[0]) && !await Shelve.ask(dirs[0])) return 'Android has to allow saving into the folder first.';
    if (busy) return 'Already syncing. New audiobooks appear when they have arrived.';
    const n = await run(); return fault || (n ? `${n} new ${n > 1 ? 'files' : 'file'} saved on this device.` : 'Everything is up to date.');
  }
  return { made, run, now };
})();
/* Linking and syncing, on the main page where it is easy to find. */
const Linking = (() => {
  let note = ''; const p = t => el('p', { className: 'dim', textContent: t }), steps = l => { const o = el('ol', {}, ...l.map(t => el('li', { textContent: t }))); o.style.cssText = 'margin:10px 0;padding-left:22px;line-height:1.6'; return o; };
  const when = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); };
  function fill(c) {
    c.replaceChildren(); const b = (t, f, k) => el('button', { type: 'button', className: k ? 'pri' : '', textContent: t, onclick: f });
    if (PC) return c.append(el('h2', { textContent: 'Connect your phone or tablet' }), p('Every new audiobook is then saved on both devices, and they can use this laptop\'s voice.'), el('div', { className: 'row' }, b('Show the code', open, true)));
    if (!Lap.cfg) return c.append(el('h2', { textContent: 'Connect to your laptop' }), p('New audiobooks are then saved on your phone and your tablet, and this device can use YouTube and the laptop\'s voice.'), el('div', { className: 'row' }, b('Connect', open, true)));
    const at = load('bothAt', 0), s = p(note || (Lap.info ? 'Linked to your laptop.' : Lap.ask === 'denied' ? 'Not connected: Chrome is blocking this page from reaching your laptop. Tap the small icon left of the web address, then Permissions, and turn on Local network.' : Lap.ask ? 'Almost linked. Chrome still needs your Allow to reach the laptop. If it says it cannot ask, stop sharing this screen for a moment, then reload this page and tap Allow.' : 'Linked, but the laptop is not answering right now.') + (at ? ' Last synced ' + when(at) + '.' : '') + (Words.line ? ' ' + Words.line : ''));
    c.append(el('h2', { textContent: 'Audiobooks on both devices' }), s, el('div', { className: 'row' }, b('Sync now', async e => { const t = e.target; t.disabled = true; s.textContent = 'Syncing...'; try { note = await Both.now(); } catch (x) { note = x.message; } t.disabled = false; paint(); setTimeout(() => { note = ''; }, 20000); }, true)));
  }
  function paint() { const c = $('lkCard'); if (c) fill(c); }
  function card() { if (PC?.remote) return ''; const c = el('div', { className: 'box' }); c.id = 'lkCard'; fill(c); return c; }
  async function open() {
    $('lk')?.remove(); const d = el('dialog', { onclose: () => d.remove() }), body = el('div'); d.id = 'lk';
    d.append(el('div', { className: 'row sp' }, el('h2', { textContent: PC ? 'Connect your phone or tablet' : 'Connect to your laptop' }), el('button', { type: 'button', textContent: 'Close', onclick: () => d.close() })), body); document.body.append(d); d.showModal();
    if (PC) return code(body);
    const q = el('input', { placeholder: 'Pairing code', ariaLabel: 'Pairing code', autocomplete: 'off' }), out = p(''); out.setAttribute('role', 'status');
    const join = async () => { if (!q.value.trim()) return out.textContent = 'Paste the code first.'; pair(q.value); q.value = ''; if (!Lap.cfg) return out.textContent = 'That code is not complete. Copy it again on the laptop.'; out.textContent = 'Connecting... If Chrome asks about devices on your network, tap Allow.'; const ok = await Lap.connect(); paint(); if (ok) { d.close(); say('Connected to your laptop'); Both.run(); } else out.textContent = 'The code is saved, but the laptop did not answer. Keep it on, on the same Wi-Fi, then press Connect again.'; };
    body.append(steps(['On the laptop, open the player and press "Show the code" on the main page.', 'Scan the square with this device\'s camera and open the link in Chrome.']), p('Or press "Copy the code" there and paste it here:'), q, el('div', { className: 'row' }, el('button', { type: 'button', className: 'pri', textContent: 'Connect', onclick: join })), out);
  }
  async function code(body) {
    body.replaceChildren(p('One moment...')); let j; try { j = await Lap.call('api/link'); } catch (e) { return body.replaceChildren(p(e.message)); }
    if (!j.on) return body.replaceChildren(p('The link is off. Turning it on lets your phone and tablet reach this laptop over your own Wi-Fi. Windows may ask you to allow it on private networks.'), el('button', { type: 'button', className: 'pri', textContent: 'Turn it on', onclick: async () => { const k = await Lap.call('api/link', { body: { on: true } }); paintLink(k); code(body); } }));
    const box = el('div'); box.style.textAlign = 'center'; body.replaceChildren(steps(['Open the camera on your phone or tablet.', 'Point it at this square and tap the link that appears.', 'If it opens in another browser, tap "Open in Chrome" there. Then tap Allow if Chrome asks.']), box, p('Keep this code private. Anyone who has it can use your library.')); await qrInto(box, j);
  }
  return { card, paint, open };
})();

/* Looks for the picture of a book by its name: Apple's audiobook and ebook lists, Open Library, then Wikipedia. Only the title is sent. */
const Hunt = (() => {
  const JUNK = /^(?:the|a|an|and|of|by|for|to|in|on|with|from|at|is|his|her|your|full|complete|entire|audiobooks?|audio|book|books|text|music|read|reading|aloud|part|parts|vol|volume|version|hindi|english|free|official|video|preview|summary|explained|edition|compilation|unabridged|narrated|translated|various|chapters?|seminar|series|documentary|sampoorna|छ|हिंदी|में|भाग|का|की|के|है|था)$/;
  const toks = t => (String(t).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/['’]s\b|_s\b/g, '').replace(/['’.]/g, '').replace(/\bf\W?(?:u?c)?k\b/g, 'fk').match(/[\p{L}\p{M}\p{N}]+/gu) || []), sig = t => toks(t).filter(w => !JUNK.test(w) && !/^\d{1,2}$/.test(w));
  const near = (a, b) => a === b || a.length > 4 && b.length > 4 && (a.startsWith(b) || b.startsWith(a) || a.length === b.length && [...a].filter((c, i) => c !== b[i]).length < 2);
  /** How well a found book fits the name we have; nothing when its own title is not fully in ours. */
  function fit(ours, title, author) {
    const all = [...new Set(sig(title))], head = title.split(/[:(\[–—]| - /)[0], main = [...new Set(sig(head))], m = main.length ? main : all, whole = (' ' + ours.said + ' ').includes(' ' + toks(head).join(' ') + ' ') ? 1.5 : 0; if (!m.length || !m.every(w => ours.some(o => near(o, w)))) return 0;
    const by = sig(author || ''), au = by.filter(w => w.length > 2 && ours.some(o => near(o, w))).length, rest = ours.filter(o => !all.some(w => near(o, w)) && !by.some(w => near(o, w))).length;
    if (by.length && ours.by?.length && !ours.by.some(o => [...all, ...by].some(w => near(o, w)))) return 0; // our name says who wrote it, and this is by someone else
    if (m.length === 1 && main.length && ours.length === 1 && near(m[0], ours[0])) return 4; // a title of one word, and nothing else
    if (!au && (m.length < 2 || rest > m.length + 1)) return 0; const v = m.length * 2 + whole + (au ? 3 : 0) - rest * .5 - all.filter(w => !ours.some(o => near(o, w))).length * .15; return au || v >= 4 ? v : 0; /* without the author the name itself has to be convincing */
  }
  const rest = {}; // services that said "slower, please", and until when they are left alone
  const get = async u => { const h = new URL(u).host; if (Date.now() < rest[h]) throw Error('resting'); const r = await fetch(u, { signal: AbortSignal.timeout(15000), credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) { rest[h] = Date.now() + 120000; throw Error('busy ' + r.status); } return r.json(); };
  let last = 0; const slow = async () => { const w = last + 3200 - Date.now(); if (Date.now() < rest['itunes.apple.com']) return; if (w > 0) await new Promise(r => setTimeout(r, w)); last = Date.now(); };
  function names(raw) {
    const t = String(raw).replace(/\.\w{3,4}$/, '').replace(/ - (?:read aloud|translated)$/i, '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[_|·।]+/g, ' ').replace(/\b(?:part|vol(?:ume)?|p)\.?\s*\d+(?:\s+of\s+\d+)?\b/ig, ' ').replace(/\b(?:FULL|preview|Summary|EXPLAINED|read by .*|translated by .*|with text.*|and Music)\b.*$/i, ' ').replace(/\s+/g, ' ').trim(), m = t.match(/^(.{3,}?)[\s,.-]+by\s+(.{3,60})$/i), d = t.match(/^(.{4,40}?) - (.{4,})$/);
    return { t, tries: [...new Set([m ? m[1] + ' ' + m[2].split(/\s+/).slice(0, 4).join(' ') : t, m ? m[1] : d ? d[2] : t.split(/\s+/).slice(0, 6).join(' '), t.split(/\s+/).slice(0, 4).join(' ')].map(x => x.replace(/[-–.]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(x => x.length > 3))] };
  }
  // When the book itself is nowhere to be found: a picture of whom or what it is about.
  const KNOWN = [[/osho|ashtavakra maha|adhyatam/i, 'Rajneesh'], [/krishnamurth?[iy]/i, 'Jiddu Krishnamurti'], [/diogenes/i, 'Diogenes'], [/seneca/i, 'Seneca the Younger'], [/socrates/i, 'Socrates'], [/dhammapada|धम्मपद/i, 'Dhammapada'], [/durga|दुर्गा/i, 'Durga'], [/rig ?veda|ऋग्वेद/i, 'Rigveda'], [/bhag[a-z]*d g[ie]+ta|भगवद|गीता/i, 'Bhagavad Gita'], [/mahabharat|महाभारत/i, 'Mahabharata'], [/ramayan|रामायण/i, 'Ramayana'], [/upanishad|उपनिषद/i, 'Upanishads'], [/carl sagan/i, 'Carl Sagan'], [/siddhartha/i, 'Siddhartha (novel)']];
  /** The address of a fitting picture, or nothing. An error means: try again another day. */
  async function find(raw) {
    const { t, tries } = names(raw), ours = [...new Set(sig(t))]; if (!ours.length) return null; ours.said = toks(t).join(' '); ours.by = sig(t.match(/\sby\s+(.{3,60})$/i)?.[1] || t.match(/^(.{4,40}?) - .{4,}$/)?.[1] || ''); const latin = /[a-z]{3}/i.test(t); let best = null, cut = false; const ask = async u => { try { return await get(u); } catch { cut = true; return {}; } }; const take = (s, url, title) => { if (/\b(?:analysis|study guide|sparknotes|cliffs?notes|workbook|companion|summary|summaries|quiz|trivia|unauthorized|key takeaways|in \d+ minutes)\b/i.test(title || '')) return; if (s > 0 && url && (!best || s > best.s)) best = { s, url, title }; };
    if (latin) {
      for (const q of tries.slice(0, 2)) { for (const kind of ['audiobook', 'ebook']) { await slow(); for (const x of (await ask(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=${kind}&limit=15`)).results || []) take(fit(ours, x.collectionName || x.trackName || '', x.artistName), (x.artworkUrl100 || '').replace(/\/\d+x\d+bb/, '/600x600bb'), x.collectionName || x.trackName); if (best) return best; } }
      for (const q of tries) { for (const x of (await ask(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=10&fields=title,author_name,cover_i`)).docs || []) take(fit(ours, x.title, (x.author_name || []).join(' ')), x.cover_i && `https://covers.openlibrary.org/b/id/${x.cover_i}-L.jpg`, x.title); if (best) return best; }
    }
    const lang = /[\u0900-\u097F]/.test(t) && !latin ? 'hi' : /[\u0980-\u09FF]/.test(t) && !latin ? 'bn' : 'en';
    for (const q of tries) { const p = Object.values((await ask(`https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=5&gsrsearch=${encodeURIComponent(q)}&prop=pageimages&piprop=thumbnail&pithumbsize=480`)).query?.pages || {}).sort((a, b) => a.index - b.index); for (const x of p) { const w = sig(x.title); if (w.length > 1 && w.every(w => ours.some(o => near(o, w)))) take(w.length * 2 - x.index * .1, x.thumbnail?.source, 'wiki ' + x.title); } if (best) return best; }
    const known = KNOWN.find(([re]) => re.test(raw)); if (known) { const p = Object.values((await ask(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&titles=${encodeURIComponent(known[1])}&prop=pageimages&piprop=thumbnail&pithumbsize=480`)).query?.pages || {})[0]; if (p?.thumbnail) return { s: 1, url: p.thumbnail.source, title: 'wiki ' + p.title }; }
    return cut ? { cut } : null;
  }
  /** A picture that suits the section, for what is found nowhere. */
  const SHELF = { Fiction: 'Library', History: 'Rosetta Stone', Philosophy: 'The School of Athens', Science: 'Milky Way', 'Self-Help': 'Sunrise', 'Money and Business': 'Coin', Health: 'Vitruvian Man', 'Psychology and Relationships': 'The Thinker', Spirituality: 'Nelumbo nucifera' };
  const page = async t => Object.values((await get(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&titles=${encodeURIComponent(t)}&prop=pageimages&piprop=thumbnail&pithumbsize=480`)).query?.pages || {})[0]?.thumbnail?.source, shelf = s => page(SHELF[s] || 'Book');
  return { find, names, fit, page, shelf };
})();
/* The pictures of the books. They come out of the recordings themselves, or from the laptop, and are kept on this device. The name of the book always stays on the cover. */
window.Pics = (() => {
  const url = new Map(), RANGE = IDBKeyRange.bound('pic|', 'pic|\uffff'); let busy = false, list = load('picList', []), again = 0;
  /** Cuts off black bars at the sides and makes the picture small. */
  async function small(bytes, max = 43000) {
    const b = await createImageBitmap(new Blob([bytes])), t = new OffscreenCanvas(160, 90), c = t.getContext('2d', { willReadFrequently: true }); c.drawImage(b, 0, 0, 160, 90); const d = c.getImageData(0, 0, 160, 90).data, dark = x => { for (let y = 0; y < 90; y++) { const i = (y * 160 + x) * 4; if (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11 > 26) return false; } return true; };
    let a = 0, z = 159; while (a < 70 && dark(a)) a++; while (z > 90 && dark(z)) z--; if (!(a > 8 && 159 - z > 8)) { a = 0; z = 159; } else { a += .5; z -= .5; } const sx = a * b.width / 160, sw = (z + 1 - a) * b.width / 160, k = Math.min(1, 480 / Math.max(sw, b.height)), o = new OffscreenCanvas(Math.round(sw * k), Math.round(b.height * k)); o.getContext('2d').drawImage(b, sx, 0, sw, b.height, 0, 0, o.width, o.height); b.close();
    for (const q of [.8, .65, .5, .3]) { const j = await o.convertToBlob({ type: 'image/jpeg', quality: q }); if (j.size <= max) return { blob: j, w: o.width, h: o.height }; } throw Error('too large');
  }
  const words = t => new Set((t.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}]{3,}/gu) || []).filter(w => !/^(?:the|and|for|full|audiobooks?|audio|book|hindi|with|text|read|complete|philosophy|free|part|volume|osho|geeta|darshan|from|opus|talk)$/.test(w)));
  /** The laptop's picture for a recording of this length whose name shares a word. Length alone is not enough. */
  function known(path, secs) { const same = named(path.split('/').pop()); if (same) return same; const w = words(path); let best = null, top = 0; for (const [n, s, f] of list) if (Math.abs(s - secs) < 1.5) { const k = [...words(n)].filter(x => w.has(x)).length; if (k > top) { top = k; best = f; } } return best; }
  const fetchPic = f => Lap.call('api/cover/' + f, { raw: true });
  function show(key, blob) { const old = url.get(key); url.set(key, URL.createObjectURL(blob)); if (old) setTimeout(() => URL.revokeObjectURL(old), 60000); const b = books.find(b => b.key === key); if (b) for (const e of document.querySelectorAll('.cov')) if (e.dataset.k === key) e.replaceWith(cover(b)); if (key === '~osho' || wanted.has(key)) for (const e of document.querySelectorAll('.cov')) if (e.b?.online && (e.dataset.k === key || key === '~osho' && e.b.online === 'Osho World')) e.replaceWith(cover(e.b)); }
  /** The picture as a tag for the small file, so that it travels with the recording. */
  async function block(f, path, secs) {
    let p = await Small.pic(f); if (!p) { const k = known(path, secs); if (!k) return null; p = new Uint8Array(await (await fetchPic(k)).arrayBuffer()); }
    const { blob, w, h } = await small(p), d = new Uint8Array(await blob.arrayBuffer()), b = new Uint8Array(42 + d.length), v = new DataView(b.buffer); v.setUint32(0, 3); v.setUint32(4, 10); b.set(new TextEncoder().encode('image/jpeg'), 8); v.setUint32(22, w); v.setUint32(26, h); v.setUint32(30, 24); v.setUint32(38, d.length); b.set(d, 42); let s = ''; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return s;
  }
  /** On the laptop a file is read piece by piece over the page's own connection. */
  const far = async u => { const r = await fetch(u, { headers: { Range: 'bytes=0-1' } }), size = +(r.headers.get('content-range') || '').split('/')[1]; return { size, slice: (a, z) => ({ arrayBuffer: async () => a >= z ? new ArrayBuffer(0) : (await fetch(u, { headers: { Range: `bytes=${a}-${z - 1}` } })).arrayBuffer() }) }; };
  const nameOf = b => { const p = b.key.split('/'); return b.parts.length > 1 && p.length > 1 ? p.slice(1).join(' ') : p.pop(); };
  const norm = t => (t.normalize('NFC').replace(/\.\w{3,4}$/, '').replace(/ \([23]\)$/, '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []).join(' ');
  /** The laptop's picture for a book of exactly this name. */
  function named(...n) { const w = new Set(n.map(norm)); return list.find(x => w.has(norm(x[0])))?.[2]; }
  const off = b => load('picTried', {})[b.key] > 8e15, shelfOf = b => b.online || b.key.split('/')[0], stand = new Set(load('picStand', []));
  const put = async (key, blob, forNow) => { await idb('kv', 'readwrite', s => s.put(blob, 'pic|' + key)); if (forNow) stand.add(key); else stand.delete(key); store('picStand', [...stand]); show(key, blob); };
  const bring = async u => (await small(await (await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) })).blob())).blob;
  const wanted = new Map();
  /** Books of Discover: those by Osho share one picture, the others are looked up when they come into view. */
  function other(b) { if (!b.online || !b.key) return; if (b.online === 'Osho World') { if (!url.has('~osho')) wanted.set('~osho', { key: '~osho', title: 'Osho', online: b.online }); return url.get('~osho'); } if (!url.has(b.key) && wanted.size < 60) { wanted.set(b.key, b); if (!busy) soon(1500); } }
  /** What still has no picture gets one that suits its section at once, and then its own as soon as that is found. */
  async function online(most) {
    const shelves = {}; let cuts = 0; for (const b of [...books]) if (!b.online && !url.has(b.key) && !off(b)) { const s = shelfOf(b), k = '~shelf/' + s; try { if (!(s in shelves)) { shelves[s] = null; if (!url.has(k)) await put(k, await bring(await Hunt.shelf(s))); shelves[s] = await (await fetch(url.get(k))).blob(); } if (shelves[s]) await put(b.key, shelves[s], true); } catch (e) { console.warn('section picture', e.message); } }
    const tried = load('picTried', {}); for (const b of [...wanted.values(), ...books]) {
      if (b.online && !wanted.has(b.key) || url.has(b.key) && !stand.has(b.key) || Date.now() - (tried[b.key] || 0) < 2.6e9) continue; if (most-- < 1 || document.hidden) return soon(5000);
      try {
        let r = b.key === '~osho' ? { url: await Hunt.page('Rajneesh') } : await Hunt.find(b.online ? `${b.title} by ${b.shelf}` : nameOf(b)), blob = r?.url && await bring(r.url).catch(() => null);
        if (!blob && !b.online && Lap.info) { const x = await Lap.call('api/cover-for', { body: { name: nameOf(b) } }).catch(() => null); if (x?.id) blob = await fetchPic(x.id); }
        if (blob) { if (!off(b)) await put(b.key, blob); cuts = 0; } else if (r?.cut) { if (++cuts > 3) return soon(130000); continue; } tried[b.key] = Date.now(); store('picTried', { ...load('picTried', {}), [b.key]: tried[b.key] }); wanted.delete(b.key);
      } catch (e) { console.warn('picture', e.message); if (++cuts > 3) return soon(130000); }
    }
    if (cuts) soon(130000);
  }
  async function keep(key, raw) { const { blob } = await small(raw); await put(key, blob); }
  /** In the menu of a book: another picture, or none. */
  function choose(b) {
    const redraw = () => { for (const i of ['pc', 'mc']) if (cur?.b.key === b.key) $(i).replaceChildren(cover(b)); }, f = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { if (!f.files[0]) return; try { await keep(b.key, f.files[0]); redraw(); say('Picture saved'); } catch { say('That picture could not be used.'); } } });
    const row = el('div', { className: 'row' }, el('button', { type: 'button', textContent: url.has(b.key) ? 'Change picture' : 'Add a picture', onclick: () => f.click() }), f);
    if (url.has(b.key)) row.append(el('button', { type: 'button', textContent: 'Remove picture', onclick: e => { url.delete(b.key); stand.delete(b.key); idb('kv', 'readwrite', s => s.delete('pic|' + b.key)).catch(() => { }); store('picTried', { ...load('picTried', {}), [b.key]: 9e15 }); for (const x of document.querySelectorAll('.cov')) if (x.dataset.k === b.key) x.replaceWith(cover(b)); redraw(); e.target.remove(); say('Picture removed'); } })); return row;
  }
  /** Looks once at every recording that has no picture yet. */
  async function scan() {
    if (busy || document.hidden || !books.length && !wanted.size) return; busy = true; const none = load('picNone', {});
    try {
      if (Lap.info || PC) try { const l = await Lap.call('api/covers'); if (Array.isArray(l) && l.length) { list = l; store('picList', l); } } catch { }
      if (Lap.info || PC) for (const b of [...books]) if (!b.online && (!url.has(b.key) || stand.has(b.key)) && !off(b)) { const id = named(nameOf(b), b.key.split('/').pop(), b.parts[0].f.path.split('/').pop()); if (id) try { await put(b.key, await fetchPic(id)); } catch { } }
      let n = 0; for (const b of [...books]) {
        if (b.kind !== 'audio' || b.online || url.has(b.key) && !stand.has(b.key) || off(b)) continue; const p = b.parts[0].f; if (p.shut || !/\.(?:opus|mp3|m4a|m4b|mp4)$/i.test(p.path)) continue; let blob = null, secs = none[p.path];
        try {
          if (secs === undefined) { const f = p.url && PC ? await far(p.url) : await p.get(); const x = await Small.pic(f); if (x) blob = (await small(x)).blob; else none[p.path] = secs = /\.opus$/i.test(p.path) ? Math.round(await Small.oggEnd(f) / 4800) / 10 : 0; if (++n % 20 === 0) store('picNone', none); await new Promise(r => setTimeout(r, 30)); }
          if (!blob && secs && (Lap.info || PC)) { const k = known(p.path, secs); if (k) blob = await fetchPic(k); }
          if (blob) { await put(b.key, blob); delete none[p.path]; }
        } catch { none[p.path] ??= 0; }
      }
      store('picNone', none); if (navigator.onLine) await online(40);
    } finally { busy = false; }
  }
  const soon = (t = 2500) => { clearTimeout(again); again = setTimeout(scan, t); };
  (async () => { try { const [k, v] = await Promise.all([idb('kv', 'readonly', s => s.getAllKeys(RANGE)), idb('kv', 'readonly', s => s.getAll(RANGE))]); k.forEach((x, i) => show(x.slice(4), v[i])); } catch { } later(() => soon(9000)); setInterval(scan, 300000); })();
  return { other, get: k => url.get(k), drop: k => { url.delete(k); idb('kv', 'readwrite', s => s.delete('pic|' + k)).catch(() => { }); }, block, scan, soon, online, choose, small, known, set list(l) { list = l; } };
})();

/* ---------- books that are always at hand ----------
   Android shuts the book folder each time the app closes. Books you are listening to are therefore also kept in the app's own
   storage, which never needs permission. The files in the folder stay where they are. */
const Near = (() => {
  const box = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('.near', { create: true }); let have = load('nearHave', {}), busy = false, timer = 0, note = '', paint = () => { };
  const keep = () => store('nearHave', have), id = p => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < p.length; i++) { const c = p.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + p.length + p.match(/\.\w+$/)[0].toLowerCase(); };
  const many = () => load('nearMany', 5), gb = n => n < 1e9 ? Math.round(n / 1e6) + ' MB' : (n / 1e9).toFixed(1) + ' GB', used = () => Object.values(have).reduce((a, x) => a + x.size, 0);
  async function get(path) { try { return await (await (await box()).getFileHandle(have[path].n)).getFile(); } catch (e) { delete have[path]; keep(); setTimeout(refresh, 100); throw Error('This copy is gone. Open the book once more.'); } }
  /** Files that should be at hand: of the last books the part you are in and the next three, or simply everything. */
  function wanted() {
    const n = many(), osho = (typeof extraBooks !== 'undefined' ? extraBooks : []).filter(b => b.online === 'Osho World' && (prog[b.key] || b === cur?.b)), l = [...books.filter(b => !b.online && !b.own), ...osho], pick = n === 'all' ? l : l.filter(b => prog[b.key]).sort((a, b) => (prog[b.key].at || 0) - (prog[a.key].at || 0)).slice(0, n); if (cur && l.includes(cur.b) && n && !pick.includes(cur.b)) pick.unshift(cur.b);
    return pick.flatMap(b => { const i = b === cur?.b ? cur.i : prog[b.key]?.i || 0; return (n === 'all' && !b.online ? b.parts : b.parts.slice(i, i + 4)).map((p, k) => b.online ? Clock.twin(b, i + k) : p).filter(Boolean).flatMap(p => [p.f, ...Object.values(p.subs || {})]); }).filter(f => !f.url && !f.own);
  }
  async function fill() {
    if (PC || busy || document.hidden || locked.length || !dirs.length || !navigator.storage?.getDirectory) return; busy = true;
    try {
      const l = wanted(), d = await box(), names = new Set(l.map(f => f.path)); let full = false;
      for (const p of Object.keys(have)) if (!names.has(p) && p !== cur?.b.parts[cur.i]?.f.path && !(cur?.b.online && Clock.twin(cur.b, cur.i)?.f.path === p)) { await d.removeEntry(have[p].n).catch(() => { }); delete have[p]; keep(); }
      for (const [i, f] of l.entries()) {
        if (document.hidden || locked.length) break; await calm(); let src; try { src = await f.get(); } catch { continue; } if (have[f.path]?.size === src.size) continue;
        const e = await navigator.storage.estimate().catch(() => ({})); if (e.quota && e.quota - e.usage < src.size + 5e8) { full = true; break; }
        note = `Copying ${i + 1} of ${l.length}...`; paint(); const n = id(f.path), h = await d.getFileHandle(n, { create: true }), w = await h.createWritable();
        try { await src.stream().pipeTo(w); if ((await h.getFile()).size !== src.size) throw Error('short'); have[f.path] = { n, size: src.size }; keep(); } catch { await d.removeEntry(n).catch(() => { }); }
      }
      note = full ? 'There is not enough free space for more.' : ''; paint();
    } catch (e) { note = ''; console.warn('near', e.message); } finally { busy = false; }
  }
  const soon = (t = 15000) => { clearTimeout(timer); timer = setTimeout(fill, t); }; setInterval(fill, 300000);
  function card(c) {
    if (PC || !dirs.length || !navigator.storage?.getDirectory) return; const line = el('p', { className: 'dim', role: 'status' }), s = el('select', { onchange: () => { store('nearMany', s.value === 'all' ? 'all' : +s.value); note = ''; paint(); soon(300); if (locked.length) say('This starts the next time your folder is open.'); } }, ...[[0, 'None'], [5, 'My last 5 books'], [20, 'My last 20 books'], ['all', 'Every book']].map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = String(many());
    paint = () => { const n = books.filter(b => b.parts.some(p => have[p.f.path])).length; line.textContent = `${n} ${n === 1 ? 'book is' : 'books are'} ready without asking, using ${gb(used())}. ${note}`; }; paint();
    c.append(el('div', { className: 'box' }, el('b', { textContent: 'Play without asking for the folder' }), el('p', { className: 'dim', textContent: 'Android shuts your folder when the app closes. These books are also kept inside the app, so they play at once, without Allow. "Every book" needs as much space again as your folder.' }), el('label', {}, 'Keep ready', s), line));
  }
  return { has: p => !!have[p], get, fill, soon, card, wanted };
})();

/* ---------- the Back button of the phone ----------
   It closes what is open, one thing at a time. While something is playing it does not close the app by accident. */
const Back = (() => {
  let armed = 0; const seen = i => $(i) && !$(i).hidden;
  function shutTop() {
    const d = [...document.querySelectorAll('dialog[open]')].pop(); if (d) { d.close(); return true; }
    if (seen('tk')) { if (seen('tkOpts')) $('tkOpts').hidden = true; else $('tkX').click(); return true; } if (seen('refs')) { $('refs').hidden = true; return true; }
    if (seen('player')) { if (seen('snd')) $('snd').hidden = true; else if (seen('tools')) $('tools').hidden = true; else $('pBack').click(); return true; }
    if (openShelf) { openShelf = ''; draw(); return true; } if ($('askQ').value || view !== 'home') { go('home'); return true; } return false;
  }
  // One extra step in the page's history catches the button. It may only be added after a touch.
  const arm = () => { if (!history.state?.guard && Date.now() > armed) history.pushState({ guard: 1 }, ''); };
  if (!PC) { for (const t of ['click', 'keyup']) addEventListener(t, () => setTimeout(arm), true);
    addEventListener('popstate', () => {
      if (history.state?.guard) return; if (shutTop()) return history.go(1);
      const work = typeof Local !== 'undefined' && Local.jobs?.some?.(j => j.on); if (!playing() && !Shl.on && !work) return;
      say(playing() || Shl.on ? 'Still playing. Press Back again to close, or Home to keep listening.' : 'Still working. Press Back again to close.'); armed = Date.now() + 3000; setTimeout(() => { if (!history.state?.guard) history.go(1); }, 3000); // a second press within three seconds really closes the app
    }); }
  return { shutTop };
})();
