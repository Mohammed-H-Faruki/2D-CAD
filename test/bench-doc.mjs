// Big-drawing generator shared by test/bench.mjs (not a test by itself).
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

export function bigDoc(n = 200000) {
  const blocks = {};
  for (let b = 0; b < 50; b++) {
    const ents = [];
    for (let i = 0; i < 8; i++) ents.push({ type: 'line', layer: '0', color: 256, x1: rnd() * 1000, y1: rnd() * 1000, x2: rnd() * 1000, y2: rnd() * 1000 });
    ents.push({ type: 'circle', layer: '0', color: 256, cx: 500, cy: 500, r: 300 });
    ents.push({ type: 'arc', layer: '0', color: 256, cx: 500, cy: 500, r: 200, a1: 0, a2: 2 });
    blocks[`B${b}`] = { base: [0, 0], ents };
  }
  const layers = [{ name: '0', color: 7, visible: true, locked: false }];
  for (let l = 0; l < 20; l++) layers.push({ name: `L${l}`, color: 1 + (l % 9), visible: true, locked: false });
  const W = 200000, H = 140000, ents = [];
  const lay = () => `L${Math.floor(rnd() * 20)}`;
  for (let i = 0; i < n; i++) {
    const x = rnd() * W, y = rnd() * H, k = i % 20, s = 50 + rnd() * 2000;
    const base = { layer: lay(), color: 256 };
    if (k < 8) ents.push({ ...base, type: 'line', x1: x, y1: y, x2: x + (rnd() - 0.5) * s, y2: y + (rnd() - 0.5) * s });
    else if (k < 12) ents.push({ ...base, type: 'polyline', closed: k === 11, pts: Array.from({ length: 6 }, (_, j) => [x + Math.cos(j) * s * rnd(), y + Math.sin(j) * s * rnd()]) });
    else if (k < 14) ents.push({ ...base, type: 'circle', cx: x, cy: y, r: s / 4 });
    else if (k < 16) ents.push({ ...base, type: 'arc', cx: x, cy: y, r: s / 3, a1: rnd() * 6, a2: rnd() * 6 });
    else if (k < 18) ents.push({ ...base, type: 'text', x, y, h: 25 + rnd() * 100, rot: 0, text: `Room ${i}`, align: 'left' });
    else if (k === 18) ents.push({ ...base, type: 'dim', kind: 'linear', p1: [x, y], p2: [x + s, y], p3: [x + s / 2, y + 200] });
    else ents.push({ ...base, type: 'hatch', pattern: i % 40 === 19 ? 'SOLID' : 'ANSI31', scale: 20, angle: 0, loops: [[[x, y], [x + s / 3, y], [x + s / 3, y + s / 3], [x, y + s / 3]]] });
  }
  for (let i = 0; i < 2000; i++) ents.push({ type: 'insert', layer: lay(), color: 256, block: `B${i % 50}`, x: rnd() * W, y: rnd() * H, sx: 1, sy: 1, rot: rnd() * 6 });
  // a closed room near the origin for the hatch pick
  ents.push({ type: 'polyline', layer: '0', color: 256, closed: true, pts: [[100, 100], [5100, 100], [5100, 4100], [100, 4100]] });
  return { version: 1, layers, current: '0', blocks, ents, dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 } };
}

