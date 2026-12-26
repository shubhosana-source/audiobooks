'use strict';
/* Everything the phone and tablet can do by themselves, without the laptop: listen, translate, and make audiobook files. */
const Ear = (() => {
  const KEY = 'ear-1', WHAT = { cmd: 'Set up quick offline listening for commands? It downloads about 70 MB once, then works without internet. Use Wi-Fi.', 'hear-hi': 'Set up listening in Hindi? It downloads about 250 MB once, then works offline. Use Wi-Fi.', hear: 'Set up private listening? It downloads about 77 MB once. After that your voice is understood on this device, also offline.', 'en-hi': 'Set up English to Hindi translation? It downloads about 110 MB once, then works offline.', 'hi-en': 'Set up Hindi to English translation? It downloads about 110 MB once, then works offline.' };
  let task = null, n = 0, tell = () => { }; const wait = new Map(), saved = k => load(KEY, []).includes(k);
  function post(m, move) {
    if (!task) { task = new Worker('ear-task.js', { type: 'module' }); task.onmessage = e => { const m = e.data; if (m.progress != null) return tell(Math.round(m.progress * 100)); const w = wait.get(m.id); wait.delete(m.id); m.error ? w[1](Error(m.error)) : w[0](m); }; task.onerror = () => { for (const w of wait.values()) w[1](Error('This needs internet the first time')); wait.clear(); task.terminate(); task = null; }; }
    return new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no]); task.postMessage({ ...m, id }, move || []); });
  }
  async function ensure(k = 'hear', note = say, agreed) { if (!saved(k)) { if (!agreed && !confirm(WHAT[k])) return false; tell = p => note(`Downloading: ${p}%`); await navigator.storage?.persist?.(); } await post({ kind: k, load: true }); tell = () => { }; store(KEY, [...new Set([...load(KEY, []), k])]); return true; }
  return { saved, ensure, rest() { task?.terminate(); task = null; for (const w of wait.values()) w[1](Error('stopped')); wait.clear(); }, offline: lang => saved(lang === 'hi' ? 'hear-hi' : 'cmd') || lang !== 'hi' && saved('hear'), async hear(pcm, lang, times) { const r = await post({ kind: lang === 'hi' ? 'hear-hi' : !times && saved('cmd') ? 'cmd' : 'hear', pcm, lang, times }, [pcm.buffer]); return times ? r.chunks || [] : r.text.trim().replace(/^[\[(][^\])]*[\])]$/, ''); }, raw: post, async translate(texts, dir) { return (await post({ kind: dir, texts })).texts; } };
})();

/* ---------- Ogg Opus: writing small audiobook files, and cutting a piece out of a long one ---------- */
const Ogg = (() => {
  const T = new Uint32Array(256).map((_, i) => { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0; });
  const crc = b => { let c = 0; for (const x of b) c = ((c << 8) ^ T[(c >>> 24) ^ x]) >>> 0; return c; };
  const seal = b => { b.fill(0, 22, 26); new DataView(b.buffer, b.byteOffset).setUint32(22, crc(b), true); return b; };
  function page(packets, gran, seq, flag) {
    const lace = []; for (const p of packets) { let n = p.length; while (n >= 255) { lace.push(255); n -= 255; } lace.push(n); }
    const b = new Uint8Array(27 + lace.length + packets.reduce((a, p) => a + p.length, 0)), v = new DataView(b.buffer); b.set([79, 103, 103, 83, 0, flag]); v.setBigInt64(6, BigInt(gran), true); v.setUint32(14, 0x41424f4b, true); v.setUint32(18, seq, true); b[26] = lace.length; b.set(lace, 27); let o = 27 + lace.length; for (const p of packets) { b.set(p, o); o += p.length; } return seal(b);
  }
  /** Shrinks speech to 32 kbps Opus while it is being made, so a long part never fills the memory. */
  function writer(rate, tags = {}) {
    if (!window.AudioEncoder) throw Error('This browser cannot make audiobook files. Update Chrome and try again.');
    const te = new TextEncoder(), out = [], SKIP = 312; let seq = 2, gran = 0, box = [], held = 0, bad = null, at = 0;
    const head = new Uint8Array(19), h = new DataView(head.buffer); head.set(te.encode('OpusHead')); head[8] = 1; head[9] = 1; h.setUint16(10, SKIP, true); h.setUint32(12, rate, true);
    const items = Object.entries(tags).map(([k, v]) => te.encode(k + '=' + v)), ven = te.encode('My Audiobooks'), tb = new Uint8Array(8 + 4 + ven.length + 4 + items.reduce((a, x) => a + 4 + x.length, 0)), tv = new DataView(tb.buffer); tb.set(te.encode('OpusTags')); let o = 8; for (const [n, x] of [[ven.length, ven], [items.length, null], ...items.map(x => [x.length, x])]) { tv.setUint32(o, n, true); o += 4; if (x) { tb.set(x, o); o += x.length; } }
    out.push(page([head], 0, 0, 2), page([tb], 0, 1, 0));
    const flush = last => { if (box.length || last) out.push(page(box, gran, seq++, last ? 4 : 0)); box = []; held = 0; };
    const enc = new AudioEncoder({ output: c => { const p = new Uint8Array(c.byteLength); c.copyTo(p); if (held + Math.floor(p.length / 255) + 1 > 250 || box.length >= 50) flush(false); box.push(p); held += Math.floor(p.length / 255) + 1; gran += Math.round(c.duration * 48 / 1000); }, error: e => { bad = e; } });
    enc.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: 1, bitrate: 32000 });
    return {
      get secs() { return at / rate; },
      async add(f) { if (bad) throw bad; const a = new AudioData({ format: 'f32', sampleRate: rate, numberOfFrames: f.length, numberOfChannels: 1, timestamp: Math.round(at / rate * 1e6), data: f }); enc.encode(a); a.close(); at += f.length; while (enc.encodeQueueSize > 20) await new Promise(r => setTimeout(r, 20)); },
      async end() { await enc.flush(); enc.close(); if (bad) throw bad; flush(true); return new Blob(out, { type: 'audio/ogg' }); }, drop() { try { enc.close(); } catch { } }
    };
  }
  const bytes = async (f, a, z) => new Uint8Array(await f.slice(Math.max(0, a), Math.min(f.size, z)).arrayBuffer());
  function* pages(b, from = 0) {
    for (let i = from; i + 27 < b.length;) { if (b[i] !== 79 || b[i + 1] !== 103 || b[i + 2] !== 103 || b[i + 3] !== 83 || b[i + 4]) { i++; continue; } const n = b[i + 26]; if (i + 27 + n > b.length) return; let len = 27 + n; for (let k = 0; k < n; k++) len += b[i + 27 + k]; if (i + len > b.length) return; yield { i, len, g: Number(new DataView(b.buffer, b.byteOffset).getBigInt64(i + 6, true)) }; i += len; }
  }
  /** Sound between two moments of a long Opus file, reading only a small slice of it. Gives 16 kHz samples and their exact start. */
  async function cut(f, from, secs) {
    let headLen = 0; for (const n of [131072, 4194304]) { for (const p of pages(await bytes(f, 0, n))) if (p.g > 0) { headLen = p.i; break; } if (headLen) break; } if (!headLen) throw Error('This recording could not be read');
    const head = await bytes(f, 0, headLen), want = Math.max(0, from - .2) * 48000; let lo = headLen, hi = f.size;
    while (hi - lo > 200000) { const mid = (lo + hi) >> 1; let p = null; for (const x of pages(await bytes(f, mid, mid + 140000))) if (x.g > 0) { p = x; break; } if (!p || p.g >= want) hi = mid; else lo = mid + p.i; }
    let size = 200000 + secs * 9000, list = [], b, base = 0;
    for (; ;) { b = await bytes(f, lo, lo + size); list = []; base = 0; let done = false; for (const p of pages(b)) { if (p.g < 0) continue; if (p.g <= want) { base = p.g; list = []; continue; } list.push(p); if (p.g > (from + secs) * 48000) { done = true; break; } } if (done || lo + size >= f.size) break; size *= 2; }
    if (!list.length) throw Error('That is the end of the recording');
    let k = 2; const out = [head]; for (const p of list) { const c = b.slice(p.i, p.i + p.len), v = new DataView(c.buffer); c[5] &= ~1; v.setBigInt64(6, BigInt(p.g - base), true); v.setUint32(18, k++, true); out.push(seal(c)); }
    const a = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await new Blob(out).arrayBuffer()); return { pcm: mono(a), at: base / 48000 };
  }
  const mono = a => { const o = a.getChannelData(0).slice(); if (a.numberOfChannels > 1) { const r = a.getChannelData(1); for (let i = 0; i < o.length; i++) o[i] = (o[i] + r[i]) / 2; } return o; };
  return { writer, cut, mono };
})();

const Local = (() => {
  let jobs = [], active = null, lock = null, ear = null; const here = () => !PC, keepJobs = () => idb('kv', 'readwrite', s => s.put(jobs, 'local-jobs')).catch(() => { }), put = (p, b) => idb('files', 'readwrite', s => s.put(b, p)), hasFile = p => idb('files', 'readonly', s => s.getKey(p));
  const vt = t => [t / 3600, t % 3600 / 60].map(x => String(Math.floor(x)).padStart(2, '0')).join(':') + ':' + (t % 60).toFixed(3).padStart(6, '0'), hi = t => /[\u0900-\u097F]/.test(t);
  let opened = false;
  function paint() {
    const box = $('making2'); if (!box) return; box.textContent = '';
    const still = jobs.filter(j => j !== active && !j.on), fold = still.length > 1 ? el('details', { open: opened, ontoggle: e => { opened = e.target.open; } }, el('summary', { textContent: `${still.length} unfinished, paused` })) : null; if (fold) fold.id = 'stillJobs';
    for (const j of jobs) (fold && still.includes(j) ? fold : box).append(el('div', { className: 'row sp hit' }, el('span', { textContent: `${j.name}: ${j.state || 'waiting'}` }), row(j !== active && !j.on ? btn('Continue', () => { j.on = true; j.state = 'waiting'; paint(); go1(); }, true) : '', btn(j === active ? 'Pause' : 'Remove', () => { if (j === active) { j.on = false; j.state = 'pausing'; } else jobs = jobs.filter(x => x !== j); keepJobs(); paint(); }))));
    if (fold) box.append(fold);
  }
  /** Works through the waiting books one by one. Finished parts are kept, so it can stop and continue at any time. */
  async function go1() {
    if (active) return; const j = active = jobs.find(x => x.on); if (!j) { lock?.release().catch(() => { }); lock = null; return paint(); }
    const awake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { } }; await awake(); document.addEventListener('visibilitychange', awake);
    try { await (j.kind === 'subs' ? listenPart(j) : j.kind === 'osho' ? talks(j) : j.kind === 'shrink' ? Shrink.job(j, paint, keepJobs) : make(j)); jobs = jobs.filter(x => x !== j); await refresh(); Talk.tell(`${j.name} is ready on this device.`); }
    catch (e) { j.on = false; j.state = e.message === 'paused' ? 'paused' : 'stopped: ' + e.message; }
    document.removeEventListener('visibilitychange', awake); active = null; await keepJobs(); paint(); go1();
  }
  async function make(j) {
    const total = j.parts.reduce((a, p) => a + p.paras.flat().join(' ').length, 0) || 1; let done = 0, fresh = 0; const t0 = Date.now(), base = `Narrated ebooks/${j.name}/`;
    for (const p of j.parts) {
      const len = p.paras.flat().join(' ').length, file = base + p.name; if (await hasFile(file + '.opus')) { done += len; continue; }
      const w = Ogg.writer(24000, { TITLE: p.name, ALBUM: j.name }), cues = [];
      try {
        for (const q of p.paras) {
          let lines = q; if (j.dir) lines = (await Ear.translate(q, j.dir)).flatMap(sents).flatMap(t => breath(t));
          const src = q.join(' ').length;
          for (const t of lines) {
            if (!j.on) throw Error('paused'); const v = Natural.plan({ text: t, lang: hi(t) ? 'hi' : 'en', natural: j.voice || (Natural.handheld ? hi(t) ? 'qd_hi' : 'qd_en' : 'af_heart') }).natural; if (!v) throw Error('no voice for this language on this device');
            const f = await Natural.clip(t, v), s = w.secs; await w.add(Natural.tail(f, t)); cues.push(`${vt(s)} --> ${vt(w.secs)}\n${t}\n`); await w.add(new Float32Array(24000 * (FULL.test(t) ? .16 : /[,;\u2014]$/.test(t) ? .06 : .02)));
            const k = src * t.length / (lines.join('').length || 1); done += k; fresh += k; const left = (Date.now() - t0) / fresh * (total - done) / 60000; j.state = `${Math.floor(done / total * 100)}%, ${p.name} of ${j.parts.length}` + (fresh > 600 ? `, about ${left < 90 ? Math.max(1, Math.round(left)) + ' min' : (left / 60).toFixed(1) + ' hours'} left` : '') + '. Keep this page open'; paint();
          }
          await w.add(new Float32Array(24000 * .35));
        }
        const blob = await w.end(); await put(file + '.vtt', new Blob(['WEBVTT\n\n' + cues.join('\n')], { type: 'text/vtt' })); await put(file + '.opus', blob); await refresh();
      } catch (e) { w.drop(); throw e; }
    }
  }
  /** Read-along for a recording that has none: listens to it in pieces of half a minute. */
  async function listenPart(j) {
    j.paths ??= [j.path]; j.idx ??= 0;
    for (; j.idx < j.paths.length; j.idx++, j.at = 0, j.cues = [], j.dur = 0) { const path = j.paths[j.idx]; if (!await hasFile(path.replace(/\.[^.]+$/, '.vtt'))) await listen1(j, path, j.paths.length > 1 ? ` part ${j.idx + 1} of ${j.paths.length}` : ''); }
  }
  /** The laptop hears far better than this device, so it helps whenever it is connected. */
  async function best(pcm, lang) {
    if (Lap.info?.words) try { return (await Lap.call('api/listen', { body: Int16Array.from(pcm, x => Math.max(-1, Math.min(1, x)) * 32767).buffer, type: 'application/octet-stream', head: { 'X-Lang': lang }, wait: 120000 })).chunks; } catch { }
    const l = await Ear.hear(pcm, lang, true); if (lang === 'hi') for (const x of l) x.text = await Words.tidy(x.text); return l;
  }
  async function listen1(j, path, which) {
    const f = books.flatMap(b => b.parts.map(p => p.f)).find(f => f.path === path); if (!f) throw Error('the recording is not in the library now'); const file = await f.get(), cues = j.cues || []; j.dur ||= await Auto.dur(file); if (!j.dur) throw Error('the recording could not be opened'); let at = j.at || 0; const from = at, t0 = Date.now();
    while (at < j.dur - .5) {
      if (!j.on) throw Error('paused'); let c; try { c = await sound(null, f, at, 28, j.dur, file); } catch (e) { if (at > j.dur - 30) break; throw e; }
      const l = await best(c.pcm, j.lang); let next = at + 27;
      for (const [i, x] of l.entries()) { const [a, z] = x.timestamp, s = c.at + a, e = z == null ? null : c.at + z; if (i === l.length - 1 && l.length > 1 && s - at > 12 && at + 28 < j.dur) { next = s; break; } if (s < at - .4 || !x.text.trim()) continue; cues.push([s, Math.min(e ?? s + 5, j.dur), x.text.trim()]); if (i === l.length - 1 && e) next = Math.max(at + 10, Math.min(e, at + 28)); }
      at = next; j.at = at; j.cues = cues; const left = (Date.now() - t0) / (at - from) * (j.dur - at) / 60000; j.state = `writing the words${which}, ${Math.min(99, Math.floor(at / j.dur * 100))}%, about ${left < 90 ? Math.max(1, Math.round(left)) + ' min' : (left / 60).toFixed(1) + ' hours'} left. Keep this page open`; paint(); if (cues.length % 20 === 0) keepJobs();
    }
    path = j.paths[j.idx]; // it may have moved into the audiobook folder meanwhile
    if (!cues.length) throw Error('no words were heard'); await put(path.replace(/\.[^.]+$/, '.vtt'), new Blob(['WEBVTT\n\n' + cues.map(([a, z, t]) => `${vt(a)} --> ${vt(z)}\n${t}\n`).join('\n')], { type: 'text/vtt' }));
  }
  async function talks(j) {
    const b = OSHO.find(b => b.key === j.key), ps = j.items.map(i => b.parts[i]); let n = 0; for (const p of ps) { if (!j.on) throw Error('paused'); j.state = `saving talk ${++n} of ${ps.length}`; paint(); await OshoSave.one(p); } draw();
  }
  async function saveTalks(b, only) {
    if (!OshoSave.can()) throw Error('Saving talks here needs the secure version of the player. With the laptop connected it also works.'); await navigator.storage?.persist?.(); const items = only == null ? b.parts.map((_, i) => i) : [only];
    const nm = b.title + (only == null ? '' : ', talk ' + (only + 1)); jobs = jobs.filter(j => j.name !== nm || j === active); if (active?.name === nm) return;
    jobs.push({ kind: 'osho', key: b.key, name: b.title + (only == null ? '' : ', talk ' + (only + 1)), items, on: true }); await keepJobs(); paint(); go1();
  }
  async function start(b, { to, first } = {}) {
    const ss = await bookText(b); if (!ss.length) throw Error('This book has no text to read.'); const from = langOf(b.title, ss.slice(0, 300).map(s => s.t).join(' ')); to ??= from;
    if (!['en', 'hi'].includes(to) || to !== from && !['en', 'hi'].includes(from)) throw Error('This device can make audiobooks in English and Hindi. Other languages need the laptop.');
    const dir = to !== from ? from + '-' + to : ''; if (dir && !await Ear.ensure(dir)) throw Error('Translation was not set up.');
    if (Natural.handheld) { if (!Natural.laptop && !await Natural.ready(to === 'hi')) throw Error('The reading voice is not downloaded yet. Connect to Wi-Fi and try again.'); } else if (!Natural.saved() && !confirm('Get the natural voices? They download about 95 MB once, then work offline, in English and Hindi.')) throw Error('The natural voice is not downloaded.'); if (!Natural.handheld) await Natural.load(say);
    let parts = toParts(ss, 9000); if (first) parts = parts.slice(0, 1); const name = clean(clean(dir ? bareTitle(b) : b.title).slice(0, 80)) + (dir ? to === 'hi' ? ' (Hindi)' : ' (English)' : ''); await navigator.storage?.persist?.();
    jobs = jobs.filter(j => j.name !== name || j === active); if (active?.name !== name) jobs.push({ name, parts, dir, voice: Natural.voice, on: true, state: 'waiting' }); await keepJobs(); paint(); go1(); return { name, hours: ss.reduce((a, s) => a + s.t.length, 0) / 15.5 / 3600 };
  }
  /** The choices window for making an audiobook without the laptop. */
  async function ask(b, to) {
    const d = $('mk'); let ss; try { ss = await bookText(b); } catch (e) { return say(e.message); } if (!ss.length) return say('This book has no text to read');
    const from = langOf(b.title, ss.slice(0, 300).map(s => s.t).join(' ')), sel = $('mkLang'), n = { en: 'English', hi: 'Hindi' }, other = from === 'en' ? 'hi' : 'en'; if (!n[from]) return say('This device can make audiobooks in English and Hindi. Other languages need the laptop.');
    sel.replaceChildren(...(b.kind === 'text' ? [el('option', { value: from, textContent: n[from] + ' (original)' })] : []), el('option', { value: other, textContent: 'Translate to ' + n[other] })); $('mkName').textContent = b.title;
    const mins = ss.reduce((a, s) => a + s.t.length, 0) / 15.5 / 60, paint = () => { $('mkGo').disabled = false; $('mkInfo').textContent = `This book is already in ${n[from]}. Made on this device with the natural voice, about ${mins < 90 ? Math.max(1, Math.round(mins)) + ' minutes' : (mins / 60).toFixed(1) + ' hours'} long. Keep this page open and the charger in. You can pause and continue.` + (sel.value !== from ? ' The translation is simple and can contain mistakes. The laptop translates better.' : ''); };
    if (to && [...sel.options].some(o => o.value === to)) sel.value = to; $('mkTry').checked = false; sel.onchange = paint; paint(); d.showModal(); $('mkGo').onclick = async () => { d.close(); try { await start(b, { to: sel.value, first: $('mkTry').checked }); say('Started. Progress is on the main page.'); } catch (e) { say(e.message); } };
  }
  /** The words spoken just before now, understood on this device. */
  async function moment(note = say) {
    const p = cur.b.parts[cur.i].f, at = au.currentTime, from = Math.max(0, at - 15), lang = Words.lang(cur.b); if (cur.b.online === 'Osho World') throw Error('Osho World does not let this device read its sound. Connect the laptop for this one.');
    if (!await Ear.ensure(lang === 'hi' ? 'hear-hi' : 'hear', note)) throw Error('Private listening is not set up.'); note('Listening to that part...');
    const f = p.get ? await p.get() : null; if (/\.(?:opus|mp3)$/i.test(p.path)) return Ear.hear((await sound(cur.b, p, from, at - from, au.duration, f)).pcm.slice(0, 16000 * 29), lang);
    if (!f || f.size > 4e7) throw Error('This kind of file needs the laptop for that.'); return Ear.hear(Ogg.mono(await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await f.arrayBuffer())).slice(from * 16000, at * 16000), lang);
  }
  /** Samples from one moment of a recording, reading only that slice of the file. */
  async function sound(b, p, from, secs, dur, f) {
    f ??= p.get ? await p.get() : null; if (/\.opus$/i.test(p.path)) return Ogg.cut(f, from, secs); let buf;
    if (f) buf = await f.slice(Math.floor(from / dur * f.size), Math.ceil((from + secs) / dur * f.size)).arrayBuffer();
    else { const h = await fetch(p.url, { headers: { Range: 'bytes=0-1' } }), n = +(h.headers.get('Content-Range') || '').split('/')[1] || 0; if (!n) throw Error('that part could not be read'); buf = await (await fetch(p.url, { headers: { Range: `bytes=${Math.floor(from / dur * n)}-${Math.min(n - 1, Math.ceil((from + secs) / dur * n))}` } })).arrayBuffer(); }
    return { pcm: Ogg.mono(await new OfflineAudioContext(1, 1, 16000).decodeAudioData(buf)), at: from };
  }
  async function subs() {
    const b = cur.b, p = b.parts[cur.i].f; if (!/\.(?:opus|mp3)$/i.test(p.path)) return say('This kind of file needs the laptop for that.'); if (!(await Words.hand(b, [b.parts[cur.i]])).length) return say('The laptop is writing the words. They come to this device by themselves.'); if (!await Ear.ensure(Words.lang(b) === 'hi' ? 'hear-hi' : 'hear')) return;
    const name = 'Words of ' + (b.parts.length > 1 ? b.parts[cur.i].name : split(b)[0]); if (!jobs.some(j => j.paths?.includes(p.path))) jobs.push({ kind: 'subs', name, paths: [p.path], lang: Words.lang(b), on: true }); await keepJobs(); paint(); go1(); say('Started. Progress is on the main page.');
  }
  /** The laptop is back: it takes over the writing that this device had started without it. */
  async function yield1() {
    for (const j of jobs.filter(j => j.kind === 'subs' && j.on)) {
      const ps = j.paths.slice(j.idx || 0).map(x => books.flatMap(b => b.parts.map(p => [b, p])).find(([, p]) => p.f.path === x)).filter(Boolean); if (!ps.length) continue;
      if (!(await Words.hand(ps[0][0], ps.map(x => x[1]))).length) { j.on = false; jobs = jobs.filter(x => x !== j); await keepJobs(); paint(); }
    }
  }
  /** Words for every part of a new recording that has none. */
  async function listenAll(b, ps) {
    ps = ps.filter(p => !p.subs && /\.(?:opus|mp3)$/i.test(p.f.path)); if (ps.length) ps = await Words.hand(b, ps); if (!ps.length) return; const lang = Words.lang(b); if (!await Ear.ensure(lang === 'hi' ? 'hear-hi' : 'hear')) return;
    const old = jobs.find(j => j.kind === 'subs' && j.book === b.key && j !== active); if (old) old.paths = [...new Set([...old.paths, ...ps.map(p => p.f.path)])]; else jobs.push({ kind: 'subs', name: 'Words of ' + split(b)[0], book: b.key, paths: ps.map(p => p.f.path), lang, on: true }); await keepJobs(); paint(); go1();
  }
  setTimeout(async () => { if (!here()) return; $('making').after(el('div', { id: 'making2' })); try { jobs = await idb('kv', 'readonly', s => s.get('local-jobs')) || []; } catch { } const was = jobs.filter(j => j.on); for (const j of jobs) { j.on = false; j.state = 'paused'; } paint();
    // what was running when the page closed carries on by itself; what you paused stays paused
    if (was.length) setTimeout(async () => { const b = await navigator.getBattery?.().catch(() => null); if (b && !b.charging && b.level < .3) return; let n = 0; for (const j of was) if (jobs.includes(j) && !j.on) { j.on = true; j.state = 'waiting'; n++; } if (n) { paint(); go1(); } }, 15000); }, 0);
  /** Recordings that moved into the folder: unfinished word jobs follow them. */
  async function moved(m) { let n = 0; for (const j of jobs) if (j.kind === 'subs') { j.paths ??= [j.path]; j.paths = j.paths.map(p => m.has(p) ? (n++, m.get(p)) : p); } if (n) await keepJobs(); }
  /** Downloaded recordings that should become small files in the audiobook folder. */
  async function shrink(files) { await navigator.storage?.persist?.(); jobs.push({ kind: 'shrink', name: files.length > 1 ? files.length + ' recordings' : files[0].name.replace(/\.[^.]+$/, '').replace(/_/g, ' '), files, on: true }); await keepJobs(); paint(); go1(); }
  return { shrink, moved, yield: yield1, start, ask, moment, subs, listenAll, sound, saveTalks, get jobs() { return jobs; } };
})();

/* ---------- Osho talks saved inside the player, without the laptop ----------
   The site does not let pages read its files, but a page may store them and play them back. */
const OshoSave = (() => {
  const BOX = 'osho-saved', list = () => load('oshoSaved', []), has = u => list().includes(u), can = () => 'caches' in window && !!navigator.serviceWorker?.controller;
  /** Checks that the talk really exists on the site; the stored copy itself cannot be read by a page. */
  const real = u => new Promise(ok => { const a = new Audio(), end = v => { clearTimeout(t); a.removeAttribute('src'); a.load(); ok(v); }, t = setTimeout(() => end(0), 30000); a.preload = 'metadata'; a.onloadedmetadata = () => end(a.duration || 1); a.onerror = () => end(0); a.src = u; });
  async function one(p) { const u = p.f.url; if (has(u)) return; if (!await real(u)) throw Error(navigator.onLine ? 'the site did not send this talk' : 'no internet connection'); const c = await caches.open(BOX); try { await c.put(u, await fetch(u, { mode: 'no-cors', credentials: 'omit' })); } catch { await c.delete(u); throw Error('the download was cut off. Continue to try again'); } store('oshoSaved', [...new Set([...list(), u])]); }
  /** The setting that makes the offline voice fast also blocks stored talks, so those open in a page without it. True when the page is reloading. */
  function move1(b, i, t, play) { const u = b.parts[i].f.url; if (!b.online || !has(u) || !crossOriginIsolated) return false; sessionStorage.setItem('open', JSON.stringify([b.key, i, t ?? null, !!play])); location.href = './?plain=1'; return true; }
  setTimeout(async () => { const o = JSON.parse(sessionStorage.getItem('open') || 'null'); if (!o || crossOriginIsolated) return; sessionStorage.removeItem('open'); await oshoReady; const b = OSHO.find(b => b.key === o[0]); if (b) openBook(b, o[1], o[2] ?? undefined, o[3]); });
  async function drop(b, i) { const c = await caches.open(BOX), us = (i == null ? b.parts : [b.parts[i]]).map(p => p.f.url); for (const u of us) await c.delete(u); store('oshoSaved', list().filter(u => !us.includes(u))); draw(); }
  return { has, can, one, drop, move1, src: u => u && has(u) ? u + '?saved=1' : u, count: b => { const s = new Set(list()); return b.parts.filter(p => s.has(p.f.url)).length; } };
})();

/* ---------- a downloaded MP3 becomes a small file in the audiobook folder, on this device alone ---------- */
const Shrink = (() => {
  const RATE = 24000, HZ = [44100, 48000, 32000], KB = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
  /** Where every MP3 frame starts, so pieces can be cut and joined without a gap. */
  function frames(b) {
    let i = b[0] === 73 && b[1] === 68 && b[2] === 51 ? 10 + (b[6] << 21 | b[7] << 14 | b[8] << 7 | b[9]) : 0, hz = 0, spf = 0; const at = [];
    while (i + 4 < b.length) {
      const v = b[i + 1] >> 3 & 3, kb = b[i + 2] >> 4, r = b[i + 2] >> 2 & 3; if (b[i] !== 255 || (b[i + 1] & 0xE0) !== 0xE0 || v === 1 || (b[i + 1] >> 1 & 3) !== 1 || !kb || kb === 15 || r === 3) { i++; continue; }
      const h = HZ[r] / (v === 3 ? 1 : v === 2 ? 2 : 4), len = Math.floor((v === 3 ? 144 : 72) * KB[v === 3 ? 1 : 2][kb] * 1000 / h) + (b[i + 2] >> 1 & 1); if (hz && h !== hz || i + len + 1 < b.length && b[i + len] !== 255) { i++; continue; }
      if (!at.length && !hz) { hz = h; spf = v === 3 ? 1152 : 576; const s = String.fromCharCode(...b.subarray(i, i + 48)); if (/Xing|Info/.test(s)) { i += len; continue; } } at.push(i); i += len;
    }
    at.push(Math.min(i, b.length)); return { at, hz, spf };
  }
  async function convert(file, tags, tell, going) {
    const b = new Uint8Array(await file.arrayBuffer()), { at, hz, spf } = frames(b), n = at.length - 1; if (n < 20) throw Error('this is not an MP3 recording'); const w = Ogg.writer(RATE, tags), PRE = 12, STEP = Math.round(40 * hz / spf), pos = k => Math.round(k * spf * RATE / hz);
    try {
      for (let k = 0; k < n; k += STEP) { if (!going()) throw Error('paused'); const a = Math.max(0, k - PRE), z = Math.min(n, k + STEP), s = Ogg.mono(await new OfflineAudioContext(1, 1, RATE).decodeAudioData(b.slice(at[a], at[Math.min(n, z + 2)]).buffer)), from = pos(k) - pos(a); await w.add(s.slice(from, from + pos(z) - pos(k))); tell(z / n); }
      const out = await w.end(); return { out, secs: w.secs };
    } catch (e) { w.drop(); throw e; }
  }
  /** Name and place of a downloaded Osho talk; anything else goes to the section that fits its name. */
  function place(name) {
    const base = name.replace(/\s*\(\d+\)(?=\.mp3$)/i, ''), plain = u => { try { return decodeURIComponent(u.split('/').pop()); } catch { return ''; } };
    for (const b of OSHO) { const i = b.parts.findIndex(p => plain(p.f.path) === base); if (i >= 0) return { path: `Spirituality/${clean(b.title.replace(/\s*\([^)]*[^\x00-\x7F][^)]*\)/, ''))}/Talk ${String(i + 1).padStart(3, '0')}.opus`, tags: { TITLE: `Talk ${i + 1}`, ALBUM: b.title, ARTIST: 'Osho' } }; }
    const t = clean(base.replace(/\.[^.]+$/, '').replace(/_/g, ' ')); return { path: `${sectionOf(t)}/${t}.opus`, tags: { TITLE: t } };
  }
  async function job(j, paint, note) {
    j.n ??= 0; for (; j.n < j.files.length; j.n++) { const f = j.files[j.n], p = place(f.name); if (books.some(b => b.parts.some(x => x.f.path === p.path))) continue; const { out } = await convert(f, p.tags, x => { j.state = `making it smaller, ${j.n + 1} of ${j.files.length}, ${Math.floor(x * 100)}%. Keep this page open`; paint(); }, () => j.on); await idb('files', 'readwrite', s => s.put(out, p.path)); await note(); await refresh(); }
  }
  /** The window that explains the two taps. */
  function ask(b, only) {
    $('shr')?.remove(); const d = el('dialog', { onclose: () => d.remove() }), pick = el('input', { type: 'file', accept: 'audio/*,.mp3', multiple: true, hidden: true }), ps = only == null ? b.parts : [b.parts[only]]; d.id = 'shr';
    const got = fs => { if (!fs.length) return; d.close(); Local.shrink(fs); say('Started. Progress is on the main page.'); }; pick.onchange = () => got([...pick.files]);
    /* This opens the downloads at once. The plain file box first asks for an app and then shows another folder. */
    const choose = async () => { if (!window.showOpenFilePicker) return pick.click(); let h; try { h = await showOpenFilePicker({ id: 'talks', startIn: 'downloads', multiple: true, types: [{ description: 'Recordings', accept: { 'audio/mpeg': ['.mp3'] } }] }); } catch (e) { if (e.name !== 'AbortError') pick.click(); return; } got(await Promise.all(h.map(x => x.getFile()))); };
    const li = (...k) => el('li', {}, ...k), ol = el('ol', {}, li('Tap here and the talk opens: ', el('a', { href: ps[0].f.url, target: '_blank', rel: 'noopener', textContent: ps.length > 1 ? 'first talk' : ps[0].name.replace(/,.*/, '') }), '. Then tap the three dots there and Download.', ps.length > 1 ? ' Do the same with each talk you want.' : ''), li('Come back here, tap the button and choose the file you downloaded.')); ol.style.cssText = 'margin:12px 0;padding-left:22px;line-height:1.6';
    d.append(el('div', { className: 'row sp' }, el('h2', { textContent: 'Save without the laptop' }), btn('Close', () => d.close())), el('p', { className: 'dim', textContent: 'As a small file in your audiobook folder. The Osho site only lets Chrome itself download its talks, so this takes two taps:' }), ol, row(btn('Choose the downloaded file', choose, true)), pick, el('p', { className: 'dim', textContent: 'You can delete the big download afterwards. Or keep the talk only inside this player, in its full size:' }), row(btn('Save inside the player', async () => { d.close(); try { await Local.saveTalks(b, only); say('Saving. Progress is on the main page.'); } catch (e) { say(e.message); } })));
    document.body.append(d); d.showModal();
  }
  return { ask, job, convert, place, frames };
})();

/* ---------- words made by the laptop: heard by a strong model, corrected, and kept on this device for later ---------- */
const Words = (() => {
  const key = p => 'words2/' + p, get = p => idb('kv', 'readonly', s => s.get(key(p))).catch(() => null), put = async (p, v) => { await idb('kv', 'readwrite', s => s.put(v, key(p))); if (v.done) await learn(v.p); };
  /** Saved Osho series have English names; the catalogue knows which language is spoken. */
  function lang(b) { if (b.lang) return b.lang; if (/[\u0900-\u097F]/.test(b.title) || /hindi|osho\w*(?:geeta|gita)/i.test((b.key + ' ' + b.title).replace(/[\s_-]/g, ''))) return 'hi'; const t = clean(b.title).toLowerCase(), o = (typeof OSHO === 'undefined' ? [] : OSHO).find(x => clean(x.title.replace(/\s*\([^)]*[^\x00-\x7F][^)]*\)/, '')).toLowerCase() === t); return o ? o.lang : 'en'; }
  /** Gives new recordings to the laptop, which hears far better. Returns the ones it does not have. */
  async function hand(b, ps) {
    if (!Lap.info?.words) return ps; const ask = async l => (await Lap.call('api/ahead', { body: { later: true, list: l.map(p => what(b, p)) } })).list;
    try {
      let l = ps.slice(0, 200), r = await ask(l); const lost = l.filter((p, i) => !r[i] && !away.has(p.f.path) && twin(p.f.path)); if (lost.length) { mark(lost); r = await ask(l); }
      const took = l.filter((p, i) => r[i]).map(p => p.f.path); if (took.length) store('wordsAsked', [...new Set([...load('wordsAsked', []), ...took])].slice(-300)); return ps.filter(p => !took.includes(p.f.path));
    } catch { return ps; }
  }
  /** A talk that was saved by this device itself is unknown to the laptop, but the laptop can hear the same talk on the Osho site. */
  const away = new Set(load('wordsAway', [])), mark = l => { for (const p of l) away.add(p.f.path); store('wordsAway', [...away]); };
  function twin(path) { const m = /^Spirituality\/([^/]+)\/Talk 0*(\d+)\.opus$/.exec(path); return m && (typeof OSHO === 'undefined' ? [] : OSHO).find(x => clean(x.title.replace(/\s*\([^)]*[^\x00-\x7F][^)]*\)/, '')) === m[1])?.parts[m[2] - 1]?.f.path; }
  const can = (b, f) => !!(Lap.info?.words || PC?.words) && (!b.online || b.online === 'Osho World');
  const what = (b, p) => ({ ...(b.online ? { osho: p.f.path } : away.has(p.f.path) && twin(p.f.path) ? { osho: twin(p.f.path) } : { path: p.f.path }), lang: lang(b), dur: 0 });
  /* The small listener on this device writes many Hindi words the way they sound. Every talk the laptop corrected teaches the right spelling. */
  const SND = {}; for (const [k, v] of Object.entries({ k: 'कख', g: 'गघ', c: 'चछ', j: 'जझ', t: 'टठतथ', d: 'डढदध', p: 'पफ', b: 'वबभ', m: 'म', n: 'नणञङंँ', y: 'य', r: 'रऋृ', l: 'लळ', s: 'शषस', h: 'ह', a: 'ाआ', i: 'िीइई', u: 'ुूउऊ', e: 'ेैएऐ', o: 'ोौओऔॉ' })) for (const c of v) SND[c] = k;
  const sound = w => [...w.normalize('NFD')].map(c => SND[c] || '').join(''), HI = /[\u0900-\u0963\u0970-\u097F\u200c\u200d]+/g; let dict = null;
  async function learn(p) { const v = await idb('kv', 'readonly', s => s.get('hindi-words')).catch(() => null) || {}; for (const x of Object.values(p)) for (const w of x[1]) for (const h of w[2].match(HI) || []) v[h] = (v[h] || 0) + 1; dict = null; await idb('kv', 'readwrite', s => s.put(v, 'hindi-words')); }
  async function tidy(t) {
    if (!dict) { const v = await idb('kv', 'readonly', s => s.get('hindi-words')).catch(() => null) || {}, by = {}; for (const [w, n] of Object.entries(v)) { const k = sound(w); if (k.length > 2 && !(v[by[k]] >= n)) by[k] = w; } dict = { v, by }; }
    return t.replace(HI, w => dict.v[w] ? w : dict.by[sound(w)] || w);
  }
  /** Heard words become sentences with a time for every word. */
  function cues(pieces) {
    const all = Object.keys(pieces).map(Number).sort((a, b) => a - b).flatMap(k => pieces[k][1]), out = []; let l = [];
    all.forEach((w, n) => { l.push(w); const gap = n + 1 < all.length ? all[n + 1][0] - w[1] : 9, c = w[2].at(-1); if (/[.?!\u0964\u2026]/.test(c) && l.length > 2 || gap > 2.5 || l.length >= 34 || l.length > 18 && (/[,;]/.test(c) || gap > .5)) { out.push(l); l = []; } }); if (l.length) out.push(l);
    return out.map((q, i) => ({ s: q[0][0], e: q.at(-1)[1], t: q.map(w => w[2]).join(' '), p: i % 5 === 0, words: q.map(w => ({ t: w[2], s: w[0] })) }));
  }
  /** The recordings around this one: ten after it, then five before it. Short books go on into their neighbours on the shelf. */
  function near(b, i) {
    let l = b.parts.map((_, k) => [b, k]), at = i; if (b.parts.length < 16 && !b.online) { const sh = books.filter(x => x.kind === 'audio' && x.shelf === b.shelf); if (sh.includes(b)) { l = sh.flatMap(x => x.parts.map((_, k) => [x, k])); at = l.findIndex(([x, k]) => x === b && k === i); } }
    return [...l.slice(at + 1, at + 11), ...l.slice(Math.max(0, at - 5), at).reverse()].filter(([x, k]) => !x.parts[k].subs && can(x, x.parts[k].f));
  }
  let busy = false, line = '';
  /** Everything this device gave to the laptop comes back here as soon as it is ready. */
  async function fetchAsked() {
    const all = new Map(books.flatMap(b => b.parts.map(p => [p.f.path, [b, p]]))), keep = []; let asked = load('wordsAsked', []);
    const l = []; for (const p of asked) { const x = all.get(p); if (x?.[1].subs || (await get(p))?.done) continue; keep.push(p); if (x && l.length < 60) l.push(x); }
    if (keep.length !== asked.length) store('wordsAsked', keep); if (!l.length) return; const { list } = await Lap.call('api/ahead', { body: { later: true, list: l.map(([b, p]) => what(b, p)) } });
    for (const [n, r] of list.entries()) if (r?.done) { const [b, p] = l[n], j = await Lap.call('api/words', { body: { ...what(b, p), at: 0, quiet: true }, wait: 60000 }); if (j.done) await put(p.f.path, { p: j.pieces, done: true }); }
  }
  /** Asks the laptop to prepare the neighbours, and saves the finished ones here. */
  async function round() {
    if (busy || !PC && document.hidden || !(Lap.info?.words || PC?.words)) return; busy = true; try { if (!PC) { await Local.yield(); await fetchAsked(); } } catch { } finally { busy = false; }
    const w = load('wordsNear', null); if (!w) return; busy = true;
    try {
      const b = books.concat(typeof OSHO === 'undefined' ? [] : OSHO).find(x => x.key === w.key); if (!b) return; const l = [[b, Math.min(w.i, b.parts.length - 1)], ...near(b, w.i)].filter(([x, k]) => !x.parts[k].subs && can(x, x.parts[k].f)).slice(0, 16), left = []; let have = 0;
      for (const x of l) { if ((await get(x[0].parts[x[1]].f.path))?.done) have++; else left.push(x); }
      if (left.length) { const { list } = await Lap.call('api/ahead', { body: { list: left.map(([x, k]) => what(x, x.parts[k])) } }); for (const [n, r] of list.entries()) if (!r && !left[n][0].online && twin(left[n][0].parts[left[n][1]].f.path)) mark([left[n][0].parts[left[n][1]]]); else if (r?.done) { const [x, k] = left[n], j = await Lap.call('api/words', { body: { ...what(x, x.parts[k]), at: 0, quiet: true }, wait: 60000 }); if (j.done) { await put(x.parts[k].f.path, { p: j.pieces, done: true }); have++; } } }
      line = l.length ? `Subtitles ready offline for ${have} of ${l.length} talks and parts around the one you played last.` : ''; Linking.paint();
    } catch { } finally { busy = false; }
  }
  setInterval(round, 45000); setTimeout(round, 15000);
  return { get, put, tidy, hand, cues, can, what, lang, near, round, opened(b, i) { store('wordsNear', { key: b.key, i }); setTimeout(round, 4000); }, get line() { return line; } };
})();

/* ---------- words that appear while a recording plays ---------- */
const Live = (() => {
  let on = false, my = 0, map = [], path = ''; const key = p => 'live3/' + p, state = t => { const e = $('liveS'); if (e) e.textContent = t; };
  const lang = Words.lang, byLaptop = () => !!(Lap.info?.talk || PC?.talk);
  /** Which listener can do this recording: this device, the laptop, or none. */
  function how(b, f) { if (Words.can(b, f)) return 'words'; const osho = b.online === 'Osho World', k = lang(b) === 'hi' ? 'hear-hi' : 'hear'; if (osho) return byLaptop() ? 'laptop' : ''; if (Ear.saved(k)) return /^(?:opus|mp3)$/.test(f.ext) ? 'device' : byLaptop() && !b.online && !b.own ? 'laptop' : ''; if (byLaptop() && !b.online && !b.own && PC) return 'laptop'; return /^(?:opus|mp3)$/.test(f.ext) ? 'setup' : ''; }
  function show1() { const cues = map.flatMap(m => m.c).sort((a, b) => a[0] - b[0]); if (cues.length) put1(cues.map(([s, e, t], i) => spread({ s, e, t, p: i % 6 === 0 }))); }
  function put1(l) { if (!l.length) return; const box = $('tx'), top = box.scrollTop; segs = l; page = -1; si = -1; wi = -1; follow(); if (!$('liveS')) tick(); box.scrollTop = Math.max(box.scrollTop, 0) || top; }
  /** Words from the laptop: this minute first, then onwards. Better spelling replaces the first version while it plays. */
  async function words(b, i, old) {
    const me = ++my, f = b.parts[i].f, got = old?.p || {}, same = () => me === my && cur?.b === b && cur.i === i; let bad = 0; on = true;
    while (same()) {
      try {
        const have = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v[0]])), j = await Lap.call('api/words', { body: { ...Words.what(b, b.parts[i]), at: au.currentTime, dur: au.duration || 0, have }, wait: 60000 }); if (!same()) return; bad = 0;
        if (Object.keys(j.pieces).length) { Object.assign(got, j.pieces); await Words.put(f.path, { p: got, done: j.done }); if (same()) put1(Words.cues(got)); } else if (j.done) await Words.put(f.path, { p: got, done: true });
        if (j.done) { state(segs.length ? '' : 'No words were heard in this recording.'); break; } if (!got[Math.floor(au.currentTime / j.size)]) state(j.error || 'The laptop is working out the words. The first ones take up to a minute.');
      } catch (e) { if (!same()) return; if (++bad > 3) { state('The laptop stopped answering. Words that are already saved stay here.'); break; } }
      await new Promise(r => setTimeout(r, 2500));
    }
    if (me === my) on = false;
  }
  /** First moment from t on that has not been listened to yet. */
  function gap(t) { for (const m of [...map].sort((a, b) => a.a - b.a)) if (m.a <= t + .5 && m.z > t) t = m.z; return t; }
  async function piece(b, f, at, dur) {
    if (how(b, f) === 'laptop') { const j = await Lap.call('api/moment', { body: { at: Math.min(at + 14, dur), ...(b.online ? { osho: f.path } : { path: f.path }) }, wait: 120000 }), ls = (j.text || '').match(/[^.!?\u0964]+[.!?\u0964]*\s*/g) || [], n = (j.text || '').length || 1; let s = at; return { z: at + 14, c: ls.map(t => { const e = s + 14 * t.length / n, r = [s, e, t.trim()]; s = e; return r; }).filter(r => r[2]) }; }
    const c = await Local.sound(b, f, at, 28, dur), l = await Ear.hear(c.pcm, lang(b), true); let z = Math.min(dur, at + 27); const out = [];
    for (const [i, x] of l.entries()) { const [a, y] = x.timestamp, s = c.at + a, e = y == null ? null : c.at + y; if (i === l.length - 1 && l.length > 1 && s - at > 12 && at + 28 < dur) { z = s; break; } if (s < at - .4 || !x.text.trim()) continue; out.push([s, Math.min(e ?? s + 5, dur), lang(b) === 'hi' ? await Words.tidy(x.text.trim()) : x.text.trim()]); }
    return { z: Math.max(z, at + 5), c: out };
  }
  async function run(b, i) {
    const me = ++my, f = b.parts[i].f; on = true; path = f.path; const same = () => me === my && cur?.b === b && cur.i === i;
    while (same()) {
      const at = gap(au.currentTime), ahead = at - au.currentTime; if (at >= au.duration - 1) { state(''); if (map.length && gap(0) >= au.duration - 1 && !b.online && !PC && lang(b) !== 'hi') { const v = x => new Date(x * 1000).toISOString().slice(11, 23); await idb('files', 'readwrite', s => s.put(new Blob(['WEBVTT\n\n' + map.flatMap(m => m.c).sort((a, c) => a[0] - c[0]).map(([a, z, t]) => `${v(a)} --> ${v(z)}\n${t}\n`).join('\n')]), f.path.replace(/\.[^.]+$/, '.vtt'))); } break; }
      if (ahead > 100) { await new Promise(r => setTimeout(r, 1500)); continue; } if (!map.length) state('Listening ahead...');
      try { const r = await piece(b, f, at, au.duration); if (!same()) return; map.push({ a: at, z: r.z, c: r.c }); await idb('kv', 'readwrite', s => s.put(map, key(path))); show1(); } catch (e) { if (same()) state('Live words stopped: ' + e.message); break; }
    }
    if (me === my) on = false;
  }
  /** Called when a recording without subtitles opens. */
  async function offer(b, i) {
    my++; on = false; const f = b.parts[i].f, w = how(b, f), mine = await Words.get(f.path), old = mine ? null : await idb('kv', 'readonly', s => s.get(key(f.path))).catch(() => null); if (cur?.b !== b || cur.i !== i) return; Words.opened(b, i); map = old || [];
    if (mine) { put1(Words.cues(mine.p)); if (mine.done) return; } else if (map.length) show1();
    const go2 = async () => { try { if (how(b, f) === 'setup' && !await Ear.ensure(lang(b) === 'hi' ? 'hear-hi' : 'hear', state)) return; store('live', true); how(b, f) === 'words' ? words(b, i, mine) : run(b, i); } catch (e) { state(e.message); } };
    const box = el('div', { className: 'none', id: 'liveBox' }, el('p', { id: 'liveS', className: 'dim' })); if (!w) box.append(el('p', { className: 'dim', textContent: b.online === 'Osho World' ? 'The words of this talk are not saved here yet. Connect the laptop once: it writes them for this talk and the ones around it, and they stay on this device.' : 'This kind of file needs the laptop to show its words.' })); else if (!load('live', false) || w === 'setup') box.append(btn('Show the words as it plays', e => { e.target.remove(); go2(); }, true));
    if (!segs.length) $('tx').append(box); if (w && w !== 'setup' && load('live', false)) go2();
  }
  return { offer, stop() { my++; on = false; }, get on() { return on; }, get map() { return map; } };
})();

/* ---------- what works without internet and without the laptop: get it all, and prove it ---------- */
const Offline = (() => {
  const EN = 'The old philosopher walked slowly to the market in the morning.', HI = 'आज सुबह मौसम बहुत अच्छा है और हम किताब पढ़ रहे हैं।'; let busy = false, note = '', out = {};
  const pcm = async blob => Ogg.mono(await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer())), clip = {}, spoken = async l => (clip[l] ??= await pcm((await Natural.quick.say(l === 'hi' ? HI : EN, 'qd_' + l)).blob)).slice(), sec = t => ((Date.now() - t) / 1000).toFixed(1) + ' s';
  const part = (a, b) => { const w = b.toLowerCase().match(/[\p{L}\p{M}]+/gu) || []; return w.filter(x => a.toLowerCase().includes(x)).length / (w.length || 1); };
  const voice = l => async () => { const t = Date.now(), r = await Natural.quick.say(l === 'hi' ? HI : EN, 'qd_' + l); return `${r.dur.toFixed(1)} s of speech in ${sec(t)}`; };
  const hears = (k, l) => async () => { const a = await spoken(l), t = Date.now(), r = await Ear.raw({ kind: k, pcm: a, lang: l }, [a.buffer]); if (part(r.text, l === 'hi' ? HI : EN) < .5) throw Error('it heard: ' + r.text); return `understood ${(a.length / 16000 || 4).toFixed(0)} s in ${sec(t)}`.replace('understood 4 s', 'understood it'); };
  const turns = (k, from, ok) => async () => { const t = Date.now(), [r] = await Ear.translate([from], k); if (!ok.test(r)) throw Error('it answered: ' + r); return `“${r}”, ${sec(t)}`; };
  const LIST = [
    ['Reading voice, English', 65, () => Natural.quick.list().includes('qd_en'), () => Natural.quick.get('qd_en'), voice('en')],
    ['Reading voice, Hindi', 65, () => Natural.quick.list().includes('qd_hi'), () => Natural.quick.get('qd_hi'), voice('hi')],
    ['Hearing your commands', 70, () => Ear.saved('cmd'), n => Ear.ensure('cmd', n, true), hears('cmd', 'en')],
    ['Subtitles, English', 77, () => Ear.saved('hear'), n => Ear.ensure('hear', n, true), hears('hear', 'en')],
    ['Subtitles and commands, Hindi', 250, () => Ear.saved('hear-hi'), n => Ear.ensure('hear-hi', n, true), hears('hear-hi', 'hi')],
    ['Translation, English to Hindi', 110, () => Ear.saved('en-hi'), n => Ear.ensure('en-hi', n, true), turns('en-hi', 'The sun rises in the east.', /[\u0900-\u097F]/)],
    ['Translation, Hindi to English', 110, () => Ear.saved('hi-en'), n => Ear.ensure('hi-en', n, true), turns('hi-en', 'सूरज पूर्व में उगता है।', /[a-z]{3}/i)],
    ['Making audiobook files', 0, () => !!window.AudioEncoder, async () => { }, async () => { const t = Date.now(), w = Ogg.writer(24000), f = new Float32Array(240000); for (let i = 0; i < f.length; i++) f[i] = Math.sin(i / 20) * .2; await w.add(f); const b = await w.end(); if (b.size < 5000) throw Error('the file is empty'); return `10 s in ${sec(t)}`; }],
    ['Scriptures', 0, () => true, async () => { }, async () => { const t = Date.now(), w = await verses(); if (!w.Eng) throw Error('they did not open'); return sec(t); }]
  ];
  const missing = () => LIST.filter(x => !x[2]());
  function paint() {
    const c = $('offC'); if (!c) return; const m = missing(), mb = m.reduce((a, x) => a + x[1], 0), tests = Object.keys(out).length, bad = Object.values(out).filter(x => !x[0]).length;
    c.replaceChildren(el('h2', { textContent: 'Without internet and without the laptop' }), el('p', { className: 'dim', textContent: note || (m.length ? `${LIST.length - m.length} of ${LIST.length} parts are on this device. Getting the rest takes about ${mb} MB once. Use Wi-Fi.` : tests && !busy ? bad ? `${bad} of ${tests} parts did not work in the last test.` : `All ${tests} parts worked with the internet switched off for this page.` : 'Everything is on this device: reading aloud, listening, subtitles, translation and making audiobooks.') }));
    for (const x of LIST) { const r = out[x[0]]; c.append(el('div', { className: 'row sp hit' }, el('span', {}, x[0], r ? el('br') : '', r ? el('small', { className: 'dim', textContent: r[1] }) : ''), el('span', { className: 'dim', textContent: r ? r[0] ? 'Works' : 'Problem' : x[2]() ? 'Ready' : x[1] + ' MB' }))); }
    if (!busy) c.append(row(m.length ? btn('Get everything', () => all(), true) : '', btn('Test it all', () => test(), !m.length)));
  }
  async function all() { if (busy) return; busy = true; out = {}; try { await navigator.storage?.persist?.(); for (const x of missing()) { note = `Getting: ${x[0]}`; paint(); await x[3](t => { note = `Getting: ${x[0]}. ${t}`; paint(); }); } note = ''; } catch (e) { note = 'Stopped: ' + e.message + '. Press Get everything to continue.'; } busy = false; paint(); }
  /** Cuts this page off from the internet, starts every part again from what is stored here, and lets each do a small task. */
  async function test() {
    if (busy) return; busy = true; out = {}; const sw = navigator.serviceWorker?.controller, cut = ms => sw?.postMessage({ cut: ms }); cut(600000); await new Promise(r => setTimeout(r, 300)); let off = false; try { await fetch('https://huggingface.co/robots.txt?x=' + Date.now(), { mode: 'no-cors' }); } catch { off = true; } Ear.rest(); Natural.quick.rest(); for (const k in clip) delete clip[k];
    for (const x of LIST) { note = `${off ? 'Internet is off for this page. ' : ''}Testing: ${x[0]}`; paint(); if (!x[2]()) { out[x[0]] = [false, 'not on this device yet']; continue; } cut(600000); try { out[x[0]] = [true, await Promise.race([x[4](), new Promise((_, no) => setTimeout(() => no(Error('it took longer than 3 minutes')), 180000))])]; } catch (e) { out[x[0]] = [false, e.message]; } }
    cut(0); Ear.rest(); busy = false; note = off ? '' : 'Tested, but the internet could not be switched off for this page, so this is not proof for offline use. Reload and try again.'; store('offTest', { at: Date.now(), off, out }); paint();
  }
  setTimeout(() => { if (PC) return; const c = el('div', { className: 'box' }); c.id = 'offC'; $('add').append(c); paint(); }, 900);
  return { all, test, paint, get out() { return out; }, get busy() { return busy; } };
})();

/* ---------- every new book completes itself: ebooks get audio, recordings get their words ---------- */
const Auto = (() => {
  const isOn = () => load('auto', true), MADE = /^(?:Narrated ebooks|Translated ebooks|Repaired|Words of recordings)\/| - read aloud\/| - translated\.txt$/; let seen = null, busy = false, again = false, hold = new Set();
  /** True while a new file has not been looked at yet, or its audiobook is just being started; it must stay where it is until then. */
  const waiting = paths => paths.some(p => hold.has(p) || !SUB.includes(p.split('.').pop().toLowerCase()) && !seen?.has(p));
  const dur = f => new Promise(ok => { const a = new Audio(), u = URL.createObjectURL(f), end = v => { URL.revokeObjectURL(u); ok(v); }; a.preload = 'metadata'; a.onloadedmetadata = () => end(a.duration); a.onerror = () => end(0); a.src = u; });
  /** Looks for books added since last time. Books that were already here are left alone. */
  async function check() {
    if (PC) return; if (busy) { again = true; return; } busy = true;
    try {
      const own = books.flatMap(b => b.parts.map(p => p.f)).filter(f => f.own).map(f => f.path); if (!seen) { const old = load('autoSeen', null); seen = new Set(old || own); if (!old) store('autoSeen', own); }
      const fresh = own.filter(p => !seen.has(p)); if (!fresh.length) return; hold = new Set(fresh); for (const p of fresh) seen.add(p); store('autoSeen', own); if (!isOn()) return;
      for (const b of books) {
        const ps = b.parts.filter(p => fresh.includes(p.f.path) && !MADE.test(p.f.path)); if (!ps.length) continue;
        try { if (b.kind === 'text') await text(b); else await Local.listenAll(b, ps); } catch (e) { say(split(b)[0] + ': ' + e.message); }
      }
    } finally { hold = new Set(); busy = false; if (again) { again = false; setTimeout(check); } }
  }
  /** An ebook becomes an audiobook with read-along: by the laptop when it is connected, otherwise by this device. */
  async function text(b) { const n = clean(clean(b.title).slice(0, 80)); if (Local.jobs.some(j => j.name === n) || load('pending', []).some(p => p.name === n) || narrated(b.title)) return; await voiceBook(b); say(`${split(b)[0]} is being made into an audiobook`); }
  /** The same on the laptop page, when a download finishes. */
  async function laptopDone(j) {
    if (!isOn() || !PC || /^failed/.test(j.state)) return; const fs = (j.files || []).filter(f => !MADE.test(f)); if (!fs.length) return; await refresh();
    for (const b of books) { const mine = b.parts.filter(p => fs.includes(p.f.path)); if (!mine.length) continue; try { if (b.kind === 'text') { if (!narrated(b.title)) await voiceBook(b); } else { const no = mine.filter(p => !p.subs); if (no.length && (PC.words || PC.voice.length)) await Lap.call('api/subtitles', { body: { title: b.title, lang: Words.lang(b), paths: no.map(p => p.f.path) } }); } } catch (e) { say(e.message); } } watch();
  }
  setTimeout(() => { const l = el('label', { className: 'row', style: 'margin:0;gap:12px;flex-wrap:nowrap' }, el('input', { type: 'checkbox', checked: isOn(), onchange: e => store('auto', e.target.checked) }), el('span', { textContent: 'Complete every new book by itself: ebooks get audio, recordings get their words' })); $('add').prepend(el('div', { className: 'box' }, l)); l.style.margin = 0; });
  return { check, laptopDone, dur, waiting, get on() { return isOn(); } };
})();

/** Saves the words of a recording as an ebook. */
async function wordsToBook(b) {
  const out = []; for (const p of b.parts) { const k = p.subs && SUB.find(x => p.subs[x]), l = whole(k ? parseSubs(await (await p.subs[k].get()).text(), k) : cur?.b === b && b.parts[cur.i] === p ? segs : []).map(s => s.t); if (!l.length) throw Error(b.parts.length > 1 ? `"${p.name}" has no words yet. Make its read-along first.` : 'This recording has no words yet. Make its read-along first.'); const ps = []; l.forEach((t, i) => { if (i % 6 === 0) ps.push([]); ps.at(-1).push(t); }); out.push((b.parts.length > 1 ? p.name + '\n\n' : '') + ps.map(x => x.join(' ')).join('\n\n')); }
  const t = clean(b.title.replace(/\s+-\s+read aloud$/i, '')) + ' (words)', body = out.join('\n\n'); if (PC) await addText(t, body); else { await idb('files', 'readwrite', s => s.put(new Blob([body], { type: 'text/plain' }), `Words of recordings/${t}.txt`)); await refresh(); } say('Saved as an ebook');
}
/** Links to plain files can come straight to this device when the site allows it. */
async function directLink(u) {
  const m = new URL(u), name = clean(decodeURIComponent(m.pathname.split('/').pop())), ext = (name.match(/\.(mp3|opus|ogg|m4a|m4b|txt|epub)$/i) || [])[1]?.toLowerCase(); if (!ext || m.protocol !== 'https:') return false;
  let r; try { r = await fetch(u); } catch { return false; } if (!r.ok) return false; const b = await r.blob(), base = name.replace(/\.[^.]+$/, ''); if (ext === 'epub') await addText(base, await epubText(b)); else if (ext === 'txt') await addText(base, await b.text()); else { await idb('files', 'readwrite', s => s.put(b, `From links/${name}`)); await refresh(); } return true;
}
