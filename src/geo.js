'use strict';
// Flat local map in metres around an origin: x = east, z = south.
const rad = Math.PI / 180;
const ZOOM = 14;
const TILES = 2 ** ZOOM;

function createGeo(lat0, lon0) {
  const p = lat0 * rad;
  const kx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
  const ky = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
  const project = (lat, lon) => [(lon - lon0) * kx, -(lat - lat0) * ky];
  const unproject = (x, z) => [lat0 - z / ky, lon0 + x / kx];
  const fromTile = (tx, ty, u, v) => {
    const lon = ((tx + u) / TILES) * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + v)) / TILES))) / rad;
    return project(lat, lon);
  };
  const tileAt = (x, z) => tileOf(...unproject(x, z));
  return { lat0, lon0, project, unproject, fromTile, tileAt };
}

function tileOf(lat, lon, zoom = ZOOM) {
  const n = 2 ** zoom;
  const r = lat * rad;
  return [
    Math.floor(((lon + 180) / 360) * n),
    Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n),
  ];
}

module.exports = { createGeo, tileOf, ZOOM };
