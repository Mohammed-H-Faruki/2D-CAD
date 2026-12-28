# 2DCAD — shared spec (all modules must follow this)

Original lightweight 2D drafting app. Browser UI (plain ES modules, no frameworks, no npm deps, no build step)
shown by a small desktop shell (Tauri 2, Rust: src-tauri/) on Windows and macOS. All UI code lives in web/. Do NOT copy any Autodesk names, icons, UI or docs.

## Units / angles
World units are unitless drawing units (mm by convention). Y axis points UP in world space (canvas flips).
Angles in RADIANS, measured CCW from +X. Points are arrays [x, y].

## Colours
`color` is an ACI index integer 1..255 (DXF colour index), or 256 = ByLayer (default). Layer.color is 1..255.
`aciToHex(i)` lives in geom.js (export it): 1 red,2 yellow,3 green,4 cyan,5 blue,6 magenta,7 white/black (render #e8e8e8 on dark bg),
8 #808080, 9 #c0c0c0; for 10..255 use the standard ACI table approximation (hue wheel) — exactness not critical.

## Document model (plain JSON, saved as .2dcad)
```
Doc = {
  version: 1,
  layers: [{name:'0', color:7, visible:true, locked:false, lineweight?:number}],   // layer '0' always exists
  current: '0',                      // current layer name
  blocks: { [name]: { base:[x,y], ents: Entity[] } },
  ents: Entity[],
  dimStyle: { textH: 2.5, arrow: 2.5, ext: 1.25, gap: 0.625, dec: 2 }
}
Entity common: { id: string, type, layer: string, color: number /*256=ByLayer*/ }
 line     { x1,y1,x2,y2 }
 circle   { cx,cy,r }
 arc      { cx,cy,r,a1,a2 }          // CCW from a1 to a2 (radians); a2 may be < a1 → wraps through 0
 polyline { pts:[[x,y] | [x,y,bulge],...], closed:bool, cw?, widths? }   // rectangles/polygons are closed polylines
            // bulge = tan(θ/4) of the segment that STARTS at that vertex (θ = included angle, + = CCW, 0/absent = straight);
            // cw = constant width, widths = per-segment [start, end] (parallel to the segments). Helpers: web/bulge.js
 ellipse  { cx,cy, mx,my (major axis end, relative to the centre), ratio (minor/major, 0..1], a1,a2 (parameters, CCW; 0..2π = whole) }
            // point(t) = C + M·cos t + m·sin t, m = ratio·perp(M); mirror maps (a1,a2) → (-a2,-a1)
 text     { x,y,h,rot,text, align:'left'|'center'|'right' }   // (x,y)=baseline anchor
 dim      { kind:'linear'|'aligned'|'radius'|'diameter', p1:[x,y], p2:[x,y], p3:[x,y], text?:string }
            // linear/aligned: p1,p2 = measured points, p3 = point the dimension line passes through.
            //   linear: horizontal if |p3.y offset| dominates per standard rule: if p3 lies outside the x-span → vertical, else horizontal
            //   (implement as: dx=|p2x-p1x|, dy=|p2y-p1y|; if p3.x between p1.x,p2.x → horizontal measure dx; else vertical measure dy)
            // radius/diameter: p1 = centre, p2 = point on circle (leader direction), p3 = text position.
            // text override: '<>' in text is replaced by the measured value; undefined = measured value only.
 insert   { block:string, x,y, sx,sy, rot }
 hatch    { loops:[[[x,y],...],...], pattern:'SOLID'|name, scale, angle /*radians*/, style?:'normal'|'outer'|'ignore',
            origin?:[x,y], patdef?:[{a,o,d,dash}], assoc?:false }
            // loops are filled even-odd (nested loops = islands). patdef = the hatch's own line families
            // (read from a file whose pattern we don't have), in pattern units (scale 1, angle 0).
Entity optional (all curve types): ltype?: 'ByLayer'(default when absent)|'ByBlock'|'Continuous'|name,
 lw?: lineweight like DXF 370 = mm×100 (-1 ByLayer = default when absent, -2 ByBlock, -3 Default,
      or 0,5,9,13,15,18,20,25,30,35,40,50,53,60,70,80,90,100,106,120,140,158,200,211),
 ltscale?: per-object linetype scale (CELTSCALE equivalent, default 1).
Layer optional: ltype?: name (default Continuous), lw?: mm×100 (older files: lineweight in mm, still read).
Doc optional: linetypes { [name]: { desc, pattern:[+dash, -gap, 0 dot ...] } } (default set: Continuous, DASHED,
 HIDDEN, CENTER, PHANTOM, DOT, DASHDOT, BORDER, DIVIDE — see linetype.js), ltscale (LTSCALE, default 1),
 celtype / celweight / celtscale (current linetype / lineweight / object ltscale for new objects),
 lwdisplay (bool: show lineweights on screen), lwdefault (mm×100 for "Default", 25), hatchPatterns (own patterns).
Effective linetype pattern length = pattern × doc.ltscale × ent.ltscale.
Doc optional: textStyles { [name]: { font:'sans'|'serif'|'mono'|family, height (0 = ask), width, oblique (rad), file? } },
 ctextstyle (current text style; absent = Standard), dimStyles { [name]: partial dim style }, cdimstyle (absent = Standard).
 Dim style keys: textH (DIMTXT), arrow (DIMASZ), arrowType 'closed'|'open'|'tick'|'dot'|'none' (DIMBLK), ext (DIMEXE),
 gap (DIMEXO), dimgap (DIMGAP, defaults to gap), dec (DIMDEC), adec (DIMADEC), dimscale (DIMSCALE), dli (DIMDLI),
 textPos 'above'|'centered' (DIMTAD), dimtih, dimtoh, textColor/dimColor/extColor (1..255, else follows the dim),
 prefix/suffix (DIMPOST), unit 'decimal'|'architectural'|'engineering'|'fractional'|'scientific' (DIMLUNIT),
 lfac (DIMLFAC), zin (DIMZIN), txsty (DIMTXSTY). Resolution: defaults <- doc.dimStyle (older files) <- dimStyles[name].
text  + style?, width?, oblique?, just? ('L','C','R','A','M','F','TL'..'BR'; absent = from align), ax?, ay? (A/F second point).
      (x,y) is the justification point (A/F: first baseline point). align stays in step for older readers.
mtext { x,y (attachment point), h, rot, w (0 = no wrap), attach 1..9, lineSpacing?, style?, text }  text codes:
      \P new paragraph, \~ non-breaking space, \\ \{ \}, {\H<n>x;..} / {\H<n>;..} height, {\C<n>;..} colour, \L..\l underline,
      \f<font>|b1|i1; font, \Q<deg>; oblique, \W<n>; width, \S a^b; stacked (shown a/b); %%d %%p %%c everywhere.
dim   + style?, dir? ('h'|'v' for linear), tp? (text position), trot? (text angle),
      kind 'angular' { c (vertex), p1, p2 (points on the two rays), p3 (arc location) } measures the side holding p3.
mleader { pts:[arrow point, ..., landing point], text (mtext codes), h, style?, arrowType?, arrow?, landing?, gap?, dir? }
```
Doc optional (layouts / paper space, web/layout.js):
```
 activeSpace: 'model' | layout name,  activeVp?: viewport id (working through that viewport; not saved),
 layouts: [{ name:'Layout1', paper:{ size:'A4'|'A3'|'A2'|'A1'|'A0'|'Letter'|'Tabloid', landscape:bool, margins:{l,b,r,t} mm },
             ents: Entity[]  (paper-space objects, sheet mm, (0,0) = sheet lower-left; title block objects carry tb:1, fields tbf),
             viewports: [{ id, x,y,w,h (paper mm, x,y = lower-left), cx,cy (model point at the frame centre),
                           scale (paper mm per model unit, 1:100 = 0.01), locked, on?:false, layer?, frozenLayers:[], layerOverrides? }],
             lastVp?, plot?: saved plot set-up (Apply to Layout) }],
 modelPlot?: saved plot set-up for the Model tab
```
New drawings get Layout1 and Layout2 (A3 landscape), each with our own title block (frame + table: Project, Drawing title,
Drawn by, Date, Scale, Sheet No.; TITLEBLOCK OFF or the tab menu turns it off for new layouts) and one viewport over the
printable area (above the title table when the title block is on). Model → paper: p = (m - c)·scale + frame centre.
Working copy: while paper space is edited, the app swaps the layout's ents into doc.ents and keeps the model in doc._model
(that layout's ents is null). layout.js canonical(doc) returns the saved form; save, DXF, export and plot always use it.

IDs: `newId()` exported from geom.js (e.g. counter + random base36).

## Module ownership and APIs
### web/geom.js  (geometry; pure, no DOM)
export: newId, aciToHex, clone(ent),
 bbox(ent, doc) -> [minx,miny,maxx,maxy]     (doc needed for insert/dim)
 dist(ent, p, doc) -> number                  (distance from p to entity, for picking)
 nearest(ent, p, doc) -> [x,y]                (closest point on entity)
 snapPoints(ent, doc) -> {end:[[x,y]], mid:[[x,y]], cen:[[x,y]], quad:[[x,y]], ins:[[x,y]]}
 Running snaps (AutoSnap): OSMODE default 4135 (endpoint, midpoint, center, intersection, extension; no nearest), AUTOSNAP 63
 (marker, tooltip, magnet), APERTURE 10 CSS px at any devicePixelRatio; Center is also offered while the cursor is on a
 circle, arc or ellipse curve; Tab cycles the snaps under the cursor; acquired tracking points name their snap in the tooltip.
 intersect(a, b, doc) -> [[x,y],...]          (line/arc/circle/polyline segments, all pairs; inserts exploded)
 matTranslate(dx,dy), matRotate(a, cx,cy), matScale(s, cx,cy), matMirror(p1,p2), matMul(A,B)   // 2x3 affine [a,b,c,d,e,f]: x'=a*x+c*y+e, y'=b*x+d*y+f
 transform(ent, M) -> new entity (same id)    (all types; uniform scale assumed; mirror flips arcs correctly, text stays readable)
 offset(ent, d, sidePt) -> entity|null        (line, circle, arc, polyline (open & closed, mitred corners))
 trim(ent, cutters:Entity[], pickPt, doc) -> Entity[]   (remove the piece of ent containing pickPt between nearest cut points; line/arc/circle/polyline; circle→arc)
 extend(ent, boundaries:Entity[], pickPt, doc) -> Entity|null  (extend the line/arc/open-polyline end nearest pickPt to the nearest boundary)
 explode(ent, doc) -> Entity[]                (insert → world entities; polyline → lines; dim → lines/polyline+text)
 dimGeometry(ent, doc) -> {lines:[[x1,y1,x2,y2]], arrows:[{p:[x,y],ang}], text:{x,y,h,rot,text}}   // used by renderer & exporters
 expandInsert(ent, doc) -> Entity[]           (world-space entities of an insert, recursive, colour/layer '0' inherit)
 measure(ent) -> number for dims
### web/dxf.js  (DXF I/O; imports geom.js)
export: parseDXF(text) -> Doc ; writeDXF(doc) -> string (AutoCAD R12 ASCII DXF, i.e. AC1009, so any CAD program can open it)
 Read: LINE, CIRCLE, ARC, LWPOLYLINE (bulges → approximate arcs as segments or split), POLYLINE/VERTEX, TEXT, MTEXT (plain text),
   INSERT, BLOCKS section, LAYER table (name/colour/on-off/frozen/locked), DIMENSION (read as its anonymous block insert, or skip), POINT (skip), ELLIPSE → ellipse, SPLINE (approximate as polyline); polyline bulges (42) and widths (40/41/43) are kept.
   Units: degrees in DXF ↔ radians in Doc. Must tolerate CRLF, missing sections, R12 through R2018 files.
 Write: HEADER minimal, TABLES (LTYPE CONTINUOUS, LAYER), BLOCKS, ENTITIES. polyline → POLYLINE/VERTEX/SEQEND. dims → real DIMENSION entities with their own *D block.
### web/export.js (imports geom.js)
export: toSVG(doc, opts{bg:'white', mono:false}) -> string ; toPDF(doc, opts{paper:'A4'|'A3', landscape:bool, margin:10}) -> Uint8Array
 Plot pages (opts.layout or opts.area given): { layout: name, paper, landscape, margin, area:'layout'|'extents'|'display'|'window',
 window:[x0,y0,x1,y1], scale:'fit'|paper mm per unit, center, offset:[x,y] mm from the printable corner, style:'color'|'mono'|'gray',
 lineweights (default true), vpBorders }. A layout plots at 1:1 on its own sheet; each viewport's model content is scaled and
 clipped (PDF: `re W n` clipping path; SVG: clipPath), frozen viewport layers skipped, paper objects on top.
 toPDF(doc, { pages:[pageOpts,...] }) writes one multi-page PDF (Plot All Layouts). buildPage(doc, opts) -> { W, H, groups } in sheet mm.
 PDF: hand-written minimal PDF 1.4 writer, vector paths (arcs as Béziers), Helvetica text, fit drawing extents to page, colours (white/7 → black on print).
### web/index.html, web/app.js, web/style.css  (UI, owned by UI agent; imports geom.js, dxf.js, export.js)
Canvas renderer, command line, tools, layers panel, snaps, ortho, grid, undo/redo, file ops (see UI brief).
Screen layout (round 13): title row ~30 px (app menu with the 2DCAD mark, quick access, centred "2DCAD  Drawing1.dwg",
command search box and help on the right), ribbon (web/ribbon.js: tabs → panels; each panel shows its most used tools and
keeps the rest in a slide-out opened from its title "Draw ▾"; panels fold into one dropdown button each, lowest `pri`
first, when the window is too narrow), file tabs (web/shell.js: menu, Start page with New / Open / recent files, one tab
per open drawing with its own doc, view, undo stack and file handle, "+"), the drawing (dark slate, grid off, F7) with
a navigation bar on its right edge, the command line floating at the bottom of the drawing (history pops up above it
for a few seconds; F2 full history; drag its handle to the bottom edge, or double-click it, to dock it), and one bottom
row: Model/Layout tabs on the left, status icons on the right (MODEL/PAPER, grid, snap, infer constraints (off), dynamic
input, ortho, polar, isodraft, object snap tracking, object snap, lineweight, transparency, selection cycling, annotation
scale, workspace (off), units, quick properties (off), isolate objects, hardware acceleration (off), clean screen
(Ctrl+0), customise menu; coordinates are off by default and can be shown from that menu). No palettes are docked at
start: Properties (Ctrl+1), Layers and the managers open on demand, dockable left / right or floating.
New drawings are named Drawing1.dwg, Drawing2.dwg…; their first Save asks for a name and type. Icons are our own (web/icons.js: 24-grid, 1.5 strokes, one accent colour).
App-level commands added at runtime by app.js: COPYCLIP / CUTCLIP / PASTECLIP (in-app object clipboard, Ctrl+C/X/V),
LAYMCH, SELECTALL, PROPERTIES (Ctrl+1), COMMANDLINE, CURSORSIZE, RIGHTCLICK_ENTER (0 = shortcut menu, the default).
Ribbon buttons are registered in window.twodcad.ribbon under 'Tab/Panel/CMD' (variants 'Tab/Panel/CMD#Option').
### src-tauri/ (desktop shell, Tauri 2 / Rust, owned by lead) — from 0.22
One codebase for Windows x64 (WebView2) and macOS (WKWebView; universal build). One main window, no browser chrome,
title = document.title, size and position remembered (tauri-plugin-window-state). The window loads the bundled web/
(`frontendDist`) through the custom protocol `twodcad` (http://twodcad.localhost/ on Windows, twodcad://localhost/ on
macOS), which answers the same paths the Go shell served, so the UI calls them unchanged:
- `GET /` and the web/ files; a missing file is a 404 (no index.html fall-back).
- `/api/ping` (204; kept for the UI's 5 s ping, the app ends when its window closes), `GET /api/version`.
- `/api/dwg/status`, `POST /api/dwg/open`, `POST /api/dwg/save?version=R2018…R14`: GNU LibreDWG through dwgconv, same
  answers, limits (200 MB, 60 s, two at a time) and error codes as before (src-tauri/src/dwg.rs). Converter search:
  $TWODCAD_TOOLS, <exe dir>/tools, <exe dir> (the macOS sidecar in Contents/MacOS), Contents/Resources/tools, the Windows
  exe's embedded copy (embedded/dwgconv.exe.gz unpacked to %LOCALAPPDATA%\2DCAD\tools-<hash>), ./tools.
- `GET /about` (version, NOTICE.md, LICENSE).
- `/api/native/*` (app window only; web/native.js is the other half): hello, pick-open / pick-save (system dialogs,
  answer {id, name} or 204 on Cancel), read / write?id= (only files picked this session), download?name= (to Downloads),
  dialog (alert/confirm/prompt for macOS), edit?op=copy|cut|paste|selectAll|undo|redo (macOS), open-url?u= (http(s)/mailto
  in the browser), print (HTML body: a print window), quit.
- `2DCAD --serve [--port N]`: the same router (no /api/native) over HTTP on 127.0.0.1, no window; prints
  "running at http://…/" on stderr. test/dwg.test.mjs uses it.
web/native.js (classic script in index.html; does nothing outside the app): showOpenFilePicker / showSaveFilePicker
through the native dialogs where the webview lacks them (handles: kind, name, getFile(), createWritable()); window.close,
window.open (blank = print, /about = panel, web links = browser); no browser right-click menu outside text boxes; closing
the window runs QUIT (asks about unsaved drawings). macOS only: alert/confirm/prompt (sync XHR to /api/native/dialog),
Ctrl and Cmd + C/X/V/A/Z/Y in text boxes, Home/End to line start/end, Ctrl+click is a click (not a right-click); the menu
bar holds only the app menu (Hide, Quit) and auto-hides with the Dock while 2DCAD is active.
Windows: browser accelerator keys (F5, Ctrl+R/P/F, F7 caret browsing…) are off, so every key goes to the UI.
The Go shell (0.21) is kept in legacy/ (sh legacy/build.sh) until the Tauri builds are confirmed on both systems.
### web/layout.js (pure; no imports)
PAPER_SIZES, STD_SCALES, paperDims, printableRect, scaleLabel/parseScale, vpMatrix, modelToPaper/paperToModel, makeViewport,
fitViewport, splitRect (MVIEW 2/3/4), titleBlock, newLayout, ensureLayouts, findLayout, swapIn/swapOut/canonical, modelEnts,
paperEnts, plotPlacement({area, sheet, printable, scale, center, offset}) -> { s, ox, oy, toSheet, fits }.
UI (app.js): Model / layout tabs (right-click: New, Copy, Delete, Rename, Move, Plot), double-click in a viewport = MSPACE,
outside = PSPACE; commands MSPACE (MS), PSPACE (PS), MVIEW (MV), VPLAYER, LAYOUT (LO), TITLEBLOCK, PLOT (Ctrl+P, dialog),
-PLOT (command line), PREVIEW (Ctrl+Shift+P), PUBLISH (all layouts to one PDF). Status bar: MODEL/PAPER, viewport scale list
(1:1 … 1:1000, custom) and viewport lock. Ribbon: contextual Layout tab while a layout is current.
### web/hatch.js (pure; no imports)
PATTERNS (own definitions: SOLID, ANSI31, ANSI32, ANSI37, LINE, NET, NET3, DASH, DOTS, BRICK, HONEY, SQUARE, CROSS, GRATE, ZIGZAG),
findPattern(name, doc), buildRegions(ents,{islands}) -> {pick(pt, style) -> loops|null}, loopsFromObjects(ents),
hatchSegments(hatch, doc) -> {solid, segs:Float64Array[x1,y1,x2,y2..], count, dense, spacing}, solidTrapezoids(loops),
hatchArea(loops), pointInLoops(loops, p), transformLoops, hatchToLines.
### web/linetype.js (pure; no imports)
DEFAULT_LINETYPES, LINETYPE_LIBRARY (defaults + …2 half and …X2 double variants), LINEWEIGHTS, defaultLinetypes(),
effectiveLtypeName/effectivePattern/effectiveLwMM(ent, doc, parentInsert), toDashArray(pattern,k), dashPath(pts,pattern),
parseLineweight(text), lwLabel(lw), lwPixels(mm), currentProps(doc) -> {ltype?, lw?, ltscale?} for new objects.
### DXF notes
R12 output has no HATCH entity and no group 370/48: hatches are written as an anonymous *X block (LINE/POINT, or SOLID
trapezoids for solid fills) inserted at 0,0, with the hatch definition in XDATA (app 2DCAD) so 2DCAD reads it back as a
hatch; entity lineweight / ltscale go in XDATA (1000 LW 1070 n, 1000 LTS 1040 k); layer lineweight and
CELWEIGHT/CELTSCALE/LWDISPLAY go in 999 comments ("2DCAD LW=50"). LTYPE table, group 6 and $LTSCALE/$CELTYPE are native R12.
R2000+ input: HATCH polyline and edge paths (line, arc, ellipse, spline as fit/control points), 2/70/52/41/75 and
pattern lines (78/53/43-46/79/49) for unknown patterns; LTYPE 49 dashes; 6/370/48 on entities and layers.
Paper space: R12 holds one paper space, so only the first layout is written: its objects with group 67=1, a VIEWPORT id 1
for the sheet (our layout name / paper / margins in XDATA 2DCAD) and one VIEWPORT per viewport (view in ACAD MVIEW XDATA,
frozen layers as 1003, lock in XDATA 2DCAD). Further layouts are kept only in .2dcad files. Reading: R12 67=1 objects and
VIEWPORTs become Layout1; R2000+ LAYOUT objects map to their *Paper_Space blocks (active one's objects from ENTITIES),
VIEWPORT 12/22/45/90 and 331/341 frozen layers; anything unreadable falls back to model only.

### Round 7: palettes and managers (web/propmodel.js, web/layfilter.js, web/blockedit.js, web/managers.js)
```
Layer optional: frozen?:true (hidden, not selectable, not plotted; the current layer can't be frozen), plot?:false (shown, skipped
 by PLOT / PDF / SVG export), transp?: 0..90, desc?: string, xref?: name (dependent layer of an external reference, named NAME|layer).
Entity optional: transp?: 0..90 (absent = ByLayer). Screen only: drawn with alpha 1 - transp/100.
attdef { tag, prompt, def, x,y,h,rot, text (= tag, so it draws like text), style?, just?, align?, invisible?, constant? }
        // lives in block definitions; G.expandInsert never shows it (only the block editor does)
insert + attribs?: [{ tag, value, x,y,h,rot, style?, just?, align?, ax?, ay?, invisible?, constant?, layer?, color? }]
        // world positions; G.transform moves them with the insert; G.expandInsert returns each visible one as a text entity
Block optional: xref?: { path, loaded } (external reference: embedded copy of the attached drawing, drawn at 50% fade, not
 editable or explodable until bound); dep?: name (a nested block of that reference, named NAME|block).
 Bind: block becomes ordinary, NAME|x layers/blocks become NAME$0$x.
Doc optional: layiso { mode, prev:[{name, visible, locked, transp}], current } (LAYUNISO), insbase [x,y] (BASE outside the editor),
 _bedit { name, model: Entity[], base:[x,y] } only while the block editor is open (doc.ents then holds the block's objects with
 the base point at 0,0); BE.canonical(doc) drops it, and save / export / plot use LY.canonical(BE.canonical(doc)).
```
Properties palette: type dropdown (All (n), Line (2) …), sections General / Geometry / Text / Misc / Attributes per type
(propmodel.js propSections / applyProp; *VARIES* where objects differ), Quick Select (quickSelect) and Select Objects.
Layer Properties Manager (LAYER/LA, floating): Status, Name, On, Freeze, Lock, Plot, Color, Linetype, Lineweight, Transparency,
Description; sortable, filter box, multi-select rows; New / Delete / Set Current / Merge. Commands LAYISO LAYUNISO LAYOFF LAYON
LAYFRZ LAYTHW LAYLCK LAYULK LAYMCUR LAYMRG. Block editor BEDIT/BE (Block Editor contextual ribbon tab, banner, own background)
with BSAVE BSAVEAS BCLOSE BASE; saving re-synchronises attributes of every insert. ATTDEF/ATT, ATTEDIT/ATE, EATTEDIT (double-click
an insert with attributes; double-click one without opens BEDIT), ATTSYNC, WBLOCK/W, XATTACH/XA, XREF/XR palette
(Attach, Reload, Detach, Bind), BLOCKSPALETTE (drag a block onto the drawing). Typed x,y at an object or selection prompt picks there.
DXF side of all this: INTEGRATE-r7.md.

### Round 9: inquiry, editing, images, views (web/r9geom.js pure, web/r9.js commands, web/app9.js screens)
```
mline   { pts, closed, scale (default 1; MLINE starts at 20), just 'top'|'zero'|'bottom', style? }   // drawn as one polyline per
        style element (offsets × scale, mitred), + end caps when the style has them. Doc optional: mlstyles { NAME: { elements:[{offset,
        color?, ltype?}], caps } }, cmlstyle. STANDARD = offsets 0.5 / -0.5.
region  { loops:[[x,y]...] }      // closed outline(s), even-odd; drawn as outlines; UNION / SUBTRACT / INTERSECT by edge classification
wipeout { pts }                   // closed polygon filled with the background colour; doc.wipeoutFrame 0 off, 1 on (default), 2 shown not plotted
image   { x,y (insertion = lower-left), u:[x,y] (full width vector), v:[x,y] (full height vector), src (data URL, PNG / JPEG),
          pw, ph (pixels), name, jpeg? (JPEG copy for PDF when the PNG has alpha), clip? [[s,t]...] (0..1 image coords), clipOn?, fade? }
        // drawn before everything else; doc.imageFrame 0 / 1 (default) / 2. PDF: image XObject (DCTDecode, or FlateDecode with the PNG predictor).
polyline + cw? (constant width, PEDIT Width; DXF 43 / 40-41), pfit? { mode 'fit'|'spline', verts } (PEDIT Fit / Spline; Decurve restores verts)
dim kinds: 'ordinate' { p1 feature, p2 leader end, axis 'x'|'y', org (datum, the UCS origin) }, 'arclen' { c, r, a1, a2, p3 (arc location),
        p1/p2 the arc ends, arcsym? }, 'jogged' { c (true centre), p1 (centre override), p2 (on the arc), p3, pj (jog location) }.
Dim style keys: tol (DIMTOL), lim (DIMLIM), tp (DIMTP), tm (DIMTM), tdec (DIMTDEC); AN.formatTol / tolMode / setTolMode.
Doc optional: views [{ name, space 'model'|layout, cx, cy, scale, ucs? }], ucs { o, a } (absent = World; typed points are read in it,
        cmdparse.parsePointInput ctx.ucs), ucsPrev, ucsNamed, ucsicon { off, origin }.
```
DXF / DWG: the round 9 objects and the three new dimension kinds go out as anonymous *T blocks of what they draw (dxf.js lowerForDXF).
App: tiled model viewports (VPORTS; app.js tiles / tileRects, each tile its own view, click to activate), OPTIONS stored in
localStorage '2dcad.options', automatic save in '2dcad.autosave' with a recovery offer at start, SCRIPT runner and ACTRECORD / ACTSTOP.
Commands reach app internals through r9.js HOOKS, filled in by app.js.

### Round 10: dynamic blocks, PDF underlays, sheet sets, fields, data extraction
(web/dynblock.js, web/pdfread.js, web/fields.js pure; web/r10.js commands; web/app10.js screens)
```
Block optional: dyn { params:[{ name, type:'linear'|'point'|'rotation'|'flip'|'visibility'|'lookup', p1,p2 | p | c,r,a0, value?, vset? { type:'list', list }
        | { type:'incr', incr, min, max }, states?:[{ name, hidden:[ids] }], cols?, rows?:[{ label, vals }] }],
        actions:[{ name, type:'stretch'|'move'|'rotate'|'flip', param, ids, frame?, end?:'p1'|'p2' }] }   (block coordinates)
 dynOf?: name (anonymous per-insert copy *U<n> of a dynamic block, its evaluated geometry), underlay?: { name, page, w, h } (PDF page as
 polylines / solid hatches / text in mm, block named *U<n>).
insert + dynBlock? (definition name), dyn? { paramName: value } (linear distance, point offset [dx,dy], rotation radians, flip 0/1,
        visibility state name, lookup row label); block is then the insert's own *U copy (dynblock.applyValues rewrites it).
insert + ufade? 0..80 (underlay fade, default 25), uclip? [x0,y0,x1,y1] (block coordinates), uclipOn? (PDFCLIP).
text / mtext + fld? (source with %<...>% field codes; text holds the last value). Doc optional: pdfsnap 0, fielddisplay 0,
 sheetset { name, project, desc }; layout + sheet? { number, title, desc, rev }.
doc._bedit + dyn (editor copy, editor ids), vstate, vhide (ids hidden on screen), bvmode.
```
Everything that draws, plots or writes DXF / DWG sees ordinary blocks; grips (kind 'dyn'), the Properties palette (Custom) and the
block editor know the parameters. Fields re-evaluate after every change (app.js queueFields).

### Round 11: polyline arcs and widths, true ellipses, layer states, XCLIP, aliases, DIMBREAK, SPELL
(web/bulge.js and web/r11lib.js pure; web/words.js word list; web/r11.js commands; web/app11.js screens)
```
geom.js: polyline segments with a bulge are arc primitives (bbox, dist / nearest, snaps incl. arc midpoints and centres,
 intersect, offset (arcs keep their centre), trim / extend (round the arc) / break / join (arcs join as bulges), explode → arcs,
 fillet polyline → bulges, transform (mirror negates bulges)). Ellipse primitive 'e': sampled, then 2-D Newton on both parameters.
 filletCurves / chamferCurves(e1, pick1, e2, pick2, r | d1,d2, trim) for line / arc / circle pairs; settings.trimmode (TRIMMODE).
DXF: R12 POLYLINE/VERTEX 42 + 40/41; R2000 LWPOLYLINE 42 (+40/41 or 43) and ELLIPSE; R12 writes an ellipse as a POLYLINE with the
 true ellipse in XDATA (1000 ELL, 1040 cx cy mx my ratio a1 a2) and reads it back as an ellipse.
Doc optional: layerStates { [name]: { desc?, saved, current, layers:{ [layer]: { visible, frozen, locked, plot, color, ltype, lw, transp } } } }
 (export / import as JSON, format '2dcad-layerstates'), dimBreakSize (default 3.75).
insert + xclip? { pts (block coordinates), on } — expandInsert clips its world objects to the boundary (curves are cut into polylines).
dim + breaks? [{ p:[x,y] (on the dimension geometry), size }] — dimGeometry leaves gaps there (DIMBREAK Auto / Manual / Remove).
Aliases: user edits in localStorage '2dcad.aliases' ({ alias: CMD | null }), text files 'ALIAS,*COMMAND' (';' comments).
SPELL: built-in list + user words in localStorage '2dcad.spell.custom'.
```

## Round 12: big drawings (entities are values)
- Never change an entity object in place once it is in the drawing: build a new object (`{ ...e, x1: 5 }`, with new
  nested arrays where they change) and hand it to update/replace. Undo records share entity objects and deep-freeze
  them (web/undo.js), so an in-place edit throws. Block definitions, layers, layouts and settings may still be
  edited in place (they are recorded as JSON).
- web/spindex.js indexes `doc.ents` by bounding box; app.js keeps it in step. Commands get `c.visibleEnts(rect)`,
  `c.viewRect()` and `c.bbox(e)` for local searches. Timings: test/BENCH.md.
