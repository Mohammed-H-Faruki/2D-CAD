# Big-drawing benchmark

`node test/bench.mjs [count]` (default 200 000). The drawing: 202 001 objects — lines, polylines, circles, arcs,
text, linear dimensions, pattern and solid hatches — on 20 layers, plus 2 000 inserts of 50 blocks, spread over
200 000 × 140 000 units. Timings come from Node 22 on the build box, with the app booted on the fake DOM and a
no-op canvas, so they cover the app's own JavaScript, not the browser's rasterising. Each figure is the median of
the repeats shown in the script.

| Operation | Before | After |
|---|---:|---:|
| writeDXF R2000 (72 MB) | 4 235 ms | 3 050 ms |
| parseDXF | 3 624 ms | 3 280 ms |
| Zoom extents, first time (boxes computed) | 516 ms | 380 ms |
| Zoom extents, again | 70 ms | 31–60 ms |
| Spatial index build (once after opening, in idle time) | — | 420–470 ms |
| Full redraw, zoomed out (everything in view) | 461 ms | 130–160 ms |
| Full redraw, zoomed in (~150 objects in view) | 104 ms | 1–7 ms |
| Snap search at a point (hover) | 70 ms | 0.02 ms |
| Pick at a point (hover / click) | 80 ms | 0.02 ms |
| Window selection, small window | 88 ms | 0.35 ms |
| Crossing selection, small window | 84 ms | 0.4 ms |
| Window selection of everything | 207 ms | 140 ms |
| Undo record (taken at the start of every command) | 249 ms | 5.7 ms |
| Hatch boundary pick | 2 439 ms | 90 ms |
| MOVE 1 object + UNDO | 3 048 ms | 83 ms + 30 ms |
| ERASE 1 object / its UNDO | — | 76 ms / 34 ms |

"Before" is the first run of this script against the code as it stood at the start of the round (the hover point
then had nothing under it, but the old code scanned every object either way). Memory: the old undo kept a JSON
copy of the whole drawing per step (about 20 MB each here, up to 200 steps); a step now costs one array of
references plus the settings JSON.

## What changed

- `web/spindex.js`: a uniform grid over object boxes (cell about two median object sizes; huge objects in a
  separate list). The app keeps it in step on add / update / erase / replace and walks the entity list beside its
  last copy after anything else (undo, redo, editDoc), so only what changed is touched. Picking, hover,
  object snaps and snap tracking, window / crossing / fence / polygon selection, `crossing()`, TRIM's cutting
  edges and the drawing's view culling all query it.
- `web/render.js`: objects outside the view are skipped through the index when zoomed in, and through a cached
  list of boxes in draw order when most of the drawing is in view; objects under a pixel draw as one dot per
  pixel; text under 3 px as a box; lines, arcs, circles and plain polylines of one colour / lineweight /
  linetype stroke as one path; block references whose definition is simple curves draw from a cached,
  flattened copy of the definition with the insert's transform (exact path kept for attributes, nested
  blocks, linetypes, lineweight display and big arcs). Layer facts are looked up once per frame.
- `web/app.js`: redraws already went through `requestAnimationFrame`; on heavy frames (over 24 ms) a pan or
  wheel zoom now shows the last frame moved / scaled and redraws in full once the view rests (140 ms).
- `web/undo.js`: undo records share the entity objects (entities are values; a record deep-freezes the ones it
  holds, so an edit in place would throw instead of quietly changing history). Settings, layers, blocks and
  layouts are kept as JSON. After UNDO / REDO the geometry caches and the index are kept when only entities
  changed.
- `web/geom.js`: a plain deep copy instead of `structuredClone` for entities, and one copy instead of two per
  block child in `expandInsert`. `web/fields.js`: no index of every object unless a field asks for one.
  `web/dxf.js`: number formatting fast path.
- HATCH on drawings over 5 000 objects looks for the boundary among the objects in view (as other CAD
  programs do).
