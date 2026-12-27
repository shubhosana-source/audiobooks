'use strict';
/* Shared by the player and the Vedanta page.
   AI      = helper's local model on the PC, or a small model running inside this browser on the phone.
   Natural = drop-in speak()/cancel() that uses the natural voice for English and the device voice for the rest. */
const PCINFO = (async () => {
  if (location.protocol !== 'http:') return null;
  try { const r = await fetch('api/hello'); return r.ok ? await r.json() : null; } catch { return null; }
})();

const AI = (() => {
  const MODEL = 'gemma3-1b-it-q4f16_1-MLC', LIB = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm', KEY = 'ai-model-ready';
  let engine = null, loading = null;
  const saved = () => localStorage.getItem(KEY) === MODEL, lapAi = () => typeof Lap !== 'undefined' && !!Lap.info?.ai;
  async function load(note = () => {}) {
    if (engine) return;
    if (!navigator.gpu || !await navigator.gpu.requestAdapter().catch(() => null)) throw Error('This browser cannot run the phone AI. Update Chrome and try again.');
    loading ??= (async () => {
      const lib = await import(LIB);
      await navigator.storage?.persist?.();
      engine = await lib.CreateMLCEngine(MODEL, { initProgressCallback: p => note(`Preparing AI: ${Math.round((p.progress || 0) * 100)}%`) });
      localStorage.setItem(KEY, MODEL);
    })();
    try { await loading; } finally { loading = null; }
  }
  return {
    saved,
    /** Starts the saved AI in the background, so the first question does not wait for it. */
    warm() { if (!engine && !loading && saved()) load().catch(() => {}); },
    /** True when a question can be answered without asking the user to download anything. */
    async ready() { const pc = await PCINFO; if (!pc && lapAi()) return true; return pc ? !!pc.ai : !!engine || saved(); },
    /** Makes the AI usable; asks before the one-time download. */
    async ensure(note) {
      const pc = await PCINFO;
      if (!pc && lapAi()) return true;
      if (pc) { if (!pc.ai) throw Error('Start Ollama on this PC to use the AI.'); return true; }
      if (!engine && !saved() && !confirm('Set up the phone AI? This downloads about 700 MB once. Use Wi-Fi. After that it works offline.')) return false;
      await load(note); return true;
    },
    async ask(messages, { json = false, max = 700, live } = {}) {
      if (await PCINFO) {
        const r = await fetch('api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Player': '1' }, body: JSON.stringify({ messages, json, max }) });
        const j = await r.json(); if (!r.ok) throw Error(j.error || 'The AI did not answer'); return j.text;
      }
      if (lapAi() && await Lap.alive()) try { return (await Lap.call('api/ai', { body: { messages, json, max }, wait: 60000 })).text; } catch (e) { if (!saved() && !engine) throw e; }
      if (!engine && !saved()) throw Error('Your laptop is out of reach, and the offline AI is not set up on this device yet. You find it in my settings.'); await load();
      if (live) { let t = ''; for await (const c of await engine.chat.completions.create({ messages, max_tokens: max, temperature: .4, stream: true })) { const d = c.choices[0]?.delta?.content; if (d) live(t += d); } return t; }
      const r = await engine.chat.completions.create({ messages, max_tokens: max, temperature: json ? 0.1 : 0.4 });
      return r.choices[0].message.content;
    },
    async json(messages, max) {
      const t = await this.ask(messages, { json: true, max }), a = t.indexOf('{'), z = t.lastIndexOf('}');
      try { return JSON.parse(t.slice(a, z + 1)); } catch { throw Error('The AI gave an unclear answer. Try again.'); }
    }
  };
})();

const Natural = (() => {
  const VOICES = [['af_heart', 'Heart, warm female'], ['af_bella', 'Bella, expressive female'], ['am_michael', 'Michael, calm male'], ['am_fenrir', 'Fenrir, deep male'], ['bf_emma', 'Emma, British female'], ['bm_george', 'George, British male']];
  const HINDI = [['hf_alpha', 'Asha, warm female'], ['hf_beta', 'Bela, bright female'], ['hm_omega', 'Om, deep male'], ['hm_psi', 'Prem, calm male']];
  /* Quick voices for phones and tablets: about ten times lighter, so reading never waits. One download for each language. */
  const QUICK = { hi: [['qd_hi', 'Diogenes, deep male'], ['qf_hi', 'Priya, clear female'], ['qm_hi', 'Pratham, male']], en: [['qd_en', 'Diogenes, deep male'], ['qf_en', 'Linda, clear female'], ['qm_en', 'John, male']] };
  let qt = null, qn = 0, qAsked = false; const qw = new Map(), qLoad = {}, qReady = new Set(), qSaved = () => { try { return JSON.parse(localStorage.getItem('quickVoices')) || []; } catch { return []; } };
  const handheld = navigator.maxTouchPoints > 1 && !/Windows/.test(navigator.userAgent);
  function qpost(m) {
    if (!qt) { qt = new Worker('fast-task.js', { type: 'module' }); qt.onmessage = e => { const m = e.data; if (m.progress != null) return note(`Getting the quick voice: ${Math.round(m.progress * 100)}%`); const w = qw.get(m.id); qw.delete(m.id); m.error ? w?.[1](Error(m.error)) : w?.[0](m); }; qt.onerror = () => { for (const w of qw.values()) w[1](Error('The quick voice needs internet the first time')); qw.clear(); qt?.terminate(); qt = null; qReady.clear(); for (const k in qLoad) delete qLoad[k]; }; }
    return new Promise((ok, bad) => { const id = ++qn; qw.set(id, [ok, bad]); qt.postMessage({ ...m, id }); });
  }
  const qGet = v => qLoad[v] ??= qpost({ voice: v, load: true }).then(() => { qReady.add(v); if (!qSaved().includes(v)) { localStorage.setItem('quickVoices', JSON.stringify([...qSaved(), v])); note('The quick voice is ready'); } navigator.storage?.persist?.(); }).catch(e => { delete qLoad[v]; throw e; });
  /** Asks once, then fetches the voice for this language and afterwards the other one. */
  function qWant(v) {
    if (qSaved().includes(v)) { qGet(v).catch(() => { }); return true; } if (qLoad[v]) return true; if (!navigator.onLine) return false;
    const agreed = qSaved().length || localStorage.getItem('quickYes'); if (!agreed) { if (qAsked) return false; qAsked = true; if (!confirm('Get the quick natural voices for Hindi and English? About 130 MB once, best on Wi-Fi. Diogenes reads in a deep voice. After that everything is read without waiting, also offline.')) return false; localStorage.setItem('quickYes', '1'); }
    const other = v.replace(/(hi|en)$/, x => x === 'hi' ? 'en' : 'hi'); qGet(v).then(() => qSaved().includes(other) || qGet(other)).catch(e => note(e.message)); return true;
  }
  const qFor = (v, deva) => (v[0] === 'q' ? v.slice(0, 2) : v[1] === 'm' ? 'qm' : 'qf') + (deva ? '_hi' : '_en');
  /** The voice asked for, or another quick one of the same language that is already here while that one downloads. */
  const nowQ = q => qSaved().includes(q) ? q : (q.startsWith('qd') ? ['qm'] : ['qd', 'qm', 'qf']).map(x => x + q.slice(2)).find(x => qSaved().includes(x)) || q;
  /* Sentences prepared earlier are kept on the device, so they start at once. */
  const hash = t => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
  const at = (v, t) => new URL('saved-voice/' + v + '-' + hash(t), location.href).href, shelf = new Set(); if (self.caches) caches.open('voice-saved').then(c => c.keys()).then(k => k.forEach(r => shelf.add(r.url))).catch(() => { });
  const kept = async (v, t) => { const u = at(v, t); if (!shelf.has(u)) return null; const r = await (await caches.open('voice-saved')).match(u); if (!r) { shelf.delete(u); return null; } return { blob: await r.blob(), dur: +r.headers.get('x-dur') }; };
  const to24 = (f, rate) => { if (rate === 24000) return f; const k = rate / 24000, o = new Float32Array(Math.floor((f.length - 1) / k)); for (let i = 0; i < o.length; i++) { const x = i * k, n = x | 0; o[i] = f[n] + (f[n + 1] - f[n]) * (x - n); } return o; };
  /* The laptop's larger voice, whenever the laptop is linked. Made there, played here, and kept here for later. Names start with L_. */
  let lapRest = 0, hurry = false; const lapOn = () => !near && typeof Lap !== 'undefined' && !PC && !!Lap.info?.say && Date.now() > lapRest, lapV = (id, deva) => 'L_' + fit(id?.startsWith('qd') ? deva ? 'hm_omega' : 'am_fenrir' : id?.[0] === 'q' ? (id[1] === 'm' ? 'am_michael' : 'af_heart') : id || 'af_heart', deva);
  /** When a sentence goes on after this piece, the silence at its end is removed, so only a full stop sounds like one. */
  const ENDS = /[.!?:\u0964\u0965\u2026]["'\u201d\u2019)\]]*$/, tail = (f, t, rate = 24000) => { if (ENDS.test(t.trim())) return f; let n = f.length; while (n > rate * .1 && Math.abs(f[n - 1]) < .011) n--; return f.slice(0, Math.min(f.length, n + (rate * .05 | 0))); };
  async function lapPcm(text, v) {
    const job = (async () => { const { ids } = await qpost({ ids: true, text }), clips = []; for (const x of ids) clips.push(new Int16Array(await (await Lap.call('api/say', { body: { ids: x, voice: v.slice(2) }, raw: true, wait: 20000 })).arrayBuffer())); const f = new Float32Array(clips.reduce((n, c) => n + c.length, 0)); let k = 0; for (const c of clips) for (const x of c) f[k++] = x / 32768; if (!f.length) throw Error('The laptop voice gave no sound'); return tail(f, text); })();
    let late; return Promise.race([job, new Promise((_, bad) => late = setTimeout(() => bad(Error('The laptop is too slow just now')), hurry ? 1800 : 7000 + text.length * 25))]).finally(() => clearTimeout(late));
  }
  const wav24 = f => { const h = new DataView(new ArrayBuffer(44)), s = (o, t) => [...t].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0))), n = f.length * 2; s(0, 'RIFF'); h.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, 24000, true); h.setUint32(28, 48000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); s(36, 'data'); h.setUint32(40, n, true); return new Blob([h.buffer, Int16Array.from(f, x => Math.max(-1, Math.min(1, x)) * 32767)], { type: 'audio/wav' }); };
  const keepClip = async (v, text, f, dur) => { const w = Ogg.writer(24000); await w.add(f); const b = await w.end(), k = at(v, text); await (await caches.open('voice-saved')).put(k, new Response(b, { headers: { 'content-type': 'audio/ogg', 'x-dur': dur } })); shelf.add(k); return b.size; };
  /** The laptop voice; when the laptop does not answer, this device's own quick voice takes over at once. */
  async function lapMake(text, v) {
    const hit = await kept(v, text); if (hit) return { ...hit, by: 'laptop, saved here' };
    try { if (hurry && !await Lap.alive()) throw Error('The laptop is away'); const f = await lapPcm(text, v), dur = f.length / 24000; if (window.AudioEncoder && typeof Ogg !== 'undefined') keepClip(v, text, f, dur).catch(() => { }); return { blob: wav24(f), dur, by: 'your laptop' }; }
    catch (e) { lapRest = Date.now() + (hurry ? 90000 : 20000); if (!/slow/.test(e.message)) Lap.info = null; const q = nowQ(/fenrir|omega/.test(v) ? 'qd' + (DEVA.test(text) ? '_hi' : '_en') : qFor(v.slice(2), DEVA.test(text))); if (!qSaved().includes(q)) throw e; await qGet(q); return { ...await qpost({ text, voice: q }), by: 'this device' }; }
  }
  let tag = null; const who = t => { if (typeof PC === 'undefined' || document.hidden && !t) return; if (!tag) { tag = document.createElement('div'); tag.id = 'whoSpeaks'; tag.style.cssText = 'position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:60;padding:3px 12px;border-radius:99px;font-size:13px;background:var(--panel,#fff);color:var(--dim,#555);border:1px solid var(--line,#ddd);pointer-events:none'; document.body.append(tag); } clearTimeout(who.t); if (t) { tag.hidden = false; tag.textContent = 'Voice: ' + t; } else who.t = setTimeout(() => tag.hidden = true, 1500); };
  const KEY = 'natural-2', syn = window.speechSynthesis, out = new Audio(), DEVA = /[\u0900-\u097F]/;
  let task = null, loading = null, n = 0, voice = null, queue = [], run = 0, busy = false, no = false, near = false, note = () => {}, drop = null;
  // Seconds of speech made per second of work, measured on this device. Under 1 the listener would wait between sentences.
  let speed = (() => { try { const x = JSON.parse(localStorage.getItem('voiceSpeed')); return x && Date.now() - x.at < 3 * 864e5 ? x.v : 0; } catch { return 0; } })();
  const pace = v => { speed = v; localStorage.setItem('voiceSpeed', JSON.stringify({ v, at: Date.now() })); }, slow = () => !near && speed > 0 && speed < 1.2;
  const wait = new Map(), made = new Map(), saved = () => localStorage.getItem(KEY) === '1';
  const post = m => new Promise((ok, bad) => { const id = ++n; wait.set(id, [ok, bad]); task.postMessage({ ...m, id }); });
  async function load(tell) {
    if (tell) note = tell;
    return loading ??= (async () => {
      try {
        if (location.protocol === 'file:') throw Error('Voices cannot run when this page is opened as a file. Start it with "Open Player (PC)".');
        task = new Worker('voice-task.js', { type: 'module' });
        task.onmessage = e => { const m = e.data; if (m.progress != null) return saved() || near || note(`Preparing voice: ${Math.round(m.progress * 100)}%`); if (m.ms && m.dur > 1 && !near) pace(speed ? speed * .6 + m.dur / m.ms * 400 : m.dur / m.ms * 1000); const w = wait.get(m.id); wait.delete(m.id); if (w) m.error ? w[1](Error(m.error)) : w[0](m); };
        const dead = new Promise((_, bad) => task.onerror = () => bad(Error('The natural voice needs internet the first time')));
        near = !!(await PCINFO); if (!near) note(saved() ? 'Starting the voice...' : 'Preparing voice'); await navigator.storage?.persist?.(); await Promise.race([post({ load: true, laptop: !!(await PCINFO)?.say }), dead]);
        if (!saved() && !near) note('Voice ready'); localStorage.setItem(KEY, '1');
      } catch (e) { task?.terminate(); task = loading = null; throw e; }
    })();
  }
  function make(text, v) {
    const k = v + '|' + text;
    if (!made.has(k)) { const p = v[0] === 'L' ? lapMake(text, v) : v[0] === 'q' ? kept(v, text).then(x => x || qGet(v).then(() => qpost({ text, voice: v }))) : post({ text, voice: v }); p.catch(() => made.delete(k)); made.set(k, p); if (made.size > 8) made.delete(made.keys().next().value); }
    return made.get(k);
  }
  const two = l => (l || 'en').slice(0, 2).toLowerCase(), man = v => v[1] === 'm';
  /** The voice of the same kind in the language of the text: an English voice cannot read Hindi, or the other way round. */
  const fit = (v, deva) => deva ? (v[0] === 'h' ? v : man(v) ? 'hm_omega' : 'hf_alpha') : v[0] !== 'h' ? v : man(v) ? 'am_michael' : 'af_heart';
  /** Decides who reads a sentence: { natural: id }, { device: true } or neither. Never gives text to a voice of another language. */
  function plan(u) {
    const deva = DEVA.test(u.text), L = deva && !/^(mr|ne)/i.test(u.lang) ? 'hi' : two(u.lang), all = syn?.getVoices() || [];
    const can = deva || L === 'en', id = u.natural || voice, device = !!syn && (all.some(x => two(x.lang) === L) || !all.length && !can);
    if (u.voice && two(u.voice.lang) !== L) u.voice = all.find(x => two(x.lang) === L) || null; if (deva) u.lang = u.voice?.lang || (L === 'hi' ? 'hi-IN' : u.lang);
    if (can && !near) { const l = lapV(id, deva); if (lapOn() || shelf.has(at(l, u.text))) return { natural: l, device, L }; }
    if (can && !near && (id?.[0] === 'q' || (handheld || slow()) && (id || !device || handheld))) { // a phone or tablet
      let q = qFor(id || 'qd_en', deva); if (shelf.has(at(q, u.text))) return { natural: q, device, L }; if (!qSaved().includes(q)) { const w = nowQ(q); if (w !== q) { if (!u.quiet && navigator.connection?.type !== 'cellular') qWant(q); q = w; } } if (u.quiet && !qSaved().includes(q)) return { natural: null, device, L }; if (shelf.has(at(q, u.text)) || qReady.has(q)) return { natural: q, device, L }; if (qSaved().includes(q) || !device) return qWant(q) ? { natural: q, device, L } : { natural: device ? null : fit(id?.[0] === 'q' ? 'af_heart' : id || 'af_heart', deva), device, L };
      if (!u.quiet) qWant(q); return { natural: null, device, L }; // the device's own voice reads until the download is ready
    }
    return { natural: can && !((no || slow()) && device) && (id || !device) ? fit(id?.[0] === 'q' ? 'af_heart' : id || 'af_heart', deva) : null, device, L };
  }
  async function byNatural(u, v, my, spare) {
    const q = v[0] === 'q' || v[0] === 'L'; if (!q && !loading && !saved() && !await PCINFO && !confirm('Get the natural voices? They download about 95 MB once, then work offline, in English and Hindi.')) { no = true; throw Error('The natural voice is not downloaded'); }
    if (!q) await load(); if (my !== run) return;
    const job = make(u.text, v), nx = queue[0], np = nx && plan(nx).natural; if (np) make(nx.text, np).catch(() => {});
    let late; const a = await (spare && !near ? Promise.race([job, new Promise((_, bad) => late = setTimeout(() => { if (!q) pace(.5); bad(Error('The natural voice is too slow on this device')); }, v[0] === 'L' ? 12000 : v.startsWith('qd') ? 20000 : q ? 6000 : 4000))]) : job).finally(() => clearTimeout(late)); if (my !== run) return;
    const url = URL.createObjectURL(a.blob); out.src = url; out.preservesPitch = !(v[0] === 'L' && u.deep); out.playbackRate = (u.rate || 1) * (v[0] === 'L' && u.deep || 1);
    const ws = [...u.text.matchAll(/\S+/g)]; let w = -1;
    const tick = setInterval(() => { const at = (out.currentTime / a.dur) * u.text.length; let k = w; while (k + 1 < ws.length && ws[k + 1].index <= at) k++; if (k !== w) { w = k; u.onboundary?.({ charIndex: ws[k].index }); } }, 60);
    try { const done = new Promise((ok, bad) => { out.onended = ok; out.onerror = () => bad(Error('The voice could not be played')); out.onpause = () => { if (my !== run) ok(); }; }); done.catch(() => {}); await out.play(); if (my === run) { who(a.by || (near ? 'this laptop' : 'this device')); u.onstart?.({}); } await done; }
    finally { who(''); clearInterval(tick); URL.revokeObjectURL(url); }
  }
  const byDevice = u => new Promise((done, bad) => {
    const { onend, onerror, onstart } = u; let began = false; const late = setTimeout(() => { if (!began) { syn.cancel(); bad(Error('This device voice does not respond. Choose a natural voice.')); } }, 8000);
    u.onstart = e => { began = true; who('built-in voice'); onstart?.call(u, e); }; drop = () => { clearTimeout(late); done(false); };
    u.onend = () => { clearTimeout(late); began ? done(true) : bad(Error('This device voice does not work. Choose a natural voice.')); }; u.onerror = e => { clearTimeout(late); bad(Error('The device voice stopped (' + e.error + ')')); };
    syn.resume(); syn.speak(u); u.back = () => { u.onend = onend; u.onerror = onerror; u.onstart = onstart; };
  }).finally(() => { who(''); u.back?.(); });
  async function pump() {
    if (busy) return; busy = true; const my = run;
    while (queue.length && my === run) {
      const u = queue.shift();
      try {
        const p = plan(u); if ((u.natural || voice || 'qd').startsWith('qd')) u.pitch = Math.min(u.pitch, .6); // until his own voice has arrived
        if (!p.natural && !p.device) throw Error('This device has no voice for this language yet');
        if (p.natural) try { await byNatural(u, p.natural, my, p.device); } catch (e) { if (my !== run || !p.device) throw e; note(e.message + '. Using this device\'s voice.'); await byDevice(u); }
        else try { await byDevice(u); } catch (e) { if (my !== run || !slow()) throw e; await byNatural(u, fit(u.natural || voice || 'af_heart', p.L === 'hi'), my); } // the device voice is broken: slow is better than silent
        if (my !== run) return; u.onend?.({});
      } catch (e) { if (my !== run) return; u.onerror?.({ error: e.message }); }
    }
    if (my === run) busy = false;
  }
  /** The quick voices, one by one: which are here, fetching one, making a sound with one, and a fresh start that reads them from the device again. */
  const quick = { list: qSaved, get: v => { localStorage.setItem('quickYes', '1'); return qGet(v); }, say: (text, v) => qpost({ text, voice: v }), rest() { qt?.terminate(); qt = null; qw.clear(); qReady.clear(); for (const k in qLoad) delete qLoad[k]; } };
  return { quick,
    VOICES, HINDI, QUICK, load, out, plan, saved: () => saved() || qSaved().length > 0,
    /** True when the quick voice for this text can start straight away. */
    light(t) { return lapOn() || qReady.has(qFor(voice || 'qd_en', DEVA.test(t))); },
    get laptop() { return lapOn(); },
    /** Makes sure Diogenes can read this language on the device, downloading him once if needed. */
    async ready(hindi) { const q = 'qd' + (hindi ? '_hi' : '_en'); if (qSaved().includes(q)) return true; if (!qWant(q)) return false; try { await qGet(q); return true; } catch { return false; } },
    /** Loads the laptop's voice before it is needed; until then this device's voice reads. */
    async lapWarm() { lapRest = Date.now() + 40000; try { await Lap.call('api/say', { body: { ids: [0, 50, 83, 54, 156, 57, 135, 4, 0], voice: 'af_heart' }, raw: true, wait: 40000 }); lapRest = 0; } catch { } return lapOn(); },
    /** Starts the quick voices that are already on this device, before they are needed. */
    /** Prepares the next sentence while the present one is being spoken. */
    ahead(u) { const p = plan(u); if (p.natural && p.natural[0] !== 'L' && (p.natural[0] !== 'q' || qSaved().includes(p.natural))) make(u.text, p.natural).catch(() => { }); },
    warm() { if (handheld && !near) for (const v of qSaved().sort((a, b) => b.startsWith('qd') - a.startsWith('qd')).slice(0, 2)) qGet(v).catch(() => { }); }, handheld,
    /** Makes one sentence and keeps it on the device. False when it was there already or cannot be made now. */
    async stock(u) {
      const p = plan(Object.assign(u, { quiet: true })), v = p.natural; if (v?.[0] === 'L' && window.AudioEncoder) { if (shelf.has(at(v, u.text))) return 0; const f = await lapPcm(u.text, v); return keepClip(v, u.text, f, f.length / 24000); } if (!v || v[0] !== 'q' || !qSaved().includes(v) || !window.AudioEncoder) return null; const k = at(v, u.text); if (shelf.has(k)) return 0;
      await qGet(v); const r = await qpost({ text: u.text, voice: v, raw: true }), w = Ogg.writer(24000); await w.add(to24(r.pcm, r.rate)); const b = await w.end(); await (await caches.open('voice-saved')).put(k, new Response(b, { headers: { 'content-type': 'audio/ogg', 'x-dur': r.dur } })); shelf.add(k); return b.size;
    },
    has(u) { const v = plan(Object.assign(u, { quiet: true })).natural; return !!v && shelf.has(at(v, u.text)); }, get kept() { return shelf.size; }, async forget() { await caches.delete('voice-saved'); shelf.clear(); },
    get speed() { return speed; }, get slow() { return slow(); },
    get loaded() { return !!loading; }, get voice() { return voice; }, set tell(f) { note = f; },
    use(v) { voice = v || null; no = false; },
    /** One sentence as raw sound, for making audiobook files. */
    tail,
    async clip(text, v) { if (v[0] === 'L') try { return await lapPcm(text, v); } catch (e) { lapRest = Date.now() + (hurry ? 90000 : 20000); v = nowQ(/fenrir|omega/.test(v) ? 'qd' + (DEVA.test(text) ? '_hi' : '_en') : qFor(v.slice(2), DEVA.test(text))); if (!qSaved().includes(v)) throw e; } if (v[0] === 'q') { await qGet(v); const r = await qpost({ text, voice: v, raw: true }); return to24(r.pcm, r.rate); } await load(); const a = await post({ text, voice: v }); return Float32Array.from(new Int16Array(await a.blob.arrayBuffer(), 44), x => x / 32768); },
    prep(u) { const v = plan(Object.assign(u, { quiet: true })).natural; if (v?.[0] === 'q' || v?.[0] === 'L') return void make(u.text, v).catch(() => { }); if (v && loading) loading.then(() => make(u.text, v)).catch(() => {}); },
    speak(u) { queue.push(u); pump(); },
    /** In a conversation a quick answer matters more than the laptop's finer voice. */
    set hurry(v) { hurry = v; },
    cancel() { run++; queue = []; busy = false; out.pause(); syn?.cancel(); drop?.(); drop = null; }
  };
})();
