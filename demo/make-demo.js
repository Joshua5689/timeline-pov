'use strict';
// Writes the made-up sample drive: nobody drove this. It follows public roads
// from Jean, Nevada to the Las Vegas Strip, with simulated GPS noise and speeds.
const fs = require('fs');
const path = require('path');
const { createGeo } = require('../src/geo');
const { tilesFor, download } = require('../src/tiles');
const { RoadGraph } = require('../src/match');
const STOPS = [[35.79, -115.318], [36.0, -115.19], [36.09, -115.183], [36.1147, -115.1728]];
const START = Date.parse('2026-03-14T18:05:00-07:00');
const SPEED = [4, 9, 12, 14, 16, 29, 30]; // m/s by road class

(async () => {
  const cache = path.join(__dirname, '..', 'cache', 'tiles');
  const geo = createGeo(36, -115.2);
  const tiles = tilesFor(STOPS);
  await download(tiles, cache, console.log);
  const g = new RoadGraph(geo, tiles, cache, STOPS.map((s) => geo.project(...s)));
  const hub = (s) => {
    const [x, z] = geo.project(...s);
    let best = 0;
    let bd = Infinity;
    for (const e of g.edges) {
      if ((e.a & 7) < 4) continue;
      const d = Math.hypot(g.nodes[e.u][0] - x, g.nodes[e.u][1] - z);
      if (d < bd) [bd, best] = [d, e.u];
    }
    return best;
  };
  const ids = [];
  const nodes = [STOPS[0], STOPS.at(-1)].map(hub);
  g.search(nodes[0], 200000, [nodes[1]]);
  if (!g.reached(nodes[1])) throw new Error('No route for the demo');
  ids.push(...g.trail(nodes[1]));
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let t = 0;
  let since = 0;
  const signals = [];
  let km = 0;
  const fix = (p, v) => {
    const ll = geo.unproject(p[0] + (random() - 0.5) * 6, p[1] + (random() - 0.5) * 6);
    signals.push({ position: { LatLng: `${ll[0].toFixed(6)}°, ${ll[1].toFixed(6)}°`, accuracyMeters: 5, source: 'GPS', timestamp: new Date(START + t * 1000).toISOString(), speedMetersPerSecond: +v.toFixed(1) } });
  };
  fix(g.nodes[nodes[0]], 0);
  for (const id of ids) {
    const e = g.edges[id];
    const v = (e.a & 8 ? 17 : SPEED[e.a & 7]) * (0.94 + random() * 0.12);
    t += e.l / v;
    since += e.l / v;
    km += e.l;
    if (since > 35) {
      fix(g.nodes[e.v], v);
      since = 0;
    }
  }
  fix(g.nodes[nodes[1]], 0);
  const iso = (s) => new Date(START + s * 1000 - 7 * 36e5).toISOString().replace('Z', '-07:00');
  const at = (i) => ({ latLng: signals.at(i).position.LatLng });
  const timeline = { semanticSegments: [{ startTime: iso(0), endTime: iso(t), startTimeTimezoneUtcOffsetMinutes: -420, activity: { start: at(0), end: at(-1), distanceMeters: Math.round(km), topCandidate: { type: 'IN_PASSENGER_VEHICLE', probability: 1 } } }], rawSignals: signals };
  fs.writeFileSync(path.join(__dirname, 'Timeline.sample.json'), JSON.stringify(timeline, null, 1));
  console.log(`Sample drive: ${(km / 1000).toFixed(1)} km, ${Math.round(t / 60)} minutes, ${signals.length} GPS points`);
})();
