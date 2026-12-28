'use strict';
// Reads a Google Timeline export (Android and iPhone layouts) into a list of car drives.
const { createGeo } = require('./geo');

const latLng = (v) => {
  const m = String(v ?? '').match(/-?\d+(\.\d+)?/g);
  return m && m.length >= 2 ? [+m[0], +m[1]] : null;
};
const offsetOf = (iso) => {
  const m = /([+-])(\d\d):?(\d\d)$/.exec(iso);
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
};
const metres = (a, b) => {
  const [x, z] = createGeo(a[0], a[1]).project(b[0], b[1]);
  return Math.hypot(x, z);
};

function parse(json) {
  const segments = Array.isArray(json) ? json : json.semanticSegments;
  if (!Array.isArray(segments))
    throw new Error('This does not look like a Timeline export. Expected "semanticSegments" or a list of segments.');
  const precise = [];
  for (const s of json.rawSignals || []) {
    const p = s.position;
    const ll = p && latLng(p.LatLng || p.latLng);
    if (ll && !(p.accuracyMeters > 40)) precise.push({ t: Date.parse(p.timestamp), ll, v: p.speedMetersPerSecond, raw: 1 });
  }
  const rough = [];
  const homes = [];
  const activities = [];
  const visits = [];
  const moves = [];
  for (const s of segments) {
    const start = Date.parse(s.startTime);
    for (const p of s.timelinePath || []) {
      const t = p.time ? Date.parse(p.time) : start + (+p.durationMinutesOffsetFromStartTime || 0) * 60000;
      const ll = latLng(p.point);
      if (ll) rough.push({ t, ll });
    }
    const top = s.visit?.topCandidate;
    if (top && /home/i.test(top.semanticType || '')) {
      const ll = latLng(top.placeLocation?.latLng || top.placeLocation);
      if (ll && !homes.some((h) => metres(h, ll) < 150)) homes.push(ll);
    }
    const offset = s.startTimeTimezoneUtcOffsetMinutes ?? offsetOf(s.startTime || '');
    if (top && !+(s.visit.hierarchyLevel || 0)) {
      const ll = latLng(top.placeLocation?.latLng || top.placeLocation);
      if (ll) visits.push({ start, end: Date.parse(s.endTime), offset, ll });
    }
    const a = s.activity;
    if (a && /train|subway|tram|bus|ferry|flying/i.test(a.topCandidate?.type || '')) {
      const from = latLng(a.start?.latLng || a.start);
      const to = latLng(a.end?.latLng || a.end);
      if (from && to) moves.push({ start, end: Date.parse(s.endTime), offset, from, to });
    }
    if (a && /passenger.vehicle/i.test(a.topCandidate?.type || '')) {
      const from = latLng(a.start?.latLng || a.start);
      const to = latLng(a.end?.latLng || a.end);
      if (from && to) activities.push({ start, end: Date.parse(s.endTime), offset, km: a.distanceMeters / 1000, from, to });
    }
  }
  const byTime = (a, b) => a.t - b.t;
  precise.sort(byTime);
  rough.sort(byTime);
  const all = activities.sort((a, b) => a.start - b.start).flatMap((a) => split(a, pointsOf(a, precise, rough)));
  // Very short hops stay out of the list, but the map still shows them.
  const drives = all.filter((d) => d.km >= 3);
  drives.forEach((d, i) => (d.id = i + 1));
  for (const m of moves) m.points = pointsOf(m, precise, rough);
  return { drives, all, homes, visits, moves };
}

function pointsOf(a, precise, rough) {
  const inside = (p) => p.t >= a.start && p.t <= a.end;
  const gps = precise.filter(inside);
  // Path points are often rounded to the minute, so use them only where precise GPS is missing.
  const fill = rough.filter((p) => inside(p) && !gps.some((q) => Math.abs(q.t - p.t) < 75000));
  let list = [{ t: a.start, ll: a.from, end: 1 }, ...[...gps, ...fill].sort((x, y) => x.t - y.t), { t: a.end, ll: a.to, end: 1 }];
  // The export sometimes gives a start or end far from where the GPS was at that moment.
  const clash = (p, q) => q.raw && metres(p.ll, q.ll) > 1000 + 60 * (Math.abs(q.t - p.t) / 1000);
  if (list.length > 3 && clash(list[0], list[1])) list.shift();
  if (list.length > 3 && clash(list.at(-1), list.at(-2))) list.pop();
  // Drop glitches that jump far away and straight back.
  list = list.filter((p, i) => {
    if (!i || i === list.length - 1) return true;
    const u = metres(list[i - 1].ll, p.ll);
    const v = metres(p.ll, list[i + 1].ll);
    const w = metres(list[i - 1].ll, list[i + 1].ll);
    return !(u + v > w + 3000 && u + v > 4 * w);
  });
  return list;
}

// Google sometimes merges an outing, a long stop and the next outing into one drive.
function split(a, points) {
  const parts = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    if (q.t - p.t > 600000 && metres(p.ll, q.ll) < 900) parts.push([]);
    parts.at(-1).push(q);
  }
  return parts
    .map((list) => {
      let len = 0;
      for (let i = 1; i < list.length; i++) len += metres(list[i - 1].ll, list[i].ll);
      return { start: list[0].t, end: list.at(-1).t, offset: a.offset, km: parts.length === 1 && a.km ? a.km : len / 1000, gps: list.filter((p) => p.raw).length, points: list };
    })
    .filter((d) => d.points.length > 1);
}

module.exports = { parse, latLng, metres };
