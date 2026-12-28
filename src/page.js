'use strict';
// Packs the viewer, the 3D library and the world into one offline HTML file.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const root = path.join(__dirname, '..');

function page(world) {
  const three = fs.readFileSync(path.join(root, 'vendor/three.min.js'), 'utf8')
    .replace(/^console\.warn\('[^']*'\)/, 'void 0')
    .replace(/<\/script/g, '<\\/script');
  const data = zlib.gzipSync(JSON.stringify(world), { level: 9 }).toString('base64');
  return fs.readFileSync(path.join(__dirname, 'viewer.html'), 'utf8')
    .replace('/*THREE*/', () => three)
    .replace('/*DATA*/', () => data);
}
module.exports = { page };
