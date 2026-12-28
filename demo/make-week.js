'use strict';
// Writes the made-up sample week. Nobody drove this and nobody lives there: "home" is
// just a point on a main road in Henderson, Nevada. GPS noise and speeds are simulated.
const fs = require('fs');
const path = require('path');
const { createGeo } = require('../src/geo');
const { tilesFor, download } = require('../src/tiles');
const { RoadGraph } = require('../src/match');
const PLACES = {
  home: [36.021, -115.086],
  office: [36.1165, -115.17],
  downtown: [36.17, -115.143],
  shops: [36.066, -115.04],
  summerlin: [36.151, -115.333],
  redrock: [36.135, -115.427],
  boulder: [35.978, -114.835],
  dam: [36.013, -114.742],
  jean: [35.779, -115.323],
};
// Day, start time, then stops with the hours spent at each
const WEEK = [
  [9, '08:10', ['office', 8.5], ['home']],
  [10, '08:05', ['office', 8], ['shops', 1.2], ['home']],
  [11, '08:20', ['office', 9], ['home']],
  [12, '08:10', ['office', 7.5], ['downtown', 3], ['home']],
  [13, '08:15', ['office', 8], ['home']],
  [14, '09:30', ['summerlin', 1.5], ['redrock', 3], ['home']],
  [15, '10:00', ['boulder', 1.5], ['dam', 6.2], ['office', 2], ['home']],
  [16, '08:10', ['office', 8.5], ['home']],
  [17, '09:00', ['jean', 2], ['downtown', 2.5], ['home']],
];
const SPEED = [4, 9, 12, 14, 16, 29, 30]; // m/s by road class
let seed = 11;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const iso = (t) => new Date(t - 7 * 36e5).toISOString().replace('Z', '-07:00');
const text = (ll) => `${ll[0].toFixed(6)}°, ${ll[1].toFixed(6)}°`;

const routes = new Map();
async function route(from, to) {
  const id = `${from}-${to}`;
  if (routes.has(id)) return routes.get(id);
  const ends = [PLACES[from], PLACES[to]];
  const geo = createGeo(36, -115.1);
  const tiles = tilesFor(ends, 0.05);
  const cache = path.join(__dirname, '..', 'cache', 'tiles');
  await download(tiles, cache, console.log);
  const g = new RoadGraph(geo, tiles, cache, ends.map((s) => geo.project(...s)));
  // Nearest main road with a way through
  const hubs = (s) => {
    const p = geo.project(...s);
    const found = new Map();
    for (const e of g.edges) if ((e.a & 7) >= 2 && !(e.a & 8)) found.set(e.u, Math.hypot(g.nodes[e.u][0] - p[0], g.nodes[e.u][1] - p[1]));
    return [...found].sort((a, b) => a[1] - b[1]).slice(0, 12).map((f) => f[0]);
  };
  const [starts, goals] = ends.map(hubs);
  for (const a of starts) {
    g.search(a, 200000, goals.slice(0, 3));
    const b = goals.slice(0, 3).find((n) => g.reached(n));
    if (b === undefined) continue;
    const steps = [{ ll: geo.unproject(...g.nodes[a]), l: 0, v: 0 }];
    for (const e of g.trail(b).map((i) => g.edges[i])) steps.push({ ll: geo.unproject(...g.nodes[e.v]), l: e.l, v: e.a & 8 ? 17 : SPEED[e.a & 7] });
    routes.set(id, steps);
    return steps;
  }
  throw new Error(`No route ${id}`);
}

(async () => {
  const semanticSegments = [];
  const rawSignals = [];
  let km = 0;
  const visit = (place, a, b) =>
    semanticSegments.push({ startTime: iso(a), endTime: iso(b), startTimeTimezoneUtcOffsetMinutes: -420, visit: { hierarchyLevel: 0, topCandidate: { semanticType: place === 'home' ? 'HOME' : 'UNKNOWN', placeLocation: { latLng: text(PLACES[place]) } } } });
  let since = Date.parse('2026-03-09T00:00:00-07:00');
  for (const [date, time, ...stops] of WEEK) {
    let t = Date.parse(`2026-03-${String(date).padStart(2, '0')}T${time}:00-07:00`);
    visit('home', since, t);
    let at = 'home';
    for (const [to, hours] of stops) {
      const steps = await route(at, to);
      const start = t;
      let gap = 0;
      let metres = 0;
      const fix = (s, v) => rawSignals.push({ position: { LatLng: text(s.ll.map((c) => c + (random() - 0.5) * 6e-5)), accuracyMeters: 5, source: 'GPS', timestamp: new Date(t).toISOString(), speedMetersPerSecond: +v.toFixed(1) } });
      fix(steps[0], 0);
      for (const s of steps.slice(1)) {
        const v = s.v * (0.92 + random() * 0.12);
        t += (s.l / v) * 1000;
        gap += s.l / v;
        metres += s.l;
        if (gap > 45) {
          fix(s, v);
          gap = 0;
        }
      }
      t += 1000;
      fix(steps.at(-1), 0);
      km += metres / 1000;
      semanticSegments.push({ startTime: iso(start), endTime: iso(t), startTimeTimezoneUtcOffsetMinutes: -420, activity: { start: { latLng: text(steps[0].ll) }, end: { latLng: text(steps.at(-1).ll) }, distanceMeters: Math.round(metres), topCandidate: { type: 'IN_PASSENGER_VEHICLE', probability: 1 } } });
      if (hours) visit(to, t, t + hours * 36e5);
      else since = t;
      t += (hours || 0) * 36e5;
      at = to;
    }
  }
  fs.writeFileSync(path.join(__dirname, 'Timeline.week.sample.json'), JSON.stringify({ semanticSegments, rawSignals }));
  console.log(`Sample week: ${WEEK.length} days, ${Math.round(km)} km, ${rawSignals.length} GPS points`);
})();
