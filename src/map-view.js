// The bird's-eye map: draws every trip day by day on a canvas. Runs in the page.
const MapView = (() => {
  const $ = (i) => document.getElementById(i);
  const FONT = '"Segoe UI",system-ui,Roboto,sans-serif';
  const DAY = 864e5;
  const SECONDS = 75; // length of the animation at normal speed
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => ((x = clamp((x - a) / (b - a), 0, 1)), x * x * (3 - 2 * x));
  let D, N, cv, c, cum, water, roads, start, title, range, manyYears, stops;
  let run = false, play = true, P = 0, last = 0, user = null, W = 0, H = 0, dpr = 1, raf = 0, bottom = 90, saving = false;
  const layers = {};
  const dayName = (i, o) => new Date(start + i * DAY).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
  const label = (i) => dayName(i, { day: 'numeric', month: 'long' });
  const trace = (p, a, from) => {
    for (let i = from; i < a.length; i += 2) i === from ? p.moveTo(a[i], a[i + 1]) : p.lineTo(a[i], a[i + 1]);
  };
  const join = (a, b) => [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3])];
  const EMPTY = [Infinity, -Infinity, Infinity, -Infinity];

  function prepare(data) {
    D = data;
    N = D.days.length;
    start = Date.parse(D.first + 'T00:00:00Z');
    const months = Math.round(N / 30.44);
    title = N < 2 ? 'One day' : months < 2 ? `${N} days` : `${months} months`;
    manyYears = new Date(start).getUTCFullYear() !== new Date(start + (N - 1) * DAY).getUTCFullYear();
    const years = manyYears ? { year: 'numeric' } : {};
    range = N < 2 ? label(0) : `${dayName(0, { day: 'numeric', month: 'short', ...years })} to ${dayName(N - 1, { day: 'numeric', month: 'short', ...years })}`;
    water = new Path2D();
    for (const w of D.water) {
      trace(water, w, 0);
      water.closePath();
    }
    roads = [new Path2D(), new Path2D()];
    for (const r of D.roads) trace(roads[r[0]], r, 1);
    cum = [0];
    D.days.forEach((d, i) => {
      d.L = 0;
      d.box = EMPTY;
      d.t = d.t.map((a) => {
        const s = [0];
        for (let j = 3; j < a.length; j += 2) s.push(s.at(-1) + Math.hypot(a[j] - a[j - 2], a[j + 1] - a[j - 1]));
        const p = new Path2D();
        trace(p, a, 1);
        for (let j = 1; j < a.length; j += 2) d.box = join(d.box, [a[j], a[j], a[j + 1], a[j + 1]]);
        d.L += s.at(-1);
        return { a, s, p, L: s.at(-1) };
      });
      for (const v of d.v) {
        const { x, z } = D.areas[v[0]];
        d.box = join(d.box, [x, x, z, z]);
      }
      cum.push(cum[i] + 1 + Math.min(3, d.L / 75000));
    });
    cum.push(cum.at(-1) * 1.04 + 0.5);
    stops = cameraStops();
  }

  // The camera stays on the usual area, and moves only when a day goes well outside it.
  function cameraStops() {
    const days = D.days.map((d) => d.box).filter((b) => b[1] >= b[0]);
    const all = days.reduce(join, EMPTY);
    const pick = (k, q) => days.map((b) => b[k]).sort((a, b) => a - b)[Math.round((days.length - 1) * q)];
    const pad = (b) => {
      const g = Math.max(1500, 0.07 * Math.max(b[1] - b[0], b[3] - b[2]));
      return [b[0] - g, b[1] + g, b[2] - g, b[3] + g];
    };
    const usual = [pick(0, 0.06), pick(1, 0.94), pick(2, 0.06), pick(3, 0.94)];
    const wide = pad(usual);
    const inside = (b, o) => b[0] >= o[0] && b[1] <= o[1] && b[2] >= o[2] && b[3] <= o[3];
    const meets = (b, o) => b[0] <= o[1] && b[1] >= o[0] && b[2] <= o[3] && b[3] >= o[2];
    const list = [];
    D.days.forEach((d, i) => {
      if (d.box[1] < d.box[0]) return;
      const prev = list.at(-1);
      if (inside(d.box, wide)) {
        if (prev?.box !== usual) list.push({ day: i, box: usual });
      } else if (prev && prev.box !== usual && prev.last === i - 1 && meets(d.box, prev.box)) {
        prev.box = join(prev.box, d.box);
        prev.last = i;
      } else list.push({ day: i, last: i, box: meets(d.box, usual) ? join(d.box, usual) : d.box });
    });
    return { list: list.map((s) => ({ day: s.day, box: pad(s.box) })), all: pad(all) };
  }

  // Progress 0..1 to [day, part of that day, part of the closing overview]
  function day(p) {
    const x = p * cum.at(-1);
    let i = 0;
    while (i < N - 1 && cum[i + 1] <= x) i++;
    return [i, clamp((x - cum[i]) / (cum[i + 1] - cum[i]), 0, 1), x > cum[N] ? (x - cum[N]) / (cum[N + 1] - cum[N]) : 0];
  }
  function fit(b, w, h, below) {
    const small = w < 700;
    const [left, top, right] = [small ? 16 : Math.min(300, w * 0.3), small ? 200 : 24, 24];
    const s = Math.min((w - left - right) / (b[1] - b[0]), Math.max(80, h - top - below) / (b[3] - b[2]), 0.2);
    return { s, x: (b[0] + b[1]) / 2 - (left - right) / 2 / s, z: (b[2] + b[3]) / 2 - (top - below) / 2 / s };
  }
  function mix(a, b, k) {
    if (k <= 0) return a;
    if (k >= 1) return b;
    const s = Math.exp(Math.log(a.s) * (1 - k) + Math.log(b.s) * k);
    const q = Math.abs(a.s / b.s - 1) < 1e-6 ? k : (1 / s - 1 / a.s) / (1 / b.s - 1 / a.s);
    return { s, x: a.x + (b.x - a.x) * q, z: a.z + (b.z - a.z) * q };
  }
  function camera(p, w, h, below) {
    const [i, u, end] = day(p);
    let cam = fit(stops.list[0].box, w, h, below);
    for (const s of stops.list.slice(1)) {
      if (s.day - 0.3 > i + u) break;
      cam = mix(cam, fit(s.box, w, h, below), smooth(-0.3, 0.15, i + u - s.day));
    }
    return mix(cam, fit(stops.all, w, h, below), smooth(0, 0.5, end));
  }

  function layer(name, w, h) {
    let l = layers[name];
    if (!l || l.c.width !== w || l.c.height !== h) {
      const k = document.createElement('canvas');
      k.width = w;
      k.height = h;
      l = layers[name] = { c: k, x: k.getContext('2d'), key: '', day: 0 };
    }
    return l;
  }
  const wipe = (l) => {
    l.x.setTransform(1, 0, 0, 1, 0, 0);
    l.x.clearRect(0, 0, l.c.width, l.c.height);
  };

  function bird(c, x, y, s, a, f) {
    const w = Math.sin(f) * 0.35;
    const shape = (colour, o) => {
      c.save();
      c.translate(x + o, y + o * 1.4);
      c.rotate(a);
      c.scale(s, s);
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(0, -13);
      c.quadraticCurveTo(3, -9, 3, -4);
      c.quadraticCurveTo(13, -11 + w * 6, 27 - Math.abs(w) * 6, -2 + w * 9);
      c.quadraticCurveTo(15, -1 + w * 4, 4, 5);
      c.lineTo(5, 14);
      c.lineTo(0, 11.5);
      c.lineTo(-5, 14);
      c.lineTo(-4, 5);
      c.quadraticCurveTo(-15, -1 + w * 4, -27 + Math.abs(w) * 6, -2 + w * 9);
      c.quadraticCurveTo(-13, -11 + w * 6, -3, -4);
      c.quadraticCurveTo(-3, -9, 0, -13);
      c.fill();
      c.restore();
    };
    shape('#3b2a2e55', 9);
    shape('#4a2f22', 0);
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.scale(s, s);
    c.fillStyle = '#fff';
    c.beginPath();
    c.ellipse(0, -10, 2.3, 3.6, 0, 0, 7);
    c.fill();
    c.fillStyle = '#f2b233';
    c.beginPath();
    c.moveTo(-1.2, -13);
    c.lineTo(0, -16);
    c.lineTo(1.2, -13);
    c.fill();
    c.restore();
  }

  function draw(c, w, h, p, cam, { r: R = 1, b: below = 20, flap = p * 900 } = {}) {
    const [i, u, end] = day(p);
    const key = [cam.s, cam.x, cam.z].map((v) => v.toPrecision(7)).join();
    const [pw, ph] = [(w * R) | 0, (h * R) | 0];
    const world = (x) => x.setTransform(cam.s * R, 0, 0, cam.s * R, (w / 2 - cam.x * cam.s) * R, (h / 2 - cam.z * cam.s) * R);
    c.setTransform(1, 0, 0, 1, 0, 0);

    const base = layer('base', pw, ph);
    if (base.key !== key) {
      const x = base.x;
      wipe(base);
      x.fillStyle = '#ead9b6';
      x.fillRect(0, 0, pw, ph);
      world(x);
      x.fillStyle = x.strokeStyle = '#8fc1c4';
      x.lineWidth = 0.8 / cam.s;
      x.fill(water);
      x.lineJoin = x.lineCap = 'round';
      x.strokeStyle = '#d9c294';
      x.lineWidth = 1 / cam.s;
      x.stroke(roads[0]);
      x.strokeStyle = '#fff8e8';
      x.lineWidth = 1.7 / cam.s;
      x.stroke(roads[1]);
      base.key = key;
    }
    c.drawImage(base.c, 0, 0);

    // Earlier days. When the camera is still, only the newly finished day is added.
    const past = layer('past', pw, ph);
    if (past.key !== key || past.day > i) {
      wipe(past);
      past.key = key;
      past.day = 0;
    }
    if (past.day < i) {
      const x = past.x;
      world(x);
      x.lineJoin = x.lineCap = 'round';
      x.strokeStyle = '#7d2350';
      x.lineWidth = 2.6 / cam.s;
      x.globalAlpha = 0.24;
      for (; past.day < i; past.day++) for (const t of D.days[past.day].t) x.stroke(t.p);
      x.globalAlpha = 1;
    }
    c.drawImage(past.c, 0, 0);

    // Today, up to this moment
    const today = D.days[i];
    let head = null;
    const tip = ({ a }) => [a.at(-2), a.at(-1), a.at(-2) - a.at(-4), a.at(-1) - a.at(-3)];
    world(c);
    c.lineJoin = c.lineCap = 'round';
    for (const [colour, width] of [['#fff', 6.5], ['#e33d1c', 3.6]]) {
      c.strokeStyle = colour;
      c.lineWidth = width / cam.s;
      let left = today.L * u;
      for (const t of today.t) {
        if (left <= 0) break;
        if (left >= t.L) {
          c.stroke(t.p);
          left -= t.L;
          head = tip(t);
          continue;
        }
        const { a, s } = t;
        c.beginPath();
        c.moveTo(a[1], a[2]);
        for (let j = 1; j < s.length; j++) {
          const k = 1 + j * 2;
          const [dx, dz] = [a[k] - a[k - 2], a[k + 1] - a[k - 1]];
          if (s[j] >= left) {
            const f = (left - s[j - 1]) / (s[j] - s[j - 1] || 1);
            head = [a[k - 2] + dx * f, a[k - 1] + dz * f, dx, dz];
            c.lineTo(head[0], head[1]);
            break;
          }
          c.lineTo(a[k], a[k + 1]);
        }
        c.stroke();
        left = 0;
      }
    }
    for (let j = i - 1; j >= 0 && !head; j--) if (D.days[j].t.length) head = tip(D.days[j].t.at(-1));

    c.setTransform(R, 0, 0, R, 0, 0);
    const sx = (x) => (x - cam.x) * cam.s + w / 2;
    const sz = (z) => (z - cam.z) * cam.s + h / 2;
    const hours = new Map();
    let km = 0;
    for (let j = 0; j <= i; j++) {
      km += D.days[j].k * (j < i ? 1 : u);
      if (j < i || u > 0.3) for (const [a, t] of D.days[j].v) hours.set(a, (hours.get(a) || 0) + t);
    }
    const list = [...hours].map(([a, t]) => ({ ...D.areas[a], h: t })).sort((a, b) => b.h - a.h);
    const small = w < 700;
    const fresh = end > 0.3 ? [] : list.filter((l) => i - l.f < 4);
    const size = (l) => 3 + Math.min(17, Math.sqrt(l.h) * 1.5);
    for (const l of list) {
      c.beginPath();
      c.arc(sx(l.x), sz(l.z), size(l), 0, 7);
      c.fillStyle = '#17616bcc';
      c.fill();
      c.lineWidth = 1.6;
      c.strokeStyle = '#fff';
      c.stroke();
    }

    // Labels, skipping any that would overlap
    const panelW = small ? w - 24 : Math.min(270, w * 0.28);
    const panelH = small ? 146 : Math.min(342, h - below - 24);
    const taken = [[8, 8, 20 + panelW, 20 + panelH]];
    for (const l of list) taken.push([sx(l.x) - size(l) + 1, sz(l.z) - size(l) + 1, sx(l.x) + size(l) - 1, sz(l.z) + size(l) - 1]);
    c.textBaseline = 'middle';
    for (const l of [...fresh, ...list.filter((l) => !fresh.includes(l)).slice(0, small ? 5 : 9)]) {
      const isNew = fresh.includes(l);
      c.font = `${isNew ? 600 : 500} ${small ? 13 : 14}px ${FONT}`;
      const [r, tw, cx, cy] = [size(l), c.measureText(l.n).width, sx(l.x), sz(l.z)];
      for (const [x, y] of [[cx + r + 5, cy], [cx - r - 5 - tw, cy], [cx - tw / 2, cy - r - 11], [cx - tw / 2, cy + r + 11]]) {
        const b = [x - 3, y - 9, x + tw + 3, y + 9];
        if (b[0] < 4 || b[2] > w - 4 || b[1] < 4 || b[3] > h - below) continue;
        if (taken.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue;
        taken.push(b);
        c.lineWidth = 4;
        c.lineJoin = 'round';
        c.strokeStyle = '#fff6e4';
        c.strokeText(l.n, x, y);
        c.fillStyle = isNew ? '#b32a10' : '#2e2024';
        c.fillText(l.n, x, y);
        break;
      }
    }
    if (head && end < 0.4) bird(c, sx(head[0]), sz(head[1]), small ? 0.8 : 1, Math.atan2(head[2], -head[3]), flap);

    // Panel
    const X = 28;
    const over = end > 0.05;
    const write = (text, x, y, font, colour, max) => {
      c.font = `${font} ${FONT}`;
      c.fillStyle = colour;
      c.fillText(text, x, y, max);
    };
    c.fillStyle = '#2a2026';
    c.beginPath();
    c.roundRect(12, 12, panelW, panelH, 14);
    c.fill();
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    write(over ? title : label(i), X, small ? 46 : 54, `600 ${small ? 26 : 32}px`, '#fff', panelW - 32);
    write(over ? range : dayName(i, { weekday: 'long' }) + (manyYears ? ` ${dayName(i, { year: 'numeric' })}` : ''), X, small ? 66 : 76, '15px', '#e0ccd0', panelW - 32);
    const y = small ? 100 : 118;
    const stat = (x, v, t) => {
      write(v, x, y, `600 ${small ? 22 : 26}px`, '#ff8a66');
      write(t, x, y + 18, '14px', '#e0ccd0');
    };
    stat(X, `${Math.round(km).toLocaleString('en-GB')} km`, 'driven');
    stat(X + (small ? 130 : 124), list.length, list.length === 1 ? 'area visited' : 'areas visited');
    if (small) {
      if (list.length) write(`Most time: ${list.slice(0, 2).map((l) => l.n).join(', ')}`, X, 145, '14px', '#fff', panelW - 32);
    } else {
      const rows = Math.min(5, Math.floor((panelH - 168) / 33), list.length);
      if (rows > 0) write('Most time spent', X, 172, '600 15px', '#fff');
      list.slice(0, Math.max(0, rows)).forEach((l, k) => {
        const y = 193 + k * 33;
        write(l.n, X, y, '14px', '#fff', panelW - 90);
        c.textAlign = 'right';
        write(l.h < 1 ? '<1 h' : `${Math.round(l.h)} h`, panelW - 4, y, '14px', '#e0ccd0');
        c.textAlign = 'left';
        c.fillStyle = '#574650';
        c.fillRect(X, y + 6, panelW - 32, 5);
        c.fillStyle = '#6fb7bb';
        c.fillRect(X, y + 6, ((panelW - 32) * l.h) / (list[0].h || 1), 5);
      });
    }
    return { i, over };
  }

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth;
    H = innerHeight;
    cv.width = (W * dpr) | 0;
    cv.height = (H * dpr) | 0;
    bottom = H - $('mapui').querySelector('.bar').getBoundingClientRect().top + 14;
  }
  function paint(now) {
    const q = draw(c, W, H, P, user || camera(P, W, H, bottom), { r: dpr, b: bottom, flap: now / 170 });
    $('mdate').textContent = q.over ? 'All days' : label(q.i);
    if (document.activeElement !== $('mseek') || play) $('mseek').value = P * 1000;
  }
  function setPlay(b) {
    play = b;
    $('mplay').textContent = b ? 'Pause' : 'Play';
  }
  function loop(now) {
    if (!run) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!saving) {
      if (play) P = Math.min(1, P + (dt * +$('mspeed').value) / SECONDS);
      if (play && P >= 1) setPlay(false);
      paint(now);
    }
    raf = requestAnimationFrame(loop);
  }

  async function gif({ width = 960, height = 600, count = 215, progress } = {}) {
    const k = document.createElement('canvas');
    k.width = width;
    k.height = height;
    const g = k.getContext('2d', { willReadFrequently: true });
    const render = (f) => {
      const p = count > 1 ? f / (count - 1) : 1;
      draw(g, width, height, p, camera(p, width, height, 20), { flap: p * 150 });
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.font = `13px ${FONT}`;
      g.textAlign = 'right';
      g.fillStyle = '#3b2a2e';
      g.fillText('Map © OpenStreetMap contributors, OpenMapTiles, OpenFreeMap', width - 12, height - 10);
      g.textAlign = 'left';
      return g.getImageData(0, 0, width, height).data;
    };
    return encodeGif({ width, height, count, render, progress });
  }
  async function saveGif() {
    const b = $('mgif');
    saving = b.disabled = true;
    try {
      const data = await gif({
        progress: (f) => {
          b.textContent = `Saving ${Math.round(f * 100)}%`;
          return new Promise((r) => setTimeout(r));
        },
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'image/gif' }));
      a.download = 'my-timeline-map.gif';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      b.textContent = 'Save GIF';
    } catch (e) {
      console.error(e);
      b.textContent = 'GIF failed';
    }
    saving = b.disabled = false;
  }

  function init(data) {
    prepare(data);
    cv = $('m');
    c = cv.getContext('2d');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      P = 1;
      setPlay(false);
    }
    $('mplay').onclick = () => {
      if (P >= 1) P = 0;
      setPlay(!play);
    };
    $('mseek').oninput = (e) => {
      setPlay(false);
      P = e.target.value / 1000;
    };
    $('mreset').onclick = () => (user = null);
    $('mgif').onclick = saveGif;
    const hold = () => (user ||= { ...camera(P, W, H, bottom) });
    const zoom = (k, x, y) => {
      const v = hold();
      const [wx, wz] = [v.x + (x - W / 2) / v.s, v.z + (y - H / 2) / v.s];
      v.s = clamp(v.s * k, 0.00002, 0.2);
      v.x = wx - (x - W / 2) / v.s;
      v.z = wz - (y - H / 2) / v.s;
    };
    const fingers = new Map();
    let spread = 0;
    cv.onpointerdown = (e) => {
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      cv.setPointerCapture(e.pointerId);
      spread = 0;
    };
    cv.onpointermove = (e) => {
      const a = fingers.get(e.pointerId);
      if (!a) return;
      if (fingers.size === 1) {
        const v = hold();
        v.x -= (e.clientX - a[0]) / v.s;
        v.z -= (e.clientY - a[1]) / v.s;
      }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) {
        const [p, q] = [...fingers.values()];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (spread) zoom(d / spread, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
        spread = d;
      }
    };
    cv.onpointerup = cv.onpointercancel = (e) => {
      fingers.delete(e.pointerId);
      spread = 0;
    };
    cv.onwheel = (e) => {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    };
    addEventListener('resize', () => run && resize());
  }
  return {
    init,
    gif,
    start() {
      run = true;
      resize();
      last = performance.now();
      cancelAnimationFrame(raf);
      paint(last);
      raf = requestAnimationFrame(loop);
    },
    stop() {
      run = false;
      cancelAnimationFrame(raf);
    },
    // Used by the tests and the demo recorder
    set(p) {
      P = p;
      setPlay(false);
      paint(p * 90000);
    },
    get progress() {
      return P;
    },
  };
})();
