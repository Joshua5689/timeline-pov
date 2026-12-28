'use strict';
// A small animated GIF encoder. Runs in the page (Save GIF) and in Node (tests).
// render(i) returns the RGBA pixels of frame i. Only the changed rectangle of each frame is stored.
async function encodeGif({ width, height, count, render, delay = 10, lastDelay = 350, samples = 15, progress = async () => {} }) {
  const bucket = (d, j) => ((d[j] >> 3) << 10) | ((d[j + 1] >> 3) << 5) | (d[j + 2] >> 3);
  // Shared palette: median cut over a sample of frames.
  const hist = new Uint32Array(32768);
  const n = Math.min(samples, count);
  for (let k = 0; k < n; k++) {
    const d = render(n > 1 ? Math.round((k * (count - 1)) / (n - 1)) : 0);
    for (let j = 0; j < d.length; j += 4) hist[bucket(d, j)]++;
  }
  const box = (list) => {
    const range = [0, 1, 2].map((k) => Math.max(...list.map((p) => p[k])) - Math.min(...list.map((p) => p[k])));
    const axis = range.indexOf(Math.max(...range));
    return { list, axis, score: range[axis] * Math.sqrt(list.reduce((a, p) => a + p[3], 0)) };
  };
  const colours = [];
  hist.forEach((c, i) => c && colours.push([i >> 10, (i >> 5) & 31, i & 31, c ** 0.6]));
  const boxes = [box(colours)];
  while (boxes.length < 255) {
    boxes.sort((a, b) => b.score - a.score);
    const top = boxes[0];
    if (!top.score || top.list.length < 2) break;
    top.list.sort((a, b) => a[top.axis] - b[top.axis]);
    const half = top.list.reduce((a, p) => a + p[3], 0) / 2;
    let sum = 0;
    let i = 0;
    while (i < top.list.length - 1 && sum < half) sum += top.list[i++][3];
    i = Math.max(1, i);
    boxes.splice(0, 1, box(top.list.slice(0, i)), box(top.list.slice(i)));
  }
  const palette = boxes.map(({ list }) => {
    const w = list.reduce((a, p) => a + p[3], 0);
    return [0, 1, 2].map((k) => Math.round(((list.reduce((a, p) => a + p[k] * p[3], 0) / w) * 255) / 31));
  });
  while (palette.length < 256) palette.push([0, 0, 0]);
  const CLEAR = 255;
  const used = boxes.length;
  const lookup = new Int16Array(32768).fill(-1);
  const nearest = (i) => {
    if (lookup[i] >= 0) return lookup[i];
    const c = [i >> 10, (i >> 5) & 31, i & 31].map((v) => (v * 255) / 31);
    let best = 0;
    let bd = Infinity;
    for (let k = 0; k < used; k++) {
      const p = palette[k];
      const d = 0.8 * (p[0] - c[0]) ** 2 + 1.2 * (p[1] - c[1]) ** 2 + 0.6 * (p[2] - c[2]) ** 2;
      if (d < bd) [bd, best] = [d, k];
    }
    return (lookup[i] = best);
  };

  let out = new Uint8Array(1 << 20);
  let size = 0;
  const bytes = (...list) => {
    if (size + list.length > out.length) {
      const bigger = new Uint8Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    for (const v of list) out[size++] = v;
  };
  const word = (v) => bytes(v & 255, v >> 8);
  const text = (s) => bytes(...[...s].map((c) => c.charCodeAt(0)));
  const lzw = (px) => {
    bytes(8);
    let block = [];
    let acc = 0;
    let bits = 0;
    const flush = () => {
      if (block.length) bytes(block.length, ...block);
      block = [];
    };
    const put = (v, w) => {
      acc |= v << bits;
      for (bits += w; bits >= 8; bits -= 8) {
        block.push(acc & 255);
        acc >>>= 8;
        if (block.length === 255) flush();
      }
    };
    let table = new Map();
    let width_ = 9;
    let next = 258;
    put(256, 9);
    let cur = px[0];
    for (let i = 1; i < px.length; i++) {
      const k = (cur << 8) | px[i];
      const hit = table.get(k);
      if (hit !== undefined) {
        cur = hit;
        continue;
      }
      put(cur, width_);
      if (next < 4096) {
        table.set(k, next);
        if (next === 1 << width_ && width_ < 12) width_++;
        next++;
      } else {
        put(256, width_);
        table = new Map();
        width_ = 9;
        next = 258;
      }
      cur = px[i];
    }
    put(cur, width_);
    put(257, width_);
    if (bits) block.push(acc & 255);
    flush();
    bytes(0);
  };

  text('GIF89a');
  word(width);
  word(height);
  bytes(0xf7, 0, 0);
  for (const p of palette) bytes(...p);
  bytes(0x21, 0xff, 11);
  text('NETSCAPE2.0');
  bytes(3, 1, 0, 0, 0);
  let prev = null;
  for (let f = 0; f < count; f++) {
    const d = render(f);
    const ix = new Uint8Array(width * height);
    let [x0, x1, y0, y1] = [width, -1, height, -1];
    for (let i = 0; i < ix.length; i++) {
      ix[i] = nearest(bucket(d, i * 4));
      if (prev && prev[i] === ix[i]) continue;
      const x = i % width;
      const y = (i / width) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    if (x1 < 0) x0 = x1 = y0 = y1 = 0;
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    const px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y + y0) * width + x + x0;
        px[y * w + x] = prev && prev[i] === ix[i] ? CLEAR : ix[i];
      }
    bytes(0x21, 0xf9, 4, prev ? 5 : 4);
    word(f === count - 1 ? lastDelay : delay);
    bytes(CLEAR, 0, 0x2c);
    [x0, y0, w, h].forEach(word);
    bytes(0);
    lzw(px);
    prev = ix;
    if (f % 5 === 0) await progress((f + 1) / count);
  }
  bytes(0x3b);
  return out.slice(0, size);
}
if (typeof module === 'object') module.exports = { encodeGif };
