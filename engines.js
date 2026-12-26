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
  const saved = () => localStorage.getItem(KEY) === MODEL;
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
    async ready() { const pc = await PCINFO; return pc ? !!pc.ai : !!engine || saved(); },
    /** Makes the AI usable; asks before the one-time download. */
    async ensure(note) {
      const pc = await PCINFO;
      if (pc) { if (!pc.ai) throw Error('Start Ollama on this PC to use the AI.'); return true; }
      if (!engine && !saved() && !confirm('Set up the phone AI? This downloads about 700 MB once. Use Wi-Fi. After that it works offline.')) return false;
      await load(note); return true;
    },
    async ask(messages, { json = false, max = 700 } = {}) {
      if (await PCINFO) {
        const r = await fetch('api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Player': '1' }, body: JSON.stringify({ messages, json, max }) });
        const j = await r.json(); if (!r.ok) throw Error(j.error || 'The AI did not answer'); return j.text;
      }
      await load();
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
  const QUICK = { hi: [['qf_hi', 'Priya, clear female'], ['qm_hi', 'Pratham, male']], en: [['qf_en', 'Linda, clear female'], ['qm_en', 'John, male']] };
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
    const agreed = qSaved().length || localStorage.getItem('quickYes'); if (!agreed) { if (qAsked) return false; qAsked = true; if (!confirm('Get the quick natural voices for Hindi and English? About 130 MB once, best on Wi-Fi. After that everything is read without waiting, also offline.')) return false; localStorage.setItem('quickYes', '1'); }
    const other = v.replace(/(hi|en)$/, x => x === 'hi' ? 'en' : 'hi'); qGet(v).then(() => qSaved().includes(other) || qGet(other)).catch(e => note(e.message)); return true;
  }
  const qFor = (v, deva) => (v[0] === 'q' ? v.slice(0, 2) : v[1] === 'm' ? 'qm' : 'qf') + (deva ? '_hi' : '_en');
  /* Sentences prepared earlier are kept on the device, so they start at once. */
  const hash = t => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
  const at = (v, t) => new URL('saved-voice/' + v + '-' + hash(t), location.href).href, shelf = new Set(); if (self.caches) caches.open('voice-saved').then(c => c.keys()).then(k => k.forEach(r => shelf.add(r.url))).catch(() => { });
  const kept = async (v, t) => { const u = at(v, t); if (!shelf.has(u)) return null; const r = await (await caches.open('voice-saved')).match(u); if (!r) { shelf.delete(u); return null; } return { blob: await r.blob(), dur: +r.headers.get('x-dur') }; };
  const to24 = (f, rate) => { if (rate === 24000) return f; const k = rate / 24000, o = new Float32Array(Math.floor((f.length - 1) / k)); for (let i = 0; i < o.length; i++) { const x = i * k, n = x | 0; o[i] = f[n] + (f[n + 1] - f[n]) * (x - n); } return o; };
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
    if (!made.has(k)) { const p = v[0] === 'q' ? kept(v, text).then(x => x || qGet(v).then(() => qpost({ text, voice: v }))) : post({ text, voice: v }); p.catch(() => made.delete(k)); made.set(k, p); if (made.size > 8) made.delete(made.keys().next().value); }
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
    if (can && !near && (id?.[0] === 'q' || (handheld || slow()) && (id || !device || handheld))) { // a phone or tablet
      const q = qFor(id || 'af_heart', deva); if (u.quiet && !qSaved().includes(q)) return { natural: null, device, L }; if (shelf.has(at(q, u.text)) || qReady.has(q)) return { natural: q, device, L }; if (qSaved().includes(q) || !device) return qWant(q) ? { natural: q, device, L } : { natural: device ? null : fit(id?.[0] === 'q' ? 'af_heart' : id || 'af_heart', deva), device, L };
      if (!u.quiet) qWant(q); return { natural: null, device, L }; // the device's own voice reads until the download is ready
    }
    return { natural: can && !((no || slow()) && device) && (id || !device) ? fit(id?.[0] === 'q' ? 'af_heart' : id || 'af_heart', deva) : null, device, L };
  }
  async function byNatural(u, v, my, spare) {
    const q = v[0] === 'q'; if (!q && !loading && !saved() && !await PCINFO && !confirm('Get the natural voices? They download about 95 MB once, then work offline, in English and Hindi.')) { no = true; throw Error('The natural voice is not downloaded'); }
    if (!q) await load(); if (my !== run) return;
    const job = make(u.text, v), nx = queue[0], np = nx && plan(nx).natural; if (np) make(nx.text, np).catch(() => {});
    let late; const a = await (spare && !near ? Promise.race([job, new Promise((_, bad) => late = setTimeout(() => { if (!q) pace(.5); bad(Error('The natural voice is too slow on this device')); }, q ? 6000 : 4000))]) : job).finally(() => clearTimeout(late)); if (my !== run) return;
    const url = URL.createObjectURL(a.blob); out.src = url; out.playbackRate = u.rate || 1;
    const ws = [...u.text.matchAll(/\S+/g)]; let w = -1;
    const tick = setInterval(() => { const at = (out.currentTime / a.dur) * u.text.length; let k = w; while (k + 1 < ws.length && ws[k + 1].index <= at) k++; if (k !== w) { w = k; u.onboundary?.({ charIndex: ws[k].index }); } }, 60);
    try { const done = new Promise((ok, bad) => { out.onended = ok; out.onerror = () => bad(Error('The voice could not be played')); out.onpause = () => { if (my !== run) ok(); }; }); done.catch(() => {}); await out.play(); if (my === run) u.onstart?.({}); await done; }
    finally { clearInterval(tick); URL.revokeObjectURL(url); }
  }
  const byDevice = u => new Promise((done, bad) => {
    const { onend, onerror, onstart } = u; let began = false; const late = setTimeout(() => { if (!began) { syn.cancel(); bad(Error('This device voice does not respond. Choose a natural voice.')); } }, 8000);
    u.onstart = e => { began = true; onstart?.call(u, e); }; drop = () => { clearTimeout(late); done(false); };
    u.onend = () => { clearTimeout(late); began ? done(true) : bad(Error('This device voice does not work. Choose a natural voice.')); }; u.onerror = e => { clearTimeout(late); bad(Error('The device voice stopped (' + e.error + ')')); };
    syn.resume(); syn.speak(u); u.back = () => { u.onend = onend; u.onerror = onerror; u.onstart = onstart; };
  }).finally(() => u.back?.());
  async function pump() {
    if (busy) return; busy = true; const my = run;
    while (queue.length && my === run) {
      const u = queue.shift();
      try {
        const p = plan(u); if (!p.natural && !p.device) throw Error('This device has no voice for this language yet');
        if (p.natural) try { await byNatural(u, p.natural, my, p.device); } catch (e) { if (my !== run || !p.device) throw e; note(e.message + '. Using this device\'s voice.'); await byDevice(u); }
        else try { await byDevice(u); } catch (e) { if (my !== run || !slow()) throw e; await byNatural(u, fit(u.natural || voice || 'af_heart', p.L === 'hi'), my); } // the device voice is broken: slow is better than silent
        if (my !== run) return; u.onend?.({});
      } catch (e) { if (my !== run) return; u.onerror?.({ error: e.message }); }
    }
    if (my === run) busy = false;
  }
  return {
    VOICES, HINDI, QUICK, load, out, plan, saved: () => saved() || qSaved().length > 0,
    /** True when the quick voice for this text can start straight away. */
    light(t) { return qReady.has(qFor(voice || 'af_heart', DEVA.test(t))); },
    /** Starts the quick voices that are already on this device, before they are needed. */
    warm() { if (handheld && !near) for (const v of qSaved().slice(0, 2)) qGet(v).catch(() => { }); }, handheld,
    /** Makes one sentence and keeps it on the device. False when it was there already or cannot be made now. */
    async stock(u) {
      const p = plan(Object.assign(u, { quiet: true })), v = p.natural; if (!v || v[0] !== 'q' || !qSaved().includes(v) || !window.AudioEncoder) return null; const k = at(v, u.text); if (shelf.has(k)) return 0;
      await qGet(v); const r = await qpost({ text: u.text, voice: v, raw: true }), w = Ogg.writer(24000); await w.add(to24(r.pcm, r.rate)); const b = await w.end(); await (await caches.open('voice-saved')).put(k, new Response(b, { headers: { 'content-type': 'audio/ogg', 'x-dur': r.dur } })); shelf.add(k); return b.size;
    },
    has(u) { const v = plan(Object.assign(u, { quiet: true })).natural; return !!v && shelf.has(at(v, u.text)); }, get kept() { return shelf.size; }, async forget() { await caches.delete('voice-saved'); shelf.clear(); },
    get speed() { return speed; }, get slow() { return slow(); },
    get loaded() { return !!loading; }, get voice() { return voice; }, set tell(f) { note = f; },
    use(v) { voice = v || null; no = false; },
    /** One sentence as raw sound, for making audiobook files. */
    async clip(text, v) { if (v[0] === 'q') { await qGet(v); const r = await qpost({ text, voice: v, raw: true }); return to24(r.pcm, r.rate); } await load(); const a = await post({ text, voice: v }); return Float32Array.from(new Int16Array(await a.blob.arrayBuffer(), 44), x => x / 32768); },
    prep(u) { const v = plan(Object.assign(u, { quiet: true })).natural; if (v?.[0] === 'q') return void make(u.text, v).catch(() => { }); if (v && loading) loading.then(() => make(u.text, v)).catch(() => {}); },
    speak(u) { queue.push(u); pump(); },
    cancel() { run++; queue = []; busy = false; out.pause(); syn?.cancel(); drop?.(); drop = null; }
  };
})();
