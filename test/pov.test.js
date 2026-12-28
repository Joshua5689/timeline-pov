'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parse } = require('../src/timeline');
const { createGeo } = require('../src/geo');
const { makeLeg, cleanTiming } = require('../src/leg');
const privacy = require('../src/privacy');

const T = Date.parse('2026-01-01T08:00:00Z');
const at = (min) => new Date(T + min * 60000).toISOString();

test('reads the sample file', () => {
  const { drives } = parse(JSON.parse(fs.readFileSync(path.join(__dirname, '../demo/Timeline.sample.json'), 'utf8')));
  assert.equal(drives.length, 1);
  assert.equal(drives[0].offset, -420);
  assert.ok(drives[0].km > 30 && drives[0].gps > 20);
});

test('reads the iPhone layout', () => {
  const { drives, homes } = parse([
    { startTime: '2026-01-01T07:00:00.000+01:00', endTime: '2026-01-01T09:00:00.000+01:00', visit: { topCandidate: { semanticType: 'Home', placeLocation: 'geo:50.000000,8.000000' } } },
    { startTime: '2026-01-01T09:00:00.000+01:00', endTime: '2026-01-01T09:30:00.000+01:00', activity: { start: 'geo:50.000000,8.000000', end: 'geo:50.100000,8.000000', distanceMeters: '12000', topCandidate: { type: 'in passenger vehicle' } } },
    { startTime: '2026-01-01T09:00:00.000+01:00', endTime: '2026-01-01T11:00:00.000+01:00', timelinePath: [{ point: 'geo:50.050000,8.000000', durationMinutesOffsetFromStartTime: '15' }] },
  ]);
  assert.deepEqual(homes, [[50, 8]]);
  assert.equal(drives[0].offset, 60);
  assert.equal(drives[0].km, 12);
  assert.equal(drives[0].points.length, 3);
});

test('splits a drive at a long stop', () => {
  const pos = (min, lat) => ({ position: { LatLng: `${lat}°, 8.0°`, accuracyMeters: 5, timestamp: at(min) } });
  const { drives } = parse({
    semanticSegments: [{ startTime: at(0), endTime: at(90), activity: { start: { latLng: '50.0°, 8.0°' }, end: { latLng: '50.2°, 8.0°' }, distanceMeters: 22000, topCandidate: { type: 'IN_PASSENGER_VEHICLE' } } }],
    rawSignals: [pos(5, 50.05), pos(10, 50.1), pos(70, 50.1), pos(80, 50.15)],
  });
  assert.equal(drives.length, 2);
});

test('rejects other files', () => assert.throws(() => parse({ hello: 1 }), /Timeline export/));

test('home is hidden and the circle is not centred on it', () => {
  const geo = createGeo(50, 8);
  for (let i = 0; i < 200; i++) {
    const [m] = privacy.circles([[50, 8]], geo, `key${i}`);
    const shift = Math.hypot(m.x, m.z);
    assert.ok(shift >= 200 && shift <= 400);
    assert.ok(privacy.hidden([0, 0], [m]));
  }
});

test('a leg contains no point inside a hidden circle at its ends', () => {
  const step = 20;
  const points = Array.from({ length: 501 }, (_, i) => ({ x: i * step, z: 0, d: i * step, a: 4 }));
  const marks = [0, 2500, 5000, 7500, 10000].map((d) => ({ t: d / 20, d, v: 20, raw: true }));
  const masks = [{ x: 100, z: 0, r: 950 }];
  const leg = makeLeg({ start: T, offset: 0 }, { path: points, marks }, masks);
  assert.ok(leg.masked);
  assert.ok(leg.path.every((p) => !privacy.hidden(p.p, masks)));
  assert.equal(leg.mk[0][1], 0);
  for (let i = 1; i < leg.mk.length; i++) assert.ok(leg.mk[i][0] > leg.mk[i - 1][0] && leg.mk[i][1] > leg.mk[i - 1][1]);
});

test('ignores a recorded start that contradicts the GPS', () => {
  const pos = (min, lat) => ({ position: { LatLng: `${lat}°, 8.0°`, accuracyMeters: 5, timestamp: at(min) } });
  const { drives } = parse({
    semanticSegments: [{ startTime: at(0), endTime: at(30), activity: { start: { latLng: '50.9°, 8.0°' }, end: { latLng: '50.2°, 8.0°' }, distanceMeters: 22000, topCandidate: { type: 'IN_PASSENGER_VEHICLE' } } }],
    rawSignals: [pos(0, 50.0), pos(10, 50.05), pos(20, 50.1), pos(29, 50.19)],
  });
  assert.deepEqual(drives[0].points[0].ll, [50, 8]);
  assert.deepEqual(drives[0].points.at(-1).ll, [50.2, 8]);
});

test('impossible speeds are cleaned, more strictly for rough times', () => {
  const marks = [[0, 0], [60, 1500], [61, 6000], [300, 9000], [360, 11300]].map(([t, d]) => ({ t, d }));
  const k = cleanTiming(marks);
  for (let i = 1; i < k.length; i++) assert.ok((k[i].d - k[i - 1].d) / (k[i].t - k[i - 1].t) <= 36.001);
});
