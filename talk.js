'use strict';
/* The talking assistant. Listens through the laptop (private, nothing leaves the house) or, without it, through the browser's own speech service. */
const Talk = (() => {
  const PHRASES = ['hey diogenes', 'wake up diogenes', 'okay diogenes', 'hello diogenes', 'listen diogenes'];
  // The studio voice and YouTube belong to a linked laptop, so they are only offered once there is one.
  const mine = () => !!(PC || Lap.cfg), base = PHRASES.join(', ');
  const DEF = { wake: false, words: base, voice: 'diogenes', who: 'diogenes', lang: 'en', speak: true, ears: 'fast' };
  let set = { ...DEF, ...load('talk', {}) }; if (set.words === 'hey deadpool, wake up deadpool') set.words = DEF.words; if (load('dioSet', 0) < 2) { store('dioSet', 2); set.voice = 'diogenes'; const old = /^(?:hey (?:guru|krishna|arjuna|buddha|plato|deadpool|diogenes)|wake up (?:socrates|deadpool))$/i; set.words = [...PHRASES, ...set.words.split(',').map(x => x.trim()).filter(x => x && !old.test(x) && !PHRASES.includes(x.toLowerCase()))].join(', '); store('talk', set); } let mic = null, rec = null, mode = 'idle', busy = false, mouth = null, heldBook = false, cmdT, turn = 0, warm = false;
  const near = () => PC || Lap.info, state = t => $('tkState').textContent = t, keepSet = o => { set = { ...set, ...o }; store('talk', set); };
  const squash = t => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

  /* ---- wake phrase: forgiving about small mishearings such as "dead pool" or "deadpol" ---- */
  function dist(a, b) { let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; }
  /** What was asked after the wake phrase ('' for the phrase alone), or null when it was not said near the start. */
  function woke(text) {
    // The small listener on this device often spells "Guru" as "Gear Roo", and may join it to the next word.
    text = text.replace(/(?:^|[.!?,])\W*(?:hey|hay|hi|he)\W*(?:g(?:[yh]?(?:ea|ee|e|u|oo|i|ue|o)|y)r+\W*r?(?:oo|ou|u|y|i|o)|goo\W*roo|your\W+room?(?=\W))(?![a-z]*(?:l|t|d)\b)/i, m => (/^[.!?,]/.test(m) ? '. ' : '') + 'hey guru ');
    // "Diogenes" comes back as "do genes", "dojennies", "Diage NEs" or "die arj and ease".
    if (/diogenes/i.test(set.words)) text = text.replace(/(?:^|[.!?,])\W*(hey|hay|hi|he|ok(?:ay)?|wake\W*up|hello|hallo|listen)\W*d(?:i|y|e|o|u)[a-z]{0,3}\W*(?:ar|or|o|a|r)?\W?(?:g|j)[a-z]{0,2}?\W*(?:and\W+ease|n\W*e\W*s\b|a?n+(?:a|e)?\W+is\b|n[a-z]*)|(?:^|[.!?,])\W*(hey|hay|ok(?:ay)?|wake\W*up|hello|hallo|listen)\W*(?:(?:d|th|t)[a-z'\W]{0,12}?(?:g|j)[eiouay]{0,2}n{1,2}(?:[eiy]{0,2}[sz]e?|ies|us|a\W+is)|(?:do|dio|o|do\W?o)\W*james|(?:the|do|dear|de|d|a|to)?\W*(?:oceans?|audiences?|georgians?|o?jians?|o?jins?|ojeans?))\b/i, (m, h0, h1, _o, h = h0 || h1 || 'hey') => (/^[.!?,]/.test(m) ? '. ' : '') + (/^w/i.test(h) ? 'wake up' : /^ok/i.test(h) ? 'okay' : /^l/i.test(h) ? 'listen' : /^o/i.test(h) ? 'oh' : /^h[ea]l/i.test(h) ? 'hello' : 'hey') + ' diogenes ');
    const ws = text.trim().split(/\s+/);
    for (const w of set.words.split(',').map(squash).filter(x => x.length > 3)) for (let from = 0; from < (w.length > 6 ? ws.length : Math.min(3, ws.length)); from++) for (let n = 1; n <= 5 && from + n <= ws.length; n++) {
      const s = squash(ws.slice(from, from + n).join('')); if (s[0] === w[0] && Math.abs(s.length - w.length) <= 2 && dist(s, w) <= (from > 2 ? 1 : w.length > 9 ? 2 : 1)) return ws.slice(from + n).join(' ').replace(/^[\s,.!?-]+/, '');
    }
    // "Hey Gary paws", "Hey you're room next verse": a near miss of the name counts when a real command follows it.
    if (/^he[iy]?$|^hay$/i.test(squash(ws[0] || '')) && /\bguru\b/i.test(set.words)) for (let n = 1; n <= 2 && n + 1 < ws.length; n++) { const w = squash(ws[1]), rest = ws.slice(1 + n).join(' ').replace(/^[\s,.!?-]+/, ''); if (/^(?:g|you?r|yor|kur|cur)/.test(w) && sure(rest)) return rest; }
    return null;
  }

  /* ---- microphone: cuts speech into utterances ---- */
  const WORK = `registerProcessor('cut', class extends AudioWorkletProcessor {
    constructor() { super(); this.pre = []; this.buf = null; this.hot = 0; this.still = 0; this.floor = .0015; this.n = 0; this.lx = 0; this.ly = 0; this.off = false; this.port.onmessage = e => { this.off = e.data; if (this.off) { this.buf = null; this.pre = []; this.hot = 0; } }; }
    process([i]) { const raw = i[0]; if (!raw || this.off) return true; const c = new Float32Array(raw.length); for (let k = 0; k < c.length; k++) { this.ly = .96 * (this.ly + raw[k] - this.lx); this.lx = raw[k]; c[k] = this.ly; } this.n++; for (let k = 0; k < c.length; k += 4) { const a = Math.abs(c[k]); if (a > (this.top || 0)) this.top = a; } if ((this.tick = (this.tick || 0) + 1) % 60 === 0) { this.port.postMessage({ lv: this.top || 0 }); this.top = 0; } let s = 0; for (const x of c) s += x * x; const v = Math.sqrt(s / c.length), loud = v > Math.max(.0006, this.floor * 2.3);
      if (!loud || this.n < 60) this.floor += (v - this.floor) * (this.n < 60 ? .1 : .02); else this.floor += (v - this.floor) * .0004;
      const k = c.slice();
      if (!this.buf) { this.pre.push(k); if (this.pre.length > 50) this.pre.shift(); this.hot = loud ? this.hot + 1 : Math.max(0, this.hot - 1); if (this.hot > 10) { this.buf = this.pre; this.pre = []; this.still = 0; this.hot = 0; this.port.postMessage('start'); } }
      else { this.buf.push(k); this.still = loud ? 0 : this.still + 1; if (this.still > 90 || this.buf.length > 1500) { const n = this.buf.reduce((a, x) => a + x.length, 0), o = new Int16Array(n); let p = 0, m = 0; for (const x of this.buf) for (const y of x) m = Math.max(m, Math.abs(y)); const g = Math.max(1, Math.min(80, .6 / (m || 1))); for (const x of this.buf) for (const y of x) o[p++] = Math.max(-1, Math.min(1, y * g)) * 32767; this.buf = null; this.port.postMessage(o.buffer, [o.buffer]); } }
      return true; } });`;
  /** Why the microphone was refused. Android will not ask at all while another app floats over the page. */
  async function micNote() {
    const p = await navigator.permissions?.query({ name: 'microphone' }).catch(() => null);
    return p?.state === 'denied' ? 'The microphone is turned off for this page. Tap the icon beside the web address, open Permissions, allow Microphone, then try again.'
      : 'The microphone is not allowed yet. If your screen says "This site can\'t ask for your permission", close floating bubbles and screen sharing such as Smart Connect, tap the microphone and choose Allow. You only do this once.';
  }
  let opening = null;
  function openMic(stream) { return opening ??= openMic1(stream).finally(() => opening = null); }
  async function openMic1(stream) {
    if (mic) return; const test = !!stream; if (!stream && !navigator.mediaDevices?.getUserMedia) throw Error('The microphone only works on the laptop page or on the secure (https) version of this player.');
    // Echo cancelling puts Android into its phone-call mode, which turns a book down and up. The other two help in a room, and the microphone rests while a book plays.
    stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: !set.during, autoGainControl: !set.during, channelCount: 1 } }).catch(async e => { throw Error(e.name === 'NotAllowedError' ? await micNote() : 'No microphone was found, or another app is using it.'); });
    if (!test && rec) { stream.getTracks().forEach(t => t.stop()); return; } // the microphone button was tapped meanwhile
    const c = new AudioContext({ sampleRate: 16000 }); await c.audioWorklet.addModule(URL.createObjectURL(new Blob([WORK], { type: 'text/javascript' }))); await c.resume();
    const n = new AudioWorkletNode(c, 'cut'), s = c.createMediaStreamSource(stream); s.connect(n); n.connect(new GainNode(c, { gain: 0 })).connect(c.destination);
    n.port.onmessage = e => { if (e.data.lv != null) return level(e.data.lv); if (e.data === 'start') { if (mode === 'ask') { clearTimeout(cmdT); state('Listening...'); } return; } utter(e.data); };
    mic = { c, s, n, stream, test }; silent = 0; const tr = stream.getAudioTracks()[0]; tr.onended = () => { if (mic?.stream === stream) again1(); }; c.onstatechange = () => { if (c.state === 'suspended' && mic?.c === c && !document.hidden) c.resume().catch(() => { }); };
  }
  // The voice stops whatever is being heard, a book or a verse, and later continues the same one.
  const live = () => playing() || Shl.on, halt = () => { if (Shl.on) Shl.pause(); if (playing()) { stop(); tick(); } }, again = () => { if (Shl.held) Shl.play(); else if (cur?.ready && !playing()) toggle(); };
  function closeMic() { mic?.stream.getTracks().forEach(t => t.stop()); mic?.c.close(); mic = null; const r = rec; rec = null; r?.abort(); }
  /* Android can hand a page a microphone that gives only silence, when another app is holding it. */
  let silent = 0, tries = 0;
  /* An open microphone can change the volume on Android and on Bluetooth headphones, so it rests while something is playing. */
  const may = () => set.during || !live();
  setInterval(() => { if (document.hidden || mode !== 'idle' || busy) return; if (mic && !mic.test && !may()) { closeMic(); state('Listening again when you pause'); lit(); } else if (set.wake && !mic && !rec && may() && navigator.userActivation?.hasBeenActive && $('tkState').textContent === 'Listening again when you pause') { state('Assistant'); ears().then(rest, () => { }); } }, 700);
  function again1() { closeMic(); setTimeout(() => { if (set.wake && !mic && !rec && mode === 'idle' && !busy && !document.hidden && may()) ears().then(rest, () => { }); }, 1200); }
  function level(x) {
    $('bTalk')?.style.setProperty('--ear', Math.min(1, x * 6).toFixed(2)); const m = $('tkLv'); if (m) m.style.width = Math.min(100, Math.sqrt(x) * 200) + '%'; if (x > .00002) { silent = 0; tries = 0; return; }
    if (++silent < 10 || mic?.test || mode !== 'idle') return; silent = 0; if (tries++ < 2) return again1(); if (tries === 3) { log({ heard: '', note: 'the microphone gives only silence' }); show(); reply('This device gives me only silence. Another app is holding the microphone. Close Smart Connect, screen sharing, calls or recorders, then tap the microphone here.'); }
  }
  const deaf = on => mic?.n.port.postMessage(on);
  let lag = 0;
  async function utter(buf) {
    if (busy) return; if (mode === 'ask' && rec) return; if (mode !== 'ask' && !set.wake) return; const asking = mode === 'ask'; if (asking) state('Understanding...');
    try { if (!PC) { const f = Float32Array.from(new Int16Array(buf), x => x / 32768); { let top = 0; for (const x of f) top = Math.max(top, Math.abs(x)); if (top > .002) { const g = Math.min(30, .6 / top); for (let i = 0; i < f.length; i++) f[i] *= g; } } from = Ear.saved('cmd') && set.lang !== 'hi' ? 'Quick offline' : 'Old offline'; ended = Date.now(); const t = await Ear.hear(f.slice(-16000 * 29), set.lang); lag = Date.now() - ended; if (t && mode !== 'ask' && woke(t) === null && t.split(/\s+/).length < 9) log({ heard: t, ms: lag, note: 'not the wake phrase' }); return await heard(t); } const j = await Lap.call('api/hear', { body: new Blob([buf]), type: 'application/octet-stream', wait: 60000, head: { 'X-Lang': set.lang, 'X-Hot': encodeURIComponent(set.words) } }); await heard(j.text); }
    catch (e) { if (asking) { reply(e.message); rest(); } }
  }
  /** Without the laptop: the browser's own speech service. */
  function browserEars() {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R) throw Error('This browser cannot listen by itself. Connect the laptop, or type below.');
    if (rec) return; const r = rec = new R(); r.loop = true; r.lang = set.lang === 'hi' ? 'hi-IN' : 'en-IN'; r.continuous = false; r.interimResults = false; let bad = 0;
    r.onresult = e => { bad = 0; const t = e.results[e.results.length - 1][0].transcript; if (!busy && (mode === 'ask' || set.wake)) heard(t); };
    r.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { keepSet({ wake: false }); micNote().then(reply); rec = null; } else if (e.error === 'network') { reply('Listening without the laptop needs internet.'); bad = 9; } else if (e.error !== 'no-speech' && e.error !== 'aborted') bad++; };
    r.onend = () => { if (rec !== r) return; if (!busy && !document.hidden && bad < 4 && (set.wake || mode === 'ask')) setTimeout(() => { if (rec === r && !busy) try { r.start(); } catch { } }, 250); else if (!busy) rec = null; };
    r.start();
  }
  /** With internet, Chrome's own listening is much quicker and knows more names than the small listener on this device. */
  let slow = false; addEventListener('online', () => slow = false);
  let empty = 0; // how often Google heard nothing at all: on some tablets it never gets the microphone
  const fast = () => !PC && set.ears !== 'device' && !slow && !(empty > 1 && Ear.offline(set.lang)) && navigator.onLine && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  /** What was heard, by which listener and how quickly: shown in the settings, kept only on this device. */
  let from = '', began = 0, ended = 0; const LOG = load('heardLog', []);
  function log(o) { LOG.unshift({ at: new Date().toTimeString().slice(0, 8), by: from, ...o }); LOG.length = Math.min(LOG.length, 12); store('heardLog', LOG); }
  /* Android's Chrome often calls an unfinished guess "final", with a confidence of 0. So a guess is used only once it
     has stopped changing: soon when it already makes sense as a command, a little later otherwise. */
  function hearOnce(again) {
    const open = !!mic || !!rec; closeMic(); const r = rec = new (window.SpeechRecognition || window.webkitSpeechRecognition)(); let done = false, best = [], calm, seen = ''; r.lang = set.lang === 'hi' ? 'hi-IN' : 'en-IN'; r.interimResults = true; r.maxAlternatives = 5;
    from = 'Google'; const use = () => { if (done || !best.length) return; done = true; clearTimeout(calm); if (rec === r) rec = null; try { r.stop(); } catch { } heard(best.find(sure) || best[0]); };
    r.onspeechstart = () => clearTimeout(cmdT);
    r.onresult = e => {
      if (rec !== r || done) return; clearTimeout(cmdT); const x = e.results[e.results.length - 1], t = x[0].transcript.trim(); if (!t) return; empty = 0; best = [...x].map(a => a.transcript.trim()); if (t !== seen) { seen = t; ended = Date.now(); $('tkYou').textContent = `"${t}"`; clearTimeout(calm); calm = setTimeout(use, best.some(sure) ? 900 : 2200); }
      if (x.isFinal && x[0].confidence > 0) use();
    };
    r.onerror = e => {
      if (rec !== r || done) return; if (e.error === 'audio-capture' && !again) { rec = null; setTimeout(() => mode === 'ask' && !busy && hearOnce(true), 500); return; }
      if (/^(?:not-allowed|audio-capture)$/.test(e.error)) { rec = null; log({ heard: '', note: e.error }); micNote().then(t => reply(e.error === 'audio-capture' ? 'Another app is using the microphone. Close it, then try again.' : t)); rest(); }
      else if (/^(?:network|service-not-allowed|language-not-supported)$/.test(e.error)) { rec = null; slow = true; log({ heard: '', note: e.error }); if (!Ear.offline(set.lang)) { reply('Listening needs internet, or the quick offline listening in my settings.'); rest(); } else ears().then(() => { reply('Please say that again.'); listen(); }, x => { reply(x.message); rest(); }); }
    };
    r.onend = () => { if (done) return; if (best.length) return use(); if (rec !== r) return; rec = null; if (mode === 'ask' && !busy) { log({ heard: '', note: 'heard nothing' }); if (++empty > 0 && Ear.offline(set.lang) && !own) { own = true; clearTimeout(cmdT); ears().then(() => { mode = 'ask'; reply('I am listening on this device now. Please say it.'); state('Listening...'); $('tkMic').classList.add('on'); cmdT = setTimeout(() => { if (mode === 'ask' && !busy) quiet(); }, 9000); }, () => quiet()); } else quiet(); } };
    // A phone needs a moment to hand the microphone over when the wake phrase was using it.
    const go = () => { if (rec === r) { began = Date.now(); try { r.start(); } catch { } } }; open ? setTimeout(go, 300) : go();
  }
  async function ears(stream) { if (PC || stream || Ear.offline(set.lang)) { if (!PC) { const k = set.lang === 'hi' ? 'hear-hi' : Ear.saved('cmd') || !Ear.offline(set.lang) ? 'cmd' : 'hear'; if (k === 'hear' && navigator.onLine && Date.now() - load('cmdAsked', 0) > 7e7) { store('cmdAsked', Date.now()); if (await Ear.ensure('cmd').catch(() => false)) say('Quick offline listening is ready'); } else Ear.ensure(k).catch(() => { }); } await openMic(stream); } else browserEars(); }

  /* ---- conversation ---- */
  async function heard(text) {
    text = (text || '').trim(); if (!text || busy) return;
    if (mode !== 'ask') { const ask = woke(text); if (ask === null) return; show(); if (!heldBook && live()) { heldBook = true; halt(); } if (ask.length < 3) { chime(); if (set.who === 'diogenes') reply(Dio.hello()); return listen(); } if (!sure(ask) && fast()) { log({ heard: text, ms: lag, note: 'asked again with Google' }); $('tkYou').textContent = ''; reply('Yes? Please say it once more.'); chime(); return listen(); } text = ask; }
    else { const w = woke(text); if (w !== null) { if (w.length < 3) return listen(); text = w; } }
    await run(text, true);
  }
  let own = false;
  function listen() { mode = 'ask'; own = false; state('Listening...'); if (!mic?.test && fast()) try { hearOnce(); } catch { slow = true; ears().catch(e => reply(e.message)); } $('tkMic').classList.add('on'); clearTimeout(cmdT); cmdT = setTimeout(() => { if (mode === 'ask' && !busy) quiet(); }, 9000); }
  /** Nothing was said. A question that is waiting for a yes or no stays on the screen, and is listened for once more. */
  let missed = null;
  function quiet() { if (asking) { if (missed !== asking) { missed = asking; return listen(); } return rest(); } reply('I did not hear anything. Tap the microphone and try again.'); rest(); }
  function rest() { mode = 'idle'; own = false; clearTimeout(cmdT); $('tkMic').classList.remove('on'); state(set.wake && (mic || rec) ? `Say "${set.words.split(',')[0].trim()}"` : 'Assistant'); if (heldBook) { heldBook = false; again(); } if (!set.wake) closeMic(); else if (!may()) { closeMic(); state('Listening again when you pause'); } else if (!mic && !rec && !document.hidden && navigator.userActivation?.hasBeenActive) ears().then(() => { if (mode === 'idle' && !busy) state(`Say "${set.words.split(',')[0].trim()}"`); lit(); }, () => { }); lit(); }
  /** While it waits for the phrase the screen stays on, because a phone stops listening when the screen goes off. */
  let bulb = null, asked1 = false, asked2 = false;
  async function lit() { const on = set.wake && !!(mic || rec) && !document.hidden; $('bTalk')?.classList.toggle('ear', on); try { if (on && (!bulb || bulb.released)) bulb = await navigator.wakeLock?.request('screen'); else if (!on && bulb) { bulb.release(); bulb = null; } } catch { } }
  /** Everything the wake phrase needs: the small listener on this device (once), then the microphone. */
  async function wakeUp(tell = reply) {
    if (!PC && !Ear.offline(set.lang) && !asked1) { asked1 = true; await Ear.ensure(set.lang === 'hi' ? 'hear-hi' : 'cmd', tell); }
    if (!mic && !rec) await ears(); lit();
  }
  function chime() { const c = new AudioContext(), o = new OscillatorNode(c, { frequency: 660 }), g = new GainNode(c, { gain: .08 }); o.connect(g).connect(c.destination); o.start(); o.frequency.setValueAtTime(880, c.currentTime + .09); g.gain.setTargetAtTime(0, c.currentTime + .16, .03); setTimeout(() => c.close(), 500); }
  const show = () => { $('tk').hidden = false; }, reply = t => { $('tkSay').textContent = t; };
  async function run(text, loud) {
    busy = true; clearTimeout(cmdT); deaf(true); const my = ++turn; show(); $('tkYou').textContent = `"${text}"`; reply(''); $('tkHits').textContent = ''; state('Thinking...'); const was = heldBook || live(), at = cur; halt();
    const t0 = Date.now(), wait = ended ? t0 - ended : 0; let r; try { r = await command(text, { talk: true, was, hits: $('tkHits'), note: reply }); } catch (e) { r = { text: e.message, dio: true }; } if (set.who === 'diogenes' && loud) r.text = Dio.flavour(r.text || '', r);
    if (loud && from) log({ heard: text, ms: wait, act: Date.now() - t0, note: (r.text || '').slice(0, 60) }); ended = 0; from = '';
    if (my !== turn) return; reply(r.text || ''); let resume = !r.more && (r.go || (r.keep !== false && was && cur === at));
    heldBook = !!r.more && was; if (r.text && set.speak && loud && !(r.go && !near())) { state('Speaking...'); await speakOut(r.text); if (my !== turn) return; }
    if (resume) again();
    // Says so when the sound did not start, and offers one tap, which browsers always accept.
    if (r.go) setTimeout(() => { if (my !== turn || live() || busy || !(Shl.held || cur?.ready)) return; reply('The sound did not start. Tap Play once.'); $('tkHits').replaceChildren(btn('Play', () => { again(); $('tkHits').textContent = ''; reply(''); }, true)); }, 2500);
    busy = false; deaf(false); if (r.more && loud && (mic || rec || fast())) listen(); else rest(); if (rec?.loop) try { rec.start(); } catch { }
    return r;
  }
  function hush() { turn++; mouth?.(); mouth = null; busy = false; deaf(false); }
  /** The device's own voice starts at once; the natural voice needs a few seconds to prepare on a phone. */
  function quick(t) {
    if (set.voice === 'diogenes') return null; if (set.voice === 'natural' || near()?.talk || Natural.light(t)) return null; const l = /[\u0900-\u097F]/.test(t) ? 'hi' : 'en', a = window.speechSynthesis?.getVoices().filter(v => v.lang.toLowerCase().startsWith(l) && (v.localService || navigator.onLine)) || [], v = a.find(v => /[-_]in/i.test(v.lang) && v.localService) || a.find(v => v.localService) || a[0];
    if (!v) return null; const u = new SpeechSynthesisUtterance(t); u.voice = v; u.lang = v.lang; return u;
  }
  async function speakOut(text) {
    const my = turn, bits = text.replace(/https?:\S+/g, '').match(/[^.!?\u0964]+[.!?\u0964]*\s*/g)?.map(s => s.trim()).filter(Boolean) || [], hindi = /[\u0900-\u097F]/, lines = []; for (const b of bits) if (lines.length && (lines.length > 1 || lines[0].length < 8) && (lines.at(-1) + b).length < 90) lines[lines.length - 1] += ' ' + b; else lines.push(b);
    const studio = set.voice === 'studio' && near()?.talk, c = studio ? new AudioContext() : null;
    const get = t => studio && !hindi.test(t) ? Lap.call('api/speak', { body: { text: t }, raw: true, wait: 60000 }).then(b => b.arrayBuffer()).catch(() => null) : null; let next = get(lines[0] || '');
    try {
      for (let i = 0; i < lines.length && my === turn; i++) {
        const b = await next; next = i + 1 < lines.length ? get(lines[i + 1]) : null; if (my !== turn) return;
        if (b && b.byteLength > 1000) { const a = new Int16Array(b, 4), f = Float32Array.from(a, x => x / 32768), ab = new AudioBuffer({ length: f.length, sampleRate: new DataView(b).getInt32(0, true) }); ab.copyToChannel(f, 0); const s = new AudioBufferSourceNode(c, { buffer: ab }); s.connect(c.destination); if (Talk.tap) s.connect(Talk.tap(c)); await new Promise(ok => { s.onended = ok; mouth = () => { s.stop(); ok(); }; s.start(); }); }
        else if (quick(lines[i])) await new Promise(ok => { const u = quick(lines[i]), nx = lines[i + 1] && quick(lines[i + 1]); if (nx) setTimeout(() => { if (my === turn) Natural.ahead(nx); }, 60); u.onend = u.onerror = ok; mouth = () => { speechSynthesis.cancel(); ok(); }; speechSynthesis.speak(u); });
        else await new Promise(ok => { const u = set.voice === 'diogenes' ? Dio.voice(lines[i], hindi.test(lines[i])) : utter1(lines[i], hindi.test(lines[i]) ? 'hi' : 'en'); const nx = lines[i + 1]; if (nx && set.voice === 'diogenes') Natural.prep(Dio.voice(nx, hindi.test(nx))); u.onend = u.onerror = ok; mouth = () => { Natural.cancel(); ok(); }; Natural.speak(u); });
      }
    } finally { c?.close(); mouth = null; }
  }

  /* ---- panel ---- */
  const TRYS = ['Play Osho Geeta Darshan', 'Search YouTube for Meditations by Marcus Aurelius', 'Find me the book Siddhartha', 'What did he just say?', 'Which scriptures are related to this?', 'Google this phrase', 'Speed up', 'Go back 2 minutes', 'Sleep in 30 minutes'];
  function open() { show(); Natural.warm(); if (set.wake && !PC && !Ear.offline(set.lang) && !asked1) wakeUp().then(rest, e => reply(e.message)); if (!gFrame) setTimeout(() => verses().catch(() => { }), 600); if (!$('tkSay').textContent && !busy) { reply(set.who === 'diogenes' ? Dio.hello() : 'What would you like to hear?'); $('tkHits').replaceChildren(el('div', { className: 'chips' }, ...TRYS.filter(t => mine() || !/YouTube/.test(t)).map(t => el('button', { type: 'button', textContent: t, onclick: () => run(t, true) })))); } if (mode !== 'ask' && !busy) rest(); Lap.connect().then(ok => { if (!ok && !PC && AI.saved()) setTimeout(() => AI.warm(), 1500); if (ok && Lap.info.talk && !warm) { warm = true; Lap.call('api/hear', { body: new Blob([new Int16Array(16000)]), type: 'application/octet-stream', wait: 90000 }).catch(() => { }); if (set.voice === 'studio') Lap.call('api/speak', { body: { text: 'Hello there.' }, raw: true, wait: 90000 }).catch(() => { }); } }); }
  async function tap() { if (locked.length && !asked2) { asked2 = true; await unlock(); } if (busy) { hush(); rest(); return; } if (mode === 'ask') return rest(); try { if (!fast()) await ears(); if (live()) { heldBook = true; halt(); } listen(); } catch (e) { reply(e.message); } }
  function opts() {
    const o = $('tkOpts'); if (!o.hidden) { o.hidden = true; return; } o.hidden = false; const n = near(), check = (k, t, f) => el('label', {}, el('input', { type: 'checkbox', checked: set[k], onchange: async e => { keepSet({ [k]: e.target.checked }); await f?.(e.target); } }), t);
    const pick = (k, t, l) => { const s = el('select', { onchange: () => { keepSet({ [k]: s.value }); if (rec) { closeMic(); if (set.wake) ears().catch(() => { }); } } }, ...l.map(([v, x]) => el('option', { value: v, textContent: x }))); s.value = set[k]; if (s.selectedIndex < 0) s.selectedIndex = 0; return el('label', {}, t, s); };
    const has = p => set.words.split(',').map(x => x.trim().toLowerCase()).includes(p), chips = () => el('div', { className: 'chips' }, ...[...new Set([...PHRASES, ...load('myPhrases', []), ...set.words.split(',').map(x => x.trim().toLowerCase()).filter(Boolean)])].map(p => { const b = el('button', { type: 'button', textContent: p.replace(/\b\w/g, c => c.toUpperCase()), onclick: () => { const l = set.words.split(',').map(x => x.trim()).filter(Boolean), n = has(p) ? l.filter(x => x.toLowerCase() !== p) : [...l, p]; if (!n.length) return say('Keep at least one phrase'); keepSet({ words: n.join(', ') }); b.setAttribute('aria-pressed', has(p)); b.className = has(p) ? 'pri' : ''; if (mode !== 'ask' && !busy) rest(); } }); b.className = has(p) ? 'pri' : ''; b.setAttribute('aria-pressed', has(p)); return b; }));
    const w = el('input', { value: '', placeholder: 'For example: come here Diogenes', ariaLabel: 'New wake phrase' }), addW = () => { const p = w.value.toLowerCase().replace(/[,"]/g, ' ').replace(/\s+/g, ' ').trim(); if (squash(p).length < 6) return say('Use at least two words, so that ordinary talk does not wake him'); store('myPhrases', [...new Set([...load('myPhrases', []), p])]); if (!has(p)) keepSet({ words: set.words + ', ' + p }); w.value = ''; const c = o.querySelector('.chips'); c.replaceWith(chips()); say(`Added "${p}"`); if (mode !== 'ask' && !busy) rest(); };
    o.replaceChildren(check('wake', 'Wake up when I say the phrase (keeps the screen on)', async b => { try { asked1 = false; if (set.wake) await wakeUp(); rest(); if (set.wake) reply(`Ready. Say "${set.words.split(',')[0].trim()}", then what you want.`); } catch (e) { b.checked = false; keepSet({ wake: false }); reply(e.message); } }), el('div', {}, el('p', { textContent: 'Wake phrases. Tap to turn one on or off.' }), chips()), el('label', {}, 'Add your own phrase', w), btn('Add', addW), pick('who', 'Character', [['diogenes', 'Diogenes: blunt, witty, cheeky'], ['plain', 'Plain and polite']]), pick('voice', 'Voice', [['diogenes', 'Diogenes, deep voice'], ...mine() ? [['studio', `${n?.talk || 'Deadpool'} from Voice Studio (needs the laptop)`]] : [], ['quick', 'Device voice, answers fastest'], ['natural', 'Natural voice, slower to start']]), pick('lang', 'I speak', [['en', 'English'], ['hi', 'Hindi']]), n ? '' : pick('ears', 'Listening', [['fast', 'Fastest. Uses Google when online'], ['device', 'Private. Only on this device, slower']]), check('during', 'Keep listening while a book plays (this can make the volume go up and down)', () => rest()), check('speak', 'Answer out loud'),
      n || AI.saved() ? '' : btn('Set up the offline AI for open questions', async e => { try { if (await AI.ensure(t => e.target.textContent = t)) { opts(); opts(); say('The offline AI is ready'); } } catch (x) { say(x.message); } }),
      n || Ear.saved('cmd') ? '' : btn('Set up quick offline listening', async e => { try { if (await Ear.ensure('cmd', t => e.target.textContent = t)) { closeMic(); opts(); opts(); say('Quick offline listening is ready'); } } catch (x) { say(x.message); } }),
      logBox(), el('p', { className: 'dim', textContent: (n ? 'Your voice is understood on your own laptop and goes nowhere else.' : set.ears === 'device' && Ear.offline(set.lang) ? 'Your voice is understood on this device and goes nowhere else.' : Ear.offline(set.lang) ? 'The wake phrase is always understood on this device. When you tap the microphone with internet on, this browser sends what you say to its maker, for example Google in Chrome. Without internet everything stays here.' : 'Without the laptop, this browser sends your voice to its maker to understand it, for example Google in Chrome.') + ' The wake phrase works only while this page is open on the screen.' }));
  }
  function logBox() {
    const s = x => (x / 1000).toFixed(1) + ' s', v = el('p', { className: 'dim', textContent: '' }); caches?.keys?.().then(k => v.textContent = `Version ${k.find(x => /^player-v/.test(x))?.slice(8) || '?'}. Quick offline listening: ${Ear.saved('cmd') ? 'ready' : 'not set up'}.`).catch(() => { });
    return el('details', { className: 'fold' }, el('summary', { textContent: 'What I heard lately' }), v, el('button', { type: 'button', textContent: 'Send this report to my laptop', onclick: async e => { try { if (!await Lap.need()) return; const ds = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'audioinput').map(d => d.label || '?'), p = await navigator.permissions?.query({ name: 'microphone' }).then(x => x.state).catch(() => '?'); await Lap.call('api/diag', { body: { text: JSON.stringify({ at: new Date().toLocaleString(), ua: navigator.userAgent, cores: navigator.hardwareConcurrency, mem: navigator.deviceMemory, set, mode, mic: mic ? { ctx: mic.c.state, rate: mic.c.sampleRate, track: mic.stream.getAudioTracks().map(t => [t.label, t.readyState, t.muted, t.enabled]) } : null, silent, tries, empty, slow, permission: p, inputs: ds, ears: ['cmd', 'hear', 'hear-hi'].filter(k => Ear.saved(k)), state: $('tkState').textContent, say: $('tkSay').textContent, lag, page: v.innerText }, null, 1) } }); say('Sent to your laptop'); } catch (x) { say(x.message); } } }), el('p', { textContent: 'Speak now. The bar moves when the microphone hears you:' }), el('div', { style: 'height:10px;border-radius:6px;background:var(--line,#ddd);overflow:hidden' }, el('div', { id: 'tkLv', style: 'height:100%;width:0;background:#a8480c;transition:width .15s' })), ...LOG.map(x => el('p', { textContent: `${x.at}  ${x.by || 'Typed'}: "${x.heard}"${x.ms != null ? `, understood in ${s(x.ms)}` : ''}${x.act != null ? `, done in ${s(x.act)}` : ''}${x.note ? '. ' + x.note : ''}` })), LOG.length ? '' : el('p', { className: 'dim', textContent: 'Nothing yet.' }));
  }
  function setup() {
    icon($('tkMic'), 'mic'); icon($('tkSet'), 'more'); icon($('tkX'), 'down'); $('tkMic').onclick = tap; $('tkSet').onclick = () => { opts(); const o = $('tkOpts'), k = $('tk'); if (!o.hidden) k.scrollTo({ top: o.offsetTop - $('tkSet').closest('.row.sp').offsetHeight - 8, behavior: 'smooth' }); else k.scrollTop = 0; };
    $('tabs').addEventListener('click', e => { if (e.isTrusted && !$('tk').hidden) $('tkX').click(); });
    $('tkX').onclick = () => { hush(); asking = null; rest(); $('tk').hidden = true; $('tkOpts').hidden = true; reply(''); $('tkYou').textContent = ''; };
    $('tkForm').onsubmit = e => { e.preventDefault(); if (Natural.handheld) $('tkQ').blur(); const t = $('tkQ').value.trim(); $('tkQ').value = ''; if (t) { hush(); run(t, true); } };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && set.wake && !mic && mode === 'idle' && !busy && navigator.userActivation?.hasBeenActive) ears().then(rest, () => { }); else lit(); });
    // A page may only start the microphone after a touch, so the first touch after opening it starts the waiting.
    if (set.wake) addEventListener('click', () => setTimeout(() => { if (set.wake && !mic && !rec && mode === 'idle' && !busy) ears().then(rest, () => { }); }, 500), { once: true, capture: true });
  }
  /** Says something the assistant was not asked just now, such as a finished book. */
  async function tell(t) { if (set.who === 'diogenes') t = Dio.flavour(t, {}, .8); say(t); if (busy || mode !== 'idle' || $('tk').hidden) return; reply(t); if (!set.speak) return; const was = live(); halt(); busy = true; deaf(true); const my = ++turn; await speakOut(t); if (my !== turn) return; busy = false; deaf(false); if (was) again(); rest(); }
  setTimeout(setup);
  return { get dio() { return set.who === 'diogenes'; }, open, run, tell, woke, ears, hush, tap: null, get set() { return set; }, change: keepSet, get mode() { return mode; } };
})();

/* ---------- what was just said, and what it relates to ---------- */
async function justSaid() {
  if (!cur) throw Error('Nothing is open. Play something first.');
  if (segs.length && si >= 0) { // captions break anywhere, so this starts and ends at a sentence where one is near
    let a = Math.max(0, si - 2), z = si; const end = s => /[.?!\u0964]['"\u201d\u2019)]*\s*$/.test(s.t); for (let k = 0; k < 3 && a > 0 && !end(segs[a - 1]); k++) a--; for (let k = 0; k < 2 && z < segs.length - 1 && !end(segs[z]); k++) z++;
    let t = segs.slice(a, z + 1).map(s => s.t).join(' ').replace(/\s+/g, ' ').trim(); const last = Math.max(...['. ', '? ', '! ', '\u0964 '].map(x => t.lastIndexOf(x))); if (!end({ t }) && last > 40) t = t.slice(0, last + 1); return t;
  }
  if (cur.b.kind === 'text') throw Error('Start reading first.');
  if (!await Lap.connect()) { const t = await Local.moment(x => $('tkSay').textContent = x); if (!t) throw Error('I could not make out any words just before this point.'); return t; }
  const f = cur.b.parts[cur.i].f, j = await Lap.call('api/moment', { body: { at: au.currentTime, ...(cur.b.online === 'Osho World' ? { osho: f.path } : { path: f.path }) }, wait: 90000 }); if (!j.text) throw Error('I could not make out any words just before this point.'); return j.text;
}
const CONCEPT = { die: 'death die born soul eternal indestructible body', dying: 'death die born soul eternal indestructible body', calm: 'mind restless control practice peace steady', worry: 'grieve sorrow fear wise', sad: 'grieve sorrow lament wise', death: 'death die born soul eternal indestructible body', soul: 'self soul eternal unborn', fear: 'fear fearless', anger: 'anger wrath desire delusion', desire: 'desire craving attachment senses', duty: 'duty action work fruits dharma', work: 'action work duty fruits', result: 'fruits action attachment', mind: 'mind restless senses control practice', meditation: 'meditation yoga mind steady lamp', love: 'devotion love devotee', god: 'lord supreme brahman devotee', truth: 'truth real unreal', ego: 'ego egoism mine doer', grief: 'grieve sorrow lament wise', peace: 'peace tranquil desire', knowledge: 'knowledge wisdom ignorance', freedom: 'liberation free bondage' };
/** Verses that speak about the same thing. Only verses that exist in Shloka Studio can be shown. */
/** The verses everyone turns to first for one plain idea, in the Gita's own numbers. */
const KEYV = { anger: '2-63 2-62 3-37', desire: '2-62 3-37 2-70', death: '2-20 2-27 2-22', die: '2-20 2-27 2-22', dying: '2-20 2-27 2-22', soul: '2-20 2-23 2-22', self: '2-20 6-5 6-29', fear: '2-56 4-10 18-30', duty: '2-47 3-35 18-47', work: '2-47 3-19 2-48', action: '2-47 4-18 3-19', result: '2-47 5-12 2-51', mind: '6-35 6-26 6-6', meditation: '6-19 6-26 6-13', calm: '2-70 6-7 2-66', peace: '2-71 2-66 5-29', love: '9-26 12-14 9-34', devotion: '9-26 12-14 9-34', god: '10-20 7-7 9-22', truth: '2-16 17-15 16-2', ego: '3-27 2-71 16-18', grief: '2-11 2-25 2-27', worry: '2-11 9-22 2-14', sad: '2-11 2-14 2-25', knowledge: '4-38 4-34 4-39', freedom: '18-66 5-28 2-51', surrender: '18-66 9-34 7-14' };
async function related(text, note, said = '', self = '') {
  // The small AI on a phone or tablet is slower here and picks worse verses than the word search, so only the laptop's AI helps.
  const w = await verses(), smart = !!PC && await AI.ready(), only = /\bupanishads?\b/i.test(said) ? /^Upanishads/ : /\bashtavakra\b/i.test(said) ? /^Ashtavakra/ : /\bavadhuta\b/i.test(said) ? /^Avadhuta/ : /\bribhu\b/i.test(said) ? /^Ribhu/ : /\bkabir\b/i.test(said) ? /^Kabir/ : /\b(?:g[ie]e?ta|krishna|krsna)\b/i.test(said) ? /^Bhagavad/ : null; let terms = [text];
  if (w.verseCount('Bhagavad Gita') < 650 && navigator.onLine && !load('gitaTried', 0)) { store('gitaTried', Date.now()); note('Getting all 700 Gita verses, once...'); await Promise.race([w.loadScripture('gita_all').catch(() => { }), new Promise(r => setTimeout(r, 60000))]); if (w.verseCount('Bhagavad Gita') < 600) store('gitaTried', 0); }
  note('Looking through ' + w.verseCount() + ' verses...');
  for (const [k, v] of Object.entries(CONCEPT)) if (new RegExp('\\b' + k, 'i').test(text)) terms.push(v);
  if (smart) try { const j = await AI.json([{ role: 'system', content: 'Name the ideas in the passage using words an English translation of the Bhagavad Gita or Upanishads would use. Reply only with JSON: {"words":["8 to 14 single English words"]}' }, { role: 'user', content: text.slice(0, 900) }], 200); if (Array.isArray(j.words)) terms = [...terms, ...j.words.map(String).slice(0, 14)]; } catch { }
  const key = KEYV[text.toLowerCase().replace(/[^a-z ]/g, '').replace(/^(?:the|my|our|your)\s+/, '').trim()]; if (key && (!only || only.source.includes('Bhagavad'))) { const all = w.Eng?.shlokas || [], l = key.split(' ').map(k => all.find(s => s.id === 'bg-' + k)).filter(s => s?.translation && s.id !== self); if (l.length) return l.map(v => ({ v, why: 'Well known on: ' + text })); }
  let cand = w.findVerses(terms, only ? 60 : 12).filter(v => v.id !== self && (v.shared.length || v.score > 1)); if (only) { const c = cand.filter(v => only.test(v.scripture)); cand = (c.length ? c : cand).slice(0, 10); } if (!cand.length) return []; let good = cand.filter(v => v.score > cand[0].score * .72).slice(0, 3);
  if (smart) try { // the AI may only drop or keep verses that already share words with the passage; the reasons shown are the shared words themselves
    const j = await AI.json([{ role: 'system', content: 'You compare a passage with numbered verses. List the numbers of up to 3 verses that truly speak about the same idea. If none does, return an empty list. Reply only with JSON: {"pick":[numbers]}' }, { role: 'user', content: `Passage: ${text.slice(0, 900)}\n\nVerses:\n${cand.map((v, i) => `${i + 1}. ${v.translation.slice(0, 260)}`).join('\n')}` }], 60);
    if (Array.isArray(j.pick)) { const p = j.pick.map(n => cand[Math.round(+n) - 1]).filter(Boolean); if (p.length) good = [...new Set([cand[0], ...p])].sort((a, b) => b.score - a.score).slice(0, 3); }
  } catch { }
  const pick = good.map(v => ({ v, why: v.shared.length ? 'Matched on: ' + v.shared.join(', ') : 'Matched on its theme' }));
  return pick;
}
/** What free, open pages say about a question or a phrase. Google does not let other apps read its results, so its page is only linked. */
async function webSays(q) {
  const hi = /[\u0900-\u097F]/.test(q), bare = q.replace(/^(?:who|what|when|where|why|how) (?:is|was|are|were|do|does|did|said) |^(?:the )?(?:meaning|definition) of |^tell me about |^the phrase /i, '').replace(/[?"]/g, '').trim(), said = /^who said|quote|phrase/i.test(q) || bare.split(/\s+/).length > 3;
  const ask = async (site, p) => (await (await fetch(`https://${site}/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', origin: '*', ...p }), { signal: AbortSignal.timeout(9000) })).json()).query, plain = t => t.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const [w, exact, quote] = await Promise.all([wiki(bare, hi ? 'hi' : 'en', 3), said ? ask((hi ? 'hi' : 'en') + '.wikipedia.org', { list: 'search', srsearch: `"${bare}"`, srlimit: '2' }).then(r => r.search).catch(() => []) : [], said ? ask((hi ? 'hi' : 'en') + '.wikiquote.org', { list: 'search', srsearch: `"${bare}"`, srlimit: '3' }).then(r => r.search).catch(() => []) : []]);
  const out = [], from = [], close = w && cover1(bare, w.title + ' ' + w.text) >= .5; if (close && !(said && exact[0])) { out.push(w.text); from.push(['Wikipedia: ' + w.title, `https://${hi ? 'hi' : 'en'}.wikipedia.org/wiki/${encodeURIComponent(w.title)}`]); }
  for (const x of exact.slice(0, 1)) { out.push(`Wikipedia has these words on its page about ${x.title}: ${plain(x.snippet)}.`); from.push(['Wikipedia: ' + x.title, `https://${hi ? 'hi' : 'en'}.wikipedia.org/wiki/${encodeURIComponent(x.title)}`]); }
  for (const x of quote.slice(0, 1)) { out.push(`Wikiquote has it under ${x.title}: ${plain(x.snippet)}.`); from.push(['Wikiquote: ' + x.title, `https://${hi ? 'hi' : 'en'}.wikiquote.org/wiki/${encodeURIComponent(x.title)}`]); }
  return { text: out.join(' '), from };
}
/** A short summary to read aloud. Google itself does not let pages read its results. */
async function wiki(q, lang, n = 2) {
  try { const u = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: q.slice(0, 200), gsrlimit: '1', prop: 'extracts', exintro: '1', explaintext: '1', exsentences: String(n), format: 'json', origin: '*' }), j = await (await fetch(u, { signal: AbortSignal.timeout(9000) })).json(), p = Object.values(j.query?.pages || {})[0]; return p?.extract ? { title: p.title, text: p.extract.replace(/\s*\([^)]*\)/g, '').trim() } : null; } catch { return null; }
}
