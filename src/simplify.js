'use strict';
// Douglas-Peucker line simplification, without recursion so long tracks are safe.
function simplify(line, tolerance) {
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [p, q] = [line[a], line[b]];
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const l = Math.hypot(dx, dy);
    let worst = tolerance;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = [line[i][0] - p[0], line[i][1] - p[1]];
      const d = l > 1e-9 ? Math.abs(x * dy - y * dx) / l : Math.hypot(x, y);
      if (d > worst) [worst, at] = [d, i];
    }
    if (at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return line.filter((_, i) => keep[i]);
}
module.exports = { simplify };
