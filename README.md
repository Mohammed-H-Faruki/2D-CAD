# 2DCAD 0.23 — 2D drafting for Windows and macOS

A free drafting app that opens and saves DWG and DXF. One app for Windows and macOS, no internet needed.

## Start on Windows
1. Either run the installer **2DCAD_0.23.0_x64-setup.exe**, or use the portable **2DCAD-0.23.0-windows-x64-portable.exe**:
   copy it anywhere and double-click it (DWG support is inside the exe).
2. It opens in its own window. Closing the window asks about unsaved drawings, then quits.
3. Windows SmartScreen may warn because the exe isn't signed: More info > Run anyway.
4. 2DCAD uses Microsoft Edge WebView2, which Windows 10 and 11 already have (the installer adds it if it's missing).

## Start on macOS
1. Open **2DCAD-0.23.0-macos-universal.dmg** and drag **2DCAD** to Applications (or unzip the .zip). It runs on Apple
   silicon and Intel Macs with macOS 11 or later.
2. The first time, macOS blocks the app because it isn't signed. On **macOS 15 (Sequoia) and later**, right-click >
   Open no longer gets past this. Instead:
   1. Double-click 2DCAD in Applications once. macOS says it can't check it: click **Done** (or OK).
   2. Open **System Settings > Privacy & Security**, scroll down to the message about 2DCAD and click **Open Anyway**.
   3. Confirm with your password or Touch ID, then click **Open Anyway** once more.
   On macOS 14 and earlier, right-click (or Ctrl+click) 2DCAD in Applications > **Open** > **Open** also works.
   If macOS says the app "is damaged", run `xattr -dr com.apple.quarantine /Applications/2DCAD.app` once in
   Terminal. After that it opens normally.
3. 2DCAD works with a Windows mouse and keyboard exactly as on Windows:
   - **Ctrl** shortcuts are the same as on Windows (Ctrl+C, Ctrl+V, Ctrl+Z, Ctrl+Y, Ctrl+S, Ctrl+O, Ctrl+N, Ctrl+P…);
     the Mac's Cmd key does the same where a Mac user would expect it. Ctrl+click is a click with Ctrl held, not a
     right-click; right-click, the middle button (pan) and the wheel (zoom) work as on Windows.
   - The Apple menu bar and the Dock hide themselves while 2DCAD is in front (move the mouse to the very top or
     bottom edge to see them). 2DCAD puts nothing in the menu bar except the app menu (Hide, Quit).
   - **F1–F12:** on a Mac laptop keyboard the top row controls brightness and volume unless you turn on System
     Settings > Keyboard > Keyboard Shortcuts > Function Keys > "Use F1, F2, etc. keys as standard function keys" (or
     hold **fn**). A Windows keyboard sends F-keys as F-keys. macOS keeps a few keys for itself: Ctrl+Left/Right and
     Ctrl+Up/Down switch desktops and show Mission Control, F11 may show the desktop. Turn those off under System
     Settings > Keyboard > Keyboard Shortcuts > Mission Control if you use them in 2DCAD.

## Files
- **DWG** opens and saves (versions R13 to 2018 read; R14 to 2018 written) through the free GNU LibreDWG library, which
  comes with the app (inside the Windows exe, inside 2DCAD.app on macOS).
- **.2dcad** is the native drawing file. Older .lwd files from version 0.1 still open.
- **DXF** opens and saves in 2018, 2000 and R12 format. Layers, colours, blocks, every kind of dimension (ordinate,
  arc length and jogged too), pictures, wipeouts, multilines, closed splines, 3D faces and old-style polylines come
  through as themselves in DXF 2018 and DWG (DXF 2000 has no arc length or jogged dimensions; R12 has none of the newer objects).
- **Files that keep everything.** Objects 2DCAD doesn't show yet (3D solids and surfaces, PDF underlays, lights,
  geometric tolerances, the hidden states of dynamic blocks, objects of other add-ons…) are carried through unchanged:
  saving the drawing as DWG, DXF 2000 / 2018 or .2dcad writes them back. Pictures stay pictures: the desktop app reads
  them from beside the drawing when it opens and writes them beside it when it saves (never over another file).
- **SVG and PDF** export (A4 or A3, portrait or landscape), and Print.
- Drag a file onto the drawing area to open it. On macOS, the first Save of a dropped file asks where to save it.
- **Nothing is lost without a word.** The command line names the objects a file holds that 2DCAD keeps without showing
  them. When something can't be kept (objects of other programs stored as proxies), or a 2DCAD object goes into a plainer
  form (a table becomes plain lines and text, a multileader with text a block, constraints stay in .2dcad files only),
  a save asks first, naming each one.
- **Backups:** with ISAVEBAK on (the default), saving over a drawing first copies the old file beside it
  (plan.dwg → plan.bak, plan.2dcad → plan.2dcad.bak).
- **Automatic save and recovery:** every open drawing with changes is kept every SAVETIME minutes (10 by default),
  at any size, in 2DCAD's own data folder. After a crash, a forced quit or a power cut, the next start offers them
  all back (DRAWINGRECOVERY shows them at any time). Settings, recent files and automatic saves stay where they are
  from one start to the next; settings from version 0.21 are moved over once.

## Layouts and plotting
- **Model and layout tabs** under the drawing. A layout shows the sheet with its printable area; new drawings get Layout1 and Layout2 with a simple title block (TITLEBLOCK turns it off). Right-click a tab for New, Copy, Delete, Rename and Move; double-click to rename.
- **Viewports:** MVIEW (MV) makes them (two corners, Fit, or 2/3/4 at once). Double-click inside one to work in it (MS), double-click outside to get back to the paper (PS). Set its scale from the list on the status bar (1:1 to 1:1000 or custom) and lock it with the padlock beside it. VPLAYER, or the viewport-freeze button that appears in the layers palette on a layout, freezes a layer in one viewport only.
- **PLOT (Ctrl+P):** PDF, SVG or the system printer; paper size, plot area (Layout, Extents, Display, Window), scale (fit or mm = units), centre or offset, colour / monochrome / grayscale, lineweights, orientation, Preview and Apply to Layout. PUBLISH puts every layout into one multi-page PDF.
- DXF keeps the first layout and its viewports (R12 holds one paper space); further layouts are kept in .2dcad files.

---

# Coming from AutoCAD

You can work the way you already do. Type a command or its short name at the command line and press Enter.

## Screen layout
- Ribbon across the top with Home, Insert, Annotate, Parametric, View, Manage and Output tabs, a quick-access strip and an app menu.
- Properties palette on the left (Ctrl+1), layers as a palette, command line docked at the bottom (Ctrl+9), then Model and Layout tabs and the status bar.
- Right-click menus change with what you're doing. Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste objects.
- The icons are 2DCAD's own drawings, placed where you'd look for them.

## Layouts and plotting
- Model and Layout tabs at the bottom. Each layout is a paper sheet with viewports and a simple title block you can edit or turn off.
- Double-click inside a viewport to work in the model through it, double-click outside to go back to the paper. Set the viewport scale from the status bar.
- PLOT (Ctrl+P): PDF, SVG or the printer, paper size, plot area (Layout, Extents, Display, Window), scale, colour or monochrome, lineweights, preview. PUBLISH puts every layout in one PDF.

## Palettes and managers
- Properties palette (PR, Ctrl+1) with General, Geometry and Text sections, *VARIES* for mixed selections, and Quick Select.
- Layer Properties Manager (LA) with On, Freeze, Lock, Plot, Color, Linetype, Lineweight, Transparency and Description columns.
- Block editor (BE) with dynamic block parameters and actions, attributes (ATT, ATTEDIT), WBLOCK, a Blocks palette, and external references (XR) with Reload, Detach and Bind.
- Sheet Set Manager (SSM, Ctrl+4) listing the layouts as numbered sheets, and Data Extraction (DX) for block counts.
- Every palette docks on the left or right, floats, or auto-hides to a strip on the edge. Drag a dock's inner edge to change its width (double-click for the default), drag the bar between stacked palettes to share the height, drag a title bar off a dock to float it and onto a window edge to dock it, and resize a floating palette from any edge or corner. The layout is remembered; View > Palettes > Reset Palettes (RESETPALETTES) puts it back.

## Habits that carry over
- **Enter or Space** on an empty command line repeats the last command. **Esc** cancels.
- **Right-click** acts as Enter. **Delete** erases the selected objects.
- Select objects first, then run MOVE, COPY, ROTATE and the other edit commands, or run the command and select.
- **Selection:** click, drag left to right for a window (fully inside), right to left for crossing (touching). Shift+click removes.
- **Typed points:** `x,y` absolute, `@dx,dy` relative, `@dist<angle` polar, or type a distance and point the cursor for direction.
- **F3** object snap, **F7** grid, **F8** ortho, **F9** grid snap, **F10** polar tracking, **F11** object snap tracking, **F12** dynamic input, **F2** command history, **F1** help.
- **Grips:** select objects with no command running, click a grip and drag. Enter or Space cycles stretch, move, rotate, scale and mirror; type C to copy, B for a new base point.
- **Snap overrides:** Shift+right-click for the snap menu, or type END, MID, CEN, QUA, INT, PER, NEA, TAN, INS, FROM or M2P at a point prompt.
- **Selection options** at Select objects: W, C, F, WP, CP, ALL, L, P, R, A, U. Press-drag-release draws a lasso.
- Transparent commands with an apostrophe during another command: 'Z, 'P.
- **Mouse:** wheel zooms at the cursor, middle-drag pans, double-click the wheel to zoom extents.
- Dark drawing area by default. Layer colours use the same colour numbers (1 red, 2 yellow, 3 green, 4 cyan, 5 blue, 6 magenta, 7 white, 8 and 9 grays, up to 255).
- Snaps: endpoint, midpoint, centre, quadrant, intersection, insertion point.

## Commands and short names

| Draw | Short names |
|---|---|
| LINE | L |
| PLINE | PL, POLYLINE |
| RECTANG | REC, RECT |
| CIRCLE (centre-radius, 2P, 3P) | C |
| ARC (3-point, centre-start-end) | A |
| POLYGON | POL |
| ELLIPSE | EL |
| TEXT (single line, 15 justifications) | T, DT |
| MTEXT | MT |
| HATCH (picked points follow their boundary; AS turns that off; HPGAPTOL closes small gaps) | H, BH |
| GRADIENT (two colours, linear, cylinder or spherical) | GD |
| TABLE (title and header rows, double-click a cell to type) | TB |
| SPLINE (fit points or control vertices) | SPL |
| XLINE (Hor, Ver, Ang, Bisect, Offset) / RAY | XL / RAY |
| DONUT | DO |
| REVCLOUD (Arc length, Rectangular, Polygonal, Object) | RC |
| POINT, with PTYPE / PDMODE / PDSIZE for its look | PO, DDPTYPE |
| BOUNDARY (closed polyline or region from a picked area; Islands, Object type) | BO |
| REGION, UNION, SUBTRACT, INTERSECT | REG, UNI, SU, IN |
| WIPEOUT (points or a closed polyline; Frames on, off, shown but not plotted) | WIPEOUT |
| MLINE (Justification Top/Zero/Bottom, Scale, STyle), MLSTYLE, MLEDIT (CC, OC, MC, CT, OT, CJ, AV, DV) | ML |
| IMAGEATTACH (PNG or JPEG, kept inside the drawing), IMAGECLIP (rectangular or polygonal), IMAGEFRAME | IAT, IM / ICL |

| Modify | Short names |
|---|---|
| MOVE | M |
| COPY | CO, CP |
| ROTATE | RO |
| SCALE | SC |
| MIRROR | MI |
| OFFSET | O |
| TRIM | TR |
| EXTEND | EX |
| FILLET | F |
| CHAMFER | CHA |
| STRETCH | S |
| ARRAY (rectangular, polar) | AR |
| JOIN | J |
| BREAK | BR |
| ERASE | E, DEL |
| EXPLODE | X |
| MATCHPROP | MA |
| TEXTEDIT | ED, DDEDIT |
| HATCHEDIT | HE |
| CHPROP | CHPROP |
| LENGTHEN (DElta, Percent, Total, DYnamic) | LEN |
| DIVIDE / MEASURE (point or block at each station) | DIV / ME |
| OVERKILL (drops copies, merges overlapping lines) | OVERKILL |
| TABLEDIT (cell text, merge, alignment), TABLESTYLE | TABLEDIT, TS |
| ALIGN (one or two point pairs, optional scale) | AL |
| PEDIT (Close/Open, Join, Width, Edit vertex, Fit, Spline, Decurve, Reverse, Undo, Multiple) | PE |
| REVERSE | REVERSE |
| ROTATE and SCALE Copy / Reference (with Points) | RO / SC |
| BLEND (smooth curve between two ends) | BLEND |
| DRAWORDER (Front, Back, Above, Under) | DR |

| Dimensions | Short names |
|---|---|
| DIM (asks which kind) | DIM |
| DIMLINEAR | DLI |
| DIMALIGNED | DAL |
| DIMRADIUS | DRA |
| DIMDIAMETER | DDI |
| DIMANGULAR | DAN |
| DIMCONTINUE | DCO |
| DIMBASELINE | DBA |
| DIMSTYLE | D, DST |
| DIMEDIT, DIMTEDIT | DED |
| MLEADER, LEADER | MLD, LE |
| DIMORDINATE (Xdatum, Ydatum, measured from the UCS origin) | DOR |
| DIMARC (Partial) | DAR |
| DIMJOGGED | DJO, JOG |
| QDIM (Continuous, Baseline, Ordinate, Radius, Diameter) | QDIM |
| DIMSPACE (value or Auto) | DIMSPACE |
| Tolerances: DIMTOL, DIMLIM, DIMTP, DIMTM, DIMTDEC, or DIMTOL as a command (None, Symmetrical, Deviation, Limits) | DIMTOL |
| FIND (dialog; -FIND on the command line: Match case, Whole words, Selection) | FIND |
| STYLE (text styles) | ST |

| Blocks, layers, inquiry | Short names |
|---|---|
| BLOCK | B |
| INSERT | I |
| LAYER (also typed New, Set, On, Off, Lock, Unlock, Color) | LA |
| DIST | DI |
| AREA (points, Object, Add area, Subtract area) | AA |
| MEASUREGEOM (Distance, Radius, Angle, ARea, Quick) | MEA |
| MASSPROP (regions and closed shapes; can write a .mpr file) | MASSPROP |
| ID | ID |
| LIST | LI |
| PURGE | PU |
| PROPERTIES | PR, CH, Ctrl+1 |
| QSELECT | QSELECT |
| LAYISO, LAYUNISO, LAYOFF, LAYON, LAYFRZ, LAYTHW, LAYLCK, LAYULK, LAYMCUR, LAYMRG | |
| BEDIT | BE |
| ATTDEF | ATT |
| ATTEDIT | ATTEDIT |
| WBLOCK | W |
| XREF, XATTACH | XR |
| LINETYPE | LT |
| LTSCALE | LTS |
| LWEIGHT | LW |
| LWDISPLAY | LWT |

| View and file | Short names |
|---|---|
| ZOOM (Extents, Window, Previous, All, scale) | Z |
| VIEW (View Manager), -VIEW (?, Delete, Restore, Save, Window) | V |
| VPORTS / -VPORTS in model space (Single, 2, 3, 4, Join); click a viewport to make it current | VPORTS |
| UCS (origin, NAmed, OBject, Previous, World, Z, 3point), UCSICON, PLAN | UCS |
| SCRIPT (.scr: each space or line end is an Enter, ; starts a comment) | SCR |
| APPLOAD (load .lsp files, Startup Suite); each C:NAME function in a file becomes a command | AP |
| Typed LISP at the Command prompt: `(+ 1 2)`, `!var`, or `(…)` as the answer to a prompt | |
| ACTRECORD / ACTSTOP (record what you type and pick, save it as a .scr) | ACTRECORD |
| OPTIONS (Display, Open and Save with automatic save, Drafting, Selection, User Preferences) | OP |
| PAN | P |
| REGEN | RE |
| UNDO / REDO | U, Ctrl+Z / Ctrl+Y |
| NEW, OPEN, QSAVE, SAVEAS, CLOSE | Ctrl+N, Ctrl+O, Ctrl+S |
| Save as DXF | DXFOUT |
| PLOT / print | PLOT, Ctrl+P |
| PUBLISH (all layouts to one PDF) | PUBLISH |
| MVIEW | MV |
| MSPACE / PSPACE | MS / PS |
| LAYOUT | LAYOUT |
| VPLAYER | VPLAYER |

| Groups, isometric, selection | Short names |
|---|---|
| GROUP (Name, Description), UNGROUP, GROUPEDIT (Add, Remove, Rename) | G |
| PICKSTYLE (group selection on or off) | Ctrl+Shift+A |
| Selection cycling (overlapping objects) | Ctrl+W, Shift+Space |
| ISODRAFT (Orthographic, Left, Top, Right), ISOPLANE | F5 or Ctrl+E steps the plane |
| ELLIPSE Isocircle | EL, then I |

| Parametric | Short names |
|---|---|
| GCHORIZONTAL, GCVERTICAL, GCPARALLEL, GCPERPENDICULAR, GCCOINCIDENT, GCFIX, GCEQUAL, GCTANGENT, GCCONCENTRIC | GEOMCONSTRAINT, GCON |
| DCLINEAR, DCHORIZONTAL, DCVERTICAL, DCALIGNED, DCRADIUS, DCDIAMETER, DCANGULAR | DIMCONSTRAINT, DCON |
| PARAMETERS (change a dimensional value), DCEDIT (or double-click it) | PAR |
| DELCON, AUTOCONSTRAIN | AUTOC |
| CONSTRAINTBAR (Show, Hide), DCDISPLAY | CBAR |

Constraints are kept in .2dcad files only; DXF and DWG files get the plain geometry.

| Dynamic blocks (in the block editor) | Short names |
|---|---|
| BPARAMETER: Linear, Point, Rotation, Flip, Visibility, looKup (Name, Value set: List or Increment) | PARAM, BPARAM |
| BACTION: Stretch or Move (linear, point), Rotate, Flip, Lookup | AC |
| BVSTATE (New, Set, Rename, Delete, List), BVSHOW, BVHIDE, BVMODE | BVS |
| BLOOKUPTABLE (rows of parameter values; reverse lookup shows the matching row) | |
| Inserts get arrow, square, circle, triangle and list grips; the Properties palette shows the parameters under Custom | |

| References, fields, sheets, data | Short names |
|---|---|
| PDFATTACH (page, insertion point, scale, Unit, rotation), PDFCLIP (New boundary, ON, OFF, Delete), PDFADJUST (Fade), PDFSNAP | PDFOSNAP |
| FIELD (Date, Filename, Sheet number / title / description / revision, Sheet set, Project, Scale, Object property), UPDATEFIELD, FIELDDISPLAY | |
| SHEETSET: Sheet Set Manager palette (open, properties, renumber, publish selected sheets to one PDF) | SSM, Ctrl+4 |
| DATAEXTRACTION (to a table or a CSV file), COUNT (List, or pick a block to highlight every copy) | DX |

Fields are typed straight into text as `%<Date>%`, `%<Date "dd/MM/yyyy">%`, `%<SheetNumber>%`, `%<Object(id).Area "2">%` and so on, and show
on a light grey background. The title block on new layouts uses them, so sheet numbers, titles, the project, the date and the scale follow
the Sheet Set Manager. A PDF underlay at scale 1 has the page's real size in millimetres.

## Not there yet
- Dynamic blocks: no XY, polar, alignment or base-point parameters, no array, scale or polar stretch actions, no chained parameters,
  no BTESTBLOCK, and parameters are not grip-edited inside the block editor. A dynamic block nested inside another block shows its
  definition as drawn. DXF and DWG get each dynamic insert as an anonymous block of its current shape, so the parameters stay in .2dcad files.
- PDF underlays: the reader handles plain and Flate-compressed content and object streams with lines, curves, rectangles, fills and colours.
  Not shown: images, shadings and patterns, dashes, text in embedded or Type 3 fonts, other compression filters, encrypted files;
  clipping paths inside the PDF are ignored. PDF layers (PDFLAYERS) are not there. Underlays go to DXF and DWG as plain blocks.
- Sheet sets cover the layouts of one drawing; sheet sets spanning several drawing files (.dst) are not there.
- Xref clipping, layer states, Design Center and tool palettes.
- DWG support has only been tested with LibreDWG itself and an independent DXF checker (all 168 LibreDWG sample drawings open, save and open again with the same objects), not yet with files saved back into AutoCAD.
- Tables and multileaders with text are written to DXF / DWG as blocks of lines and text (2DCAD reads its own back as tables and multileaders); regions as plain lines. Objects of other programs stored as proxies are not kept.
- UCS is 2D only: typed coordinates, the coordinate display, the icon and ordinate datums follow it, but the grid, ortho and the view stay square to the World axes, and PLAN zooms to extents instead of turning the view.
- No SPELL, no DIMBREAK. AutoLISP (.lsp) runs; VBA, .NET / ObjectARX and the ActiveX (vla-, vlax-, vlr-) functions do not.
- MLEDIT crosses and tees turn the multilines into lines; corner joints, adding and deleting vertices keep them as multilines.
- Region booleans work on straight-edged outlines (circles become fine polygons).
- Only Layout1 is written to DXF files. Other layouts are kept in .2dcad files.
- Ellipses and rounded polyline corners are kept as short straight segments. Splines, open and closed, keep their fit or control points and are written as SPLINE in DXF 2000 / 2018 and DWG.
- FILLET works between lines and polylines, not between a line and an arc.

## Build from source
The interface is plain JavaScript in `web/` (no build step). The desktop app is a Tauri 2 shell in `src-tauri/` (Rust).
Tests: `for f in test/*.mjs; do node $f; done`.

Needs Rust (stable, from https://rustup.rs) and Node.js 18+ for the Tauri command-line tool.

**Windows** (x64, Visual Studio Build Tools with "Desktop development with C++"):
```
npx @tauri-apps/cli@2 build --bundles nsis
```
gives the portable `src-tauri\target\release\2DCAD.exe` (DWG converter built in, from `embedded\dwgconv.exe.gz`) and the
installer in `src-tauri\target\release\bundle\nsis\`.

**macOS** (Xcode command line tools; `brew install autoconf automake libtool` for LibreDWG):
```
rustup target add aarch64-apple-darwin x86_64-apple-darwin
git clone https://github.com/LibreDWG/libredwg /tmp/libredwg   # then: git -C /tmp/libredwg checkout 36803bb1
SRC=/tmp/libredwg ARCHS="arm64 x86_64" sh tools/build-libredwg.sh macos
for t in universal aarch64 x86_64; do cp tools/libredwg-build/macos/dwgconv src-tauri/binaries/dwgconv-$t-apple-darwin; done
npx @tauri-apps/cli@2 build --target universal-apple-darwin --bundles app,dmg
```
gives `2DCAD.app` and a .dmg under `src-tauri/target/universal-apple-darwin/release/bundle/`. Builds are unsigned
(ad-hoc signed on macOS), see "Start on macOS" for the first launch.

**Linux** (for development only): install the WebKitGTK 4.1 development packages, then `cd src-tauri && cargo run`.
`2DCAD --serve --port 8080` runs without a window and serves the same UI and API at http://127.0.0.1:8080/.

**GitHub Actions** (`.github/workflows/build.yml`) builds both on every push to main (and to the tauri-shell branch
until it is merged) and on `v*` tags, and keeps the Windows exe and installer and the macOS .zip and .dmg as workflow
artifacts (Actions > the run > Artifacts). Nothing is published as a release from there.

The 0.21 Go shell is kept in `legacy/` until the new builds are confirmed: `sh legacy/build.sh` (Go 1.22+).

## Licence
2DCAD is free software under the GNU General Public License v3 or later (see LICENSE and NOTICE.md). DWG support comes from GNU LibreDWG (GPLv3+); NOTICE.md says which source it is built from and where to get it.
