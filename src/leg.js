'use strict';
// Turns a matched drive into a clean leg: believable timing, hidden home, tidy ends.
const { hidden } = require('./privacy');
const { CLASSES } = require('./roads');
const MAX_SPEED = 42; // m/s, about 150 km/h. Faster than this means a bad timestamp.
const MAX_ROUGH = 36; // stricter where times are rounded to the minute
const GUESS_SPEED = 16;

function cleanTiming(marks) {
  const k = marks.map((m) => ({ ...m }));
  const speed = (i) => (k[i].d - k[i - 1].d) / Math.max(0.5, k[i].t - k[i - 1].t);
  while (k.length > 2) {
    let worst = 1;
    let at = -1;
    for (let i = 1; i < k.length; i++) {
      const over = speed(i) / (k[i].raw && k[i - 1].raw ? MAX_SPEED : MAX_ROUGH);
      if (k[i].d - k[i - 1].d > 60 && over > worst) [worst, at] = [over, i];
    }
    if (at < 0) break;
    const loose = [at - 1, at].find((j) => !k[j].raw && j > 0 && j < k.length - 1);
    if (loose !== undefined) k.splice(loose, 1);
    else if (at === 1) k[0].t = k[1].t - (k[1].d - k[0].d) / GUESS_SPEED;
    else if (at === k.length - 1) k[at].t = k[at - 1].t + (k[at].d - k[at - 1].d) / GUESS_SPEED;
    else k.splice(at, 1);
  }
  return k;
}

function uTurns(path, a, b) {
  const list = [];
  for (let i = a + 1; i < b; i++) {
    const [p, q, r] = [path[i - 1], path[i], path[i + 1]];
    const [ux, uz, vx, vz] = [q.x - p.x, q.z - p.z, r.x - q.x, r.z - q.z];
    if (ux * vx + uz * vz < -0.7 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) list.push(i);
  }
  return list;
}

function makeLeg(drive, match, masks) {
  const marks = cleanTiming(match.marks);
  let { path } = match;
  let a = 0;
  let b = path.length - 1;
  while (a < b && hidden([path[a].x, path[a].z], masks)) a++;
  while (b > a && hidden([path[b].x, path[b].z], masks)) b--;
  const hidesStart = a > 0;
  const hidesEnd = b < path.length - 1;
  // Circling in a car park at either end spins the view, so cut it.
  const turns = uTurns(path, a, b);
  const first = turns.filter((i) => path[i].d - path[a].d < 150);
  const last = turns.filter((i) => path[b].d - path[i].d < 1500);
  if (last.length > 1) b = last[0];
  if (first.length && first.at(-1) < b) a = first.at(-1);
  path = path.slice(a, b + 1);
  const d0 = path[0]?.d;
  const len = path.length > 1 ? path.at(-1).d - d0 : 0;
  if (len < 1000) throw new Error('Less than 1 km is left after hiding home. Pick a longer drive.');
  const timeAt = (d) => {
    let i = 1;
    while (i < marks.length - 1 && marks[i].d < d) i++;
    const [p, q] = [marks[i - 1], marks[i]];
    return q.d > p.d ? p.t + ((q.t - p.t) * (d - p.d)) / (q.d - p.d) : p.t;
  };
  const mk = [
    [timeAt(d0), 0, -1],
    ...marks.filter((m) => m.d > d0 + 1 && m.d < d0 + len - 1).map((m) => [m.t, m.d - d0, m.v]),
    [timeAt(d0 + len), len, -1],
  ];
  return {
    start: drive.start,
    offset: drive.offset,
    hidesStart,
    hidesEnd,
    masked: hidesStart || hidesEnd,
    gps: drive.gps,
    mk,
    path: path.map((p) => ({ p: [p.x, p.z], d: p.d - d0, c: CLASSES[p.a & 7], ramp: p.a & 8 ? 1 : 0, br: p.a & 16 ? 'bridge' : p.a & 32 ? 'tunnel' : '', ow: p.a & 64 ? 1 : 0 })),
  };
}

module.exports = { makeLeg, cleanTiming };
