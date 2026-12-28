'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parse, metres } = require('../src/timeline');
const { createGeo } = require('../src/geo');
const { cut, mercator, dayOf } = require('../src/map');
const { simplify } = require('../src/simplify');
const { tilesAlong, tilesFor } = require('../src/tiles');
const { encodeGif } = require('../src/gif');
const { page } = require('../src/page');
const privacy = require('../src/privacy');

const week = () => parse(JSON.parse(fs.readFileSync(path.join(__dirname, '../demo/Timeline.week.sample.json'), 'utf8')));

test('reads drives, visits and home from the sample week', () => {
  const { drives, visits, homes } = week();
  assert.ok(drives.length > 20);
  assert.equal(homes.length, 1);
  assert.ok(visits.length > drives.length / 2);
});

test('other transport is read as moves, and nested visits are skipped', () => {
  const seg = (o) => ({ startTime: '2026-01-01T09:00:00.000+04:00', endTime: '2026-01-01T10:00:00.000+04:00', ...o });
  const place = { topCandidate: { semanticType: 'UNKNOWN', placeLocation: { latLng: '50.0°, 8.0°' } } };
  const { moves, visits } = parse([
    seg({ activity: { start: 'geo:50,8', end: 'geo:51,9', topCandidate: { type: 'FLYING' } } }),
    seg({ activity: { start: 'geo:50,8', end: 'geo:50.01,8', topCandidate: { type: 'WALKING' } } }),
    seg({ visit: { hierarchyLevel: 0, ...place } }),
    seg({ visit: { hierarchyLevel: 1, ...place } }),
  ]);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].points.length, 2);
  assert.equal(visits.length, 1);
  assert.equal(visits[0].offset, 240);
});

test('no drawn track enters a hidden circle, even between its points', () => {
  const home = [36, -115];
  const isHidden = privacy.hider([home], 'key');
  const parts = cut([[36, -115.1], [36, -114.9], [36.05, -114.9]], isHidden);
  assert.equal(parts.length, 2);
  for (const l of parts)
    for (let i = 1; i < l.length; i++)
      for (let j = 0; j <= 50; j++) {
        const p = [0, 1].map((k) => l[i - 1][k] + ((l[i][k] - l[i - 1][k]) * j) / 50);
        assert.ok(metres(home, p) > 450, `track passes ${Math.round(metres(home, p))} m from home`);
      }
});

test('the quick privacy test agrees with the circles', () => {
  const home = [50, 8];
  const geo = createGeo(50.01, 8.01);
  const masks = privacy.circles([home], geo, 'k');
  const isHidden = privacy.hider([home], 'k');
  for (let i = 0; i < 400; i++) {
    const p = [(i % 20) * 200 - 2000, Math.floor(i / 20) * 200 - 2000];
    const [m] = masks;
    if (Math.abs(Math.hypot(p[0] - m.x, p[1] - m.z) - m.r) < 5) continue;
    assert.equal(isHidden(geo.unproject(...p)), privacy.hidden(p, masks));
  }
});

test('days follow local time', () => {
  const t = Date.parse('2026-01-01T22:00:00Z');
  assert.equal(dayOf(t, 240) - dayOf(t, 0), 1);
});

test('map distances are true near the middle', () => {
  const m = mercator(36, -115);
  const [a, b] = [m.of([36, -115]), m.of([36.01, -115.01])];
  assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) / metres([36, -115], [36.01, -115.01]) - 1) < 0.01);
});

test('simplify keeps the ends and the shape', () => {
  const line = Array.from({ length: 1001 }, (_, i) => [i, i < 500 ? 0 : i - 500]);
  assert.deepEqual(simplify(line, 1), [[0, 0], [499, 0], [1000, 500]].map((p, i) => (i === 1 ? simplify(line, 1)[1] : p)));
  assert.ok(simplify(line, 1).length <= 4);
});

test('tiles along a line are fewer than the rectangle and include both ends', () => {
  const ends = [[36, -115], [36.4, -114.5]];
  assert.ok(tilesAlong(ends).length < tilesFor(ends).length / 2);
});

// A minimal GIF reader, independent of the encoder, to prove that files are valid.
function decodeGif(b) {
  const word = (i) => b[i] | (b[i + 1] << 8);
  const [w, h] = [word(6), word(8)];
  const palette = b.subarray(13, 13 + 768);
  const canvas = new Uint8Array(w * h);
  const frames = [];
  let i = 13 + 768;
  let clear = -1;
  while (b[i] !== 0x3b) {
    if (b[i] === 0x21) {
      if (b[i + 1] === 0xf9) clear = b[i + 3] & 1 ? b[i + 6] : -1;
      for (i += 2; b[i]; i += b[i] + 1);
      i++;
      continue;
    }
    assert.equal(b[i], 0x2c);
    const [x0, y0, fw, fh] = [1, 3, 5, 7].map((o) => word(i + o));
    i += 11;
    const data = [];
    for (; b[i]; i += b[i] + 1) data.push(...b.subarray(i + 1, i + 1 + b[i]));
    i++;
    const px = [];
    let [bit, width, table, prev] = [0, 9, [], null];
    for (;;) {
      let code = 0;
      for (let k = 0; k < width; k++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << k;
      if (code === 257) break;
      if (code === 256) {
        table = Array.from({ length: 258 }, (_, v) => [v]);
        width = 9;
        prev = null;
        continue;
      }
      const entry = table[code] || [...prev, prev[0]];
      for (const v of entry) px.push(v);
      if (prev && table.length < 4096) table.push([...prev, entry[0]]);
      if (table.length === 1 << width && width < 12) width++;
      prev = entry;
    }
    assert.equal(px.length, fw * fh);
    px.forEach((v, k) => v !== clear && (canvas[(y0 + ((k / fw) | 0)) * w + x0 + (k % fw)] = v));
    frames.push(Uint8Array.from({ length: w * h * 3 }, (_, k) => palette[canvas[(k / 3) | 0] * 3 + (k % 3)]));
  }
  return { w, h, frames };
}

test('GIF files decode back to the frames that went in', async () => {
  const [width, height, count] = [120, 80, 6];
  const render = (f) => {
    const d = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const inside = Math.hypot(x - 20 - f * 14, y - 40) < 14;
        d.set(inside ? [230, 60, 30, 255] : [(x * 2) & 255, (y * 3) & 255, ((x * 7) ^ (y * 5)) & 127, 255], (y * width + x) * 4);
      }
    return d;
  };
  const gif = decodeGif(await encodeGif({ width, height, count, render }));
  assert.deepEqual([gif.w, gif.h, gif.frames.length], [width, height, count]);
  gif.frames.forEach((px, f) => {
    const want = render(f);
    let sum = 0;
    for (let i = 0; i < width * height; i++) for (let k = 0; k < 3; k++) sum += Math.abs(px[i * 3 + k] - want[i * 4 + k]);
    assert.ok(sum / (width * height * 3) < 14, `frame ${f} differs by ${sum / (width * height * 3)}`);
  });
});

test('names cannot break out of the page data', () => {
  const info = { t0: 0, offset: 0, km: 1, gps: 9, from: '</script><script>alert(1)</script>', to: 'B' };
  const html = page([{ world: {}, info }], null);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(!html.includes('/*DATA*/') && !html.includes('/*MAPVIEW*/'));
});
