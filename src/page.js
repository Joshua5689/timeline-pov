'use strict';
// Packs the viewer, the 3D library, the drives and the map into one offline HTML file.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const read = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');
const script = (s) => s.replace(/<\/script/g, '<\\/script');
const pack = (id, data) => `<script id="${id}" type="text/plain">${zlib.gzipSync(JSON.stringify(data), { level: 9 }).toString('base64')}</script>`;

// drives: [{ world, info }]. map: the result of buildMap, or nothing.
function page(drives, map) {
  const three = read('..', 'vendor', 'three.min.js').replace(/^console\.warn\('[^']*'\)/, 'void 0');
  const meta = JSON.stringify({ map: !!map, drives: drives.map((d) => d.info) }).replace(/</g, '\\u003c');
  const data = [`<script id="meta" type="application/json">${meta}</script>`, ...drives.map((d, i) => pack(`w${i}`, d.world)), ...(map ? [pack('wmap', map)] : [])];
  return read('viewer.html')
    .replace('/*THREE*/', () => script(three))
    .replace('/*GIF*/', () => script(read('gif.js')))
    .replace('/*MAPVIEW*/', () => script(read('map-view.js')))
    .replace('/*DATA*/', () => data.join('\n'));
}
module.exports = { page };
