'use strict';
// Builds the bird's-eye map: every trip and visited area, day by day.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { decode } = require('./mvt');
const { createGeo, tileOf, ZOOM } = require('./geo');
const { tilesFor, tilesAlong, download } = require('./tiles');
const { metres } = require('./timeline');
const { simplify } = require('./simplify');
const DAY = 864e5;
const MAX_BASE_TILES = 150;
const NEAR_HOME = 'Near home';

const dayOf = (t, offset) => Math.floor((t + offset * 60000) / DAY);

// Flat map in metres (Mercator, true to scale at the middle latitude).
function mercator(lat0, lon0) {
  const k = 40075016.686 * Math.cos((lat0 * Math.PI) / 180);
  const x = (lon) => (lon + 180) / 360;
  const y = (lat) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  const [x0, y0] = [x(lon0), y(lat0)];
  return {
    of: ([lat, lon]) => [(x(lon) - x0) * k, (y(lat) - y0) * k],
    fromTile: (zoom, tx, ty, u, v) => [((tx + u) / 2 ** zoom - x0) * k, ((ty + v) / 2 ** zoom - y0) * k],
  };
}

function bounds(points) {
  const b = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [a, o] of points) {
    b[0] = Math.min(b[0], a);
    b[1] = Math.max(b[1], a);
    b[2] = Math.min(b[2], o);
    b[3] = Math.max(b[3], o);
  }
  return b;
}

async function matchAll(drives, dir, log) {
  const groups = new Map();
  drives.forEach((d, key) => {
    const [lat, lon] = d.points[d.points.length >> 1].ll.map(Math.round);
    const id = `${lat},${lon}`;
    if (!groups.has(id)) groups.set(id, { lat, lon, drives: [] });
    groups.get(id).drives.push({ ...d, key });
  });
  const count = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2), Math.ceil(drives.length / 8)));
  const out = [];
  await Promise.all(
    Array.from({ length: count }, (_, w) => {
      const share = [...groups.values()].map((g) => ({ ...g, drives: g.drives.filter((_, i) => i % count === w) }));
      return new Promise((resolve, reject) => {
        const worker = new Worker(path.join(__dirname, 'match-worker.js'), { workerData: { groups: share, dir } });
        worker.on('message', (m) => {
          out[m.key] = m;
          const done = Object.keys(out).length;
          if (done % 50 === 0 || done === drives.length) log(`  drives matched ${done}/${drives.length}`);
        });
        worker.on('error', reject);
        worker.on('exit', (code) => (code ? reject(new Error(`Matching stopped (code ${code})`)) : resolve()));
      });
    }),
  );
  return out;
}

// Removes hidden places from a track. The gap splits it into separate pieces.
function cut(track, isHidden) {
  const parts = [[]];
  let last = null; // the latest visible spot, so a piece reaches the edge of the circle
  const visit = (p, corner) => {
    const part = parts.at(-1);
    if (isHidden(p)) {
      if (part.length) {
        if (last && last !== part.at(-1)) part.push(last);
        parts.push([]);
      }
      last = null;
      return;
    }
    if (corner || !part.length) part.push(p);
    last = p;
  };
  track.forEach((p, i) => {
    const q = track[i - 1];
    // Check along the line too, because a simplified line can cross a circle between points.
    const n = q ? Math.min(4000, Math.ceil(Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) / 0.0005)) : 0;
    for (let j = 1; j < n; j++) visit([q[0] + ((p[0] - q[0]) * j) / n, q[1] + ((p[1] - q[1]) * j) / n], false);
    visit(p, true);
  });
  return parts.filter((l) => l.length > 1);
}

async function baseMap(box, merc, cacheRoot, log) {
  const corners = [[box[0], box[2]], [box[1], box[3]]];
  const pad = Math.max(0.15, (box[1] - box[0]) * 0.5, (box[3] - box[2]) * 0.5);
  let zoom = 11;
  const list = () => tilesFor(corners.map(([a, o]) => [Math.max(-84, Math.min(84, a)), o]), Math.min(pad, 20), zoom).filter(([x, y]) => x >= 0 && y >= 0 && x < 2 ** zoom && y < 2 ** zoom);
  while (zoom > 2 && list().length > MAX_BASE_TILES) zoom--;
  const dir = path.join(cacheRoot, `tiles-${zoom}`);
  await download(list(), dir, log, zoom);
  const f = 2 ** (11 - zoom);
  const water = [];
  const roads = [];
  const flat = (l) => l.flatMap((p) => p.map(Math.round));
  for (const [x, y] of list()) {
    const b = fs.readFileSync(path.join(dir, `${x}_${y}.pbf`));
    if (!b.length) continue;
    const layers = decode(b);
    const line = (g) => g.map((p) => merc.fromTile(zoom, x, y, p[0], p[1]));
    for (const w of layers.water || [])
      if (w.ty === 3)
        for (const g of w.G) {
          const q = line(g);
          let area = 0;
          for (let i = 0, j = q.length - 1; i < q.length; j = i++) area += q[j][0] * q[i][1] - q[i][0] * q[j][1];
          if (Math.abs(area / 2) > 4e4 * f * f) water.push(flat(simplify([...q, q[0]], 45 * f)));
        }
    for (const w of layers.transportation || [])
      if (w.ty === 2 && /^(motorway|trunk|primary)$/.test(w.T.class) && !w.T.ramp)
        for (const g of w.G) roads.push([w.T.class === 'primary' ? 0 : 1, ...flat(simplify(line(g), 30 * f))]);
  }
  return { water, roads };
}

// Finds the nearest named district for a point, using detailed tiles.
function placeFinder(dir) {
  const tiles = new Map();
  const places = (x, y) => {
    const id = `${x}_${y}`;
    if (!tiles.has(id)) {
      const file = path.join(dir, `${id}.pbf`);
      const b = fs.existsSync(file) ? fs.readFileSync(file) : '';
      const list = [];
      if (b.length)
        for (const w of decode(b).place || [])
          if (/suburb|quarter|neighbourhood|town|village|city/.test(w.T.class)) {
            const [u, v] = w.G[0][0];
            const n = 2 ** ZOOM;
            const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + v)) / n))) * 180) / Math.PI;
            list.push({ name: w.T['name:en'] || w.T.name_en || w.T['name:latin'] || w.T.name, ll: [lat, ((x + u) / n) * 360 - 180], kind: w.T.class });
          }
      tiles.set(id, list);
    }
    return tiles.get(id);
  };
  const weight = { suburb: 0.8, town: 0.7, quarter: 1, village: 1, neighbourhood: 1.35, city: 1 };
  return (ll) => {
    const geo = createGeo(...ll);
    const [x, y] = tileOf(...ll);
    let best = 3500;
    let name = null;
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++)
        for (const p of places(x + u, y + v)) {
          const d = Math.hypot(...geo.project(...p.ll)) * (weight[p.kind] || 1);
          if (p.name && d < best) [best, name] = [d, p.name];
        }
    return name;
  };
}

// Every district name in use around a place, because the one next door gives it away too.
function namesAround(find, ll) {
  const geo = createGeo(...ll);
  const names = [find(ll)];
  for (const r of [500, 1000]) for (let a = 0; a < 12; a++) names.push(find(geo.unproject(r * Math.cos((a * Math.PI) / 6), r * Math.sin((a * Math.PI) / 6))));
  return [...new Set(names)].filter(Boolean);
}

// isHidden: true for a point in a hidden circle.
// hideNames: district names that would give a hidden place away, and what to write instead.
async function buildMap({ drives, moves, visits }, { isHidden, hideNames = new Map(), cacheRoot, log = () => {} }) {
  const all = [...drives, ...moves, ...visits];
  if (!all.length) throw new Error('There are no trips or visits in this period.');
  const first = Math.min(...all.map((a) => dayOf(a.start, a.offset)));
  const count = Math.max(...all.map((a) => dayOf(a.start, a.offset))) - first + 1;
  const dir = path.join(cacheRoot, 'tiles');
  const seen = visits.filter((v) => !isHidden(v.ll));
  const need = new Map();
  const add = (points) => tilesAlong(points).forEach((t) => need.set(t.join(), t));
  drives.forEach((d) => add(d.points.map((p) => p.ll)));
  seen.forEach((v) => add([v.ll]));
  log(`Map: ${drives.length} drives and ${seen.length} visits over ${count} days`);
  await download([...need.values()], dir, log);
  const matched = drives.length ? await matchAll(drives, dir, log) : [];

  const days = Array.from({ length: count }, () => ({ t: [], v: [], k: 0 }));
  const trips = [
    ...drives.map((d, i) => ({ d, mode: 0, track: matched[i].track, km: matched[i].km })),
    ...moves.map((d) => ({ d, mode: 1, track: d.points.map((p) => p.ll), km: 0 })),
  ].sort((a, b) => a.d.start - b.d.start);
  for (const t of trips) t.parts = cut(t.track, isHidden);
  const shown = [...trips.flatMap((t) => t.parts.flat()), ...seen.map((v) => v.ll)];
  if (!shown.length) throw new Error('Nothing is left to show after hiding home.');
  const box = bounds(shown);
  const merc = mercator((box[0] + box[1]) / 2, (box[2] + box[3]) / 2);
  for (const { d, mode, parts, km } of trips) {
    const day = days[dayOf(d.start, d.offset) - first];
    for (const p of parts) day.t.push([mode, ...p.flatMap((ll) => merc.of(ll).map(Math.round))]);
    day.k = +(day.k + km).toFixed(1);
  }

  const find = placeFinder(dir);
  const areas = [];
  for (const v of seen) {
    const found = find(v.ll);
    const name = hideNames.get(found) || found || 'Open country';
    const day = dayOf(v.start, v.offset) - first;
    const hours = Math.max(0, (v.end - v.start) / 36e5);
    const w = Math.max(hours, 0.1);
    const [x, z] = merc.of(v.ll);
    // The same name can exist in two cities, and unnamed places can be anywhere.
    const reach = found ? 15000 : 4000;
    let a = areas.find((o) => o.n === name && metres(o.ll, v.ll) < reach);
    if (!a) areas.push((a = { n: name, ll: v.ll, x: 0, z: 0, w: 0, f: day, id: areas.length }));
    a.x += x * w;
    a.z += z * w;
    a.w += w;
    a.f = Math.min(a.f, day);
    days[day].v.push([a.id, +hours.toFixed(1)]);
  }
  const base = await baseMap(box, merc, cacheRoot, log);
  return {
    first: new Date(first * DAY).toISOString().slice(0, 10),
    days,
    areas: areas.map((a) => ({ n: a.n, x: Math.round(a.x / a.w / 50) * 50, z: Math.round(a.z / a.w / 50) * 50, f: a.f })),
    ...base,
  };
}

module.exports = { buildMap, placeFinder, namesAround, cut, mercator, dayOf, NEAR_HOME };
