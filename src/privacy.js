'use strict';
// Hides the area around home. The circle is deliberately not centred on home, and the
// offset comes from a secret kept only on this computer, so the gap does not point to it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createGeo } = require('./geo');
const RADIUS = 950;

function secret(dir) {
  const f = path.join(dir, 'mask-secret');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return fs.readFileSync(f, 'utf8');
}

function circles(places, geo, key) {
  return places.map((ll) => {
    const h = crypto.createHmac('sha256', key).update(ll.map((v) => v.toFixed(3)).join()).digest();
    const angle = (h.readUInt32BE(0) / 2 ** 32) * 2 * Math.PI;
    const shift = 200 + (h.readUInt32BE(4) / 2 ** 32) * 200;
    const [x, z] = geo.project(ll[0], ll[1]);
    return { x: x + Math.cos(angle) * shift, z: z + Math.sin(angle) * shift, r: RADIUS };
  });
}
const hidden = (p, masks) => masks.some((m) => Math.hypot(p[0] - m.x, p[1] - m.z) < m.r);

// A quick test for one latitude/longitude, using the same circles.
function hider(places, key) {
  const masks = places.map((ll) => {
    const geo = createGeo(...ll);
    return { geo, circle: circles([ll], geo, key) };
  });
  return (ll) => masks.some((m) => hidden(m.geo.project(...ll), m.circle));
}

module.exports = { secret, circles, hidden, hider, RADIUS };
