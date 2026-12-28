# 2DCAD vs AutoCAD (2D drafting): gap list

Compared against the current AutoCAD release's documented 2D behaviour (command and system variable reference,
default alias file, shortcut keys) and against 2DCAD 0.12 as the code stands (`web/`, runtime command and alias
tables dumped by booting `web/app.js` in node: 281 commands, 190 aliases).

Legend
- **P1**: felt in the first minutes by a drafter coming from AutoCAD.
- **P2**: felt in daily work.
- **P3**: a tiny detail, but still a difference.
- Each row: priority | what AutoCAD does (in our own words) | what 2DCAD does now | the fix.
- Sorted P1 to P3 inside each area.
- ✓ = done. Round 14 (all P1 rows): choices made where AutoCAD leaves room — Quick TRIM / EXTEND takes picks, Fence, Crossing and a click
  in empty space (a crossing window) rather than a freehand drag; double-clicking a hatch runs HATCHEDIT; INSERT shows the Blocks palette
  and still takes a typed name (-INSERT / CLASSICINSERT stay command-line only); new drawings use ISO-25 and a first Save offers DWG 2018;
  pen tables ship as monochrome / grayscale / acad / screening 50% and read .ctb files or our own JSON pen lists. "Own" means write our own text, icons and data; never copy Autodesk's.
- Round 16 (P2 rows of sections 12-27): LAYER, BLOCK, PURGE and DIMSTYLE now open their dialogs / palette as in AutoCAD, and old tests that typed their options were moved to -LAYER (-LA), -BLOCK (-B), -PURGE (-PU) and -DIMSTYLE; -INSERT asks the X scale (Corner/XYZ), then the Y scale, then the rotation, so typed inserts got the Y-scale Enter; DIMBLK ArchTick is its own architectural tick.
- Round 17 (all P3 rows): BOUNDARY, OVERKILL, HATCHEDIT, LINETYPE and LWEIGHT open dialogs as in AutoCAD, so old tests that typed their options moved to -BOUNDARY (-BO), -OVERKILL, -HATCHEDIT, -LINETYPE and -LWEIGHT; POLARMODE is the polar bit code (polar on / off is AUTOSNAP 8 or F10); the grid covers LIMITS unless GRIDDISPLAY has bit 1 (new drawings keep the grid off, to match the user's reference screen); Ctrl+2 / Ctrl+3 open the content browser and tool palettes.
- Round 20 (the "Second pass" rows): -BLOCK erases its objects (OOPS brings them back) and DIMCONTINUE / DIMBASELINE take Enter as Select, so old tests now insert the block themselves and end a chain with two Enters; an untouched layout viewport zooms to the model on its first visit (scale rounded down to a standard one); the browser opens on the Start tab (STARTMODE 1; tests with no page address skip it); hatches default to Outer islands; the grid stays off in new drawings, to match the user's reference screen.
- Round 21 (the "Third pass" rows): STYLE, ATTDEF, TABLESTYLE and TABLE open their dialogs as in AutoCAD, so old tests that typed their options moved to -STYLE, -ATTDEF (-ATT), -TABLESTYLE and -TABLE; the command history starts empty; a click outside a dialog no longer closes it; AREA asks [Arc/Length/Undo/Total] with Enter = Total.
- Round 15 (P2 rows of sections 1-11): a command name typed at a prompt is now refused as in AutoCAD (type 'NAME for the ones that run inside a command), so old tests that leaned on the restart were given the missing Enter / Escape; PICKBOX 3 means a 6 CSS-pixel pick box; NEW opens the template list (2dcad-iso / imperial / blank, kept templates, files); arrays are anonymous `*AR` blocks that keep their parameters.

---

## 1. Command aliases (default alias file, 2D only)

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | T starts MTEXT; DT starts single-line TEXT | T starts TEXT (cmdparse.js ALIASES) | Point T and -T at MTEXT; keep DT and DTEXT on TEXT |
| ✓ P1 | OS opens object snap settings; DS and SE open drafting settings | no OSNAP / DSETTINGS command, aliases missing | Add DSETTINGS dialog (see section 18) and OS, -OS, DS, SE, DDOSNAP |
| ✓ P1 | UN opens UNITS, -UN the command-line version | no UNITS command | Add UNITS / -UNITS with UN, -UN |
| ✓ P2 | COL / COLOUR open the colour picker for new objects (COLOR) | no COLOR command (only the ribbon widget) | Add COLOR (Select Color dialog) and -COLOR, aliases COL, COLOUR |
| ✓ P2 | REN / -REN rename named objects (RENAME) | no RENAME | Add RENAME dialog and -RENAME (layers, blocks, styles, views, layouts) |
| ✓ P2 | QC / Ctrl+8 open QuickCalc | none | Add a small calculator palette plus 'CAL for typed expressions |
| ✓ P2 | -CH runs CHANGE (point, properties) | missing; CHPROP exists | Add CHANGE (Change point / Properties) and alias -CH |
| ✓ P2 | FI runs FILTER (saved selection filters) | missing | Add FILTER dialog (object type + property rules) and alias FI |
| ✓ P2 | PA runs PASTESPEC | missing | Add PASTESPEC (paste as objects / as block / as text) and PA |
| ✓ P2 | SPE runs SPLINEDIT | no SPLINEDIT | Add SPLINEDIT (Close/Join/Fit data/Edit vertex/convert to Polyline/Reverse/Undo) |
| ✓ P2 | MLS, MLA, MLC, MLE run MLEADERSTYLE, MLEADERALIGN, MLEADERCOLLECT, MLEADEREDIT | none of these exist | Add the four commands and aliases |
| ✓ P2 | DCE runs DIMCENTER; CENTERMARK / CENTERLINE commands exist | none | Add DIMCENTER, CENTERMARK (CM), CENTERLINE (CL) |
| ✓ P2 | DOV / DRE / DDA run DIMOVERRIDE / DIMREASSOCIATE / DIMDISASSOCIATE | none | Add with associative dims (section 13) |
| ✓ P2 | TOL runs TOLERANCE (feature control frame) | none | Add TOLERANCE with own symbol drawings |
| ✓ P2 | DJL runs DIMJOGLINE | none | Add DIMJOGLINE (Add / Remove) |
| ✓ P2 | -B, -I, -PU, -AR, -BO, -H, -LA, -LT, -XR, -W, -V, -G, -ATT, -ATE run command-line forms | most dash forms missing (-LAYER, -HATCH etc. exist; -B, -I, -PU, -AR, -BO, -LT, -XR, -W, -V, -G, -ATT, -ATE do not) | Add every dash alias; where the plain command will open a dialog, keep the prompt version on the dash name |
| ✓ P2 | ER opens EXTERNALREFERENCES palette | EXTERNALREFERENCES alias exists, ER does not | Add ER |
| ✓ P2 | REA runs REGENALL, RA runs REDRAWALL | missing | Map both (REGEN already redraws every tile) |
| ✓ P2 | ISOLATE / UNISOLATE / UNHIDE aliases | missing | Add as aliases of ISOLATEOBJECTS / UNISOLATEOBJECTS |
| ✓ P2 | ARR, ARS, ARU, ARM: action recorder aliases | ARR and ARS missing; no ACTUSERINPUT / ACTUSERMESSAGE | Add ARR, ARS; add the two prompt-request actions |
| ✓ P2 | XB / -XB bind xref parts (XBIND) | no XBIND | Add XBIND for layers/blocks/styles of a reference |
| ✓ P2 | TA runs TEXTALIGN | none | Add TEXTALIGN (align several texts to a line) |
| ✓ P3 | IM opens the image manager (IMAGE), IAT attaches | IM attaches directly | Point IM at the references palette's image list |
| ✓ P3 | GR opens Options at the Selection tab | missing | Add GR → OPTIONS (Selection tab) |
| ✓ P3 | TEDIT runs TEXTEDIT | missing | Add alias |
| ✓ P3 | LMAN runs LAYERSTATE | missing | Add alias |
| ✓ P3 | BS runs BSAVE | missing | Add alias |
| ✓ P3 | CT runs CTABLESTYLE | no CTABLESTYLE | Add command and alias |
| ✓ P3 | HB runs HATCHTOBACK, TEXTTOFRONT also exists | neither | Add both (they only reorder draw order) |
| ✓ P3 | SN runs SNAP (spacing, rotate, style, type) | no SNAP command | Add SNAP command (see section 8) |
| ✓ P3 | EXIT / QUIT close the program | none | Add QUIT / EXIT (asks to save each open drawing) |
| ✓ P3 | EXP / IMP open EXPORT / IMPORT dialogs | none (EXPORTDXF etc. only) | Add EXPORT (type list) and IMPORT (DXF, PDF) |
| ✓ P3 | DRM opens drawing recovery | recovery offer only at start | Add DRAWINGRECOVERY palette for the autosave copy |
| ✓ P3 | POFF / PON hide and show palettes | missing | Add HIDEPALETTES / SHOWPALETTES and aliases |
| ✓ P3 | UC opens UCSMAN | missing | Add UCSMAN (named UCS list) |
| ✓ P3 | TI runs TILEMODE (0/1 switches model/paper) | missing | Add TILEMODE as a variable |
| ✓ P3 | ATI runs ATTIPEDIT (edit attribute text in place) | missing | Add with in-place editor (section 12) |
| ✓ P3 | CPARAM runs BCPARAMETER (constraint parameters in blocks) | missing | Add later with block constraints |
| ✓ P3 | SO runs SOLID (filled 2D solid) | no SOLID entity | Add SOLID (3/4-point filled) and read/write DXF SOLID as itself |

## 2. Commands missing entirely (2D)

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | SELECTSIMILAR (right-click Select Similar) picks every object of the same type and layer | missing | Add with SETTINGS (Color, Layer, Linetype, Ltscale, Lineweight, Plot style, Object style, Name) |
| ✓ P1 | COPYBASE (Ctrl+Shift+C) copies with a picked base point | missing | Add; COPYCLIP already stores a base |
| ✓ P1 | PASTEBLOCK (Ctrl+Shift+V) pastes as one anonymous block; PASTEORIG pastes at the original coordinates | missing | Add both |
| ✓ P2 | ARRAYPATH, ARRAYEDIT, ARRAYCLASSIC | none | Add (see section 11) |
| ✓ P2 | BREAKATPOINT splits at one point | missing (BREAK with @ works) | Add command and ribbon button |
| ✓ P2 | ADDSELECTED starts the drawing command of a picked object with its properties | missing | Add, and put it on the selection right-click menu |
| ✓ P2 | OOPS restores the last erased set | missing | Add (keep last erased ids per drawing) |
| ✓ P2 | MREDO (several redos) | REDO only | Add MREDO [All/Last] and the redo arrow list |
| ✓ P2 | PAGESETUP (Page Setup Manager) | plot set-up saved only via Apply to Layout | Add named page setups per layout |
| ✓ P2 | LIMITS and ZOOM All using limits | missing | Add LIMITS (default 0,0 to 420,297 metric) |
| ✓ P2 | DWGPROPS (title, author, keywords, custom) | missing | Add, feed the fields |
| ✓ P2 | AUDIT and RECOVER | missing | Add a repair pass over the document model |
| ✓ P2 | LAYWALK, LAYDEL, LAYCUR, COPYTOLAYER, LAYERP, LAYVPI, LAYTRANS | missing (LAYMCH, LAYMRG, LAYISO etc. exist) | Add the layer tools |
| ✓ P2 | CHSPACE moves objects between paper and model through a viewport | missing | Add |
| ✓ P2 | VPMAX / VPMIN, VPCLIP | missing | Add |
| ✓ P2 | QNEW and NEW with template choice | NEW makes a blank tab | Add templates (section 22) |
| ✓ P2 | BATTMAN (block attribute manager) | missing | Add dialog (order, prompt, default, sync) |
| ✓ P2 | ETRANSMIT (pack drawing + references) | missing | Add zip of drawing, xrefs, images, fonts |
| ✓ P3 | DIMLAYER (layer for new dimensions) | missing | Add variable and ribbon list |
| ✓ P3 | TIME, STATUS | missing | Add text reports |
| ✓ P3 | SAVEALL / CLOSEALL | missing | Add CLOSEALL (with save prompts); SAVEALL is an add-on but cheap |
| ✓ P3 | DRAGMODE, FILL, QTEXT, VIEWRES | FILL only as doc.fillmode, not typed | Add as typed variables |
| ✓ P3 | TEXTSCR / Ctrl+F2 text window | F2 history only | Add a separate history window |

## 3. System variables typed at the Command prompt

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Any variable name typed at the Command prompt asks for its new value (PICKBOX, OSMODE, FILLETRAD ...) and SETVAR ? lists them all | only about 25 names (app.js SYSVARS + DIM vars); others give "Unknown command" | One variable table with get/set, type, range, saved-in (drawing / user); typing a name runs it; SETVAR ? lists with wildcards |
| ✓ P1 | OSMODE bitcode, default 4133 (endpoint, centre, intersection, extension) | no OSMODE; a fixed set end/mid/cen/quad/int/ins/node is always on | Add OSMODE with per-mode running snaps, default 4133 |
| ✓ P1 | OFFSETDIST default -1 means Through; remembered in the session | offsetDist 0, prompt shows no default until used | Add OFFSETDIST and Through default (section 11) |
| ✓ P1 | FILLETRAD saved in the drawing | filletR in memory only, lost on restart and not per drawing | Store in doc; add FILLETRAD, CHAMFERA, CHAMFERB, CHAMFERC, CHAMFERD, CHAMMODE |
| ✓ P1 | TEXTSIZE saved in the drawing (2.5 metric) | textH in memory only | Store in doc; add TEXTSIZE |
| ✓ P2 | PICKBOX default 3 (scaled for DPI) | Options slider, default 6 px; not typed | Add PICKBOX, default 3 × DPI scale |
| ✓ P2 | APERTURE default 10 | Options "snap aperture" 12 px; not typed | Add APERTURE, default 10 |
| ✓ P2 | GRIPSIZE default 5, GRIPOBJLIMIT 100 | grip size 5 in Options; grips hidden above 300 objects | Add GRIPSIZE, GRIPOBJLIMIT = 100, GRIPS, GRIPCOLOR, GRIPHOVER, GRIPHOT, GRIPCONTOUR, GRIPMULTIFUNCTIONAL, GRIPBLOCK |
| ✓ P2 | AUTOSNAP bitcode 63 (marker, tooltip, magnet, aperture box, polar and track tooltips) | fixed behaviour | Add AUTOSNAP and honour each bit |
| ✓ P2 | PICKFIRST 1, PICKADD 2, PICKAUTO 5, PICKDRAG, PICKSTYLE | PICKSTYLE only | Add PICKFIRST, PICKADD (0 = replace, 1/2 = add), PICKAUTO, PICKDRAG |
| ✓ P2 | SELECTIONPREVIEW 3, SELECTIONEFFECT, SELECTIONAREA, SELECTIONAREAOPACITY | an Options checkbox | Add the variables |
| ✓ P2 | DYNMODE 3, DYNPROMPT, DYNPIFORMAT (0 polar), DYNPICOORDS (0 relative), DYNDIGRIP, DYNDIVIS, DYNTOOLTIPS | DYNMODE 0/1 only | Add the set; DYNMODE accepts -3..3 like AutoCAD (negative = off but remembered) |
| ✓ P2 | ZOOMFACTOR 60, ZOOMWHEEL 0 (direction) | fixed wheel factor in app.js | Add both, wire into the wheel handler |
| ✓ P2 | MIRRTEXT 0 keeps text readable; 1 mirrors it | always readable, no variable | Add MIRRTEXT |
| ✓ P2 | TRIMEXTENDMODE 1 = Quick mode | no variable; old style only | Add, default 1 (section 11) |
| ✓ P2 | LUNITS, LUPREC (4), AUNITS, AUPREC, ANGBASE, ANGDIR, INSUNITS (4 metric) | status-bar units list only; no precision | Add the variables (section 18 UNITS) |
| ✓ P2 | SNAPUNIT 10,10 and GRIDUNIT 10,10 metric; GRIDMAJOR 5; GRIDDISPLAY; GRIDSTYLE; SNAPTYPE; SNAPSTYL | grid and snap step are adaptive to zoom | Add the variables; fixed spacing (section 8) |
| ✓ P2 | PSLTSCALE, MSLTSCALE, CELTYPE, CECOLOR, CELWEIGHT, CETRANSPARENCY, CLAYER typed | some kept in doc, not typed | Expose them as typed variables |
| ✓ P2 | HPNAME, HPSCALE, HPANG, HPASSOC, HPLAYER, HPTRANSPARENCY, HPBACKGROUNDCOLOR, HPORIGIN | in-session st.hp* only | Add as saved variables |
| ✓ P2 | DIMASSOC 2 (associative dims) | not associative | Add (section 13) |
| ✓ P2 | LAYLOCKFADECTL 50 | locked layers not faded | Add, fade 50% and lock badge on hover |
| ✓ P2 | SAVETIME 10, ISAVEBAK 1 (.bak on save), SAVEFILEPATH | autosave 10 min in localStorage; no .bak | Add .bak copy when saving over a DWG |
| ✓ P2 | FILEDIA, CMDDIA, EXPERT, ATTDIA, ATTREQ | none | Add so scripts behave the same |
| ✓ P2 | OSNAPCOORD 2 (typed coordinates beat running snaps, except in scripts) | typed coordinates always win | Add OSNAPCOORD |
| ✓ P3 | POLARADDANG, POLARMODE bitcode, POLARDIST, TRACKPATH | POLARMODE is 0/1, TRACKPATH none | Add the variables |
| ✓ P3 | ROLLOVERTIPS 1, TOOLTIPS, QPMODE, QPLOCATION | none | Add with the features (section 16) |
| ✓ P3 | XDWGFADECTL 70 | xrefs drawn at fixed 50% | Add, default 70 |
| ✓ P3 | DBLCLKEDIT 1, SHORTCUTMENU 11, SHORTCUTMENUDURATION | Options checkbox / RIGHTCLICK_ENTER | Add AutoCAD names; keep ours as alias |
| ✓ P3 | PDMODE, PDSIZE as variables | exist as commands; SETVAR ? does not list them | Put them in the one variable table |
| ✓ P3 | CLAYER typed changes current layer | missing | Add |
| ✓ P3 | DWGNAME, DWGPREFIX, DATE, CDATE, MILLISECS read-only | missing | Add read-only set (fields can use them too) |

## 4. Command line and autocomplete

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Autocomplete also lists system variables and offers synonyms (typing ROUND suggests FILLET, SQUARE suggests RECTANG) | commands and aliases only, prefix then contains | Add variables and an own synonym table |
| ✓ P1 | Suggestions are ordered by how often you use them (adaptive) | fixed order by length | Keep a per-user usage count in localStorage; sort by it |
| ✓ P2 | AutoCorrect learns repeated typos (after 3 times) and suggests the intended command | none | Add, with an own corrections file |
| ✓ P2 | Content search in the list: layers, blocks, hatch patterns, text and dim styles appear and act (set current / insert) | none | Add categories to the list |
| ✓ P2 | Typing a full command name inside a running command is an invalid entry (keywords and transparent ones excepted) | any command name typed at a prompt cancels and starts it | Only accept apostrophe-transparent commands; others give "Invalid point" / "Invalid input" |
| ✓ P2 | INPUTSEARCHOPTIONS dialog controls autocomplete, delay, mid-string, autocorrect | none | Add dialog |
| ✓ P2 | Recent-commands drop-down button on the command line; Up/Down recall | Up/Down recall only | Add the button |
| ✓ P3 | Empty command line shows "Type a command" hint | shows "Command:" | Show our own placeholder text when idle |
| ✓ P3 | History lines fade above the floating command line, count set by "lines of prompt history" (3) | pops up for a few seconds | Add a setting for the number of lines shown |
| ✓ P3 | Precision of echoed numbers follows LUPREC (4 places: "100.0000") | trailing zeros stripped ("100") | Format with LUPREC everywhere (DIST, ID, LIST, prompts' defaults) |
| ✓ P3 | Command-line customisation menu (transparency, input settings, lines of history) | none | Add a small menu on the command line's handle |

## 5. Keyboard

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Ctrl+Shift+C copy with base point, Ctrl+Shift+V paste as block | not bound | Bind to COPYBASE / PASTEBLOCK |
| ✓ P1 | Ctrl+Shift+P toggles Quick Properties | opens plot preview | Move PREVIEW off it; bind Quick Properties |
| ✓ P2 | Ctrl+G grid, Ctrl+L ortho, Ctrl+B snap, Ctrl+F osnap, Ctrl+U polar, Ctrl+D dynamic UCS | only F-keys | Add the Ctrl equivalents (Ctrl+D no-op or 2D UCS toggle) |
| ✓ P2 | Ctrl+Tab / Ctrl+Shift+Tab switch drawing tabs; Ctrl+F4 closes the drawing | not bound | Bind (browser app window may need preventDefault) |
| ✓ P2 | Ctrl+PageUp / Ctrl+PageDown step through layout tabs | not bound | Bind |
| ✓ P2 | Ctrl+R cycles tiled / layout viewports | not bound | Bind to next tile / next viewport |
| ✓ P2 | Ctrl+H toggles PICKSTYLE (as Ctrl+Shift+A) | not bound | Bind |
| ✓ P2 | Ctrl+8 QuickCalc, Ctrl+2 DesignCenter, Ctrl+3 tool palettes | not bound | Bind when the palettes exist |
| ✓ P2 | Ctrl+Shift+I toggles infer constraints | not bound | Bind when inference exists |
| ✓ P2 | Shift + letter temporary overrides while held: Shift+E endpoint, Shift+V midpoint, Shift+C centre, Shift+A / Shift+' osnap off, Shift+Q tracking, Shift+X polar off, Shift+D/L snaps off | Shift flips ortho only | Add the held-key overrides |
| ✓ P2 | Tab cycles the snap candidates under the aperture | Tab only moves dynamic-input fields | When no dyn field is being typed, Tab cycles snaps |
| ✓ P3 | Ctrl+J and Ctrl+M act as Enter; Ctrl+[ and Ctrl+\ act as Esc | not bound | Bind |
| ✓ P3 | Ctrl+Q quits; Ctrl+K hyperlink | not bound | Bind Ctrl+Q to QUIT; hyperlinks later |
| ✓ P3 | Ctrl+Shift+H hides / shows palettes | not bound | Bind to HIDEPALETTES |
| ✓ P3 | Ctrl+Home opens the Start tab | not bound | Bind |
| ✓ P3 | F4 3D osnap and F6 dynamic UCS exist | not bound | Leave unbound or toggle a no-op flag so the status echo matches |
| ✓ P3 | Alt shortcuts reach the ribbon (Alt then letter keys show key tips) | none | Add key tips on Alt |

## 6. Mouse, view and navigation

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Double-clicking a line, arc, circle etc. opens Quick Properties / Properties (DBLCLKEDIT) | nothing happens | Open the Properties palette (or Quick Properties) for that object |
| ✓ P1 | Double-click a polyline runs PEDIT; a hatch opens hatch editing; a block offers Edit Block Definition; an attribute block opens the attribute editor; a dim edits its text in place | blocks and attributes done; polyline and hatch do nothing; dims go to the command-line TEXTEDIT | Map polyline → PEDIT, hatch → HATCHEDIT ribbon tab, dim/text → in-place editor |
| ✓ P2 | ZOOM Enter at its prompt starts real-time zoom (drag up / down) | Enter ends ZOOM | Add real-time zoom; prompt default <real time> |
| ✓ P2 | ZOOM options All/Center/Dynamic/Extents/Previous/Scale/Window/Object | All, Extents, Previous, Window, factor | Add Center, Object, Scale; Dynamic optional |
| ✓ P2 | Wheel step follows ZOOMFACTOR; zoom-previous keeps up to 10 views per viewport | fixed factor; view history | Wire ZOOMFACTOR; cap history at 10 |
| ✓ P2 | Right-drag on selected objects offers Move here / Copy here / Paste as block; left press-and-drag on a selected object moves it | not supported | Add drag-and-drop of selections |
| ✓ P3 | Smooth view transitions on zoom extents / previous (VTENABLE) | jumps | Optional short animation |

## 7. Selection

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Hover preview thickens the object in its own colour | hover repaints it yellow (#ffd166) | Thicken / glow in its own colour; keep a yellow option |
| ✓ P1 | Selected objects show in their colour with a highlight effect and grips | repainted blue | Draw in own colour with a glow or dashed highlight |
| ✓ P2 | Select-objects options also include BOX, AUto, SIngle, Multiple, Group | W C F WP CP ALL L P R A U | Add BOX, AU, SI, M, G; "?" lists them in AutoCAD order |
| ✓ P2 | PICKADD 0 makes each pick replace the set (Shift adds) | always adds | Add with PICKADD |
| ✓ P2 | Locked-layer objects show a lock badge on hover and can't be picked | not picked; no badge or fade | Add fade and badge |
| ✓ P2 | Window selection tests the real geometry (an arc's bulge, a text box) | uses the bounding box for window mode | Test geometry for window inside |
| ✓ P3 | Messages "1 found", "1 found, 2 total", "1 was not in current space" | similar | check wording of duplicates ("1 found (1 duplicate)") |
| ✓ P3 | Lasso: drag from empty space draws a freehand lasso, Space while dragging cycles window/crossing/fence | lasso done; no Space cycling | Add Space cycling during the lasso |
| ✓ P3 | Window colours: window blue fill + solid edge, crossing green fill + dashed edge, opacity 25% | similar, 10% | Use 25% (SELECTIONAREAOPACITY) |

## 8. Object snaps, tracking, grid and snap

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Running snaps are chosen per mode (status-bar arrow list with tick boxes) | all of end/mid/cen/quad/ins/node/int are always on together | Per-mode running set from OSMODE; tick list on the osnap button's arrow |
| ✓ P1 | Extension snap (dotted extension line from an end) is on by default | no extension snap | Add EXT running and override |
| ✓ P1 | Snap mode (F9) jumps by a fixed spacing (SNAPUNIT, 10 metric) | step changes with the zoom level | Fixed spacing from SNAPUNIT; grid lines at GRIDUNIT, major every GRIDMAJOR |
| ✓ P2 | Parallel snap (PAR), Apparent intersection (APP), Geometric centre (GCE), Temporary track point (TT) | missing | Add all four, as running and typed |
| ✓ P2 | Perpendicular, Tangent and Nearest can be running snaps | override only | Allow them in the running set |
| ✓ P2 | Node (NOD) and Insertion (INS) are separate modes | merged | Split them |
| ✓ P2 | Point filters .X .Y .XY at a point prompt | not parsed | Add point filters |
| ✓ P2 | Polar snap (snap along polar paths by POLARDIST) | missing | Add SNAPTYPE polar |
| ✓ P2 | Polar increments list includes 18; additional angles; measure relative to last segment | 90 45 30 22.5 15 10 5 | Add 18, additional angles and relative mode |
| ✓ P2 | Running snaps ignore hatch geometry by default (OSNAPHATCH 0) | check: hatch pattern lines may snap | Exclude hatch lines unless asked |
| ✓ P3 | Tracking tooltip text like "Polar: 25.0000 < 30°", "Endpoint: 12 < 0°" | own wording | Use the same structure: mode name, distance, angle |
| ✓ P3 | Snap marker colours per mode set in Drawing Window Colors; marker size slider | one colour (#ffb347) for all | Use the default 2D marker colour and keep it settable |
| ✓ P3 | Grid shows lines with major every 5, follows the dynamic UCS, limits optional | adaptive minor/major | Follow GRIDMAJOR / GRIDDISPLAY |
| ✓ P3 | New drawings from the standard template have the grid on | grid off by default (chosen in round 13) | Decided: kept off to match the user's reference screen |

## 9. Dynamic input

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | For a second point the length and angle appear as dimension-style fields on the rubber band (dimensional input), not in the cursor tooltip | both fields in the tooltip | Draw the length field on a temporary dimension line and the angle on an arc |
| ✓ P2 | Grip stretching shows editable length / angle dimensions (DYNDIGRIP) | none | Add during grip STRETCH of lines, arcs, polylines |
| ✓ P3 | Typing a comma moves to the Y field; typing < moves to the angle field | Tab only | Accept , and < as field switches |
| ✓ P3 | Dynamic input settings dialog (pointer format, dimension fields, prompt) | none | Part of DSETTINGS |

## 10. Draw commands (prompts, options, remembered values)

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | CIRCLE offers [3P/2P/Ttr]; ribbon also Tan, Tan, Tan | 2P and 3P only (commands.js) | Add Ttr (tangent, tangent, radius) and Tan-Tan-Tan |
| ✓ P1 | ARC has every start/centre/end/angle/length/direction/radius combination and continue (Enter at the first prompt) | 3-point and centre-start-end only | Add Start-Centre-End/Angle/Length, Start-End-Angle/Direction/Radius, Centre-Start-Angle/Length, continue; ribbon list of 11 |
| ✓ P1 | RECTANG: [Chamfer/Elevation/Fillet/Thickness/Width] first, then [Area/Dimensions/Rotation] | two corners only | Add Chamfer, Fillet, Width, Area, Dimensions, Rotation (Elevation/Thickness ignored in 2D but accepted) |
| ✓ P1 | LINE: Enter at the first prompt continues from the end of the last line or arc | ends the command | Continue from the last drawn end |
| ✓ P2 | SPLINE options [Method/Knots/Object] then Fit mode [start Tangency/toLerance] and next point [end Tangency/toLerance/Undo/Close] | Method and Object only | Add Knots, Tolerance, tangencies, Undo, Close |
| ✓ P2 | REVCLOUD has Modify (redraw part of a cloud) and defaults to <Object> | no Modify | Add Modify |
| ✓ P2 | PLINE echoes "Current line-width is 0.0000" before the first prompt | no message | Echo current width |
| ✓ P3 | BOUNDARY dialog (object type, island detection, boundary set) | command-line options | Add dialog for BOUNDARY, keep -BOUNDARY |
| ✓ P3 | DONUT remembers inside/outside diameters (DONUTID 0.5, DONUTOD 1.0) | check defaults | Use the same defaults and keep them |

## 11. Modify commands

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | TRIM / EXTEND Quick mode: every object is a boundary, pick or drag a freehand path, Shift switches trim ↔ extend, objects with nothing to cut are erased; options [cuTting edges/Fence/Crossing/mOde/Project/Erase/Undo] | old standard mode: asks for edges first, no Shift switch, no fence/crossing, no Erase | Implement Quick mode as default (TRIMEXTENDMODE 1), keep Standard under mOde |
| ✓ P1 | OFFSET: "Specify offset distance or [Through/Erase/Layer] <Through>:", then "[Exit/Multiple/Undo]" at the object prompt; prints current settings | distance only, no Through, Erase, Layer, Multiple, Undo | Add all options and the settings line |
| ✓ P1 | COPY: base point or [Displacement/mOde] <Displacement>, second point or [Array] <use first point as displacement>, later [Array/Exit/Undo] <Exit> | base and repeated second points only | Add Displacement, mOde (single/multiple), Array, Undo |
| ✓ P1 | MOVE: base point or [Displacement] <Displacement>; Enter at the second point uses the first as displacement | base and second only | Add Displacement and the Enter rule |
| ✓ P1 | FILLET: [Undo/Polyline/Radius/Trim/Multiple]; Shift-select the second object gives a sharp corner whatever the radius; works line↔arc | no Undo, no Shift corner (README also says no line↔arc) | Add Undo, Shift corner, line/arc pairs |
| ✓ P2 | CHAMFER: [Undo/Polyline/Distance/Angle/Trim/mEthod/Multiple]; Shift corner | no Undo, mEthod, Shift | Add them |
| ✓ P2 | ARRAYRECT / ARRAYPOLAR / ARRAYPATH make an associative array object with grips, contextual ribbon tab and options [ASsociative/Base point/COUnt/Spacing/COLumns/Rows/Levels/eXit]; rectangular default 3 rows × 4 columns spaced from the object size; polar default 6 items | asks rows, columns and spacings one after another; makes plain copies; no path array | Add an array object (editable by grips and ARRAYEDIT), AutoCAD's defaults and prompt order, ARRAYPATH, ARRAYCLASSIC dialog |
| ✓ P2 | STRETCH uses a normal selection (crossing window or polygon, several picks, preselection) then [Displacement] | forces one pair of corners, ignores preselection | Use the normal selection and add Displacement |
| ✓ P2 | EXPLODE breaks hatches, mtext, multileaders, tables, regions and multilines too | only blocks, polylines and dims pass the type filter (geom.explode supports more) | Widen the filter; add mtext → text |
| ✓ P2 | JOIN joins collinear lines into one line, arcs of one circle into one arc, mixed objects into a polyline; prompt "Select source object or multiple objects to join at once" | always makes a polyline | Keep the type when all pieces allow it |
| ✓ P2 | MATCHPROP has [Settings] (colour, layer, ltype, ltscale, lineweight, transparency, text, dimension, hatch, polyline, viewport, table, multileader) and picks targets one by one with a brush cursor | no Settings; copies only general props and hatch pattern; selects a set | Add Settings dialog and per-type matching; keep picking until Enter |
| ✓ P2 | UNDO: number or [Auto/Control/BEgin/End/Mark/Back]; U = one step; undo list is unlimited | UNDO = one step; 200-step cap | Add UNDO options; raise or remove the cap |
| ✓ P2 | MIRROR keeps text readable when MIRRTEXT is 0 | done; no variable | Add MIRRTEXT |
| ✓ P2 | BREAK: the pick point is the first break point unless [First point]; "@" for the same point | done | — keep; add BREAKATPOINT button |
| ✓ P2 | ERASE then OOPS | no OOPS | Add OOPS |
| ✓ P2 | PEDIT also offers Ltype gen; multiple polylines; converts lines/arcs to polylines with "Do you want to turn it into one? <Y>" | check: Multiple exists | Add Ltype gen and the convert question with PEDITACCEPT |
| ✓ P3 | LENGTHEN default <DYnamic> in recent releases | default shown? | Check default keyword matches |
| ✓ P3 | OVERKILL opens a dialog (tolerance, ignore properties, options) | command line | Add dialog, keep -OVERKILL |
| ✓ P3 | DRAWORDER also via right-click and HATCHTOBACK / TEXTTOFRONT | command only | Add both and the menu entry |

## 12. Text and multiline text

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | TEXT types in place on the drawing and keeps going line after line until an empty Enter; clicking elsewhere starts a new text at that point | text typed in the command line; one line per command (textRepeat off) | In-place editor on the canvas; multi-line by default; click to move the next line |
| ✓ P1 | MTEXT opens an in-place editor with a ruler and the contextual Text Editor ribbon tab (style, height, bold, italic, underline, colour, justification, paragraph, columns, symbols, field, spell check) | the whole text typed as one command-line string with \P codes | Build the in-place multiline editor and the contextual tab |
| ✓ P1 | Double-clicking text or mtext edits it in place | command-line TEXTEDIT | In-place editor |
| ✓ P2 | TEXTEDIT [Mode] (single / multiple) and in-place editing of dimension text | command-line string | In-place for all annotation |
| ✓ P2 | The Standard text style uses Arial; an Annotative style exists in the template | Standard uses a generic sans; no Annotative | Add Annotative style; use Arial (or the system sans if missing) |
| ✓ P2 | SHX fonts (txt, simplex, romans, isocp...) render with their own stroke shapes | replaced by a sans font, widths differ | Own stroke font close in metrics to the usual SHX fonts; map names to it |
| ✓ P2 | %%c, %%d, %%p and the Symbol menu (degree, plus/minus, diameter, almost equal, angle, centre line, delta...) | %%d %%p %%c only | Add the symbol menu and unicode codes \U+ |
| ✓ P2 | Live spell checking underlines words while typing | SPELL command only | Underline in the in-place editor |
| ✓ P3 | Text height default shown as <2.5000> (LUPREC) | <2.5> | Format with LUPREC |
| ✓ P3 | TEXT prompt prints "Current text style: "Standard" Text height: 2.5000 Annotative: No Justify: Left" | similar without Annotative | Add Annotative: No |
| ✓ P3 | TXT2MTXT, TEXTALIGN, SCALETEXT, JUSTIFYTEXT | none | Add SCALETEXT and JUSTIFYTEXT first, then the rest |
| ✓ P3 | Text frames, background mask in mtext | no background mask | Add mask (wipeout behind mtext) |

## 13. Dimensions and leaders

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | DIM is a smart command: hover an object to preview the fitting dimension, options [Angular/Baseline/Continue/Ordinate/aliGn/Distribute/Layer/Undo] | DIM asks for a type keyword first | Make DIM hover-driven with those options |
| ✓ P1 | Dimensions are associative: they follow the geometry when it moves or stretches (DIMASSOC 2) | not associative; MOVE of a line leaves its dimension behind | Store references to object snaps; update after each change (as assoc.js does for hatches) |
| ✓ P1 | New drawings from the metric template use dim style ISO-25 (text above the line, comma decimal separator, DIMZIN 8) plus Standard and Annotative | only Standard; point separator | Ship ISO-25 (own definition of those values), Annotative, and DIMDSEP |
| ✓ P2 | DIMLINEAR: "Specify first extension line origin or <select object>:" then [Mtext/Text/Angle/Horizontal/Vertical/Rotated] | no <select object>, no Mtext/Angle/Rotated | Add the missing options |
| ✓ P2 | DIMRADIUS / DIMDIAMETER: [Mtext/Text/Angle] | Text only | Add Mtext and Angle |
| ✓ P2 | Dimension grips: text grip menu (stretch, move with dim line, move text only, move with leader, above line, centre, reset), arrow grip Flip Arrow, dim line grip Continue / Baseline | grips only on p1, p2, p3 | Add text grip and the multifunction menus |
| ✓ P2 | Properties palette shows every dimension override (lines & arrows, text, fit, primary units, alternate units, tolerances) | style, measurement, text override, text rotation | Add the override sections |
| ✓ P2 | Dimension Style Manager dialog (Lines, Symbols and Arrows, Text, Fit, Primary Units, Alternate Units, Tolerances) with preview | command-line DIMSTYLE | Add the dialog |
| ✓ P2 | Alternate units (DIMALT) | missing | Add |
| ✓ P2 | Arrowhead list: closed filled, closed blank, closed, dot, architectural tick, oblique, open, origin, right angle, open 30, dot small, integral, none ... | closed, open, tick, dot, none | Add the rest (own drawings) |
| ✓ P2 | MLEADER options [leader arrowhead First/leader Landing first/Content first/Options] and Multileader Style Manager | basic | Add the options and MLEADERSTYLE |
| ✓ P2 | QLEADER (LE) with settings dialog | LE runs LEADER | Point LE at a QLEADER with settings |
| ✓ P2 | Dimensions go on the DIMLAYER layer when set; Defpoints layer created for definition points | no DIMLAYER; Defpoints only in DXF | Add DIMLAYER and create Defpoints on first dimension |
| ✓ P3 | Centre marks and centrelines as associative objects (CENTERMARK, CENTERLINE) | none | Add |
| ✓ P3 | DIMINSPECT, DIMREGEN, DIMOVERRIDE, -DIMSTYLE Apply | Apply exists | Add DIMOVERRIDE and DIMINSPECT |

## 14. Hatch

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | HATCH opens the contextual Hatch Creation ribbon tab (pattern gallery, colour, background, transparency, angle, scale, origin, associative, match properties) with live preview on hover | command-line options only (preview on hover exists) | Add the contextual tab, keep the command-line options |
| ✓ P2 | Pattern library of about 70 patterns (ANSI31–38, AR-*, ISO02W100–ISO15W100, EARTH, GRAVEL, HEX, etc.) | 15 own patterns | Add patterns written from public standards and our own drawings; load user .pat files |
| ✓ P2 | Hatch background colour and transparency per hatch | gradient only | Add background colour and transparency |
| ✓ P2 | Hatch grips: centre grip menu (stretch, origin, angle, scale) | centre grip moves | Add the menu |
| ✓ P2 | Separate hatches option; annotative hatches; HPLAYER | missing | Add |
| ✓ P3 | HATCHEDIT dialog and double-click to edit | command line | Contextual tab on selection |

## 15. Blocks, attributes, references

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | INSERT opens the Blocks palette (current drawing / recent / favourites / libraries) with insertion options (point, scale, rotation, repeat, explode) | command-line name prompt; separate BLOCKSPALETTE | Make INSERT open the Blocks palette; keep -INSERT on the command line |
| ✓ P2 | -INSERT asks [Basepoint/Scale/X/Y/Z/Rotate] and separate X / Y scale with Corner/XYZ | one uniform scale prompt | Add the options and X/Y scales |
| ✓ P2 | BLOCK opens the Block Definition dialog (name, base pick, objects: retain / convert / delete, annotative, scale uniformly, allow exploding, units, description, open in editor) | command-line: name, base, objects (always converts) | Add the dialog; keep -BLOCK as now |
| ✓ P2 | Attribute editor (EATTEDIT) tabs: Attribute, Text Options, Properties | check tabs | Add missing tabs |
| ✓ P2 | BATTMAN, ATTIPEDIT, ATTDISP | missing | Add |
| ✓ P3 | Block units and scaling on insert (INSUNITS of the source) | ignored | Scale by units when both are set |
| ✓ P3 | XREF palette: overlay vs attach, path type (full/relative/none), unload, open | Attach, Reload, Detach, Bind | Add overlay, unload, path type, open |

## 16. Layers and properties

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Select Color dialog has Index Color, True Color (RGB/HSL) and Color Books tabs | ACI grid only, no true colour | Add true colour (RGB) on entities and layers, read/write DXF 420 |
| ✓ P2 | Layer Properties Manager also has New VP Freeze and Plot Style columns; in a layout VP Freeze, VP Color, VP Linetype, VP Lineweight, VP Transparency | Status … Description only | Add the columns (layerOverrides already exist on viewports) |
| ✓ P2 | Layer filters tree (property filters, group filters, invert filter, "All Used Layers") | filter box only | Add filter tree |
| ✓ P2 | Quick Properties panel near the cursor when selecting (when turned on) | status button disabled | Add Quick Properties |
| ✓ P2 | Rollover tooltips: hovering an object shows its colour, layer and linetype | none | Add with ROLLOVERTIPS |
| ✓ P2 | LAYER typed opens the palette only; -LAYER has [?/Make/Set/New/Rename/ON/OFF/Color/Ltype/LWeight/TRansparency/MATerial/Plot/Freeze/Thaw/LOck/Unlock/stAte/Description/rEconcile] | LAYER opens the palette and also runs a command-line loop missing Rename, Freeze, Thaw, Plot, TRansparency, Description, stAte | Split LAYER (palette) and -LAYER (full options) |
| ✓ P3 | Unreconciled new layer notification | none | Add as an option |
| ✓ P3 | Properties palette General also lists Plot style, Hyperlink, Thickness | not listed | Add Plot style (when ctb-based shows ByColor), Hyperlink |
| ✓ P3 | Properties palette has toggles for PICKADD, Select Objects and Quick Select at the top | Quick Select and Select Objects only | Add the PICKADD toggle |
| ✓ P3 | Layer dropdown rows show on, freeze, viewport-freeze, lock and plot icons | on and lock | Add freeze and plot icons |

## 17. Inquiry

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | MEASUREGEOM Quick shows live distances and angles under the cursor | Quick exists | Check that it shows all nearby dimensions live and areas on click |
| ✓ P2 | LIST shows Layer, Space, Handle, then type-specific lines with 4 decimals and Z values | own layout | Follow the same order and precision (no copied wording beyond field names) |
| ✓ P3 | DIST prints Distance, Angle in XY Plane, Angle from XY Plane, Delta X/Y/Z | 2D only, no Z lines, stripped zeros | Add Z = 0 lines and LUPREC precision |
| ✓ P3 | ID prints X, Y and Z | X and Y | Add Z |

## 18. Dialogs AutoCAD users expect

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Drafting Settings (DSETTINGS): Snap and Grid, Polar Tracking, Object Snap, Dynamic Input, Quick Properties, Selection Cycling tabs; right-click a status button → settings | none | Build the dialog; status-bar right-click "… Settings" opens the right tab |
| ✓ P1 | Drawing Units (UNITS): length type and precision, angle type and precision, clockwise, insertion units, lighting units, Direction (base angle) | status-bar units list only | Build UNITS / -UNITS; drive all number formatting from it |
| ✓ P2 | Options tabs: Files, Display, Open and Save, Plot and Publish, System, User Preferences, Drafting, 3D Modeling, Selection, Profiles | Display, Open and Save, Drafting, Selection, User Preferences | Add Files, Plot and Publish, System and Profiles (skip 3D Modeling) |
| ✓ P2 | Display tab: Drawing Window Colors per context and element (crosshair, grid major/minor, autosnap marker, tracking vector, dyn tooltips, selection colours) | background, crosshair, marker colour | Add the per-element colour editor |
| ✓ P2 | User Preferences: right-click customisation (default / edit / command modes, time-sensitive right-click) | menu or Enter | Add the three-mode right-click dialog and time-sensitive option |
| ✓ P2 | Selection tab: pickbox, grip size, grip colours, preview options, PICKFIRST, PICKADD, PICKAUTO, implied windowing, object limit for grips | pickbox, grip size, preview | Add the rest |
| ✓ P2 | Purge dialog with purgeable / non-purgeable tree, nested, zero-length geometry, empty text, orphaned data | purges every unused block and layer at once, no confirmation; linetypes and styles untouched | Add the dialog and -PURGE with types; purge styles and linetypes too |
| ✓ P3 | Select Linetype / Linetype Manager dialog with Load from file, details (global/current scale, ISO pen width) | command-line LINETYPE | Add the manager dialog |
| ✓ P3 | Lineweight Settings dialog (units, display scale, default) | command line | Add |

## 19. Ribbon (2D Drafting & Annotation)

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Home > Draw: Circle drop-down has six methods, Arc drop-down eleven | Circle three, Arc two | Add the methods with the commands (section 10) |
| ✓ P2 | Home > Modify: Trim / Extend split button; Fillet / Chamfer / Blend split; Array drop-down includes Path; Break at Point | Trim and Extend separate; no Path array or Break at Point | Match the splits and add buttons |
| ✓ P2 | Contextual tabs: Text Editor, Hatch Creation / Hatch Editor, Array, Table Cell | Block Editor and Layout only | Add Text Editor, Hatch, Array, Table Cell tabs |
| ✓ P2 | Annotate tab panels: Text, Dimensions, Centerlines, Leaders, Tables, Markup, Annotation Scaling | Hatch panel on Annotate; no Centerlines or Annotation Scaling | Move Hatch back to Home only; add Centerlines and Annotation Scaling panels |
| ✓ P2 | Home > Properties panel also has transparency slider and List | colour, linetype, lineweight | Add transparency and List |
| ✓ P2 | Home > Annotation: Text split (Multiline / Single Line), Dimension split with Linear default, Leader, Table, text/dim/leader/table style drop-downs in the slide-out | close; text split defaults to TEXT? | Make Multiline Text the default face of the split |
| ✓ P3 | Output tab: Plot, Batch Plot, Page Setup Manager, Preview, View Details; Export to DWF/PDF panel | Plot and Export | Add Page Setup Manager and Batch Plot (= PUBLISH) |
| ✓ P3 | Manage tab: CAD Standards, Customization with Tool Palettes and Import/Export | partial | Add later panels when features exist |
| ✓ P3 | Ribbon minimise cycle button (tabs / panel titles / panel buttons / full) | check | Match the four states |
| ✓ P3 | Quick Access Toolbar: New, Open, Save, Save As, Plot, Undo, Redo (with list), workspace, Share | check items | Add undo/redo drop-down lists |

## 20. Right-click menus

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | With objects selected: Select Similar, Add Selected, Draw Order, Group, Clipboard submenu (Cut, Copy, Copy with Base Point, Paste, Paste as Block, Paste to Original Coordinates), Find, QuickCalc, Quick Properties | none of these | Add them |
| ✓ P2 | Nothing selected: Clipboard submenu, Isolate, Undo, Redo, Pan, Zoom, Action Recorder, Subobject filter, Quick Select, QuickCalc, Find, Options | close; no Find, QuickCalc, Action Recorder | Add Find and the rest when present |
| ✓ P2 | During a command: Enter, Cancel, Recent Input (typed values), options, Snap Overrides, Pan, Zoom, QuickCalc | no Recent Input of typed values in a command | Add Recent Input (recent points / values) |
| ✓ P2 | Hovering a grip shows a multifunction menu; right-click on a hot grip lists Enter, Move, Mirror, Rotate, Scale, Stretch, Base Point, Copy, Reference, Undo, Properties, Exit | Enter / Cancel / options | Add the grip right-click menu |
| ✓ P3 | Command-line right-click: Recent Commands, Input Settings, Copy History, Paste, Options | none | Add |
| ✓ P3 | Layout tab menu: From Template, Select All Layouts, Activate Previous Layout, Activate Model Tab, Page Setup Manager, Plot, Import Layout as Sheet, Export Layout to Model, Hide Layout and Model tabs | New, Copy, Delete, Rename, Move, Plot | Add the missing items |

## 21. Status bar

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Object snap button has an arrow listing every snap mode with ticks plus "Object Snap Settings…" | right-click gives a one-time snap menu or on/off | Add the running-mode tick list (with OSMODE) |
| ✓ P2 | Grid, Snap, Polar, Isodraft, Osnap tracking buttons have arrows with their settings and "… Settings" | Polar and Isodraft only | Add Snap (polar / grid snap), Grid settings |
| ✓ P2 | Default visible items: many (dynamic input, lineweight, transparency, selection cycling, units, quick properties) are hidden until turned on in Customization | all shown by default | Default-hide the same ones AutoCAD hides |
| ✓ P2 | Annotation visibility, auto-add scales and annotation monitor buttons | annotation scale only (no annotative objects) | Add annotative objects first (section 24) |
| ✓ P3 | Lock UI button | none | Add (locks palette positions) |
| ✓ P3 | Model / layout tabs can sit inside the status bar or above it | above only? | Add "Dock inline with status bar" option |

## 22. Files, templates and drawing tabs

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Saving a new drawing defaults to DWG (current format) | first Save defaults to .2dcad (saveFmt 'twod') | Default to DWG 2018; keep .2dcad as a choice |
| ✓ P2 | Closing a changed drawing asks "Save changes to …? Yes / No / Cancel" | browser confirm "Close it anyway?" (OK / Cancel), no Save | Own three-button dialog that saves |
| ✓ P2 | NEW opens template choice (acadiso.dwt / acad.dwt); QNEW uses the default template; templates carry units, styles, layers, layouts | blank drawing only | Add own metric and imperial templates (own content) and .dwt-like template files (a .2dcad saved as template) |
| ✓ P2 | Saving over a file keeps a .bak | none | Write .bak when saving over DWG / .2dcad |
| ✓ P2 | Open dialog: preview, Open Read-Only, Partial Open | browser file picker | Add read-only open; preview from the file's thumbnail if present |
| ✓ P2 | Drawing file tab hover shows previews of model and layouts | none | Add hover thumbnails |
| ✓ P3 | Drawing tab right-click: New, Open, Save, Save All, Close, Close All, Close All Other Drawings, Copy Full File Path, Open File Location | check menu | Add Copy Full File Path, Close All Others |
| ✓ P3 | Recent documents in the app menu with pin, sorted by date, icons/preview | recent list | Add pins |

## 23. Layouts, viewports and plotting

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Plot style tables (monochrome.ctb and others) map colours to pens, widths and screening | colour / monochrome / grayscale switch only | Add own .ctb-like pen tables (named monochrome, grayscale, by colour), edit dialog, read user .ctb files |
| ✓ P2 | Plot dialog also has Page setup name, Number of copies, Plot to file, Plot in background, Plot transparency, Plot paperspace last, Hide paperspace objects, Plot stamp, Save changes to layout, Plot upside-down, Limits and View as plot areas | missing those fields | Add the fields |
| ✓ P2 | Page Setup Manager per layout and imported from other drawings | Apply to Layout only | Add PAGESETUP |
| ✓ P2 | MVIEW options [Fit/Shadeplot/Lock/Object/Polygonal/Restore/LAyer/2/3/4] and ON/OFF | Fit and 2/3/4 | Add Lock, ON/OFF, Object, Polygonal, Restore, LAyer |
| ✓ P2 | Polygonal and object-clipped viewports; VPCLIP | rectangular only | Add |
| ✓ P2 | Paper space linetype scaling (PSLTSCALE) and MSLTSCALE | check | Add if missing |
| ✓ P3 | Viewport scale list includes the full metric and imperial set and Custom; "Scale to fit" | 1:1 … 1:1000, custom | Add imperial scales (1/4" = 1'-0" …) |
| ✓ P3 | Layout default from template: one viewport, paper from the printer (A4 / Letter) | A3 landscape with our title block | Offer a "no title block" template too |

## 24. Annotative scaling

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | Annotative text, dimensions, leaders, hatches, blocks and attributes keep a paper height and show at the viewport's annotation scale; objects carry a list of scales (OBJECTSCALE) | annotation scale is a stored label only | Implement annotative property, scale lists, CANNOSCALE, ANNOAUTOSCALE, SELECTIONANNODISPLAY |
| ✓ P3 | Annotation scale list editable (SCALELISTEDIT) | fixed list | Add SCALELISTEDIT |

## 25. Display and colours

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | Grips: unselected blue fill, hover pink, hot red, dark contour (GRIPCOLOR / GRIPHOVER / GRIPHOT / GRIPCONTOUR) | teal fill with mint edge, hover yellow, hot salmon | Use the same colour roles and defaults (ACI 150 / 11 / 12 / 251 equivalents) |
| ✓ P2 | Polyline midpoint grips are smaller rectangles; grip shapes differ by role (arrow, triangle for dynamic/array grips) | all squares (dyn grips have shapes) | Draw midpoint grips as small rectangles |
| ✓ P2 | Locked layers fade to 50% | no fade | Add (LAYLOCKFADECTL) |
| ✓ P3 | Model space dark background close to RGB 33,40,48 | #212932 | Use #212830 |
| ✓ P3 | Xrefs fade 70% by default | 50% | Use 70% (XDWGFADECTL) |
| ✓ P3 | UCS icon colours and size options (UCSICON Properties) | own icon | Add Properties option |
| ✓ P3 | Crosshair shows the pickbox at the Command prompt and Select objects only, aperture box only when AUTOSNAP says so | similar | check aperture box toggle |

## 26. Linetypes, patterns, fonts (content)

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | Standard linetype library includes the ISO set (ACAD_ISO02W100 to ACAD_ISO15W100) and complex ones (GAS_LINE, HOT_WATER_SUPPLY, FENCELINE, TRACKS, BATTING, ZIGZAG) | 9 families + 2 / X2 variants | Add ISO 128 dash patterns (from the standard) and our own complex ones; load user .lin files |
| ✓ P2 | Loading linetypes and patterns from user .lin / .pat files | not supported | Parse the plain-text formats (the user's own files) |
| ✓ P3 | LTSCALE prompt default "<1.0000>" and "Regenerating model." | similar | Echo the regen line |

## 27. Groups, isometric, parametric, misc.

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | Group selected shows one bounding box with one grip at its centre (GROUPDISPLAYMODE) | check | Add box mode |
| ✓ P2 | Infer constraints while drawing (CONSTRAINTINFER) | disabled button | Add basic inference (coincident, horizontal, vertical, parallel, perpendicular) |
| ✓ P3 | Tool palettes (Ctrl+3) and DesignCenter (Ctrl+2) | none (README notes it) | Add a simple tool palette (blocks, hatches, commands) and a drawing-content browser |
| ✓ P3 | Action Recorder with user-input requests and messages | record / stop only | Add ACTUSERINPUT, ACTUSERMESSAGE |
| ✓ P3 | Hyperlinks on objects (HYPERLINK, Ctrl+K) | none | Add |

---

## Not doing

| Item | Reason |
|---|---|
| 3D modelling, solids, meshes, surfaces, visual styles, render, cameras, orbit, ViewCube, 3D osnap (F4), dynamic UCS (F6) | 2D drafting app; 3D is outside the product |
| VBA, .NET / ObjectARX (.arx, .dll), ActiveX / COM (vlax-, vla-, vlr- functions) | compiled or COM interfaces that only load inside AutoCAD. AutoLISP itself is supported: APPLOAD (AP) loads .lsp files, C:NAME functions become commands, and LISP can be typed at the Command prompt |
| CUI editor, CUIx files, workspaces as files | proprietary customisation format; aliases (ALIASEDIT) and our own settings cover the need |
| Cloud features: Autodesk Drive, Docs, shared views, Markup Import / Assist, Trace, Push to Autodesk Docs, Collaborate tab, Activity Insights, cloud xrefs | require Autodesk online services and accounts |
| AI features (Smart Blocks placement / search, Autodesk Assistant, "My Insights" learning) | rely on Autodesk services and data |
| Autodesk branding: product name, logo, ribbon and toolbar icons, cursor badges, help text, dialog artwork, template content copied from acad.dwt / acadiso.dwt, .pgp / .lin / .pat / .ctb files shipped by Autodesk | copyright and trademarks; we recreate behaviour with our own words, drawings and standard-derived data |
| Express Tools as a bundle (BURST, TCOUNT, NCOPY etc.) | separate add-on product; individual handy ones may be added under our own names later |
| Sheet sets across many drawings (.dst), Vault / data management integrations | multi-file project system tied to other products; single-drawing sheet set exists |
| Licensing, product updates, Autodesk Account, subscription prompts, desktop connector | not applicable to a free GPL app |
| DWF / DWFx export and import, FBX, STEP / IGES, Navisworks, Revit links | proprietary or 3D formats outside 2D drafting |
| Plot to Autodesk plotter drivers (.pc3), HDI drivers | Windows printer and PDF output cover it; .pc3 is proprietary |
| Exact pixel copy of Autodesk dialogs and the help system | not allowed; layouts follow the same order and names of options so habits carry over |
| Geographic location, point clouds, render | 3D, GIS and rendering are outside a 2D drafting app |
| Writing a .bak file beside the original, opening the folder of a drawing (Open File Location), folder search paths (support, template, font paths) | a web page cannot write next to, open or search the user's folders; the previous version is kept in browser storage (RESTOREPREVIOUS) and templates and fonts are built in |
| Preview inside the file-open dialog, Partial Open | the browser's own file picker has no preview hook; the Start page shows a picture of each recent drawing, and drawings open whole |
| Plot in background, Hide paperspace objects | the browser plots without blocking anyway; hiding is for 3D objects in viewports |
| Array Levels | stacks copies along Z (3D); arrays stay at one level |

---

## Second pass

Hands-on sessions in a real browser (start, floor plan with typed coordinates, polar and direct distance, offset, trim, fillet,
chamfer, -BLOCK / -INSERT door, mirror, hatch, ISO-25 dimensions, mtext and text, -LAYER and the ribbon layer list, properties,
grips, Layout1, plot preview), a prompt survey of about 70 commands and a typed check of about 100 system variables.
Only differences and bugs not already listed above.

### A. Bugs found while drafting

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Ribbon layer drop-down rows show the state icons, a small colour square and the layer name | the colour swatch stretches across the whole row and the layer name is pushed out of sight (`.menu button { width:100% }` in style.css beats `.swatch { width:16px }`), so layers can't be read or picked by name | Scope the rule (e.g. `.menu > button`) or raise `.laymenu .swatch` specificity; check the colour and linetype pickers too |
| ✓ P1 | The first visit to Layout1 shows the model zoomed to its extents in the viewport | the viewport keeps the template view (centre 210,148.5 at 1:1.29), so a 6 m plan shows as an empty sheet in the layout and in plot preview; title block reads 1:1.2913 | On first activation of a layout whose viewport was never touched, zoom it to model extents (and round the scale shown) |
| ✓ P2 | Changing the current layer from the ribbon drop-down is its own undo step | not recorded; the next U undoes the previous command (a circle disappeared) and puts the layer back as a side effect | Push an undo step for CLAYER (and other drop-down property changes) before applying |
| ✓ P2 | Function keys (F3, F8, F7…) and Ctrl shortcuts (Ctrl+S, Ctrl+1, Ctrl+Z on the drawing) still work while a palette field has focus; Esc there gives focus back to the drawing | palette inputs call `stopPropagation()` on every keydown (managers.js `stop`, app.js property editors), so F-keys and Ctrl shortcuts do nothing and Esc keeps focus in the field | Let F1–F12 and Ctrl+key combos (except text-editing ones: C, V, X, A, Z inside the field) bubble; on Esc blur to the command line |
| ✓ P2 | New drawings from the metric template open with the grid on (GRIDMODE 1) | GAPS round 17 says the grid is on, but a fresh Drawing1 has GRIDMODE 0 and no grid (`toggles.grid: false` in app.js) | Start new drawings with the template's GRIDMODE = 1 — kept off to match the user's reference screen |
| ✓ P2 | AutoCAD starts on the Start tab with no drawing open (STARTMODE 1) | launches straight into Drawing1.dwg | Open on the Start tab; create Drawing1 only on New / first drawing action; add STARTMODE |
| ✓ P2 | -BLOCK removes the selected objects from the drawing (OOPS brings them back) | -BLOCK turns them into an insert of the new block | Erase the source objects in -BLOCK (keep "convert" only in the BLOCK dialog) |
| ✓ P3 | Plain PLINE prints "Current line-width is 0.0000" once, after "Specify start point:" | printed before the start-point prompt and again after it as "Current line-width is 0" (no LUPREC) | Print once, after the start point, with LUPREC |
| ✓ P3 | Polar tooltip "Polar: 1500.0000 < 180°" sits clear of the dimensional input fields | the length field covers most of the polar tooltip | Offset the tooltip from the dynamic dimension boxes |

### B. Command line and history

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | Every prompt goes into the history, also when it was answered with a mouse click ("Select objects: 1 found", "Specify first point:") or cancelled ("…<Displacement>: *Cancel*") | only prompts answered by typing are echoed; clicked points / picks leave no line ("1 found" stands alone) and Esc prints "*Cancel*" without the prompt; starting a ribbon command over a running one prints no *Cancel* | Echo the active prompt on every answer (click, pick, Enter, Esc) with the input or *Cancel* appended |
| ✓ P3 | History lines are the bare prompt ("Specify next point or [Undo]: 3000"); the live prompt shows the command name with no colon ("LINE Specify next point…") | every line is prefixed "LINE: ", "OFFSET: " with a colon, history and live prompt alike | Drop the prefix in history; show "NAME " (no colon) only on the live line |
| ✓ P3 | History echoes what was typed then the command ("Command: L" / "LINE"); ribbon buttons echo "_line" | always "Command: LINE" | Echo the typed alias, then the global name; ribbon/menu as "_name" |
| ✓ P3 | Internal names never show: RECTANG, DIMLINEAR, DIMRADIUS, -HATCH | history and prompt prefix say RECT, DIMLIN, DIMRAD, and HATCH for -HATCH | Echo the name the user ran |
| ✓ P3 | Long prompts wrap in the history | long -LAYER option lines run off the right edge | `white-space: pre-wrap` / wrap in #hist |
| ✓ P3 | Live prompt shows options as clickable words without slashes ("[Close Undo]"), shortcut letters highlighted in blue | slashes kept, first letters underlined | Render live-prompt keywords as separate highlighted tokens |
| ✓ P3 | U / Ctrl+Z echo the command undone ("Command: U" / "CIRCLE"), REDO likewise | prints "Undo" / "Redo" only | Echo the undone group's command name |
| ✓ P3 | The ribbon doesn't keep the running command's button highlighted | the Line / Offset button gets an orange frame while the command runs | Drop the active-command highlight |
| ✓ P3 | ERASE prints nothing after removing objects | "1 object(s) erased." | Remove the message |
| ✓ P3 | MTEXT in-place editing leaves the command line on the MTEXT prompt | shows our own hint "Enter text (\P starts a new line; {\H2x;…} doubles the height)" | Show no hint (or the bare command name) while the editor is open |

### C. Prompt wording and defaults

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | A default comes after the options: "Specify radius of circle or [Diameter] <100.0000>:", "Specify rotation angle or [Copy/Reference] <0>:" | default placed before the options: "Specify radius <100.0000> [Diameter]", "Specify rotation angle or <0> [Copy/Reference]" | Build prompts as text + " or [options]" + " <default>:" everywhere |
| ✓ P2 | DIMCONTINUE / DIMBASELINE: "…or [Undo/Select] <Select>:"; Enter goes to "Select continued dimension:", a second Enter ends | no <Select> default; the first Enter ends the command, so the habitual double Enter restarts DIMCONTINUE | Make Select the Enter default and list Undo from the first prompt |
| ✓ P2 | Prompts use US spelling: "Specify center point for circle", "[Arc/Center]", "Color", "Customize" | British spelling in prompts and UI: "centre", "[Centre]", "Colour" (Text Editor tab), "Customise the status bar" (well over 100 strings in web/) | Switch user-facing text to US spelling (keyword letters stay the same) |
| ✓ P3 | Prompts read "Specify next point or [Undo]:", "Select first line or [...]", "Specify center of polygon or [Edge]:", grip "Specify stretch point or [...]" | "or" missing in LINE / PLINE first prompts, CHAMFER, POLYGON and all five grip modes | Add "or" before every keyword list |
| ✓ P3 | LINE offers [Undo] already at the first "Specify next point" | [Undo] appears only from the second segment | Offer Undo after the first point |
| ✓ P3 | Grip ROTATE and SCALE offer [Base point/Copy/Undo/Reference/eXit] | Reference missing in both grip modes | Add Reference to grip rotate / scale |
| ✓ P3 | CHAMFER options [Undo/Polyline/Distance/Angle/Trim/mEthod/Multiple] | Multiple before mEthod | Reorder |
| ✓ P3 | ZOOM prompt ends "<real time>:"; AREA "…[Object/Add area/Subtract area/eXit] <Object>:" | no default shown in either (GAPS ✓ row for ZOOM) | Show the defaults |
| ✓ P3 | DIMANGULAR: "Select arc, circle, line, or <specify vertex>:" and Enter starts vertex mode | "[Vertex]" keyword; Enter ends the command | Use the Enter default |
| ✓ P3 | PLINE arc: "Specify endpoint of arc (hold Ctrl to switch direction) or [...]" | "Specify end point of arc or [...]", no Ctrl switch | Match wording; add Ctrl to flip arc direction |
| ✓ P3 | ROTATE first prints "Current positive angle in UCS: ANGDIR=counterclockwise ANGBASE=0" | no settings line | Add it |
| ✓ P3 | POINT prints "PDMODE=0  PDSIZE=0.0000" | "PDSIZE=0" | Format with LUPREC |
| ✓ P3 | -LAYER colour step names the colour: "…for color 1 (red) <A-WALL>:" | no colour name | Add the ACI name for 1–7 |
| ✓ P3 | -BLOCK: "Enter block name or [?]:", "Specify insertion base point or [Annotative]:" | no [?] or [Annotative] | Add both |
| ✓ P3 | -INSERT asks "Enter block name or [?]:" even with no blocks (a drawing file name can be typed) | refuses: "No blocks defined in this drawing" | Always prompt; accept a file name |
| ✓ P3 | DIMBLK typed: "Enter new value for DIMBLK, or . for none <"">:"; DIMTAD shows only "<1>" | own option lists in the prompts ("(Closed/Open/Tick/Dot/None) <closed>", "(1 above, 0 centred)") | Use the plain variable prompt |
| ✓ P3 | LIST shows hexadecimal handles ("Handle = 2A3") | internal id ("3lbhsyg") | Show a hex handle (the one written to DXF/DWG) |

### D. System variables still unknown when typed

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | These answer with "Enter new value…" (or read-only value) | "Unknown command": HPISLANDDETECTION, HPDRAWORDER, HPCOLOR, HPLINETYPE, DIMDSEP, DIMLWD, EDGEMODE, PROJMODE, STARTMODE, VPCONTROL, NAVBARDISPLAY, LOCKUI, STATUSBAR, RIBBONSTATE, CLISTATE, MAXSORT (it is in Options), TEXTFILL, FONTALT, PLINEGEN, PLINETYPE, BLIPMODE, REGENMODE, LTGAPSELECTION, ELEVATION, CMLSCALE, MTEXTCOLUMN, MTJIGSTRING, CENTERMT, VIEWCTR, VIEWSIZE, SCREENSIZE, CTAB, INSBASE, EXTMIN, HANDSEED, TDCREATE, ACADVER, PLATFORM, LOCALE | Add them to the one variable table (read-only where AutoCAD has them read-only) |
| ✓ P2 | HPISLANDDETECTION default 1 = Outer (only areas outside islands are hatched) | hatches use Normal island detection ("Islands: Normal", ribbon shows Normal) | Default to Outer |
| ✓ P3 | DIMCLRD / DIMCLRE / DIMCLRT default ByBlock (0) | 256 (ByLayer) | Default 0 in Standard and ISO-25 |

### E. Ribbon, status bar and screen

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P2 | HATCH command prompt is "Pick internal point or [Select objects/Undo/seTtings]:" (the ribbon tab holds pattern, scale, angle) | HATCH shows the -HATCH style list [Pattern/sCale/Angle/Select/sTyle/ASsociative/Gradient]; AutoCAD's -HATCH list is [Properties/Select objects/draW boundary/remove Boundaries/Advanced/DRaw order/Origin/ANnotative/hatch COlor/LAyer/Transparency] | Give HATCH the short prompt; give -HATCH AutoCAD's option order so scripts work |
| ✓ P3 | Hatch Creation > Properties: hatch colour "Use Current", Background colour "None", transparency and angle sliders; Options: Gap tolerance, Send behind boundary, Outer island detection | colour shows ByLayer; no background colour, gap tolerance or draw-order list | Add the missing controls |
| ✓ P3 | Text Editor tab: font list, Mask, Annotative, Justification gallery, bullets and numbering, Import Text, AutoCAPS, Options panel (Ruler, Undo, Redo, More) | style, height, B/I/U/O/strike, colour, line spacing, columns, symbol, field, spell check, find, UPPERCASE | Add the missing controls |
| ✓ P3 | Model space shows viewport controls "[-][Top][2D Wireframe]" top-left (VPCONTROL 1) | none | Add the label menu (view and visual-style parts can be fixed 2D) |
| ✓ P3 | Paper space shows the triangular paper-space UCS icon | the model X/Y icon stays | Draw the paper-space icon in layouts |
| ✓ P3 | In a layout the viewport-scale list appears only with a viewport selected or active | status bar always shows "1:1.2913" in paper space | Show it only for a selected / active viewport |
| ✓ P3 | Plot preview has Pan, Zoom, Zoom Window, Zoom Original, Plot, Close and the line "Press ESC or ENTER to exit, or right-click to display shortcut menu." | Plot and Close only | Add the view tools and the message |
| ✓ P3 | Status bar: Grid has no arrow; Polar and Isometric Drafting have arrows; buttons are grey when off | Grid has an arrow, Polar / Isodraft have none (right-click only); the grid icon keeps red cells when off | Move the arrows; draw off icons all grey |
| ✓ P3 | Status bar order: Annotation visibility, Auto scale, Annotation scale, Workspace, Annotation monitor, Units, Quick properties, Lock UI, Isolate, Graphics performance, Clean screen, Customization | annotation scale first, then workspace, then visibility / auto scale; no Annotation monitor | Reorder; add the annotation monitor toggle |
| ✓ P3 | File tabs show the drawing name without extension ("Drawing1*") | "Drawing1.dwg*" | Drop the extension in tabs (keep it in the title bar) |
| ✓ P3 | Layer Properties Manager opens wide enough for every column; Linetype, Lineweight and Transparency cells read as plain text that open their dialogs | floats at ~860 px with Plot Style, New VP Freeze and Description behind a horizontal scroll bar; those cells look like input boxes | Open wider (or docked); draw cells as text |

---

## Third pass

Round 21: every screen and dialog walked again in a real browser (Start tab, ribbon tabs and contextual tabs, application menu,
quick access bar, file tabs, the dialogs and palettes reached by typing their commands, right-click menus, status bar, command line,
autocomplete and history), the dialogs' fields read out and compared field by field with the documented AutoCAD ones, about 130
system variables typed, and a short drafting session (line, offset, rectang, fillet, circle, arc, dimlinear, mtext, erase, undo,
zoom, list, dist, area, id, -layer). Only differences not listed above.

### A. Bugs and missing dialogs

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | INSERT opens the Blocks palette | INSERT only asks "Enter block name or [?]:" (the palette wrapper was bypassed by the attribute wrapper, so the palette never opened) | Wrap the command that actually runs |
| ✓ P1 | The floating command line sits above the status bar | the floating command line is placed from the bottom of the window, so it covers the left half of the status bar (MODEL, Grid, Snap, Ortho…) | Place it inside the drawing area |
| ✓ P1 | STYLE (ST) opens the Text Style dialog: Styles list (All styles / Styles in use), Font Name, Font Style, Annotative, Match text orientation to layout, Height, Upside down, Backwards, Vertical, Width Factor, Oblique Angle, preview, Set Current, New, Delete, Apply, Close | STYLE is command-line only | Build the dialog; keep the prompts as -STYLE |
| ✓ P1 | ATTDEF (ATT) opens the Attribute Definition dialog: Mode (Invisible, Constant, Verify, Preset, Lock position, Multiple lines), Attribute (Tag, Prompt, Default), Insertion point (Specify on-screen or X/Y), Text settings (Justification, Text style, Annotative, Text height, Rotation, Boundary width), Align below previous attribute definition | ATTDEF is command-line only with two modes | Build the dialog; keep the prompts as -ATTDEF |
| ✓ P2 | Clicking outside a modal dialog does nothing | a click on the dimmed background closes the dialog and loses its edits | Ignore clicks outside a dialog |
| ✓ P2 | AREA after the first point: "Specify next point or [Arc/Length/Undo]:", then "…[Arc/Length/Undo/Total] <Total>:"; result "Area = 3000.0000, Perimeter = 276.6190" | "Specify next point or:" with nothing listed; no Arc or Length; "Area = 3000, Perimeter = 276.619" | Add Arc, Length and Total; format with LUPREC |
| ✓ P2 | TABLESTYLE (TS) opens the Table Style dialog (Styles list, preview, Set Current, New, Modify, Delete; Modify has cell styles Data / Header / Title with text height, alignment and margins) | command-line options | Build the dialog; keep the prompts as -TABLESTYLE |
| ✓ P2 | TABLE (TB) opens the Insert Table dialog (Table style, Insert options, Insertion behavior: point or window, Columns, Column width, Data rows, Row height, cell styles of the first, second and other rows) | command-line options | Build the dialog; keep the prompts as -TABLE |
| ✓ P2 | Properties palette with nothing selected lists General (Color, Layer, Linetype, Linetype scale, Plot style, Lineweight, Transparency, Thickness), Plot style, View (Center X/Y, Height, Width) and Misc (Annotation scale, UCS icon On, UCS icon at origin, UCS per viewport, UCS Name, Visual Style); General edits the current properties | counts of objects, layers and blocks and three blank rows | Show and edit the drawing's current properties |
| ✓ P2 | These system variables answer when typed: OFFSETERASE, TEXTED, MTEXTED, ATTMODE, PLQUIET, BACKGROUNDPLOT, PUBLISHCOLLATE, SORTENTS, DRAWORDERCTL, NOMUTT, SELECTSIMILARMODE, LAYOUTTAB, FILETABPREVIEW, LAYOUTCREATEVIEWPORT, PAPERUPDATE, SPLINESEGS, WHIPARC, DISPSILH, XFADECTL, XLOADCTL, XREFNOTIFY, VISRETAIN, DEMANDLOAD, ISAVEPERCENT, LOGFILEMODE, NFILELIST, OSOPTIONS, INSUNITSDEFSOURCE, INSUNITSDEFTARGET, PREVIEWEFFECT, SELECTIONEFFECTCOLOR, TOOLTIPMERGE, UCSFOLLOW, SNAPBASE, SNAPISOPAIR, GRIDSUBDIVISION, LWDISPSCALE, TRAYICONS, HPQUICKPREVIEW, HPDOUBLE, STANDARDSVIOLATION, GRIPTIPS, GRIPDYNCOLOR, GRIPSUBOBJMODE, FRAME, TDUPDATE, COMMANDPREVIEW, PROPERTYPREVIEW, PROPOBJLIMIT, TABLEINDICATOR, MTEXTTOOLBAR, XCLIPFRAME, RASTERPREVIEW, THUMBSAVE, REMEMBERFOLDERS, DBCSTATE, DYNINFOTIPS, DYNPIVIS, DYNDIMODE, LAYERFILTERALERT, CLASSICLAYER, OBSCUREDCOLOR, CURSORTYPE | "Unknown command" for each | Add them to the variable table; OFFSETERASE drives OFFSET's Erase setting, ATTMODE hides or shows attributes, NOMUTT quiets messages |
| ✓ P2 | Application menu: search box, New ▸, Open ▸, Save, Save As ▸, Import ▸, Export ▸, Publish ▸, Print ▸, Drawing Utilities ▸ (Drawing Properties, Units, Audit, Status, Purge, Recover), Close ▸ (Current Drawing, All Drawings); Recent / Open Documents; Options and Exit at the foot | New, Open, Open Read-Only, Restore, Save, Export, Print, Recent Documents, Options, Close | Rebuild the menu in that order with our own items |
| ✓ P2 | Multileader Style Manager: Styles list, List filter, preview, Set Current, New, Modify, Delete; Modify has Leader Format, Leader Structure and Content tabs | the style's fields sit inline in the manager; no Modify dialog or tabs | Add the Modify dialog with the three tabs |
| ✓ P2 | Drafting Settings, Snap and Grid tab: Polar spacing (Polar distance), Snap type Grid snap with Rectangular / Isometric snap, PolarSnap; Grid style (dotted grid in model space, block editor, layout); Grid behavior: Adaptive grid, Allow subdivision below grid spacing, Display grid beyond Limits | no polar distance, no rectangular / isometric choice, no grid style, no subdivision | Add the missing controls |
| ✓ P2 | Options, Display tab: window elements (scroll bars, tooltips, shortcut keys in tooltips, extended tooltips, rollover tooltips, file tabs), layout elements (layout and model tabs, printable area, paper background, paper shadow, Page Setup Manager for new layouts, viewport in new layouts), display resolution (arc smoothness, polyline curve segments), display performance (solid fill, text boundary frame only), crosshair size, fade control (xref, in-place edit); Open and Save: incremental save, recent files count; Drafting: AutoSnap marker, magnet, tooltip, aperture box, AutoTrack vectors and tooltip, alignment acquisition, aperture size, object snap options; User Preferences: insertion scale, coordinate entry priority, associative dimensioning, undo combining; Selection: object limit for Properties, grips in blocks, dynamic grip menu | background, crosshair colour and size only on Display; Drafting has three fields; User Preferences has right-click only | Add the controls, each driving its system variable |
| ✓ P2 | Find and Replace: Find where (whole drawing / current space / selection), List results, Replace, Replace All, Find, more options (Match case, Find whole words only, Use wildcards, Search blocks, Search xrefs, Ignore hidden items) and text types (attribute values, dimension text, text, hyperlinks) | Find what, Replace with, Find where, Match case, Whole words, Replace All, Find | Add Replace, List results, wildcards, search blocks / hidden and the text types |

### B. Small differences

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P3 | Options tabs run Files, Display, Open and Save, Plot and Publish, System, User Preferences, Drafting, Selection, Profiles | Files, Display, Open and Save, Drafting, Selection, Plot and Publish, User Preferences, System, Profiles | Reorder |
| ✓ P3 | Start tab: New with a drop-down of templates, Open, Open Sheet Set, Recent files with search and grid / list view | New drawing, Open, plain recent list | Add the template drop-down, Open Sheet Set and the recent-file search and view switch |
| ✓ P3 | The command history starts empty | "2DCAD ready. Type a command (e.g. L for LINE) or pick a tool. F1 for help." | Start with an empty history |
| ✓ P3 | Default right-click menu: Repeat, Recent Input, Clipboard ▸ (Cut, Copy, Copy with Base Point, Paste, Paste as Block, Paste to Original Coordinates), Isolate ▸, Undo <command>, Redo, Pan, Zoom, Action Recorder ▸, Quick Select, QuickCalc, Find, Options | Cut / Copy / Paste loose at the top level, Isolate only while objects are hidden, Undo without the command name | Put the clipboard items in a Clipboard submenu, always show Isolate, name the command in Undo / Redo |
| ✓ P3 | Edit-mode right-click menu: Repeat, Recent Input, Clipboard ▸, Isolate ▸, Erase, Move, Copy Selection, Scale, Rotate, Draw Order ▸, Group, Add Selected, Select Similar, Deselect All, Quick Select, QuickCalc, Find, Properties, Quick Properties | Clipboard items shown twice (loose and in the submenu), Isolate after the edits, no QuickCalc | Reorder and drop the duplicates |
| ✓ P3 | AREA / DIST / most prompts reject bad input with "Point or option keyword required.", "Requires numeric distance or second point." | "Invalid point. Use x,y  @dx,dy …", "Requires a number." | Use the short messages |
| ✓ P3 | DIST: "Specify second point or [Multiple points]:" | no Multiple points | Add it |
| ✓ P3 | MTEXT: "Specify opposite corner or [Height/Justify/Line spacing/Rotation/Style/Width/Columns]:" | no Columns keyword | Add Dynamic / Static columns (column width, gutter, height; text runs on into the next column) |
| ✓ P3 | -ATTDEF modes: Invisible, Constant, Verify, Preset, Lock position, Annotative, Multiple lines | Invisible and Constant | Add the other modes (kept on the definition and written to DXF flags) |
| ✓ P3 | Dimension Style Manager: Styles list label, List (All styles / Styles in use), "Don't list styles in Xrefs", Description under the preview | no "Don't list styles in Xrefs", no Description | Add both |
| ✓ P3 | Block Definition: Specify On-screen for base point and objects, Quick Select button, Match block orientation to layout, Hyperlink | none of these | Add them |
| ✓ P3 | Plot dialog: Page setup Add…, printer Properties…, "Plot object lineweights", "Plot with plot styles", "Scale lineweights" | "Plot lineweights"; no Plot with plot styles, Scale lineweights, Add…, Properties… | Rename and add |
| ✓ P3 | Page Setup Manager: details of the selected setup (device, plotter, plot size, where, description) and "Display when creating a new layout" | one summary line | Show the details and the check box |
| ✓ P3 | Linetype Manager: filter list (all / used / xref-dependent) and Invert filter | no filter | Add the filter |
| ✓ P3 | Layer States Manager: Edit…, "Don't list layer states in Xrefs", "Apply properties as viewport overrides" | missing | Add them |
| ✓ P3 | UCS dialog has a Settings tab (UCS icon on, at origin, apply to all viewports, selectable; save UCS with viewport, update view to plan) | Named UCSs only | Add the Settings tab |
| ✓ P3 | View Manager lists Current, Model Views and Layout Views, with the selected view's name, category, layer snapshot and boundary | one list and a name box | Group the list and show the properties |
| ✓ P3 | Properties order in General: Color, Layer, Linetype, Linetype scale, Plot style, Lineweight, Transparency, Hyperlink, Thickness; Geometry shows Z values; Text has Misc (Upside down, Backward); polylines show Start / End segment width, Elevation and Linetype generation; hatches show Type, Origin X / Y, Associative, Island detection style and Background color | Plot style after Hyperlink; no Z rows; no text Misc; no segment widths, elevation or linetype generation; hatch has pattern, angle, scale and area only | Reorder and add the rows |
| ✓ P3 | Insert tab: Block Definition has Manage Attributes; Annotate tab Leaders has Remove Leader; View tab has Viewport Tools (UCS icon, Navigation bar) and Interface (File Tabs, Layout Tabs, Switch Windows, Tile, Cascade) | missing | Add the buttons (Tile and Cascade: not doing — one drawing window, open drawings are file tabs; Switch Windows lists them) |
| ✓ P3 | Quick access toolbar ends with a drop-down to show or hide its commands and the menu bar | none | Add the customize drop-down |
| ✓ P3 | HATCH seTtings (and the Options panel launcher) opens the Hatch and Gradient dialog: type and pattern, angle and scale, hatch origin, options, islands, gap tolerance | seTtings asks on the command line | Add the dialog (-HATCH keeps the prompts) |
| ✓ P3 | Hatch Creation slide-outs: Boundaries (Retain boundaries), Properties (Hatch layer override, Double, ISO pen width), Origin (Bottom left / right, Top left / right, Center, Use current origin, Store as default origin) | no slide-outs; layer and origin are set through -HATCH options | Add the slide-out controls (Double stays greyed: it only applies to user-defined patterns) |
| ✓ P3 | Hatch Creation, Properties slide-out: Relative to Paper Space (scales the pattern by the viewport scale when hatching through a layout viewport) | missing | Add the toggle: through a layout viewport the pattern scale is divided by the viewport scale |

## Fourth pass

Round 23: three complete drafting sessions run end to end, typed the way a drafter works (aliases, Enter and Space repeats, Esc,
picks, snaps and window selections as pointer events on the canvas), in node and in a real browser: (1) a metric floor plan —
layers, PLINE + OFFSET walls, openings with TRIM / BREAK, a door block with an attribute (-ATTDEF, -BLOCK, -INSERT, MIRROR,
ROTATE), windows with ARRAY, wall hatch, room labels with -MTEXT, a DIMLINEAR + DIMCONTINUE chain and QDIM, a multileader,
a layout with viewports at 1:50 and 1:20, CANNOSCALE, -PLOT to PDF and a DXF round trip; (2) a mechanical part — circles, tangent
lines, FILLET / CHAMFER, centre marks, a polar hole array, toleranced dimensions, a section hatch, constraints, a LISP command,
a .2dcad round trip; (3) a generated 20,000-object DXF with blocks — open, -LAYER freeze, LAYISO / LAYOFF / LAYFRZ, QSELECT,
MATCHPROP, ERASE ALL, 30 undo steps and MREDO. Every prompt, default, message and result was compared with the documented
AutoCAD behaviour. The three sessions are node tests now (test/r23.test.mjs). Only differences not listed above.

### A. Behaviour

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P1 | Every dimension variable can be typed at the Command prompt (DIMTP, DIMTM, DIMTOL, DIMLIM, DIMTDEC, DIMTIX, DIMSE1/2, DIMSD1/2, DIMJUST, DIMTFAC, DIMATFIT, DIMTMOVE, DIMFRAC, DIMAUNIT, DIMAZIN, DIMRND, DIMBLK1/2, DIMLDRBLK, DIMFXL, DIMTFILL, DIMARCSYM, DIMJOGANG, DIMLTYPE …) | about 30 of them were "Unknown command"; DIMTOL was a separate keyword prompt | All of them are variables (stored on the style, written where DXF has them); DIMTOL asks On / Off (the old tolerance words still work typed; the ribbon's Tolerance button runs TOLERANCE) |
| ✓ P1 | A dimension variable set at the Command prompt is an override of the current style: new dimensions get it, the dimensions already drawn keep their look, -DIMSTYLE Save puts it into a style, making another style current drops it | the value was written into the style itself, so every existing dimension of that style changed at once, and a "DIMTXT = … (dimension style …)" line followed | Overrides kept with the drawing and given to each new dimension of the current style; Save merges, Restore drops; no extra message |
| ✓ P1 | FILLET and CHAMFER take polyline segments: two segments of one polyline that meet get the arc or bevel inside the polyline; a line and the end segment of an open polyline are joined into one polyline | polylines could not be picked at all ("No suitable object found"), so a rectangle corner could not be filleted without exploding it | Segments are picked; same-polyline corners get a bulge arc or a bevel vertex pair; a line meeting an end segment is trimmed and joined in with the arc or bevel |
| ✓ P2 | -STYLE asks: text style name or [?], "New style." / "Existing style.", font name or file (TTF or SHX), height or [Annotative], width factor, obliquing angle, backwards, upside-down, then '"NAME" is now the current text style.' | a menu of its own ([New/Set current/Font/Height/Width/Oblique/List/Delete]); scripts written for the usual order failed | The usual question order; SHX names map to the built-in stroke font |
| ✓ P2 | -DIMSTYLE: "[ANnotative/Save/Restore/STatus/Variables/Apply/?] <Restore>", one option per run, Restore takes a name or a picked dimension | a menu of its own ([New/Set current/Variable/STatus/Apply/List/Delete]) that looped | The usual options; the older words still work typed |
| ✓ P2 | -PLOT starts with "Detailed plot configuration? [Yes/No] <No>", then layout, page setup (or the detailed questions: device, paper size, units, orientation, upside down, area, scale, offset, plot styles, lineweights, …), file name, "Save changes to page setup", "Proceed with plot" | three questions of its own (area, scale, PDF / SVG / Print) | The usual sequence, the file name typed is the one written; the short form still runs when its first answer is typed |
| ✓ P2 | -SAVEAS (and SAVEAS with FILEDIA 0) shows the current file format, asks the format first ([R14/2000/2004/2007/2010/2013/2018/Standards/DXF/Template] <2018>), for DXF the decimal places [Objects/Version/Binary], then "Save drawing as <name>" | asked only for the name, with the format after it for DWG / DXF | The usual order; a name typed first is still taken (and its extension picks the format); Template writes a .dwt |
| ✓ P2 | -MTEXT asks "MText:" for each line until an empty line | took one line only | Line by line, joined as paragraphs |
| ✓ P2 | Enter or Space repeats the last command as it was typed: -MTEXT repeats -MTEXT | repeated the dialog form (MTEXT) | The typed dashed form is kept for the repeat (and for "Repeat" in the right-click menu) |
| ✓ P2 | The Height option of MTEXT becomes the height offered next time | forgotten after the command | Kept (TEXTSIZE) |
| ✓ P2 | LAYISO first shows "Current setting: Hide layers, Viewports=Off", offers [Settings] at the selection prompt and isolates as soon as the selection ends: "Layer A has been isolated." | asked "Isolate by [Off/Lock and fade]" after every selection; "1 layer(s) isolated. Current layer is …" | The setting line, Settings (Off / Lock and fade with a fade value, kept), isolation on Enter and the usual message |
| ✓ P2 | QDIM shows "Associative dimension priority = Endpoint" and offers [Continuous/Staggered/Baseline/Ordinate/Radius/Diameter/datumPoint/Edit/seTtings] | five options, no priority line, "n dimensions created." afterwards | All options (Staggered pairs from the outside in, a datum point for Baseline, Edit to remove and add points, seTtings for the priority); no closing message |
| ✓ P2 | DIMLFAC shows <1.0000> in a new drawing; dimension prefix / suffix / units have defaults | "<undefined>": a misplaced comment had dropped prefix, suffix, units and DIMLFAC from the default style | Defaults restored |
| ✓ P3 | LAYOFF on the current layer asks "Layer "A" is the current layer, do you want to turn it off? [Yes/No] <No>"; LAYOFF / LAYFRZ show "Current settings: Viewports=Vpfreeze, Block nesting level=Block" and offer [Settings/Undo] | turned the current layer off with a note; no settings line; Undo shown but not accepted | The question, the settings line, Settings and a working Undo |
| ✓ P3 | LAYOUT: "[Copy/Delete/New/Template/Rename/SAveas/Set/?] <set>" | no Template, no SAveas | Template (layouts from a .dwt / .dxf / .2dcad file) and SAveas (one layout to a template file) |
| ✓ P3 | -VPORTS on a layout runs the floating viewport prompts (as MVIEW) | "Tiled viewports are for model space; on a layout use MVIEW." | Runs the MVIEW prompts there |
| ✓ P3 | -ATTDEF: "Specify start point of text or [Justify/Style]" | no Justify, no Style | Both, with the justification kept on the definition |
| ✓ P3 | U after UNDO BEgin … End prints "GROUP" | printed the first command of the group | GROUP |

### B. Command line wording

| P | AutoCAD | 2DCAD now | Fix |
|---|---|---|---|
| ✓ P3 | Typed U, REDO, SAVE … leave "Command: U" in the history before the result | only the result ("LINE") | Echoed |
| ✓ P3 | UNDO 30 / MREDO 5 list the commands on one line ("MOVE MOVE CIRCLE …"); UNDO Back ends with "Mark encountered" | one line per command; "Redone 5 action(s)."; "Undid n step(s) back to the mark." | One line; the usual mark message |
| ✓ P3 | A wrong answer at a keyword prompt: "Invalid option keyword."; at an object pick with options: "Point or option keyword required." | "Please choose one of the options."; "Invalid input." | The usual wording |
| ✓ P3 | DIMCONTINUE / DIMBASELINE print "Dimension text = 4000" for each dimension | nothing | Printed |
| ✓ P3 | DIMRADIUS / DIMDIAMETER: "Dimension text = 40" | "Dimension text = R40" / "Ø50" | The value only |
| ✓ P3 | Picking inside a boundary for HATCH reports "Selecting everything…", "Selecting everything visible…", "Analyzing the selected data…", "Analyzing internal islands…" and nothing at the end | "Boundary found with n island(s).", "n boundary loop(s) added.", "Hatch created. Area = …" | The usual lines, nothing at the end |
| ✓ P3 | -BLOCK, -ATTDEF and ATTDEF end without a message | "Block "X" defined with n object(s).", "Attribute "TAG" defined. Include it when you make the block (BLOCK) to use it." | Silent (the Block Definition dialog keeps its line) |
| ✓ P3 | -INSERT prints "Enter attribute values" before the attribute prompts | missing | Printed |
| ✓ P3 | MVIEW ends with "Regenerating model."; ZOOM nXP prints nothing | "1 viewport(s) made."; "Viewport scale 1:50." | The usual line; silent |
| ✓ P3 | Opening a layout tab prints "Regenerating layout." the first time, nothing after | 'Layout "Layout1" (paper space).' / 'Model space.' every time | The usual line the first time |
| ✓ P3 | LAYON / LAYTHW: "All layers have been turned on." / "All layers have been thawed." | a count in brackets added | No count |
| ✓ P3 | MATCHPROP: "Current active settings: Color Layer Ltype Ltscale Lineweight Transparency … Dim Text Hatch Polyline …", nothing at the end | full words (Linetype, Linetype scale, Dimension) and "n object(s) updated." | The short words; silent |
| ✓ P3 | Dimension variable prompts show reals with four places and switches as On / Off: "Enter new value for DIMTXT <2.5000>:", "<Off>" | "<2.5>", "<OFF>" | As AutoCAD |
| ✓ P3 | FILLET / CHAMFER show "Current settings" once; after Radius / Distance the first prompt comes back alone | the settings line again after every option | Once |
| ✓ P3 | Prompts keep the words that follow the options: "Save changes to page setup [Yes/No]? <N>", "Enter plot style table name or [?] (enter . for none) <>", "Enter a dimension style name, [?] or <select dimension>" | the trailing words were moved in front of the brackets | Kept after the options |
| ✓ P3 | A finished plot reports "Effective plotting area: 287.00 wide by 410.00 high" | 'Plotted layout "Layout1" (A3 landscape, 1 mm = 1 units).' | The usual report |
| Not doing P3 | Opening a drawing prints nothing beyond "Regenerating model." | "Opened plan.dwg (3 objects, 2 layers)." | Kept: a DWG is read through the outside converter, and this line is the only sign that the conversion ran and what it brought in |
| Not doing P3 | SAVEAS to DWG 2018 from the browser test session | — | Needs the 2DCAD Windows program (its DWG converter); the browser and node sessions use DXF R2000 for the round trip instead |
| ✓ P3 | The Dimension Style Manager lists "<style overrides>" under the current style, and its Override… button edits those same overrides; Set Current drops them | Override… stored a whole style copy that no new dimension used, and the list never showed it | One set of overrides for typed variables and the Override… button, listed and previewed as "<style overrides>" |
