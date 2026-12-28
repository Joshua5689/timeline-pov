'use strict';
// Matches GPS points to real roads (a Viterbi search over a road graph).
const fs = require('fs');
const path = require('path');
const { decode } = require('./mvt');
const { roadsOf, CLASSES } = require('./roads');
const { hypot, floor, round, min, max } = Math;
// Cost per metre by road class: main roads are preferred when the GPS leaves a choice.
const COST = [2.2, 1.5, 1.15, 1, 0.9, 0.8, 0.75];
const key = (x, y) => (x + 5e6) * 1e7 + (y + 5e6);
const push = (map, k, v) => (map.has(k) ? map.get(k).push(v) : map.set(k, [v]));

function project(px, py, ax, ay, bx, by) {
  const [dx, dy] = [bx - ax, by - ay];
  const l = dx * dx + dy * dy;
  const t = l ? max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return [hypot(px - ax - dx * t, py - ay - dy * t), t];
}
function eachCell(a, b, size, pad, f) {
  for (let x = floor((min(a[0], b[0]) - pad) / size); x <= (max(a[0], b[0]) + pad) / size; x++)
    for (let y = floor((min(a[1], b[1]) - pad) / size); y <= (max(a[1], b[1]) + pad) / size; y++) f(key(x, y));
}

class RoadGraph {
  // cache (optional): a Map that keeps roads per tile between graphs that share a geo.
  constructor(geo, tiles, dir, points, cache = new Map()) {
    const near = new Set();
    for (const p of points) for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) near.add(key(floor(p[0] / 400) + u, floor(p[1] / 400) + v));
    const roads = [];
    for (const [tx, ty] of tiles) {
      const id = `${tx}_${ty}`;
      if (!cache.has(id)) {
        const b = fs.readFileSync(path.join(dir, `${id}.pbf`));
        cache.set(id, b.length ? roadsOf(geo, tx, ty, decode(b)) : []);
      }
      for (const r of cache.get(id))
        if (CLASSES.indexOf(r.c) > 1 || r.g.some((p) => near.has(key(floor(p[0] / 400), floor(p[1] / 400))))) roads.push(r);
    }
    const segs = [];
    const cells = new Map();
    for (const r of roads)
      for (let i = 1; i < r.g.length; i++) {
        const s = { r, a: r.g[i - 1], b: r.g[i], cuts: [] };
        segs.push(s);
        eachCell(s.a, s.b, 40, 3, (k) => push(cells, k, s));
      }
    // Split a road where another one ends on it, so junctions connect.
    for (const r of roads)
      for (const p of [r.g[0], r.g.at(-1)])
        for (const s of cells.get(key(floor(p[0] / 40), floor(p[1] / 40))) || []) {
          const [d, t] = project(...p, ...s.a, ...s.b);
          if (d < 2.5 && t > 0 && t < 1) s.cuts.push([t, p]);
        }
    this.nodes = [];
    this.out = [];
    this.edges = [];
    this.index = new Map();
    this.nodeCells = new Map();
    for (const s of segs) {
      const stops = [[0, s.a], ...s.cuts.sort((a, b) => a[0] - b[0]), [1, s.b]];
      const { r } = s;
      const a = CLASSES.indexOf(r.c) | (r.ramp ? 8 : 0) | (r.br === 'bridge' ? 16 : 0) | (r.br === 'tunnel' ? 32 : 0) | (r.ow ? 64 : 0);
      for (let i = 1; i < stops.length; i++) {
        const u = this.node(stops[i - 1][1]);
        const v = this.node(stops[i][1]);
        if (u === v) continue;
        if (r.ow !== -1) this.edge(u, v, a);
        if (r.ow !== 1) this.edge(v, u, a);
      }
    }
    const n = this.nodes.length;
    this.dist = new Float64Array(n);
    this.prev = new Int32Array(n);
    this.seen = new Int32Array(n);
    this.stamp = 0;
  }
  node(p) {
    const [x, y] = [round(p[0] / 2), round(p[1] / 2)];
    let best = -1;
    let bd = 2.5;
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++)
        for (const i of this.nodeCells.get(key(x + u, y + v)) || []) {
          const d = hypot(this.nodes[i][0] - p[0], this.nodes[i][1] - p[1]);
          if (d < bd) [bd, best] = [d, i];
        }
    if (best >= 0) return best;
    this.nodes.push(p);
    this.out.push([]);
    push(this.nodeCells, key(x, y), this.nodes.length - 1);
    return this.nodes.length - 1;
  }
  edge(u, v, a) {
    const [p, q] = [this.nodes[u], this.nodes[v]];
    const id = this.edges.length;
    const l = hypot(p[0] - q[0], p[1] - q[1]);
    this.edges.push({ u, v, a, l, cost: l * COST[a & 7] });
    this.out[u].push(id);
    eachCell(p, q, 120, 55, (k) => push(this.index, k, id));
  }
  candidates(p, reach, count) {
    const list = [];
    for (const e of this.index.get(key(floor(p[0] / 120), floor(p[1] / 120))) || []) {
      const { u, v } = this.edges[e];
      const [d, t] = project(...p, ...this.nodes[u], ...this.nodes[v]);
      if (d < reach) list.push({ e, d, t });
    }
    return list.sort((a, b) => a.d - b.d).slice(0, count);
  }
  // Dijkstra, stopping once every target node is settled.
  search(from, limit, targets) {
    const { dist, prev, seen, edges, out } = this;
    const stamp = ++this.stamp;
    const heap = [[0, from]];
    const left = new Set(targets);
    dist[from] = 0;
    prev[from] = -1;
    seen[from] = stamp;
    while (heap.length) {
      const [d, u] = heap[0];
      const last = heap.pop();
      if (heap.length) {
        let i = 0;
        for (;;) {
          let j = 2 * i + 1;
          if (j >= heap.length) break;
          if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++;
          if (heap[j][0] >= last[0]) break;
          heap[i] = heap[j];
          i = j;
        }
        heap[i] = last;
      }
      if (d > dist[u]) continue;
      if (d > limit || (left.delete(u) && !left.size)) break;
      for (const e of out[u]) {
        const { v, cost } = edges[e];
        const nd = d + cost;
        if (seen[v] === stamp && nd >= dist[v]) continue;
        seen[v] = stamp;
        dist[v] = nd;
        prev[v] = e;
        let i = heap.length;
        const item = [nd, v];
        heap.push(item);
        while (i) {
          const j = (i - 1) >> 1;
          if (heap[j][0] <= nd) break;
          heap[i] = heap[j];
          i = j;
        }
        heap[i] = item;
      }
    }
  }
  reached(n) {
    return this.seen[n] === this.stamp;
  }
  trail(n) {
    const list = [];
    for (let u = n; this.prev[u] !== -1; u = this.edges[this.prev[u]].u) list.push(this.prev[u]);
    return list.reverse();
  }
}

function matchOnce(g, input) {
  const found = input.map((p) => ({ p, c: g.candidates(p.xy, p.raw ? 45 : 55, p.raw ? 10 : 7) })).filter((f) => f.c.length);
  if (found.length < 2) return null;
  const miss = (p, c) => (c.d * c.d) / (p.raw ? 50 : 300);
  let states = found[0].c.map((c) => ({ c, score: miss(found[0].p, c), back: null, via: null }));
  for (let i = 1; i < found.length; i++) {
    const { p, c: cands } = found[i];
    const q = found[i - 1].p;
    const chord = hypot(p.xy[0] - q.xy[0], p.xy[1] - q.xy[1]);
    const next = cands.map((c) => ({ c, score: Infinity, back: null, via: null }));
    const alive = states.sort((a, b) => a.score - b.score).slice(0, chord > 1500 ? 5 : 10);
    const targets = next.map((s) => g.edges[s.c.e].u);
    for (const s of alive) {
      const ea = g.edges[s.c.e];
      g.search(ea.v, chord * 2.2 + 900, targets);
      for (const n of next) {
        const eb = g.edges[n.c.e];
        const same = ea === eb && n.c.t >= s.c.t;
        if (!same && !g.reached(eb.u)) continue;
        const cost = same ? ea.cost * (n.c.t - s.c.t) : ea.cost * (1 - s.c.t) + g.dist[eb.u] + eb.cost * n.c.t;
        const score = s.score + miss(p, n.c) + max(0, cost - 0.75 * chord) / 15;
        if (score < n.score) Object.assign(n, { score, back: s, via: same ? 'same' : g.trail(eb.u) });
      }
    }
    // No road connection found: jump, and carry on from the best state so far.
    if (next.every((n) => n.score === Infinity)) for (const n of next) Object.assign(n, { score: alive[0].score + 300 + miss(p, n.c), back: alive[0], via: 'jump' });
    states = next.filter((n) => n.score < Infinity);
  }
  let s = states.reduce((a, b) => (a.score < b.score ? a : b));
  const chain = [];
  for (; s; s = s.back) chain.unshift(s);
  const route = [];
  const marks = [];
  let len = 0;
  const add = ([x, z], a) => {
    const l = route.at(-1);
    if (l) {
      const d = hypot(x - l.x, z - l.z);
      if (d < 0.05) return;
      len += d;
    }
    route.push({ x, z, d: len, a });
  };
  chain.forEach((n, i) => {
    const e = g.edges[n.c.e];
    if (Array.isArray(n.via)) {
      const from = g.edges[chain[i - 1].c.e];
      add(g.nodes[from.v], from.a);
      for (const id of n.via) add(g.nodes[g.edges[id].v], g.edges[id].a);
    }
    const [u, v] = [g.nodes[e.u], g.nodes[e.v]];
    add([u[0] + (v[0] - u[0]) * n.c.t, u[1] + (v[1] - u[1]) * n.c.t], e.a);
    marks.push({ t: found[i].p.t, d: len, v: found[i].p.v ?? -1, raw: !!found[i].p.raw, off: n.c.d });
  });
  return { path: route, marks, len, jumps: chain.filter((n) => n.via === 'jump').length, used: found.map((f) => f.p) };
}

// Index of the hop with the most impossible detour or speed, or -1.
function worstHop(m) {
  let worst = 0;
  let at = -1;
  for (let i = 1; i < m.marks.length; i++) {
    const l = m.marks[i].d - m.marks[i - 1].d;
    const dt = max(5, m.marks[i].t - m.marks[i - 1].t);
    const c = hypot(m.used[i].xy[0] - m.used[i - 1].xy[0], m.used[i].xy[1] - m.used[i - 1].xy[1]);
    const fast = l / dt > 45 && m.used[i].raw && m.used[i - 1].raw ? l - c + 200 : 0;
    const bad = max(l - 2 * c - 500, fast);
    if (bad > worst) [worst, at] = [bad, i];
  }
  return at;
}

function matchDrive(drive, geo, tiles, dir, cache) {
  const input = [];
  for (const p of drive.points) {
    const xy = geo.project(...p.ll);
    const l = input.at(-1);
    if (!l || hypot(xy[0] - l.xy[0], xy[1] - l.xy[1]) > 40) input.push({ ...p, t: (p.t - drive.start) / 1000, xy });
  }
  const g = new RoadGraph(geo, tiles, dir, input.map((p) => p.xy), cache);
  let best = matchOnce(g, input);
  // A stray point can force a long detour. Drop it when that clearly shortens the trip.
  for (let round_ = 0; best && round_ < 14 && best.used.length > 5; round_++) {
    const at = worstHop(best);
    if (at < 0) break;
    let shorter = null;
    for (const j of [at - 1, at, at + 1, at - 2]) {
      if (j <= 0 || j >= best.used.length - 1) continue;
      const m = matchOnce(g, best.used.filter((_, i) => i !== j));
      if (m && (!shorter || m.len < shorter.len)) shorter = m;
    }
    if (!shorter || shorter.len > best.len - 300) break;
    best = shorter;
  }
  return best;
}

module.exports = { matchDrive, RoadGraph };
