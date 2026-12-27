'use strict';
/* Where a recording really is. In many MP3 files Chrome lands up to half a minute away from the place it was asked for, while its clock shows the asked time.
   The table of such a file tells exactly how far off every jump is, so words and sound stay together. */
const Clock = (() => {
  const P = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'), of = new Map();
  const shift = (m, u) => m && u > 0 ? m.d[Math.max(0, Math.min(99, Math.floor(u / m.n * 100)))] : 0;
  /** The time to ask Chrome for, so that the sound of moment v is heard. */
  function aim(m, v) { if (!m || v <= 0) return v; const s = m.n / 100; let best = v, off = 1e9; for (let i = 0; i < 100; i++) { const u = Math.max(i * s + .02, Math.min((i + 1) * s - .05, v - m.d[i])), e = Math.abs(u + m.d[i] - v); if (e < off - .01) { off = e; best = u; } } return best; }
  for (const a of AUS) { const s = { map: null, off: 0, u: 0 }; of.set(a, s); a.addEventListener('emptied', () => { s.off = s.u = 0; }); Object.defineProperty(a, 'currentTime', { configurable: true, get() { return Math.max(0, P.get.call(a) + s.off); }, set(v) { s.u = aim(s.map, v); s.off = shift(s.map, s.u); P.set.call(a, s.u); } }); }
  const use = (a, m) => { const s = of.get(a); s.map = m?.d ? m : null; s.off = shift(s.map, s.u); };
  /** Finds the table of a recording: from the file itself, from what was kept, or from the laptop. */
  async function load1(a, b, f, src, same) {
    use(a, null); if (!/\.mp3$/i.test(f.path) || src === 'saved') return; const key = 'clock/' + f.path, got = await idb('kv', 'readonly', s => s.get(key)).catch(() => null); if (!same()) return; if (got) return use(a, got);
    const keep = async m => { await idb('kv', 'readwrite', s => s.put(m, key)).catch(() => { }); if (same()) use(a, m); };
    if (f.get) { const work = (async () => keep(await Small.clock(await f.get()) || { none: 1 }))().catch(() => { }); return Promise.race([work, new Promise(r => setTimeout(r, 2500))]); }
    if (b.online !== 'Osho World' || !(Lap.info || PC)) return;
    (async () => { for (let n = 0; n < 40 && same(); n++) { const j = await Lap.call('api/clock', { body: { osho: f.path } }); if (j.clock) return keep(j.clock); await new Promise(r => setTimeout(r, 4000)); } })().catch(() => { });
  }
  /** The same talk when it is already saved in the folder: it starts at once, works offline and is exact. */
  function twin(b, i) { if (b.online !== 'Osho World') return null; const to = Shrink.place(decodeURIComponent(b.parts[i].f.path.split('/').pop())); if (to.tags.ARTIST !== 'Osho') return null; for (const x of books) if (x.kind === 'audio') for (const p of x.parts) if (p.f.path === to.path) return p; return null; }
  return { load: load1, twin, aim, shift, map: a => of.get(a)?.map, raw: a => P.get.call(a) };
})();

/* ---------- who is doing the work, and how big it was and is ---------- */
const Work = (() => {
  const mb = n => n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : n < 1e9 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB' : (n / 1e9).toFixed(2) + ' GB', me = () => PC ? 'this laptop' : Math.min(screen.width, screen.height) < 600 ? 'this phone' : 'this tablet';
  const sizes = (was, now, going) => was && now ? `${mb(was)} \u2192 ${mb(now)}${going ? ' so far' : was > now * 1.05 ? `, ${Math.round((1 - now / was) * 100)}% smaller` : ''}` : was ? `${mb(was)} now` : now ? `${mb(now)}${going ? ' so far' : ''}` : '';
  /** The small line under a job. */
  const line = (who, was, now, going = true) => el('small', { className: 'dim work', textContent: [`${going ? 'On' : 'Made on'} ${who}`, sizes(was, now, going)].filter(Boolean).join(' \u00b7 ') });
  function done(name, who, was, now) { if (!now) return; store('workDone', [{ name, who, was: was || 0, now, at: Date.now() }, ...load('workDone', []).filter(x => x.name !== name)].slice(0, 8)); paint(); }
  function paint() { const c = $('workDone'); if (!c) return; const l = load('workDone', []); c.replaceChildren(); if (!l.length) return; c.append(el('details', {}, el('summary', { textContent: `Finished lately, ${l.length}` }), ...l.map(x => el('div', { className: 'hit' }, el('span', { textContent: x.name }), el('br'), line(x.who, x.was, x.now, false))), row(btn('Clear this list', () => { store('workDone', []); paint(); })))); }
  setTimeout(() => { const c = el('div', { id: 'workDone' }); ($('making2') || $('making')).after(c); paint(); }, 50);
  return { line, done, me, mb, sizes, paint };
})();
