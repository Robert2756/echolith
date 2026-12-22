// Echolith Klangkern. Läuft im AudioWorklet, notfalls im Hauptthread, und in Node (Tests). Kein Web Audio nötig.
const U = 0.05, KN = 6; // Länge einer Einheit (s), Nachbarn je Einheit
const E_ = {
  m2f: m => 440 * 2 ** ((m - 69) / 12), f2m: f => 69 + 12 * Math.log2(f / 440), cl: (x, a, b) => x < a ? a : x > b ? b : x, rnd: () => Math.random() * 2 - 1
};
// Regler einer Klangwelt. Der Spieler sieht sie nie, er wechselt nur die Welt.
const P0 = { size: .3, dens: 5, irr: .5, jump: .4, spread: .2, shape: .5, shv: .1, rev: .1, bright: 10, str: .2, dec: 3, wet: .4, room: .7, shim: .1, width: .7, vol: 1 };
class EchoCore {
  constructor(sr) {
    this.sr = sr; this.Ls = new Map(); this.V = new Map(); this.G = []; this.ev = []; this.notes = []; this.o1 = 1; this.lr = 0; this.p = { ...P0 }; this.q = { ...P0 }; this.tk = '';
    this.K = new Float32Array(128); // Summe aller Einzelkörner, die Wolken laufen getrennt
    this.dry = [new Float32Array(128), new Float32Array(128)]; this.sIn = new Float32Array(128); this.rIn = [new Float32Array(128), new Float32Array(128)];
    this.S = Array.from({ length: 6 }, (_, i) => ({ b: new Float32Array(4096), w: 0, d: 200, t: 200, z: 0, e: 0, pan: i / 5 * 1.4 - .7 }));
    const L = [1423, 1777, 2137, 2557, 2909, 3307, 3701, 4177].map(n => Math.round(n * sr / 44100)); this.F = L.map((n, i) => ({ b: new Float32Array(8192), w: 0, n, z: 0, ph: i * .8 }));
    this.A = [[225, 341], [277, 419]].map(c => c.map(n => ({ b: new Float32Array(1024), w: 0, n: Math.round(n * sr / 44100) })));
    this.sh = { b: new Float32Array(8192), w: 0, p: 0, z: 0 }; this.H = [new Float32Array(sr * 60 | 0), new Float32Array(sr * 60 | 0)]; this.hw = 0; this.hn = 0; this.dc = [0, 0, 0, 0]; this.gain = 1; this.t = 0; this.tune();
  }
  layer(id) { // jede Ebene hat ihr eigenes Sample, ein Einzelkorn und beliebig viele Wolken
    let L = this.Ls.get(id); if (!L) this.Ls.set(id, L = { id, gens: [], act: 0, notes: [], user: .25, reach: .04, gap: 0, vol: 1, g: 1, tr: 1, kvol: 1, kg: 1, ktr: 1, rd: { on: 0, hand: 0, mode: 0, len: .25, gap: 0, sp: 1, J: .5, jt: 0, P: 0, pos: 0, dir: 1, lev: 0, live: 0, i: 0, n: 1, xf: 1, xi: 1, st: 0, q: 0, cold: 0, rt: 1 } }); return L;
  }
  on(m) {
    if (m.l !== undefined) {
      if (m.del) { this.Ls.delete(m.l); this.G = this.G.filter(g => g.kid || g.L.id !== m.l); for (const [id, v] of this.V) if (v.l === m.l) this.V.delete(id); return; }
      const L = this.layer(m.l); for (const k of ['user', 'reach', 'gap', 'vol', 'tr', 'kvol', 'ktr']) if (m[k] !== undefined) L[k] = m[k];
      if (m.gens) { L.gens = m.gens; L.act = m.act; L.notes = m.notes || []; L.rd.live = 0; L.rd.lev = 0; this.G = this.G.filter(g => g.kid || g.L !== L); for (const v of this.V.values()) if (v.l === m.l) v.walk = -1; }
      if (m.rd) this.setRd(L, m.rd); this.tk = '';
    }
    if (m.world) this.q = { ...P0, ...m.world };
    if (m.v) { const seen = new Set(); for (const s of m.v) { seen.add(s.id); let v = this.V.get(s.id); if (!v) this.V.set(s.id, v = { lev: 0, next: 0, walk: -1 }); Object.assign(v, s); } for (const [id, v] of this.V) if (!seen.has(id)) v.on = 0; this.tune(); }
    if (m.kid && this.G.length < 180) { this.G.push({ x: m.kid.x, pos: m.kid.x.length * .24, r: 1, i: 0, n: m.kid.x.length * .7 | 0, a: .25, sh: 1, amp: m.kid.amp * E_.cl(this.lr / m.kid.rms * .6, 0, 1), pl: .7, pr: .7, f: 0, z1: 0, z2: 0, bp: 0, kid: 1 }); }
  }
  tune() { // Saiten schwingen nur auf Tönen, die in den klingenden Wolken vorkommen
    const a = new Set(); for (const v of this.V.values()) if (v.on) a.add(v.l); const k = [...a].sort().join(); if (!k || k === this.tk) return; this.tk = k; const Q = [...a].map(id => this.Ls.get(id)).filter(Boolean).map(L => L.notes.map(n => n + 12 * Math.log2(L.tr))), o = []; for (let i = 0; o.length < 6 && i < 6; i++) for (const q of Q) if (q[i] !== undefined && o.length < 6) o.push(q[i]);
    this.S.forEach((s, i) => { s.m = o[i]; if (s.m) s.t = E_.cl(this.sr / E_.m2f(s.m), 8, 4000); });
  }
  spawn(v) { // Wolke: jedes Korn behält seine Originaltonhöhe
    const L = this.Ls.get(v.l), g = L?.gens[L.act], p = this.p, R = Math.random; if (!g || this.G.length > 140) return; const N = g.f.length, dp = v.depth, half = L.reach / 2; // Spread: weiteste Entfernung vom Ursprung, 1 = ganzer Kreis
    const bu = ((Math.floor(v.pos * N) % N) + N) % N; let u = v.all ? R() * N | 0 : v.pos * N + (d => d * Math.abs(d) ** (1 - L.reach))(E_.rnd()) * half * N; u = Math.floor(u); u = ((u % N) + N) % N;
    let gg = g, gi = L.act, kind = 0; const from = u;
    if (R() < p.jump * (.35 + .9 * dp) * (1 - .7 * v.mv)) { const w = v.walk >= 0 && R() < .35 + .5 * dp ? v.walk : bu, near = []; for (let i = 0; i < KN; i++) { const q = g.nb[w * KN + i]; if (q < 0) continue; const o = L.gens[q >> 16]; if (!o) continue; let d = Math.abs((q & 65535) / o.f.length - v.pos) % 1; if (d > .5) d = 1 - d; if (v.all || d <= half) near.push(q); } const c = near.length ? near[R() * near.length | 0] : -1; if (c >= 0) { gi = c >> 16; u = c & 65535; gg = L.gens[gi] || g; kind = 1; v.walk = gi === L.act ? u : -1; } } else v.walk = -1;
    const X = gg.x, sr = this.sr, len = X.length, rt = L.tr, cut = Math.max(600, (gg.f[u] || 250) * p.bright) * rt, sz = E_.cl(L.user * (1 - .8 * v.mv) * (.85 + .3 * dp) * (1 + .25 * E_.rnd()), .012, 2.4);
    const n = Math.max(64, Math.min(sz * sr, (len - 8) / rt) | 0), span = n * rt; let st = (u + R()) * U * sr; if (st + span > len - 4) st = Math.max(2, len - 4 - span); const back = R() < p.rev;
    const sh = E_.cl(p.shape + E_.rnd() * p.shv, .015, .985), pan = E_.cl((v.px || 0) * .6 + E_.rnd() * p.width * (.3 + .7 * dp), -1, 1), ov = Math.max(1, p.dens * (1 - .5 * v.mv));
    this.G.push({ x: X, pos: back ? st + span : st, r: back ? -rt : rt, L, i: 0, n, a: sh, sh: sh < .2 || sh > .8 ? 2 : 1, amp: .42 * gg.g[u] / Math.sqrt(ov), pl: Math.cos((pan + 1) * Math.PI / 4), pr: Math.sin((pan + 1) * Math.PI / 4), f: Math.tan(Math.PI * E_.cl(cut, 80, sr * .42) / sr), z1: 0, z2: 0, bp: 0, v });
    this.ev.push([L.id, gi, st / len, span / len, n / sr, back ? 1 : 0, kind, from / N]);
    v.next = n / ov * (1 + p.irr * (-Math.log(R() + 1e-3) - 1)) + L.gap * sr;
  }
  // ---- Ein Korn: ein einzelner Lesekopf wiederholt ein Korn nahtlos. mode 0 steht, 1 vorwärts, 2 rückwärts, 3 springt ----
  setRd(L, m) { const r = L.rd; Object.assign(r, m); if (m.seek !== undefined) { const x = L.gens[L.act]?.x; if (x) { r.P = m.seek * x.length; r.moved = 1; r.jt = r.J * this.sr; } } }
  next(L, x, cold = 0) { // nächstes Korn ansetzen, phasenrichtig zum laufenden (WSOLA), damit nichts knackst und die Tonhöhe stimmt
    const r = L.rd, sr = this.sr, rt = L.ktr, len = x.length, w = q => ((q % len) + len) % len, dir = r.mode === 2 && !r.hand ? -1 : 1;
    if (!r.moved && !r.hand) { if (r.mode === 1) r.P = w(r.P + r.i * r.sp); if (r.mode === 2) r.P = w(r.P - r.i * r.sp); }
    if (r.mode === 3 && !r.hand && r.jt <= 0) { const g = L.gens[L.act], u = Math.min(g.f.length - 1, r.P / sr / U | 0), c = g.nb[u * KN + (Math.random() * KN | 0)]; const to = Math.random() < .6 && c >= 0 && c >> 16 === L.act ? c & 65535 : Math.random() * g.f.length | 0; this.ev.push([L.id, L.act, to / g.f.length, 0, 0, 0, 2, r.P / len]); r.P = to * U * sr; r.jt = r.J * sr; }
    r.moved = 0; const n = Math.max(200, Math.min(r.len * sr, len * .9 / rt)) | 0, xf = Math.min(.02 * sr, n / 3) | 0; let st = Math.floor(w(r.P));
    if (r.lev > .001 && r.live && !cold) { const D = Math.min(.011 * sr * Math.max(1, rt), len / 4) | 0, Z = Math.min(.016 * sr, len / 4) | 0, at = Math.floor(r.pos), sc = (o, h) => { let a = 0, e = 1e-9; for (let k = 0; k < Z; k += h) { const p = x[w(st + o + (k * rt | 0) * dir)]; a += p * x[w(at + (k * r.rt | 0) * r.dir)]; e += p * p; } return a / Math.sqrt(e); }; let b = 0, bs = sc(0, 6) * 1.02 + 1e-9; for (let o = -D; o <= D; o += 6) { const s = sc(o, 6); if (s > bs) { bs = s; b = o; } } const c = b; bs = -1e9; for (let o = c - 5; o <= c + 5; o++) { const s = sc(o, 1) * (o === c ? 1.0001 : 1); if (s > bs) { bs = s; b = o; } } st = w(st + b); }
    r.op = r.pos; r.od = r.dir; r.pos = st; r.dir = dir; r.st = st; r.i = 0; r.n = n; r.xf = xf; r.xi = r.live ? 0 : xf; r.live = 1; r.cold = cold; r.q = 0; r.ot = r.rt; r.rt = rt;
  }
  at(x, p, rt) { const c = p | 0; if (rt === 1) return x[c]; const n = x.length, t = p - c, a = x[c ? c - 1 : n - 1], b = x[c], d = x[c + 1 < n ? c + 1 : 0], e = x[c + 2 < n ? c + 2 : c + 2 - n]; return (((.5 * (e - a) + 1.5 * (b - d)) * t + a - 2.5 * b + 2 * d - .5 * e) * t + .5 * (d - a)) * t + b; }
  read(L, K, n, amp) {
    const r = L.rd, x = L.gens[L.act]?.x; if (!x || (!r.on && r.lev < .001)) { r.live = 0; r.lev = 0; r.q = 0; return; } const len = x.length, k = 1 - Math.exp(-1 / this.sr / .012); if (!r.live) { r.next = 1; this.next(L, x); }
    for (let s = 0; s < n; s++) {
      r.jt--; const gp = r.gap > 0; r.lev += ((r.on ? 1 : 0) - r.lev) * k;
      if (r.q > 0) { if (--r.q === 0 || r.moved) this.next(L, x, 1); else continue; } // Stille zwischen zwei Körnern, der Lesekopf wartet
      if (gp && r.i >= r.n) { r.q = Math.max(1, r.gap * this.sr | 0); continue; }
      if ((!gp && r.i >= r.n - r.xf) || (r.i > .025 * this.sr && r.xi >= r.xf && (r.moved || (!gp && r.mode === 3 && !r.hand && r.jt <= 0)))) this.next(L, x);
      let y = this.at(x, r.pos, r.rt); if (gp && r.n - r.i < r.xf) y *= Math.sin(1.5707963 * (r.n - r.i) / r.xf) ** 2; r.pos += r.dir * r.rt; if (r.pos >= len) r.pos -= len; else if (r.pos < 0) r.pos += len;
      if (r.xi < r.xf) { const e = Math.sin(1.5707963 * r.xi / r.xf) ** 2; y = y * e + (r.cold ? 0 : this.at(x, r.op, r.ot) * (1 - e)); r.op += r.od * r.ot; if (r.op >= len) r.op -= len; else if (r.op < 0) r.op += len; r.xi++; }
      r.i++; K[s] += y * r.lev * amp;
    }
  }
  view() { const o = {}; for (const L of this.Ls.values()) { const r = L.rd, l = L.gens[L.act]?.x.length || 1; o[L.id] = r.live ? [r.st / l, r.n * r.rt / l, r.i / r.n, r.dir, r.lev, r.P / l, r.n / this.sr, r.q > 0 ? 1 : 0] : null; } return o; }
  process(OL, OR, n) {
    const p = this.p, q = this.q, sr = this.sr, k = 1 - Math.exp(-n / sr / .5); for (const i in q) if (typeof q[i] === 'number') p[i] += (q[i] - p[i]) * k;
    const [DL, DR] = this.dry, S = this.sIn; DL.fill(0); DR.fill(0); S.fill(0);
    const W = this.W || (this.W = new Float32Array(128)); W.fill(0); const kg = 1 - Math.exp(-n / sr / .05); let nk = 0, nc = 0; const cs = new Set(); for (const L of this.Ls.values()) { L.g += (L.vol - L.g) * kg; L.kg += (L.kvol - L.kg) * kg; if (L.rd.on && L.kvol > .01) nk++; }
    for (const v of this.V.values()) if (v.on) cs.add(v.l); nc = cs.size; this.ng = (this.ng ?? 1) + (Math.max(1, nk + nc) ** -.35 - (this.ng ?? 1)) * kg; // mehr Ebenen, etwas mehr Luft je Ebene
    for (const [id, v] of this.V) { v.lev += ((v.on ? v.amp ?? 1 : 0) - v.lev) * (1 - Math.exp(-n / sr / (v.on ? .05 : .35))); if (!v.on && v.lev < .003) { this.V.delete(id); continue; } if (v.on) { v.next -= n; let c = 0; while (v.next <= 0 && c++ < 6) { const b = v.next; this.spawn(v); if (v.next <= b) v.next = 0; v.next = Math.max(sr * .004, v.next + b * 0); } } }
    for (let gi = this.G.length - 1; gi >= 0; gi--) {
      const g = this.G[gi], x = g.x, lv = g.v ? g.v.lev * g.L.g * this.ng : 1, A = g.amp * lv, f = g.f, kq = g.bp ? 1 / g.bp : 1.1, a1 = 1 / (1 + f * (f + kq)); let { pos, i, z1, z2 } = g; const m = Math.min(n, g.n - i), af = g.a * g.n, ar = g.n - af;
      for (let s = 0; s < m; s++, i++) {
        const c = pos | 0, t = pos - c; if (c < 1 || c > x.length - 3) { pos += g.r; continue; }
        const y0 = x[c - 1], y1 = x[c], y2 = x[c + 1], y3 = x[c + 2], c1 = .5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - .5 * y3, c3 = .5 * (y3 - y0) + 1.5 * (y1 - y2); let y = ((c3 * t + c2) * t + c1) * t + y1; pos += g.r;
        let e = i < af ? Math.sin(1.5707963 * i / af) : Math.cos(1.5707963 * (i - af) / ar); e *= e; if (g.sh === 2) e *= e;
        if (f) { const v1 = a1 * (z1 + f * (y - z2)), v2 = z2 + f * v1; z1 = 2 * v1 - z1; z2 = 2 * v2 - z2; y = g.bp ? v1 * kq * 2.2 : v2; }
        y *= e * A; DL[s] += y * g.pl; DR[s] += y * g.pr; S[s] += y; if (!g.kid) W[s] += y;
      }
      g.pos = pos; g.i = i; g.z1 = z1; g.z2 = z2; if (i >= g.n) { this.G[gi] = this.G[this.G.length - 1]; this.G.pop(); }
    }
    let we = 0; for (let s = 0; s < n; s++) we += W[s] * W[s]; we = Math.sqrt(we / n); this.lr += (we - this.lr) * (1 - Math.exp(-n / sr / (we > this.lr ? .08 : .8))); // laufender Pegel nur der Wolken
    const K = this.K; K.fill(0); for (const L of this.Ls.values()) this.read(L, K, n, L.kg * this.ng); for (let s = 0; s < n; s++) { const a = Math.abs(K[s]) * .75, t = a > .7 ? .7 / a : 1; this.kl = (this.kl ?? 1) + (t - (this.kl ?? 1)) * (t < (this.kl ?? 1) ? .05 : .00008); K[s] *= this.kl; } // eigener Begrenzer: lautes Korn drückt die Wolken nicht weg
    this.o1 += ((nc ? 0 : 1) - this.o1) * (1 - Math.exp(-n / sr / .3));
    const [RL, RR] = this.rIn; for (let s = 0; s < n; s++) { RL[s] = DL[s]; RR[s] = DR[s]; }
    for (const c of this.S) { // mitschwingende Saiten in der Tonart
      let e = 0; const pl = Math.cos((c.pan + 1) * Math.PI / 4), pr = Math.sin((c.pan + 1) * Math.PI / 4), am = c.m ? p.str : 0; let { w, d, z } = c; const fb = Math.exp(-6.9 * d / sr / Math.max(.2, p.dec));
      for (let s = 0; s < n; s++) { d += (c.t - d) * .0006; let r = w - d + .5; if (r < 0) r += 4096; const ri = r | 0, fr = r - ri, o = c.b[ri & 4095] * (1 - fr) + c.b[ri + 1 & 4095] * fr; z = o * .72 + z * .28; c.b[w] = S[s] * am * .32 + z * fb; w = w + 1 & 4095; e += o * o; DL[s] += o * pl * .8; DR[s] += o * pr * .8; RL[s] += o * pl * .5; RR[s] += o * pr * .5; }
      c.w = w; c.d = d; c.z = z; c.e = Math.sqrt(e / n);
    }
    const F = this.F, wet = p.wet, shim = p.shim * (1 - this.o1), rg = .55 + .43 * E_.cl(p.room, 0, 1), sh = this.sh, o = this.fo || (this.fo = new Float64Array(8)), H = this.H, dc = this.dc, vo = p.vol;
    for (let s = 0; s < n; s++) {
      const kn = K[s] * .25; let a = RL[s] * vo + kn + sh.z * shim, b = RR[s] * vo + kn + sh.z * shim;
      for (const l of this.A[0]) { const d = l.b[l.w - l.n & 1023], y = d - .6 * a; l.b[l.w] = a + .6 * y; l.w = l.w + 1 & 1023; a = y; } for (const l of this.A[1]) { const d = l.b[l.w - l.n & 1023], y = d - .6 * b; l.b[l.w] = b + .6 * y; l.w = l.w + 1 & 1023; b = y; }
      let sum = 0; for (let i = 0; i < 8; i++) { const c = F[i]; let r = c.w - c.n - 14 - 12 * Math.sin(this.t * (.31 + i * .07) + c.ph); const ri = Math.floor(r), fr = r - ri, y = c.b[ri & 8191] * (1 - fr) + c.b[ri + 1 & 8191] * fr; c.z += (y - c.z) * .62; o[i] = c.z * rg; sum += o[i]; } this.t += 1 / sr;
      sum *= .25; let l = 0, r = 0; for (let i = 0; i < 8; i++) { const c = F[i]; c.b[c.w] = o[i] - sum + (i & 1 ? b : a) * .35; c.w = c.w + 1 & 8191; if (i & 1) r += i & 2 ? -o[i] : o[i]; else l += i & 2 ? -o[i] : o[i]; }
      sh.b[sh.w] = (l + r) * .3; sh.p += 1; if (sh.p >= 4096) sh.p -= 4096; let y = 0; for (let t = 0; t < 2; t++) { const ph = (sh.p + t * 2048) % 4096, e = Math.sin(Math.PI * ph / 4096); y += sh.b[sh.w - (4096 - ph) & 8191] * e * e; } sh.w = sh.w + 1 & 8191; sh.z = Math.tanh(y * .9); // Oktave im Hall
      const kd = K[s] * .5 * (1 - wet * .22); let xl = (DL[s] * (1 - wet * .45) * vo + kd + l * wet * 1.1) * 1.5, xr = (DR[s] * (1 - wet * .45) * vo + kd + r * wet * 1.1) * 1.5; const yl = xl - dc[0] + .9985 * dc[1], yr = xr - dc[2] + .9985 * dc[3]; dc[0] = xl; dc[1] = yl; dc[2] = xr; dc[3] = yr;
      const pk = Math.max(Math.abs(yl), Math.abs(yr)); const tg = pk > .8 ? .8 / pk : 1; this.gain += (tg - this.gain) * (tg < this.gain ? .02 : .00003); OL[s] = Math.tanh(yl * this.gain); OR[s] = Math.tanh(yr * this.gain); H[0][this.hw] = OL[s]; H[1][this.hw] = OR[s]; if (++this.hw >= H[0].length) this.hw = 0;
    }
    this.hn = Math.min(H[0].length, this.hn + n);
  }
  last(sec) { const n = Math.min(this.hn, sec * this.sr | 0), T = this.H[0].length; return this.H.map(h => { const o = new Float32Array(n); for (let i = 0, j = (this.hw - n + T) % T; i < n; i++, j = j + 1 === T ? 0 : j + 1) o[i] = h[j]; return o; }); }
}
globalThis.EchoCore = EchoCore;
if (typeof registerProcessor !== 'undefined') registerProcessor('echolith', class extends AudioWorkletProcessor {
  constructor() { super(); this.c = new EchoCore(sampleRate); this.k = 0; this.port.onmessage = ({ data: m }) => { if (m.rec !== undefined) { if (!m.rec && this.rb) { this.port.postMessage({ pcm: this.rb.map(x => x.slice(0, this.ri)), end: 1 }); } this.rb = m.rec ? [new Float32Array(8192), new Float32Array(8192)] : null; this.ri = 0; } else if (m.last) { const h = this.c.last(m.last); this.port.postMessage({ last: h, id: m.id }, h.map(x => x.buffer)); } else this.c.on(m); }; }
  process(_, out) { const o = out[0]; this.c.process(o[0], o[1] || o[0], o[0].length); if (this.rb) { this.rb[0].set(o[0], this.ri); this.rb[1].set(o[1] || o[0], this.ri); this.ri += o[0].length; if (this.ri >= 8192) { this.port.postMessage({ pcm: this.rb }, this.rb.map(x => x.buffer)); this.rb = [new Float32Array(8192), new Float32Array(8192)]; this.ri = 0; } } if (++this.k % 6 === 0) { this.port.postMessage({ ev: this.c.ev, s: this.c.S.map(s => s.e), r: this.c.view(), g: this.c.G.length }); this.c.ev = []; } return true; }
});
