'use strict';
// Downloads OpenStreetMap vector tiles from OpenFreeMap and keeps them in a local cache.
const fs = require('fs');
const path = require('path');
const { tileOf, ZOOM } = require('./geo');
const HEADERS = { 'User-Agent': 'timeline-pov/0.2' };
const MAX_TILES = 3000;

function tilesFor(points, padDeg = 0.04, zoom = ZOOM) {
  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  const [x0, y0] = tileOf(Math.max(...lats) + padDeg, Math.min(...lons) - padDeg, zoom);
  const [x1, y1] = tileOf(Math.min(...lats) - padDeg, Math.max(...lons) + padDeg, zoom);
  const list = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) list.push([x, y]);
  return list;
}

// Tiles within one tile of a line through the points. Far fewer than the whole rectangle.
function tilesAlong(points) {
  const seen = new Map();
  points.forEach((p, i) => {
    const q = points[i + 1] || p;
    const n = Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])) / 0.01) || 1;
    for (let j = 0; j < n; j++) {
      const [x, y] = tileOf(p[0] + ((q[0] - p[0]) * j) / n, p[1] + ((q[1] - p[1]) * j) / n);
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) seen.set(`${x + u}_${y + v}`, [x + u, y + v]);
    }
  });
  return [...seen.values()];
}

async function download(list, dir, log = () => {}, zoom = ZOOM) {
  if (list.length > MAX_TILES)
    throw new Error(`This needs ${list.length} map tiles (limit ${MAX_TILES}). Pick a shorter drive or period.`);
  fs.mkdirSync(dir, { recursive: true });
  const file = ([x, y]) => path.join(dir, `${x}_${y}.pbf`);
  const todo = list.filter((t) => !fs.existsSync(file(t)));
  if (!todo.length) return;
  const info = await fetch('https://tiles.openfreemap.org/planet', { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!info.ok) throw new Error(`Map service answered ${info.status}`);
  const template = (await info.json()).tiles[0];
  let next = 0;
  let done = 0;
  const one = async (t) => {
    const url = template.replace('{z}', zoom).replace('{x}', t[0]).replace('{y}', t[1]);
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
        if (r.status !== 204 && !r.ok) throw new Error(`status ${r.status}`);
        fs.writeFileSync(file(t), Buffer.from(await r.arrayBuffer()));
        return;
      } catch (e) {
        if (attempt === 3) throw new Error(`Could not download map tile: ${e.message}`);
      }
    }
  };
  const worker = async () => {
    while (next < todo.length) {
      await one(todo[next++]);
      if (++done % 100 === 0 || done === todo.length) log(`  map tiles ${done}/${todo.length}`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

module.exports = { tilesFor, tilesAlong, download };
