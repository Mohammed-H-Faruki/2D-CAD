// 2DCAD — isometric drafting helpers (ISODRAFT / ISOPLANE). Pure module.
const D = Math.PI / 180;
export const PLANES = ['left', 'top', 'right'];
/** The two drawing axes of each isoplane, in degrees. */
export const PLANE_AXES = { left: [90, 150], top: [30, 150], right: [30, 90] };
export const PLANE_LABEL = { left: 'Left', top: 'Top', right: 'Right' };
export const nextPlane = (p) => PLANES[(PLANES.indexOf(p) + 1) % 3] || 'left';

/** Nearest point of the isometric snap lattice (steps along 30° and 150°, which also gives the 90° rows). */
export function isoSnap(p, step) {
  const a = [Math.cos(30 * D), Math.sin(30 * D)], b = [Math.cos(150 * D), Math.sin(150 * D)];
  const det = a[0] * b[1] - a[1] * b[0];
  const i = (p[0] * b[1] - p[1] * b[0]) / det / step, j = (a[0] * p[1] - a[1] * p[0]) / det / step;
  let best = null, bd = Infinity;
  for (const ii of [Math.floor(i), Math.ceil(i)]) for (const jj of [Math.floor(j), Math.ceil(j)]) {
    const q = [(ii * a[0] + jj * b[0]) * step, (ii * a[1] + jj * b[1]) * step];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

/** Ortho in isometric mode: keep to the nearest axis of the current plane. */
export function isoOrtho(base, p, plane) {
  const v = [p[0] - base[0], p[1] - base[1]];
  let best = null, bd = -Infinity;
  for (const deg of PLANE_AXES[plane] || PLANE_AXES.left) {
    const u = [Math.cos(deg * D), Math.sin(deg * D)], t = v[0] * u[0] + v[1] * u[1];
    if (Math.abs(t) > bd) { bd = Math.abs(t); best = [base[0] + u[0] * t, base[1] + u[1] * t]; }
  }
  return best;
}

/** An isometric circle (ELLIPSE Isocircle): inscribed in the rhombus of side 2r along the plane's two axes. */
export function isoCirclePts(c, r, plane, n = 64) {
  const [a1, a2] = PLANE_AXES[plane] || PLANE_AXES.top;
  const u = [Math.cos(a1 * D), Math.sin(a1 * D)], v = [Math.cos(a2 * D), Math.sin(a2 * D)];
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n, x = r * Math.cos(t), y = r * Math.sin(t);
    out.push([c[0] + x * u[0] + y * v[0], c[1] + x * u[1] + y * v[1]]);
  }
  return out;
}

/** Crosshair arm angles (degrees) for the current plane. */
export const crosshairAngles = (plane) => PLANE_AXES[plane] || PLANE_AXES.left;
