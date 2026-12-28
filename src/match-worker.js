'use strict';
// Matches a share of the drives on its own thread and returns simplified lat/lon tracks.
const { parentPort, workerData } = require('worker_threads');
const { createGeo } = require('./geo');
const { tilesAlong } = require('./tiles');
const { matchDrive } = require('./match');
const { simplify } = require('./simplify');
const MAX_CACHED = 300; // tiles kept in memory per worker

const { groups, dir } = workerData;
for (const { lat, lon, drives } of groups) {
  const geo = createGeo(lat, lon);
  const cache = new Map();
  for (const d of drives) {
    // A match with a gap in it has an unreliable length, so keep the recorded distance then.
    if (cache.size > MAX_CACHED) cache.clear();
    const lls = d.points.map((p) => p.ll);
    const m = matchDrive(d, geo, tilesAlong(lls), dir, cache);
    // Without a road match, draw the GPS points as they are.
    const track = m ? simplify(m.path.map((p) => [p.x, p.z]), 12).map((p) => geo.unproject(...p)) : lls;
    parentPort.postMessage({ key: d.key, track, km: m && !m.jumps ? m.len / 1000 : d.km });
  }
}
