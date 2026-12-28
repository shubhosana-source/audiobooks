'use strict';
/* Vedanta Studio as a part of the player page. vedanta.html stays hidden and only keeps the verses, meanings and downloads. */
const Shl = (() => {
  const GROUP = [[1, 4, 6], [1, 16, 18], [1, 21, 22], [1, 32, 35], [1, 37, 38], [2, 42, 43], [5, 8, 9], [6, 11, 12], [6, 13, 14], [6, 20, 23], [11, 10, 11], [11, 26, 27], [12, 3, 4], [12, 6, 7], [12, 13, 14], [12, 18, 19], [13, 1, 2], [13, 6, 7], [13, 8, 12], [15, 3, 4], [16, 1, 3], [16, 13, 15], [17, 5, 6], [17, 26, 27], [18, 51, 53]];
  const GITA = [47, 72, 43, 42, 29, 47, 30, 28, 34, 42, 55, 20, 35, 27, 20, 24, 28, 78], NAMES = { 'Kabir Vani (Hindi)': 'Kabir', 'Ramcharitmanas (Hindi)': 'Ramcharitmanas' };
  let gap = 0, flow = false; /* asked for by voice: go on verse after verse */
  const opt = { mode: 'full', src: 'chant', speed: '1', next: false, ...load('shlOpt', {}) }, setOpt = p => store('shlOpt', Object.assign(opt, p)), short = s => NAMES[s] || s;
  const chant = new Audio(); chant.preload = 'none';
  let E = null, v = null, panel = '', back = null, on = false, held = false, run = 0, qi = 0, queue = [], full = null, note = '', find = { q: '', s: '', t: '', f: '', n: 40 };
  const byId = id => E.shlokas.find(x => x.id === id), isGita = x => x.scripture === 'Bhagavad Gita' ? (x.id.match(/^bg-(\d+)-(\d+)/) || x.ref.match(/(\d+)\D+(\d+)/) || []).slice(1).map(Number) : [];
  const has = (k, id) => E.state[k].includes(id), flip = (k, id, to = !has(k, id)) => { const l = E.state[k], i = l.indexOf(id); if (to && i < 0) l.push(id); if (!to && i >= 0) l.splice(i, 1); E.saveState(); };
  const ib = (i, t, f, c = '') => { const b = el('button', { type: 'button', className: 'ic ' + c, onclick: f }); icon(b, i, t); return b; };

  async function engine() {
    if (E) return E; const w = await verses(); E = w.Eng; await Promise.race([E.ready, new Promise(r => setTimeout(r, 4000))]);
    v = byId(E.state.activeId) || E.shlokas[0]; setTimeout(renew, 1500); return E;
  }

  /** Verses saved by the earlier version are fetched again in their corrected form. */
  async function renew() {
    if (!E.redo.size || !navigator.onLine || getting) return; const l = E.catalog.filter(c => E.redo.has(c.scripture) && !/108/.test(c.key)); getting = 'Correcting saved scriptures'; for (const c of l) { try { await c.download(); E.redo.delete(c.scripture); } catch { } } getting = ''; const now = byId(v.id) || E.shlokas[0]; if (now !== v) { v = now; if (view === 'shlok' && !on) paint(); }
  }

  /* ---- drawing ---- */
  async function paint() {
    const box = $('shl'); if (!E) { box.replaceChildren(el('p', { className: 'dim', textContent: 'Opening the scriptures...' })); try { await engine(); } catch (e) { box.replaceChildren(el('p', { textContent: e.message }), btn('Try again', paint, true)); return; } }
    if (view !== 'shlok') return;
    store('shlokAt', { id: v.id, name: `${short(v.scripture)} ${v.ref}` });
    const tabs = el('div', { className: 'row vtop' }, ...[['', 'Read'], ['list', 'Find a verse'], ['get', 'Get more']].map(([k, t]) => { const b = btn(t, () => { panel = k; paint(); }); if (k === panel) b.setAttribute('aria-current', 'page'); return b; }));
    box.replaceChildren(tabs, panel === 'list' ? listBox() : panel === 'get' ? getBox() : readBox()); bar();
  }
  const fold1 = (t, ...k) => el('details', { className: 'box fold' }, el('summary', { textContent: t }), ...k);
  const lines = t => (t || '').split('\n').filter(x => x.trim());
  const part = (t, re) => (t || '').match(re)?.map(x => x.trim()).filter(Boolean) || [];

  function readBox() {
    const read = has('masteredIds', v.id), saved = has('bookmarkedIds', v.id), same = E.shlokas.filter(x => x.scripture === v.scripture), done = same.filter(x => has('masteredIds', x.id)).length, at = same.indexOf(v);
    const words = (v.words || []).filter(w => w?.word && w.meaning), w = el('div', { className: 'vread' });
    if (back && back !== v.id && byId(back)) w.append(btn(`Back to ${short(byId(back).scripture)} ${byId(back).ref}`, () => show(back)));
    const sc = el('select', { ariaLabel: 'Scripture', onchange: e => show((E.shlokas.find(x => x.scripture === e.target.value && !has('masteredIds', x.id)) || E.shlokas.find(x => x.scripture === e.target.value)).id) }, ...E.scriptures().map(s => el('option', { value: s, textContent: short(s), selected: s === v.scripture })));
    const [ch, no] = isGita(v), pick = ch ? [el('select', { ariaLabel: 'Chapter', onchange: e => gita(+e.target.value, 1) }, ...GITA.map((_, i) => el('option', { value: i + 1, textContent: 'Chapter ' + (i + 1), selected: i + 1 === ch }))), el('select', { ariaLabel: 'Verse', onchange: e => gita(ch, +e.target.value) }, ...Array.from({ length: GITA[ch - 1] || 1 }, (_, i) => el('option', { value: i + 1, textContent: 'Verse ' + (i + 1), selected: i + 1 === no })))] : sections(same);
    w.append(el('div', { className: 'vpick' }, sc, ...pick));
    const mark = ib('mark', saved ? 'Remove from saved verses' : 'Save this verse', () => { flip('bookmarkedIds', v.id); paint(); }, saved ? 'lit' : '');
    const top = el('div', { className: 'box vcard' }, el('div', { className: 'row sp', style: 'flex-wrap:nowrap' }, el('div', {}, el('span', { className: 'pill', textContent: `${short(v.scripture)} ${v.ref}` }), el('h2', { textContent: v.title })), mark),
      el('div', { className: 'vdev', lang: 'sa' }, ...lines(v.devanagari).map((t, i) => el('div', { textContent: t, className: 'vl', id: 'vd' + i }))), v.iast ? el('p', { className: 'viast', textContent: v.iast }) : '');
    w.append(top);
    const hi = part(v.hindiMeaning, /[^।?!]+[।?!]*/g), en = part(v.translation, /[^.?!]+[.?!]*["”’)]*/g);
    if (hi.length) w.append(el('div', { className: 'box' }, el('h2', { textContent: 'हिन्दी अर्थ', lang: 'hi' }), el('p', { className: 'vhi', lang: 'hi' }, ...hi.map((t, i) => el('span', { className: 'vl', id: 'vh' + i, textContent: t + ' ' })))));
    if (en.length && v.translation !== v.hindiMeaning) w.append(el('div', { className: 'box' }, el('h2', { textContent: 'English meaning' }), el('p', { className: 'ven' }, ...en.map((t, i) => el('span', { className: 'vl', id: 've' + i, textContent: t + ' ' })))));
    if (!hi.length || !en.length) { const no = !hi.length && !en.length, st = el('p', { className: 'dim', ariaLive: 'polite' }), me = v; w.append(el('div', { className: 'box' }, el('h2', { textContent: no ? 'No meaning yet' : hi.length ? 'No English meaning yet' : 'No Hindi meaning yet', }), el('p', { className: 'dim', textContent: 'The source has only the original text for this. A machine translation can help, but it can be wrong with scripture.' }), row(btn('Translate by machine', async e => { const b = e.target; b.disabled = true; st.textContent = 'Translating...'; try { if (!navigator.onLine) throw Error('This needs internet once. After that it is saved.'); await E.translate(me); if (v === me && !panel) paint(); } catch (x) { st.textContent = x.message; b.disabled = false; } }, true)), st)); }
    if (v.machine) w.append(el('p', { className: 'dim', textContent: 'Part of this meaning is a machine translation. Please check it against a trusted one.' }));
    if (words.length) w.append(el('div', { className: 'box' }, el('h2', { textContent: 'Word by word' }), el('div', { className: 'vwords' }, ...words.map((x, i) => { const s = E.split(x.meaning); return el('button', { type: 'button', id: 'vw' + i, className: 'vl', onclick: () => one([[x.word + (s.hi ? ', ' + s.hi : ''), 'hi', 'vw' + i], [s.en, 'en', 'vw' + i]]) }, el('b', { textContent: x.word }), el('span', { textContent: s.en }), el('span', { textContent: s.hi, lang: 'hi' })); }))));
    if (v.commentary) w.append(el('div', { className: 'box' }, el('h2', { textContent: 'Note' }), el('p', { textContent: v.commentary })));
    if (v.source) w.append(el('p', { className: 'dim', textContent: v.source }));
    w.append(el('div', { className: 'row vdone' }, btn(read ? 'Read ✓' : 'Mark as read', () => { flip('masteredIds', v.id); paint(); }), at < same.length - 1 ? btn('Mark read and go to next', () => { flip('masteredIds', v.id, true); step(1); }, true) : ''), el('p', { className: 'dim', textContent: `${done} of ${same.length} read in ${short(v.scripture)}` }));
    // More about this verse
    const ref = Refs.books(v, books.map(brief).concat(OSHO.map(brief))).slice(0, 8);
    w.append(el('h3', { textContent: 'More about this verse' }), fold1(`In your audiobooks and Osho World (${ref.length})`, ...ref.map(f => el('button', { className: 'book', onclick: () => openBook(books.concat(OSHO).find(b => b.key === f.key), f.part ?? undefined, undefined, true) }, el('b', { textContent: f.title }), el('span', { className: 'dim', textContent: f.why }))), btn('Search the words inside my books', () => { location.hash = 'ref=' + encodeURIComponent(JSON.stringify({ id: v.id, scripture: v.scripture, ref: v.ref, title: v.title, devanagari: v.devanagari, translation: v.translation })); })));
    const rel = fold1('Related verses'), me = v; let drawn = false; rel.ontoggle = () => { if (drawn || !rel.open) return; drawn = true; const l = E.related(me); rel.append(...(l.length ? l.map(r => el('button', { className: 'book', onclick: () => { back ??= me.id; show(r.target.id); } }, el('b', { textContent: `${short(r.target.scripture)} ${r.target.ref}: ${r.target.title}` }), el('span', { className: 'dim', textContent: r.reason }))) : [el('p', { className: 'dim', textContent: 'None found yet. Get more scriptures to find more links.' })])); };
    w.append(rel); w.append(Songs.forVerse(v));
    const ex = el('p', { className: 'vex', ariaLive: 'polite' }); w.append(fold1('Explain this verse', row(btn('Explain simply', () => explain(ex), true), btn('Write missing meanings', () => fill(ex)), el('a', { className: 'plainlink', target: '_blank', rel: 'noopener', textContent: 'Search Google', href: 'https://www.google.com/search?q=' + encodeURIComponent(`${v.scripture} ${v.ref} ${lines(v.devanagari)[0]?.replace(/[।॥\d०-९]+/g, '').trim() || ''} meaning explanation`) })), ex));
    if (v.themes?.length) w.append(fold1('Ideas in this verse', el('div', { className: 'chips' }, ...v.themes.map(t => btn(t, () => { find = { q: '', s: '', t, f: '', n: 40 }; panel = 'list'; paint(); scrollTo(0, 0); })))));
    const n = el('textarea', { value: E.state.notes[v.id] || '', placeholder: 'Write what this verse means to you', ariaLabel: 'My note', oninput: e => { E.state.notes[me.id] = e.target.value; E.saveState(); } }), nb = fold1(E.state.notes[v.id] ? 'My note ✓' : 'My note', n); w.append(nb);
    const arch = archive(v); if (arch) w.append(btn(arch[0], () => { hush(); stop(); const my = ++run; full = arch[0]; chant.src = arch[1]; chant.playbackRate = +opt.speed; on = true; tell('Playing the full chant'); chant.onended = chant.onerror = () => { if (my === run) hush(); }; chant.play().catch(() => { if (my === run) { hush(); tell('The chant needs internet.'); } }); }));
    E.hindiWords(v).then(ch => { if (ch && v === me && view === 'shlok' && !panel) words.forEach((x, i) => { const s = $('vw' + i)?.lastChild; if (s) s.textContent = E.split(x.meaning).hi; }); }).catch(() => { });
    return w;
  }
  /** Chapter and verse lists for every other scripture, taken from its own numbering. */
  function sections(list) {
    const part2 = x => { const m = x.ref.match(/^(.*?)(?:\.)?(\d+)\D*$/); return m ? [m[1].trim(), m[2]] : [x.ref, '']; }, groups = new Map(); for (const x of list) { const [g, n] = part2(x); if (!groups.has(g)) groups.set(g, []); groups.get(g).push([x, n]); }
    const mine = part2(v)[0], out = [], name = g => /^\d/.test(g) ? 'Chapter ' + g : g || short(v.scripture);
    if (groups.size > 1) out.push(el('select', { ariaLabel: 'Chapter', onchange: e => show(groups.get(e.target.value)[0][0].id) }, ...[...groups.keys()].map(g => el('option', { value: g, textContent: name(g), selected: g === mine }))));
    const l = groups.get(mine) || []; if (l.length > 1) out.push(el('select', { ariaLabel: 'Verse', onchange: e => show(e.target.value) }, ...l.map(([x, n]) => el('option', { value: x.id, textContent: n ? 'Verse ' + n : x.ref, selected: x === v })))); return out;
  }
  function archive(x) { const t = `${x.id} ${x.ref} ${x.title}`.toLowerCase(); if (x.scripture !== 'Upanishads') return null; if (/isha|ईशा/.test(t)) return ['Play the full Isha Upanishad chant', 'https://archive.org/download/rare-vedic-chanting/01-Isavasya%20Upanishad.mp3']; if (/brihadaranyaka|बृहदारण्यक/.test(t)) { const n = Math.min(6, Math.max(1, +(t.match(/\d+/) || [1])[0])); return [`Play the full Brihadaranyaka chant, chapter ${n}`, `https://archive.org/download/rare-vedic-chanting/Brahadarnayaka-Upanishad-Chapter-${n}.mp3`]; } return null; }

  function hay(s) { return `${s.title} ${s.scripture} ${s.ref} ${s.devanagari} ${s.iast} ${s.hindiMeaning || ''} ${s.translation} ${(s.themes || []).join(' ')} ${(s.words || []).map(w => w.word + ' ' + w.meaning).join(' ')}`.toLowerCase(); }
  /** Every word must be found; if none match, verses that share meaning words. */
  function search(q, list = E.shlokas) { const ws = q.toLowerCase().split(/\s+/).filter(Boolean), l = list.filter(s => { const h = hay(s); return ws.every(w => h.includes(w)); }); if (l.length || ws.length < 2) return l; const ids = new Map(gFrame.contentWindow.findVerses([q], 12).map((x, i) => [x.id, i])); return list.filter(s => ids.has(s.id)).sort((a, b) => ids.get(a.id) - ids.get(b.id)); }
  const item = s => el('button', { className: 'book', onclick: () => { panel = ''; back = null; show(s.id); } }, el('b', { textContent: `${has('masteredIds', s.id) ? '✓ ' : ''}${short(s.scripture)} ${s.ref}` }), el('span', { className: 'dim', textContent: (s.translation || s.hindiMeaning || lines(s.devanagari)[0] || s.title).slice(0, 130) }));
  function listBox() {
    const out = el('div'), sel = (k, n, os) => el('select', { ariaLabel: n, onchange: e => { find[k] = e.target.value; find.n = 40; fillList(); } }, ...os.map(([a, b]) => el('option', { value: a, textContent: b, selected: find[k] === a })));
    const inp = el('input', { type: 'search', value: find.q, placeholder: 'Words, idea, or verse such as 2.47', ariaLabel: 'Find a verse', oninput: e => { find.q = e.target.value; find.n = 40; clearTimeout(inp.t); inp.t = setTimeout(fillList, 180); } });
    function fillList() {
      let l = E.shlokas.filter(s => (!find.s || s.scripture === find.s) && (!find.t || (s.themes || []).includes(find.t)) && (!find.f || (find.f === 'saved' ? has('bookmarkedIds', s.id) : find.f === 'note' ? !!E.state.notes[s.id]?.trim() : find.f === 'read' ? has('masteredIds', s.id) : !has('masteredIds', s.id)))); if (find.q.trim()) l = search(find.q.trim(), l);
      out.replaceChildren(el('p', { className: 'dim', textContent: l.length ? `${l.length} verse${l.length > 1 ? 's' : ''}` : 'No verse matches. Try fewer words, or get more scriptures.' }), ...l.slice(0, find.n).map(item), l.length > find.n ? btn('Show more', () => { find.n += 80; fillList(); }) : '');
    }
    const themes = [...new Set(E.shlokas.flatMap(s => s.themes || []))].sort(); fillList();
    return el('div', { className: 'vread' }, inp, el('div', { className: 'vpick', style: 'margin-top:10px' }, sel('s', 'Scripture', [['', 'All scriptures'], ...E.scriptures().map(s => [s, short(s)])]), sel('t', 'Idea', [['', 'All ideas'], ...themes.map(t => [t, t])]), sel('f', 'Show', [['', 'All verses'], ['new', 'Not read yet'], ['read', 'Read'], ['saved', 'Saved'], ['note', 'With my notes']])), out);
  }
  let getting = '', lastBad = '';
  function getBox() {
    const st = el('p', { className: 'dim', id: 'vget', ariaLive: 'polite', textContent: getting }), all = btn('Get all scriptures', () => get(E.catalog), true); const vm = el('p', { className: 'dim', id: 'vmade', ariaLive: 'polite', textContent: made ? made + '.' : 'While the charger is connected and this page is open, this device prepares the voice for every verse, so that nothing has to wait.' }); all.disabled = !!getting;
    async function get(l) { if (getting) return; getting = 'Starting'; paint(); const bad = []; lastBad = ''; for (const c of l) { try { await c.download(); } catch (e) { lastBad = e.message; } if (lastBad) bad.push(c.name); lastBad = ''; } getting = ''; if (panel === 'get') paint(); say(bad.length ? 'Could not get: ' + bad.join(', ') + '. Check the internet and try again.' : 'Scriptures are saved on this device'); }
    const w = el('div', { className: 'vread' }, el('div', { className: 'box' }, el('h2', { textContent: 'Get scriptures' }), el('p', { className: 'dim', textContent: 'Get them once with internet. After that they open offline.' }), st, all),
      vm, Natural.handheld ? btn('Prepare the voice for all verses now', e => { e.target.disabled = true; $('vmade').textContent = 'Preparing. Keep this page open.'; voices(true).then(() => { e.target.disabled = false; }); }) : '', ...E.catalog.map(c => { const n = E.shlokas.filter(s => s.scripture === c.scripture).length, b = btn(n > 30 ? 'Update' : 'Get', () => get([c])); b.disabled = !!getting; return el('div', { className: 'box row sp', style: 'flex-wrap:nowrap' }, el('span', {}, el('b', { textContent: c.name }), el('br'), el('small', { className: 'dim', textContent: `${n} verse${n === 1 ? '' : 's'} of ${short(c.scripture)} on this device` })), b); }));
    const f = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async e => { try { say(await restore(await e.target.files[0].text())); paint(); } catch (x) { say('That file is not a backup of verses'); } } });
    w.append(el('div', { className: 'box' }, el('h2', { textContent: 'Backup' }), el('p', { className: 'dim', textContent: 'Your notes, saved verses and progress in one file, to move them to another device.' }), row(btn('Save a backup', backup), btn('Restore a backup', () => f.click())), f)); return w;
  }
  function backup() { const u = URL.createObjectURL(new Blob([JSON.stringify({ shlokas: E.shlokas, progress: E.state })], { type: 'application/json' })), a = el('a', { href: u, download: 'my-verses-backup.json' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
  async function restore(t) {
    const j = JSON.parse(t), l = Array.isArray(j) ? j : j.shlokas || [], p = j.progress || {}, ids = new Set(E.shlokas.map(s => s.id)), add = l.filter(s => s && typeof s.id === 'string' && s.scripture && typeof s.devanagari === 'string' && !ids.has(s.id)).map(s => ({ title: '', ref: '', iast: '', translation: '', words: [], themes: [], ...s }));
    E.shlokas.push(...add); await E.saveVerses(add); E.sort(); for (const k of ['masteredIds', 'bookmarkedIds']) for (const id of p[k] || []) flip(k, String(id), true); for (const [k, n] of Object.entries(p.notes || {})) if (!E.state.notes[k]) E.state.notes[k] = String(n); E.saveState(); return `Restored. ${add.length} new verses added.`;
  }

  /* ---- moving between verses ---- */
  function show(id) { const s = byId(id); if (!s) return false; hush(); if (back === id) back = null; v = s; E.state.activeId = id; E.saveState(); panel = ''; tell(''); if (view === 'shlok') { paint(); scrollTo(0, 0); } return true; }
  async function step(d) { const l = E.shlokas.filter(x => x.scripture === v.scripture), n = l[l.indexOf(v) + d]; if (!n) { say(d > 0 ? 'This is the last verse here' : 'This is the first verse here'); return false; } const [ch, no] = isGita(v), [c2, n2] = isGita(n); if (ch && (c2 !== ch || n2 !== no + d) && no + d >= 1 && no + d <= GITA[ch - 1]) return gita(ch, no + d); return show(n.id); }
  let want = 0;
  async function gita(ch, no) { const my = ++want; if (show(`bg-${ch}-${no}`)) return true; if (!navigator.onLine) { say(`Gita ${ch}.${no} is not on this device yet. Open Get more when you have internet.`); paint(); return false; } say(`Getting Gita ${ch}.${no}`); await Promise.race([E.openGita(ch, no), new Promise(r => setTimeout(r, 15000))]); if (my !== want) return false; if (show(`bg-${ch}-${no}`)) return true; say('The internet is too slow to load that verse now. Try again, or use Get more to keep the whole Gita on this device.'); paint(); return false; }

  const cur1 = () => v;
  /* ---- reading voices made ahead of time, while nothing else is happening ---- */
  let making = false, made = '';
  async function voices(all) {
    if (making || !Natural.handheld && !all) return; making = true;
    try {
      await engine(); const b = await navigator.getBattery?.().catch(() => null), power = () => !b || b.charging, MAX = 700e6; let used = load('voiceBytes', 0), n = 0;
      const mine = E.shlokas.filter(s => s.scripture === v.scripture), i = Math.max(0, mine.findIndex(s => s.id === v.id)), list = [...mine.slice(i), ...mine.slice(0, i), ...E.shlokas.filter(s => s.scripture !== v.scripture)];
      for (const s of list) {
        if (used > MAX || document.hidden || Natural.laptop && !all && s.scripture !== v.scripture || (!power() && (b.level < .3 || n >= 30 && !all))) break; // on battery only the next verses; all of them while charging
        for (const [t, l] of makeQueue(s).filter(x => !/^vw/.test(x[2] || ''))) { while (on || playing() || Songs.on() || Talk.mode !== 'idle') await new Promise(r => setTimeout(r, 1500)); const size = await Natural.stock(voiced(t, l)); if (size === null) return; if (size) { used += size; store('voiceBytes', used); await new Promise(r => setTimeout(r, 120)); } }
        n++; made = `${n} of ${list.length} verses are ready to play at once`; const e = $('vmade'); if (e) e.textContent = made + '.';
      }
    } catch (e) { made = e.message; } finally { making = false; }
  }
  setInterval(() => { if (!document.hidden && !on && !playing() && !Songs.on() && (view === 'shlok' || load('shlUsed', 0))) voices().catch(() => { }); }, 45000);

  /* ---- listening ---- */
  function makeQueue(x) {
    const v = x || cur1(), q = [], c = E.clean, add = (t, l, id) => { t = c(t); if (t) q.push([t, l, id]); };
    lines(v.devanagari).forEach((t, i) => add(t, 'hi', 'vd' + i)); if (opt.mode === 'shloka') return q;
    if (opt.mode === 'full') (v.words || []).filter(w => w?.word && w.meaning).forEach((w, i) => { const s = E.split(w.meaning); add(w.word + (s.hi ? ', ' + s.hi : ''), 'hi', 'vw' + i); add(s.en, 'en', 'vw' + i); });
    part(v.hindiMeaning, /[^।?!]+[।?!]*/g).forEach((t, i) => add(t, /[\u0900-\u097F]/.test(t) ? 'hi' : 'en', 'vh' + i)); if (v.translation !== v.hindiMeaning) part(v.translation, /[^.?!]+[.?!]*["”’)]*/g).forEach((t, i) => add(t, 'en', 've' + i));
    if (opt.mode === 'full' && v.commentary) add(v.commentary, 'en'); return q;
  }
  const lit = id => { document.querySelectorAll('#shl .vl.on').forEach(e => e.classList.remove('on')); const e = id && $(id); if (e) { e.classList.add('on'); const r = e.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 190) e.scrollIntoView({ block: 'center', behavior: 'smooth' }); } };
  const tell = t => { note = t; const e = $('vnote'); if (e) e.textContent = t; };
  const voiced = (t, l) => { const u = utter1(t, l); u.rate = +opt.speed; return u; };
  function speakFrom(my) {
    if (my !== run) return; const it = queue[qi]; if (!it) { const fl = flow; hush(); if (opt.next || fl) { step(1).then(ok => { if (!ok) return; clearTimeout(gap); gap = setTimeout(() => { gap = 0; flow = fl; play(); }, 700); }); } else tell('Finished'); return; }
    const u = voiced(it[0], it[1]); u.onstart = () => { if (my === run) { tell(''); lit(it[2]); } }; u.onend = () => { if (my === run) { qi++; speakFrom(my); } }; u.onerror = e => { if (my !== run) return; if (/interrupted|cancell?ed/.test(e.error) && !it[3]) { it[3] = 1; setTimeout(() => speakFrom(my), 400); return; } hush(true); tell(e.error); say(e.error); };
    Natural.tell = t => my === run && tell(t); Natural.speak(u); const nx = queue[qi + 1]; if (nx) Natural.prep(voiced(nx[0], nx[1]));
  }
  function chants() {
    if (E.audio[v.id]) return [E.audio[v.id]]; const [ch, no] = isGita(v); if (!ch || !navigator.onLine) return []; const p = n => String(n).padStart(3, '0'), b = 'https://www.holy-bhagavad-gita.org/media/audios/' + p(ch) + '_', g = GROUP.find(g => g[0] === ch && no >= g[1] && no <= g[2]); return g ? [`${b}${p(g[1])}-${p(g[2])}.mp3`, `${b}${p(no)}.mp3`] : [`${b}${p(no)}.mp3`, ...(no > 1 ? [`${b}${p(no - 1)}-${p(no)}.mp3`] : []), `${b}${p(no)}-${p(no + 1)}.mp3`];
  }
  const sung = (src, my) => new Promise(ok => { const late = setTimeout(() => ok(false), 9000); chant.src = src; chant.playbackRate = +opt.speed; chant.onplaying = () => { clearTimeout(late); if (my === run) { tell('Sanskrit chanting'); lit(); document.querySelectorAll('#shl .vdev .vl').forEach(e => e.classList.add('on')); } }; chant.onended = () => ok(true); chant.onerror = () => { clearTimeout(late); ok(false); }; chant.play().catch(() => { clearTimeout(late); ok(false); }); });
  async function play() {
    if (on) return; await engine(); store('shlUsed', 1); stop(); tick(); Natural.cancel(); const my = ++run; on = true; held = false; bar();
    if (full) { chant.play().catch(() => hush()); return; }
    if (qi >= queue.length) { queue = makeQueue(); qi = 0; }
    if (opt.src === 'chant' && qi === 0 && Natural.saved()) { const n = queue[lines(v.devanagari).length]; (Natural.handheld ? Promise.resolve() : Natural.load(() => { })).then(() => n && my === run && Natural.prep(voiced(n[0], n[1]))).catch(() => { }); } // ready by the time the chanting ends
    if (opt.src === 'chant' && qi === 0) for (const u of chants()) { tell('Getting the chanting'); const ok = await sung(u, my); if (my !== run) return; if (ok) { qi = lines(v.devanagari).length; break; } }
    chant.pause(); speakFrom(my);
  }
  function pause() { if (gap) { clearTimeout(gap); gap = 0; held = true; flow = true; bar(); return; } if (!on) return; run++; on = false; held = true; chant.pause(); Natural.cancel(); lit(); tell('Paused'); bar(); }
  /** Stops and forgets the place. */
  function hush(keep) { clearTimeout(gap); gap = 0; run++; const was = on; on = held = false; chant.pause(); if (was) Natural.cancel(); if (!keep) { queue = []; qi = 0; full = null; flow = false; } lit(); if (was) tell(''); bar(); }
  function one(l) { hush(); stop(); tick(); const my = ++run; on = true; bar(); queue = l.filter(x => x[0]); qi = 0; const nx = opt.next; opt.next = false; const end = () => { opt.next = nx; }; speakFrom(my); const t = setInterval(() => { if (my !== run) { clearInterval(t); end(); queue = []; qi = 0; } }, 200); }
  function bar() {
    const b = $('vbar'); b.hidden = view !== 'shlok' || !E || !!$('askQ').value.trim() || !!panel; if (b.hidden) return;
    if (!b.firstChild) b.append(el('p', { id: 'vnote', className: 'dim', ariaLive: 'polite' }), el('div', { className: 'row' }, ib('prev', 'Previous verse', () => step(-1)), el('button', { type: 'button', id: 'vplay', className: 'pri', onclick: () => on ? pause() : play() }), ib('next', 'Next verse', () => step(1)), ib('tune', 'Reading options', () => { $('vopt').hidden = !$('vopt').hidden; })), options());
    const p = $('vplay'), w = on ? 'Pause' : held ? 'Continue' : 'Listen'; if (p.dataset.w !== w) { p.dataset.w = w; const s = el('span'); icon(s, on ? 'pause' : 'play'); p.replaceChildren(s, w); } // left alone while it says the same, so a tap is never lost
    $('vnote').textContent = note;
  }
  function options() {
    const s = (k, n, os) => el('label', {}, n, el('select', { onchange: e => { setOpt({ [k]: e.target.value }); if (k === 'speed') { chant.playbackRate = +opt.speed; Natural.out.playbackRate = +opt.speed; } else { const was = on; hush(); if (was) play(); } } }, ...os.map(([a, b]) => el('option', { value: a, textContent: b, selected: opt[k] === a }))));
    return el('div', { id: 'vopt', hidden: true }, s('mode', 'Read', [['full', 'Verse, words, meanings and note'], ['meanings', 'Verse and meanings'], ['shloka', 'Verse only']]), s('src', 'Verse in', [['chant', 'Real chanting when available'], ['voice', 'My chosen voice']]), s('speed', 'Speed', [['0.75', '0.75'], ['1', '1'], ['1.2', '1.2'], ['1.5', '1.5']]),
      el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: opt.next, onchange: e => setOpt({ next: e.target.checked }) }), 'Go on to the next verse by itself'), btn('Choose voices', () => { pause(); openVoices(); }));
  }

  /* ---- the AI ---- */
  async function explain(out) {
    const me = v; try { out.textContent = 'Thinking...'; if (!await AI.ensure(t => out.textContent = t)) { out.textContent = ''; return ''; } out.textContent = 'Thinking...'; const t = (await AI.ask([{ role: 'user', content: `Explain ${me.scripture} ${me.ref} simply, in under 150 words, for a student of Advaita Vedanta. If you are not sure of something, say so.\n\n${me.devanagari}\n\nKnown translation: ${me.translation || 'none'}` }], { max: 500 })).trim(); out.textContent = t + '\n\nWritten by a small AI. Please check important points.'; return t; } catch (e) { out.textContent = e.message; return ''; }
  }
  async function fill(out) {
    const me = v; if (me.translation && me.hindiMeaning && me.words?.length) { out.textContent = 'This verse already has its meanings and words.'; return; }
    try {
      if (!await AI.ensure(t => out.textContent = t)) return; out.textContent = 'Writing the meanings...';
      const j = await AI.json([{ role: 'user', content: `Translate this verse from ${me.scripture} (${me.ref}) accurately.\n\n${me.devanagari}\n\nReply only with JSON: {"hindiMeaning":"clear Hindi meaning in Devanagari","translation":"clear English translation","words":[{"word":"Sanskrit word","meaning":"English / हिन्दी"}]}` }], 1500);
      if (!j.translation && !j.hindiMeaning) throw Error('The AI gave no meaning'); me.translation ||= String(j.translation || ''); me.hindiMeaning ||= String(j.hindiMeaning || ''); if (!me.words?.length && Array.isArray(j.words)) me.words = j.words.filter(w => w && w.word && w.meaning).map(w => ({ word: String(w.word), meaning: String(w.meaning) })); me.commentary = `${me.commentary || ''} (Meaning written by a small AI. Please check it against a trusted translation.)`.trim(); await E.saveVerses([me]); if (v === me) paint(); say('Meanings saved on this device');
    } catch (e) { out.textContent = e.message; }
  }

  /** Requests to the assistant that are about the verse on screen. Returns null for everything else. */
  async function ask(t, c, o) {
    if (!E || !v) return null; if (view !== 'shlok' || !$('player').hidden) { if (view !== 'shlok' || !/\bthis (?:verse|shlokas?|sloka)\b/i.test(t)) return null; $('player').hidden = true; } const go = () => { if (o.talk) { held = true; return { text: '', go: true }; } play(); return { text: '' }; };
    t = t.trim().replace(/[.!?]+$/, '').replace(/\b(?:shlokas|shlok|shloka|sloka|slok)\b/gi, 'verse'); if (/^(?:please )?(?:read|play|recite|chant|sing)(?: (?:this|the|it))?(?: verse)?(?: aloud| again)?$/i.test(t)) { if (/again/i.test(t)) { queue = []; qi = 0; } return go(); }
    let m = t.match(/^(?:go to |the )?(next|previous|last)(?: verse)?$/i); if (!m && c?.do === 'part' && c.by) m = [0, c.by > 0 ? 'next' : 'previous']; if (m) { const was = held || on; if (!await step(/next/i.test(m[1]) ? 1 : -1)) return { text: 'There is no other verse that way.' }; return was ? go() : { text: `${short(v.scripture)} ${v.ref}.` }; }
    if (/^(?:mark (?:this |it )?(?:verse )?(?:as )?read|i have read (?:this|it))$/i.test(t)) { flip('masteredIds', v.id, true); paint(); return { text: 'Marked as read.' }; }
    if (/^(?:save|bookmark|remember) (?:this|it|the)?(?: verse)?$/i.test(t)) { flip('bookmarkedIds', v.id, true); paint(); return { text: 'Verse saved.' }; }
    if (/^(?:explain|what (?:does|is the meaning of)) (?:this|it|the)?(?: verse)?(?: mean)?$/i.test(t) || /^explain$/i.test(t)) { if (!await AI.ready()) return { text: v.translation || v.hindiMeaning || 'This verse has no meaning saved yet.' }; const x = el('p'); return { text: await explain(x) || v.translation }; }
    if (c?.do === 'pause' && (on || held || gap)) { pause(); return { text: 'Paused.', keep: false }; } if (c?.do === 'resume') return go();
    if (c?.do === 'speed') { const l = ['0.75', '1', '1.2', '1.5'], i = l.indexOf(opt.speed), n = c.n ? l.reduce((a, x) => Math.abs(x - c.n) < Math.abs(a - c.n) ? x : a) : c.by === 0 ? '1' : l[Math.max(0, Math.min(3, i + (c.by || 1)))]; setOpt({ speed: n }); const p = $('vopt')?.querySelectorAll('select')[2]; if (p) p.value = n; return { text: `Speed ${n}.` }; }
    return null;
  }
  /** Verses for the main search box. */
  let hitT; function hits(q, lib) { clearTimeout(hitT); if (q.length < 3) return; hitT = setTimeout(async () => { await engine(); if ($('askQ').value.trim() !== q) return; const l = search(q.replace(/\b(?:shlokas?|verses?|about)\b/gi, ' ').trim()).slice(0, 5); if (!l.length) return; lib.querySelector(':scope > p.dim')?.remove(); lib.append(el('section', { className: 'box' }, el('h2', { textContent: 'Verses' }), ...l.map(s => el('button', { className: 'book', onclick: () => { go('shlok'); show(s.id); } }, el('b', { textContent: `${short(s.scripture)} ${s.ref}` }), el('span', { className: 'dim', textContent: (s.translation || s.hindiMeaning || s.title).slice(0, 130) }))))); }, 350); }
  /** Keeps the scriptures on the device before they are needed, so that they also open offline. Only on Wi-Fi, and only for people who use the assistant or the verses. */
  async function stock() {
    const k = navigator.connection; if (!navigator.onLine || k?.saveData || k?.type === 'cellular' || getting || load('stocked2', 0)) return; await engine(); let ok = true; const FULL = { 'Bhagavad Gita': 690, 'Ashtavakra Gita': 280, 'Avadhuta Gita': 240, 'Ribhu Gita': 300, Upanishads: 800 };
    for (const c of E.catalog.filter(c => !/108/.test(c.key))) { const full = () => E.shlokas.filter(s => s.scripture === c.scripture).length >= (FULL[c.scripture] || 60); if (full()) continue; try { await c.download(); } catch { } if (!full()) ok = false; } if (ok) store('stocked2', 1);
  }
  setTimeout(() => { if (localStorage.getItem('talk') || view === 'shlok') stock().catch(() => { }); }, 25000);
  setTimeout(() => { if (load('shlUsed', 0) || localStorage.getItem('talk')) Natural.warm(); }, 3000);
  return { voices, stock, paint, show, open: async id => { $('player').hidden = true; await engine(); panel = ''; back = null; const ok = byId(id) && (v = byId(id)); go('shlok'); if (ok) show(id); return !!ok; }, has: async id => { await engine(); return !!byId(id); }, gita, step, play, pause, hush, hold(f) { held = true; if (f) flow = true; }, ask, hits, bar, restore, progress(t, p) { if (/^could not|unreachable|failed/i.test(t || '')) lastBad = t; getting = !getting ? '' : p >= 100 || !t ? t || getting : `${t} ${p ? p + '%' : ''}`; const e = $('vget'); if (e) e.textContent = getting; }, get on() { return on || !!gap; }, get held() { return held; }, get verse() { return v; }, get opt() { return opt; }, get E() { return E; } };
})();
