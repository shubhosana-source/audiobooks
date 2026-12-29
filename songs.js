'use strict';
/* Songs and dohas by poet, with YouTube songs that play inside the app and archive recordings that can be kept offline. */
const Songs = (() => {
  let D = [], at = load('songPoet', 'kabir'), q = '', only = false, open = new Set(), list = [], now = -1, box = null, reading = 0, DY = null, slowT = 0, held = false; const drop = () => { held = false; };
  const NC = 'https://www.youtube-nocookie.com', saved = () => load('songSaved', []), all = () => D.flatMap(p => p.items);
  const ready = fetch('songs.json').then(r => { if (!r.ok) throw Error(); return r.json(); }).then(j => { D = j; if (!D.some(p => p.id === at)) at = D[0].id; if (view === 'songs') draw(); }).catch(() => { });
  const watchUrl = id => 'https://www.youtube.com/watch?v=' + id, findUrl = t => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(t);
  const link = (t, u) => el('a', { className: 'plainlink', href: u, target: '_blank', rel: 'noopener', textContent: t });

  /* ---- the YouTube player: it stays open while you move around the app ---- */
  function close() { drop(); box?.remove(); box = null; list = []; now = -1; document.body.classList.remove('yt'); }
  function play(l, i = 0) {
    if (!navigator.onLine) return say('YouTube needs internet. Saved recordings play offline from your Library.');
    drop(); hushRead(); stop(); Shl.hush(); list = l; now = i; const [id, title] = list[i];
    if (!box) { box = el('div', { id: 'ytp', role: 'region', ariaLabel: 'YouTube player' }); document.body.append(box); document.body.classList.add('yt'); }
    const f = el('iframe', { title, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowFullscreen: true, referrerPolicy: 'strict-origin-when-cross-origin' }); f.setAttribute('credentialless', '');
    f.onload = () => f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), NC);
    setTimeout(() => { if (f.isConnected) f.src = `${NC}/embed/${id}?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`; }, Talk.free(true)); // the microphone goes off first
    const nx = btn('Next', () => play(list, now + 1)); nx.disabled = now >= list.length - 1;
    box.replaceChildren(f, el('p', { className: 'dim', textContent: 'Loading: ' + title, ariaLive: 'polite' }), row(nx, link('Open in YouTube', watchUrl(id)), btn('Close', close)), el('label', { className: 'ytvol' }, 'Volume', el('input', { id: 'volY', type: 'range', min: 0, max: 100, step: 1, value: Math.round(load('vol', 1) * 100), oninput: e => loudness(e.target.value / 100) }))); delete box.dataset.state;
    clearTimeout(slowT); slowT = setTimeout(() => { if (box && f.isConnected && !['1', '3'].includes(box.dataset.state)) box.querySelector('p').textContent = `${title}. If it has not started, tap the video.`; }, 12000);
  }
  addEventListener('message', e => {
    if (e.origin !== NC || !box || e.source !== box.querySelector('iframe')?.contentWindow) return; let j; try { j = JSON.parse(e.data); } catch { return; }
    const s = j.event === 'onStateChange' ? j.info : j.event === 'infoDelivery' ? j.info?.playerState : undefined; box.dataset.state = s ?? box.dataset.state ?? '';
    if (s === 1) { box.querySelector('p').textContent = list[now][1]; if (load('vol', 1) < 1) loud(load('vol', 1)); }
    if (s === 0 && now < list.length - 1) play(list, now + 1);
    if (j.event === 'onError') { if (now < list.length - 1) { say('That video does not play here. Trying the next one.'); play(list, now + 1); } else box.querySelector('p').textContent = 'This video does not play here. Try Open in YouTube.'; }
  });
  AUS.forEach(a => a.addEventListener('play', () => { if (box) close(); }));

  /* ---- reading aloud: Hindi and English. The app has no Bengali voice, so Bengali lines are shown, not read. ---- */
  function hushRead() { if (reading) { reading = 0; Natural.cancel(); } }
  function read(x) {
    const was = reading; hushRead(); if (was && read.x === x) return; close(); stop(); Shl.hush(); read.x = x; const my = reading = Date.now() + Math.random();
    const l = [...(/[\u0900-\u097F]/.test(x.v) ? x.v.split('\n').map(t => [t.replace(/[।॥]/g, ' '), 'hi']) : []), [x.hi, 'hi'], [x.en, 'en']];
    (function go() { if (my !== reading) return; const n = l.shift(); if (!n) { reading = 0; return; } const u = utter1(...n); u.onend = go; u.onerror = () => { if (my === reading) { reading = 0; say('The voice stopped. Try again.'); } }; Natural.speak(u); })();
  }

  /* ---- live search: through the laptop when it is connected, otherwise YouTube opens ---- */
  function finder(t) {
    const out = el('div', { ariaLive: 'polite' }), b = btn('Find more songs', async () => {
      b.disabled = true; out.textContent = 'Searching YouTube...';
      try { if (!await Lap.connect()) throw 0; const l = (await Lap.call('api/search', { body: { q: t, site: 'youtube' }, wait: 90000 })).map(x => [x.link.slice(-11), x.title, x.by, x.secs]); if (!l.length) throw 0; out.replaceChildren(versions(l)); }
      catch { out.replaceChildren(el('p', { className: 'dim', textContent: 'Searching inside the app needs your laptop. You can search on YouTube instead.' })); } b.disabled = false;
    });
    return el('div', {}, row(b, link('Search on YouTube', findUrl(t))), out);
  }
  const song = (l, i) => el('div', { className: 'row sp hit' }, el('span', {}, l[i][1], el('br'), el('small', { className: 'dim', textContent: [l[i][2], l[i][3] ? fmt(l[i][3]) : ''].filter(Boolean).join(' · ') })), btn('Play', () => play(l, i)));

  /** Every version that was found. The buttons above the list keep only one singer or series. */
  const WHO = [['Coke Studio', /coke ?studio|कोक स्टूडियो|কোক স্টুডিও/i], ['Fakira', /\bfakira\b|ফকিরা/i], ['Shreya Ghoshal', /shreya ?ghos|श्रेया घोषाल|শ্রেয়া ঘোষাল/i], ['Abhyas', /\babh?yas\b|अभ्यास/i], ['Kabir Cafe', /kabir ?cafe/i], ['Maithili Thakur', /maithili thakur|मैथिली ठाकुर/i], ['Kumar Gandharva', /kumar gandharv/i], ['Jagjit Singh', /jagjit/i], ['Anup Jalota', /anup jalota/i], ['Lata Mangeshkar', /lata mangeshkar/i], ['Anuradha Paudwal', /anuradha pa?u?o?dwal/i], ['Nusrat Fateh Ali Khan', /nusrat/i], ['Abida Parveen', /abida/i], ['Farida Parveen', /farida (?:parveen|parvin|yasmin)|ফরিদা পারভীন/i], ['Parvathy Baul', /parvathy/i], ['Arijit Singh', /arijit/i], ['Hemanta Mukherjee', /hemanta/i], ['Iman Chakraborty', /\biman\b/i], ['Ajoy Chakrabarty', /ajoy chak/i], ['Kumar Sanu', /kumar sanu/i], ['Folk Studio Bangla', /folk studio/i]];
  function versions(l) {
    const out = el('div'), tags = el('div', { className: 'chips poets' }), has = WHO.filter(([, re]) => l.some(e => re.test(e[1] + ' ' + e[2]))); let who = '', n = 6;
    const show = () => {
      const re = who && has.find(w => w[0] === who)[1], k = re ? l.filter(e => re.test(e[1] + ' ' + e[2])) : l;
      tags.replaceChildren(...(has.length ? [['', 0], ...has].map(([t]) => { const b = btn(t || `All ${l.length}`, () => { who = t; n = 6; show(); }, t === who); b.setAttribute('aria-pressed', t === who); return b; }) : []));
      out.replaceChildren(...k.slice(0, n).map((_, i) => song(k, i)), k.length > n ? btn(`Show all ${k.length} versions`, () => { n = 99; show(); }) : '');
    }; show(); return el('div', {}, tags, out);
  }

  function card(x, p) {
    const d = el('details', { className: 'box fold song', open: open.has(x.id) }), s = saved().includes(x.id), first = x.v.split('\n')[0]; let drawn = false;
    d.append(el('summary', {}, el('b', { textContent: first }), el('small', { className: 'dim', textContent: (s ? '★ ' : '') + x.t + ` · ${x.yt.length} version${x.yt.length > 1 ? 's' : ''}` })));
    const fill = () => {
      if (drawn) return; drawn = true; const more = x.v.split('\n').slice(1), keep = btn(s ? 'Saved ★' : 'Save', () => { store('songSaved', s ? saved().filter(i => i !== x.id) : [...saved(), x.id]); open.add(x.id); draw(); });
      d.append(...more.map(t => el('div', { className: 'vdev', textContent: t })), el('p', { lang: 'hi', textContent: x.hi }), el('p', { textContent: x.en }),
        row(btn('Play song', () => play(x.yt), true), btn('Read aloud', () => read(x)), keep), el('h3', { textContent: `Choose a version (${x.yt.length})` }), versions(x.yt), finder(`${first.replace(/[।॥,]/g, ' ')} ${p.name.split(/[:,]/)[0]}`));
    };
    d.ontoggle = () => { if (d.open) { open.add(x.id); fill(); } else open.delete(x.id); }; if (d.open) fill(); return d;
  }
  /** Downloads in pieces. A connection that slows to a crawl is dropped, and the next one carries on from the same byte. */
  async function pull(url, size, tell) {
    const parts = []; let got = 0, bad = 0;
    while (got < size) {
      const ac = new AbortController(), from = got; let mark = got, slow = setInterval(() => { if (got - mark < 60000) ac.abort(); mark = got; }, 10000);
      try {
        const r = await fetch(url, { signal: ac.signal, cache: 'no-store', headers: got ? { Range: `bytes=${got}-` } : {} }); if (!r.ok) throw Error(); if (got && r.status !== 206) { parts.length = 0; got = mark = 0; }
        const rd = r.body.getReader(); for (;;) { const x = await rd.read(); if (x.done) break; parts.push(x.value); got += x.value.length; tell(got); }
      } catch { } finally { clearInterval(slow); }
      if (got >= size) break; bad = got - from > 200000 ? 0 : bad + 1; if (!navigator.onLine || bad > 8) throw Error('The download stopped. Internet Archive may be slow now. Try again later.'); await new Promise(r => setTimeout(r, 800));
    }
    if (got !== size) throw Error('The download was not complete. Try again.'); return new Blob(parts, { type: 'audio/mpeg' });
  }
  async function keepRec(d, note) {
    if (PC) return getBook(d, note);
    const m = await (await fetch('https://archive.org/metadata/' + d.identifier)).json(), kind = t => (m.files || []).filter(f => f.format === t), fs = [kind('VBR MP3'), kind('128Kbps MP3'), kind('64Kbps MP3')].find(l => l.length)?.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) || []; if (!fs.length) throw Error('No recording was found');
    const mb = n => Math.round(n / 1e6), all = fs.reduce((a, f) => a + +f.size, 0); if (!confirm(`Save "${d.title}" on this device? ${mb(all) || 1} MB.`)) return note('');
    await navigator.storage?.persist?.(); let done = 0, i = 0;
    for (const f of fs) { const p = `Songs and dohas/${clean(d.title)}/${String(++i).padStart(2, '0')} Part ${i}.mp3`; if (!await idb('files', 'readonly', s => s.getKey(p))) { const b = await pull(`https://archive.org/download/${d.identifier}/${encodeURIComponent(f.name)}`, +f.size, n => note(`Saving: ${Math.floor((done + n) / all * 100)}%. Keep this page open.`)); await idb('files', 'readwrite', s => s.put(b, p)); } done += +f.size; }
    note('Saved'); await refresh();
  }
  function recording(r) {
    const [id, title, by, secs, mb, from = 'National Cultural Audiovisual Archives of India, CC BY-NC'] = r, d = { identifier: id, kind: 'audio', title, creator: by }, st = el('small', { className: 'dim' });
    return el('div', { className: 'box' }, el('b', { textContent: title }), el('br'), el('small', { className: 'dim', textContent: [by, Math.round(secs / 60) + ' minutes', mb + ' MB'].filter(Boolean).join(' · ') }), el('br'), el('small', { className: 'dim', textContent: from }),
      row(btn('Play', async () => { close(); hushRead(); try { await streamBook(d); } catch (e) { say(navigator.onLine ? e.message : 'Playing this needs internet. Save it first to hear it offline.'); } }, true), btn('Save for offline', async e => { const b = e.target; b.disabled = true; try { await keepRec(d, t => st.textContent = t === 'Saved' ? 'Saved. It is in your Library.' : t); } catch (x) { st.textContent = x.message; } b.disabled = false; }), st));
  }
  const hay = x => `${x.t} ${x.v} ${x.en} ${x.hi} ${x.yt.map(e => e[1] + ' ' + e[2]).join(' ')}`.toLowerCase(), find = t => { const ws = t.toLowerCase().split(/\s+/).filter(Boolean); return D.flatMap(p => p.items.filter(x => { const h = hay(x) + ' ' + p.name.toLowerCase(); return ws.every(w => h.includes(w)); }).map(x => [x, p])); };

  function paint(lib) {
    if (!D.length) { lib.append(el('p', { className: 'dim', textContent: 'Loading the songs...' })); ready.then(() => { if (!D.length && view === 'songs') lib.replaceChildren(el('p', { textContent: 'The songs did not load. Check the internet and open this page again.' })); }); return; }
    const out = el('div'), inp = el('input', { type: 'search', value: q, placeholder: 'Find a song, a poet or an idea', ariaLabel: 'Find a song', oninput: () => { q = inp.value; fill(); } });
    const chips = el('div', { className: 'chips poets' }, ...[...D, { id: '*', name: 'Saved ★' }].map(p => { const on = p.id === '*' ? only : !only && p.id === at, b = btn(p.name, () => { only = p.id === '*'; if (!only) store('songPoet', at = p.id); q = ''; draw(); }, on); b.setAttribute('aria-pressed', on); return b; }));
    const cards = l => l.map(([x, p]) => card(x, p));
    function fill() {
      if (q.trim()) { const l = find(q); out.replaceChildren(el('p', { className: 'dim', textContent: l.length ? `${l.length} found` : 'Nothing here with those words.' }), ...cards(l), l.length ? '' : finder(q.trim())); return; }
      if (only) { const s = saved(), l = D.flatMap(p => p.items.filter(x => s.includes(x.id)).map(x => [x, p])); out.replaceChildren(...(l.length ? cards(l) : [el('p', { className: 'dim', textContent: 'Nothing saved yet. Open a song and press Save.' })])); return; }
      const p = D.find(p => p.id === at), tracks = p.items.map(x => x.yt[0]).filter(Boolean);
      out.replaceChildren(el('div', { className: 'box' }, el('h2', { textContent: `${p.name} · ${p.native}` }), el('p', { className: 'dim', textContent: p.about }), row(btn('Play all songs', () => play(tracks), true), p.id === 'kabir' ? btn('Read 500 dohas', kabir) : '')),
        ...cards(p.items.map(x => [x, p])), el('h3', { textContent: 'Recordings that play in the background' }),
        el('p', { className: 'dim', textContent: p.rec.length ? 'These keep playing with the screen off, like your audiobooks, and can be saved for offline. YouTube songs stop when you leave the app, because YouTube allows only its own app to do that.' : 'None found yet with a clear free licence. The words and meanings here open offline.' }), ...p.rec.map(recording));
    }
    lib.append(inp, chips, out); fill();
  }
  /** The full collection lives with the scriptures, with notes, reading aloud and progress. */
  async function kabir() {
const S = 'Kabir Vani (Hindi)'; try {
      await Shl.has(''); const E = Shl.E, mine = () => E.shlokas.filter(s => s.scripture === S && /^kabir-d-/.test(s.id));
      if (mine().length < 490) {
        if (!navigator.onLine && !mine().length) return say('Getting the 500 dohas needs internet once.');
        if (navigator.onLine) { say('Getting the dohas. They open as soon as the first ones arrive.'); let over = false; const get = E.catalog.find(c => c.key === 'kabir_all').download().catch(() => { }).then(() => { over = true; }); while (!mine().length && !over) await new Promise(r => setTimeout(r, 300)); get.then(() => { if (view === 'shlok' && Shl.verse?.scripture === S && !Shl.on) Shl.paint(); }); }
      }
      const l = mine(); if (!l.length) throw 0; if (view === 'songs') await Shl.open((l.find(s => !E.state.masteredIds.includes(s.id)) || l[0]).id);
    } catch { say('The dohas did not load. Try again.'); }
  }
  /** YouTube songs for any verse in the scriptures. */
  function forVerse(v) {
    const d = el('details', { className: 'box fold' }, el('summary', { textContent: 'Songs on YouTube' })), words = t => (t.split('\n')[0].match(/[\u0900-\u097F]{2,}/g) || []); let drawn = false;
    d.ontoggle = async () => { if (drawn || !d.open) return; drawn = true; const no = v.id.match(/^kabir-d-(\d+)/)?.[1]; if (no) DY ??= await fetch('dohas.json').then(r => r.json()).catch(() => null); const w = words(v.devanagari), m = all().find(x => { const o = words(x.v); return o.length > 2 && o.filter(y => w.includes(y)).length / o.length >= .6; }); const seen = new Set(), l = [...(m?.yt || []), ...(no && DY?.[no] || [])].filter(e => !seen.has(e[0]) && seen.add(e[0])); d.append(l.length ? versions(l) : no ? el('p', { className: 'dim', textContent: 'No song of this doha was found yet.' }) : '', finder(/Kabir/.test(v.scripture) ? 'कबीर ' + w.join(' ') : `${v.scripture} ${v.ref} ${w.slice(0, 4).join(' ')}`)); }; return d;
  }
  /** The app's main search. Only a song's own name, line or poet counts here, and songs stay below everything the search showed before. */
  function hits(t, lib) {
    if (t.length < 3) return false; const ws = t.toLowerCase().match(/[\p{L}\p{M}\d]+/gu) || [], own = (x, p) => { const h = ` ${x.t} ${x.v} ${p.name} `.toLowerCase().match(/[\p{L}\p{M}\d]+/gu) || []; return ws.length && ws.every(w => h.some(y => w.length > 3 ? y.startsWith(w) : y === w)); };
    const l = D.flatMap(p => p.items.map(x => [x, p])).filter(a => own(...a)).slice(0, 5); if (!l.length) return false;
    const sec = el('section', { className: 'shelf' }, el('h2', { textContent: 'Songs and dohas' }), ...l.map(([x, p]) => card(x, p))); lib.append(sec);
    new MutationObserver((m, o) => { if (!sec.isConnected) o.disconnect(); else if (lib.lastElementChild !== sec) lib.append(sec); }).observe(lib, { childList: true }); return true;
  }
  /* ---- the assistant: "play Milon Hobe by Fakira" lists the versions, asks which one, and plays only what was chosen ---- */
  /** Android's own buttons sometimes do nothing with headphones. This changes the video's sound itself. */
  const loud = v => { box?.querySelector('iframe')?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [Math.round(v * 100)] }), NC); };
  document.head.append(el('style', { textContent: '#ytp .ytvol{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:12px;margin-top:8px}#ytp .ytvol input{width:100%}' }));
  const yt = f => box?.querySelector('iframe')?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: f, args: '' }), NC);
  const snd = w => { w = w.toLowerCase(); for (const [a, b] of [['ee', 'i'], ['oo', 'u'], ['sh', 's'], ['ch', 'c'], ['w', 'v'], ['bh', 'b'], ['dh', 'd'], ['kh', 'k'], ['gh', 'g'], ['th', 't'], ['ph', 'f'], ['jh', 'j'], ['aa', 'a'], ['z', 'j'], ['y', 'i'], ['o', 'a'], ['e', 'i']]) w = w.split(a).join(b); return w.replace(/(.)\1+/g, '$1'); };
  const toks = t => (t.toLowerCase().match(/[\p{L}\p{M}]+/gu) || []), like = (a, b) => a === b || Math.min(a.length, b.length) > 2 && alike(a, b) >= .74;
  const cover = (ws, t) => { const h = toks(t).map(snd); return ws.length ? ws.filter(w => h.some(y => like(w, y))).length / ws.length : 0; };
  const SONG = /\b(?:songs?|gaan|gana|bhajans?|dohas?|qawwalis?|sangeet|geeti|shyama ?sangeet|baul|version|sung|singer|music)\b|गाना|गाने|भजन|दोहा|গান/i, DROP = /^(?:a|an|the|some|any|song|songs|gaan|gana|bhajan|bhajans|doha|dohas|qawwali|music|by|from|of|version|versions|sung|singer|in|voice|on|youtube|you|tube|me|my|please|for|with|and|it|that|one|something|to|गाना|गाने|भजन|दोहा|গান)$/i;
  const whoIn = t => { if (/\bcoke ?stud/i.test(t)) return ['Coke Studio' + (/bang(?:la|ali)/i.test(t) ? ' Bangla' : ''), /bang(?:la|ali)/i.test(t) ? /(?=.*coke ?studio)(?=.*(?:bangla|বাংলা))|কোক স্টুডিও/i : WHO[0][1], /\bcoke ?stud\w*|\bbang(?:la|ali)\b/gi]; const ws = toks(t).map(w => [w, snd(w)]); for (const [n, re] of WHO.slice(1)) { const l = n.split(' ').map(snd), first = /^(?:Kabir|Kumar|Folk)/.test(n) ? l : l.slice(0, 1); if (first.every(f => ws.some(w => w[1] === f || f.length > 4 && alike(w[1], f) >= .8))) return [n, re, new RegExp('(?:' + ws.filter(w => l.some(f => alike(w[1], f) >= .78)).map(w => w[0]).join('|') + ')', 'gi')]; } return null; };
  const label = e => { const w = WHO.find(([, re]) => re.test(e[1] + ' ' + e[2])); return w ? w[0] + (w[0] === 'Coke Studio' && /bangla|বাংলা/i.test(e[1] + e[2]) ? ' Bangla' : '') : e[2] || e[1].slice(0, 40); };
  /** What to call each choice aloud: the singer, or the song or channel and length when the singer is the same. */
  function calls(part) {
    const a = part.map(label); if (new Set(a).size === a.length) return a; const b = part.map(e => all().find(x => x.yt.some(y => y[0] === e[0]))?.t || ''); if (b.every(Boolean) && new Set(b).size === b.length) return b;
    const say = (e, i, x) => `${a[i]}, ${e[2] && e[2] !== a[i] ? 'from ' + e[2] + ', ' : ''}${x ? `${Math.floor(e[3] / 60)} minutes ${e[3] % 60} seconds` : `${Math.max(1, Math.round(e[3] / 60))} minutes`}`, c = part.map((e, i) => say(e, i)); return c.map((t, i) => c.indexOf(t) !== c.lastIndexOf(t) ? say(part[i], i, true) : t);
  }
  const NTH = [/\b(?:1|one|first|1st)\b|पहला|एक/i, /\b(?:2|two|second|2nd)\b|दूसरा|दो/i, /\b(?:3|three|third|3rd)\b|तीसरा|तीन/i, /\b(?:4|four|fourth)\b/i, /\b(?:5|five|fifth)\b/i, /\b(?:6|six|sixth)\b/i, /\b(?:7|seven|seventh)\b/i, /\b(?:8|eight|eighth)\b/i, /\b(?:9|nine|ninth)\b/i];
  /** Shows the versions and waits. Nothing plays before a choice. */
  document.head.append(el('style', { textContent: '#lib:has(~#askHits .pick),#top:has(~#askHits .pick){display:none}' })); // the choices come right under the question
  function which(l, what, o, from = 0, lead = '') {
    close(); // the choices must not be hidden behind the song before
    const go = (i, tap) => { asking = null; o.hits.textContent = ''; if (tap) Talk.hush(); play(l, i); setTimeout(() => { if (box) $('tk').hidden = true; }, 400); return { text: '', keep: false }; }, part = l.slice(from, from + 3), one = l.length === 1;
    asking = { yes: () => one || part.length === 1 ? go(from) : { text: 'Which number?', more: true }, no: () => from + 3 < l.length ? which(l, what, o, from + 3, 'Next ones. ') : (asking = null, o.hits.textContent = '', { text: 'Those were all of them. Tell me another song or singer.', more: true }),
      pick: t => { if (/\b(?:next|more|other)\b/i.test(t)) return null; const w = whoIn(t); if (w) { const i = l.findIndex(e => w[1].test(e[1] + ' ' + e[2])); if (i >= 0) return go(i); return null; } if (toks(t).length + (t.match(/\d+/g) || []).length > 5) return null; const n = NTH.findIndex(re => re.test(t)); return n >= 0 && l[n] ? go(n) : null; } };
    const mine = asking; o.hits.replaceChildren(...l.slice(0, 40).map((e, i) => el('div', { className: 'row sp hit pick', style: 'flex-wrap:nowrap' }, el('span', { style: 'min-width:0;overflow-wrap:anywhere' }, `${i + 1}. ${e[1]}`, el('br'), el('small', { className: 'dim', textContent: [e[2], e[3] ? fmt(e[3]) : ''].filter(Boolean).join(' · ') })), btn('Play', () => { if (asking === mine) asking = null; go(i, true); }, i === 0))));
    return { text: lead + (one ? `I found ${what}${what.includes(label(l[0])) ? '' : ', ' + label(l[0])}. Shall I play it?` : `${from ? '' : `I found ${l.length} ${/^songs/.test(what) ? what : 'versions of ' + what}. `}${calls(part).map((n, i) => `Number ${from + i + 1}, ${n}`).join('. ')}. Which one should I play?`), more: true };
  }
  /** Returns null when the request is not about a song, so everything else works as before. */
  async function ask(t, o) {
    t = t.trim().replace(/[.!?।]+$/, '');
    if (box) { if (/^(?:pause|stop|wait|hold on|रुको)(?: (?:it|this|the)?(?: ?(?:song|music|video))?)?$/i.test(t)) { drop(); yt('pauseVideo'); box.dataset.state = '2'; return { text: 'Paused.', keep: false }; } if (/^(?:resume|continue|play)(?: (?:it|this|the))?(?: ?(?:song|music|video))?$/i.test(t)) { box.dataset.state = '3'; setTimeout(() => yt('playVideo'), Talk.free(true)); return { text: '', keep: false }; } if (/^(?:play )?(?:the )?next(?: (?:song|one|version))?$/i.test(t) && now < list.length - 1) { play(list, now + 1); return { text: '', keep: false }; } if (/^close(?: (?:it|this|the))?(?: ?(?:song|music|video|player|youtube))?$/i.test(t)) { close(); return { text: 'Closed.', keep: false }; } }
    const m = t.match(/^(?:(?:please|can you|could you|now|hey) )*(?:play|sing|find|search(?: for)?|look for|listen to|put on|i want to (?:hear|listen to)|i wanna (?:hear|listen to)|let me hear|suggest)\s+(?:me\s+)?(.+)$/i) || t.match(/^(.+?)\s*(?:सुनाओ|बजाओ|चलाओ|শোনাও|চালাও|বাজাও)$/); if (!m) return null;
    await ready; if (!D.length) return null; let q = m[1]; const w = whoIn(q), says = SONG.test(q) || /youtube/i.test(q) && !/audio ?book|\bbook\b/i.test(q), by = !w && q.match(/\b(?:by|sung by|in the voice of)\s+(.+)$/i)?.[1]?.replace(/\bversion$/i, '').trim();
    if (!w && !says && /audio ?book|\bbooks?\b|\bosho\b|\bchapter\b|\bverse\b/i.test(q) || /^(?:it|this|that|again)$/i.test(q)) return null; if (/\d/.test(q) && !w && !by) return null;
    let name = w ? q.replace(w[2], ' ') : by ? q.slice(0, q.search(/\b(?:sung )?by\b|\bin the voice of\b/i)) : q; const words = toks(name).filter(x => !DROP.test(x)), ws = words.map(snd), poet = D.find(p => ws.length && ws.every(x => toks(p.name).map(snd).some(y => like(x, y))));
    const rank = poet ? [] : D.flatMap(p => p.items.map(x => { const c = Math.max(cover(ws, x.t + ' ' + p.name), /[\u0900-\u09ff]/.test(name) ? cover(ws, x.v) : 0), a = cover(ws, x.t); return [c + a / 10, x, c]; })).filter(x => x[2] >= .67).sort((a, b) => b[0] - a[0]), hit = rank[0]?.[1];
    if (!w && !says && !by && (!hit || rank[0][2] < .75 || ws.length < 2 || best(q, .75))) return null; // not clearly a song
    if (!w && !by && poet && !says) return null; // "play Kabir" still opens the verses
    const fit = e => { const h = e[1] + ' ' + e[2]; return w ? w[1].test(h) : by ? cover(toks(by).map(snd), h) >= .6 : true; }, uniq = l => { const s = new Set(); return l.filter(e => !s.has(e[0]) && s.add(e[0])); };
    const base = hit ? hit.yt : poet ? poet.items.flatMap(x => x.yt) : ws.length ? [] : all().flatMap(x => x.yt), singer = w?.[0] || by || '', what = (hit ? hit.t : poet ? `songs of ${poet.name.split(/[:,]/)[0]}` : words.join(' ') || 'songs') + (singer ? ` by ${singer}` : '');
    let l = uniq(base.filter(fit)); if (!l.length || !hit && !poet && ws.length) { o.note(`Looking on YouTube for ${what}...`); try { if (await Lap.connect()) { const f = (await Lap.call('api/search', { body: { q: `${words.join(' ')} ${singer} song`.trim(), site: 'youtube' }, wait: 40000 })).map(x => [x.link.slice(-11), x.title, x.by, x.secs]).filter(e => e[3] >= 60 && e[3] < 3600), g = f.filter(fit); l = uniq([...l, ...(g.length ? g : hit && singer ? [] : f)]); } } catch { } }
    if (l.length) return which(l, what, o);
    if (hit && singer) { const r = which(hit.yt, hit.t, o); return { ...r, text: `I found no version by ${singer}. ` + r.text }; }
    if (!hit && !says && !w) return null; o.hits.replaceChildren(link('Search on YouTube', findUrl(`${words.join(' ')} ${singer}`))); return { text: `I did not find ${what} in my list. To search all of YouTube for you I need the laptop, or open the YouTube search here.` };
  }
  $('bTalk').addEventListener('click', () => yt('pauseVideo')); // so that the microphone hears you and not the song
  SECT.songs = paint;
  /* A song counts as something playing: the microphone, copying and other heavy work rest meanwhile, or the sound would cut in and out. */
  const on = () => !!box && !['0', '2'].includes(box.dataset.state) && !!box.querySelector('iframe');
  $('bTalk').addEventListener('click', () => { held = on(); if (box) box.dataset.state = '2'; }, true);
  const release = () => { if (held && box) { yt('playVideo'); box.dataset.state = '3'; } held = false; };
  return { on, loud, release, get held() { return held; }, play, close, forVerse, hits, ready, ask, get D() { return D; }, get box() { return box; } };
})();
