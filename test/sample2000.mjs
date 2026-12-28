// Shared sample drawing for the R2000 DXF and DWG tests.
let n = 0;
const id = () => 'r' + (++n);

export const sampleDoc = () => ({
  version: 1,
  layers: [{ name: '0', color: 7, visible: true, locked: false },
           { name: 'Walls & Doors', color: 1, visible: true, locked: true, lw: 50, ltype: 'DASHED' },
           { name: 'hidden', color: 3, visible: false, locked: false }],
  current: 'Walls & Doors',
  ltscale: 2, celweight: 35, lwdisplay: true,
  blocks: { 'Chair 1': { base: [1, 2], ents: [
    { id: id(), type: 'circle', layer: '0', color: 0, cx: 0, cy: 0, r: 5 },
    { id: id(), type: 'line', layer: '0', color: 256, x1: -5, y1: 0, x2: 5, y2: 0 }] } },
  textStyles: { Notes: { font: 'serif', height: 0, width: 0.8, oblique: 0 } },
  dimStyles: { Arch: { textH: 3, arrowType: 'open', unit: 'architectural', dec: 3 } },
  ents: [
    { id: id(), type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 100, y2: 0, lw: 70, ltype: 'CENTER', ltscale: 0.5 },
    { id: id(), type: 'circle', layer: 'Walls & Doors', color: 5, cx: 50, cy: 50, r: 20 },
    { id: id(), type: 'arc', layer: '0', color: 2, cx: 20, cy: 80, r: 8, a1: 5.5, a2: 0.5 },
    { id: id(), type: 'polyline', layer: '0', color: 256, pts: [[0, 0], [10, 0], [10, 10], [0, 10]], closed: true, lw: 30 },
    { id: id(), type: 'polyline', layer: 'hidden', color: 256, pts: [[0, 0], [30, 30], [60, 0]], closed: false },
    { id: id(), type: 'text', layer: '0', color: 256, x: 10, y: 90, h: 3.5, rot: Math.PI / 6, text: 'Hello 45° Ω', align: 'center', style: 'Notes' },
    { id: id(), type: 'mtext', layer: '0', color: 4, x: 120, y: 90, h: 2.5, rot: 0, w: 40, attach: 1, text: 'Line one\nLine two — ünï' },
    { id: id(), type: 'insert', layer: '0', color: 6, block: 'Chair 1', x: 80, y: 40, sx: 2, sy: 2, rot: Math.PI / 4 },
    { id: id(), type: 'hatch', layer: '0', color: 3, pattern: 'SOLID', scale: 1, angle: 0, loops: [[[200, 0], [240, 0], [240, 30], [200, 30]]] },
    { id: id(), type: 'hatch', layer: '0', color: 256, pattern: 'ANSI31', scale: 2, angle: Math.PI / 6, style: 'outer',
      loops: [[[300, 0], [360, 0], [360, 40], [300, 40]], [[320, 10], [340, 10], [340, 30], [320, 30]]] },
    { id: id(), type: 'hatch', layer: '0', color: 256, pattern: 'MYPAT', scale: 1.5, angle: 0, patdef: [{ a: 30, o: [0, 0], d: [1, 4], dash: [3, -1] }],
      loops: [[[400, 0], [440, 0], [420, 30]]] },
    { id: id(), type: 'dim', layer: '0', color: 256, kind: 'linear', p1: [0, 0], p2: [100, 0], p3: [50, -15] },
    { id: id(), type: 'dim', layer: '0', color: 256, kind: 'aligned', p1: [0, 0], p2: [30, 30], p3: [5, 25], style: 'Arch' },
    { id: id(), type: 'dim', layer: '0', color: 256, kind: 'radius', p1: [50, 50], p2: [70, 50], p3: [80, 55] },
    { id: id(), type: 'dim', layer: '0', color: 256, kind: 'diameter', p1: [50, 50], p2: [50, 70], p3: [55, 80], text: 'D=<>' },
    { id: id(), type: 'mleader', layer: '0', color: 256, pts: [[0, 0], [10, 10]], h: 2.5, text: 'Note' }
  ],
  layouts: [
    { name: 'Sheet A', paper: { size: 'A3', landscape: true }, ents: [
      { id: id(), type: 'text', layer: '0', color: 256, x: 20, y: 20, h: 5, rot: 0, text: 'TITLE', align: 'left' }],
      viewports: [{ id: 'vpA', x: 20, y: 40, w: 200, h: 150, cx: 50, cy: 50, scale: 0.5, locked: true, frozenLayers: ['hidden'] }] },
    { name: 'Sheet B', paper: { size: 'A4', landscape: false }, ents: [
      { id: id(), type: 'line', layer: '0', color: 256, x1: 0, y1: 0, x2: 50, y2: 50 }], viewports: [] }
  ],
  dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 }
});

