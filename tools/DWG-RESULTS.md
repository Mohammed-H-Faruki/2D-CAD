# DWG results (GNU LibreDWG 0.15.1-36803bb, native Linux build, -Os)

Run: `DWG_RESULTS=/tmp/table.md node test/dwg.test.mjs` (2026-12-26); the table below is its output.
Path tested: browser side `parseDXF` / `writeDXF(doc,{version:'R2000'})` ↔ Go `/api/dwg/open` and
`/api/dwg/save` ↔ `dwgconv dwg2dxf|dxf2dwg`. "open" = LibreDWG's sample DWGs; "save" = the 2DCAD
sample drawing (test/sample2000.mjs: lines, arcs, LWPOLYLINEs, text, MTEXT, solid/ANSI31/custom hatches,
4 dimension kinds, a dim style with open arrows and architectural units, a multileader, a block insert,
lineweights, 2 layouts with a locked viewport) saved in each version and opened again; "open+save" =
LibreDWG sample opened, saved as DWG and opened again. Entity counts are 2DCAD objects after import.

**Summary.** Read: R13, R14, 2000, 2004, 2007, 2010, 2013, 2018 all opened. Write: R14, 2000, 2004,
2007, 2010, 2013, 2018 all written and read back with every object. Only checked with LibreDWG itself
(no AutoCAD/ODA here). The Windows exe is a cross build of the same source and was not run (no Windows
or Wine in the build box). R14 output drops the dim style's unit and arrow block (R14 has no
DIMLUNIT / DIMBLK handle in LibreDWG's down-conversion) and lineweights (R14 has none).

| Test | File | DWG version | Result | Entities | Blocks | Layouts | ms | Notes |
|---|---|---|---|---|---|---|---|---|
| open | example_2000.dwg | AC1015 | OK | 55 | 7 | 2 | 73 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":14,"hatch":1,"dim":6,"mleader":1} |
| open | example_2004.dwg | AC1018 | OK | 55 | 7 | 2 | 48 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":14,"hatch":1,"dim":6,"mleader":1} |
| open | example_2007.dwg | AC1021 | OK | 55 | 7 | 2 | 58 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":14,"hatch":1,"dim":6,"mleader":1} |
| open | example_2010.dwg | AC1024 | OK | 55 | 7 | 2 | 48 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":14,"hatch":1,"dim":6,"mleader":1} |
| open | example_2013.dwg | AC1027 | OK | 55 | 7 | 2 | 35 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":14,"hatch":1,"dim":6,"mleader":1} |
| open | example_2018.dwg | AC1032 | OK | 55 | 7 | 2 | 35 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":14,"hatch":1,"dim":6,"mleader":1} |
| open | example_r13.dwg | AC1012 | OK | 55 | 9 | 2 | 64 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":16,"dim":6} |
| open | example_r14.dwg | AC1014 | OK | 55 | 7 | 2 | 36 | {"line":8,"polyline":18,"arc":2,"mtext":1,"text":4,"insert":14,"hatch":1,"dim":6,"mleader":1} |
| open | sample_2000.dwg | AC1015 | OK | 6 | 0 | 2 | 5 | {"circle":1,"text":1,"polyline":1,"line":3} |
| open | sample_2018.dwg | AC1032 | OK | 6 | 0 | 2 | 7 | {"circle":1,"text":1,"polyline":1,"line":3} |
| open | Constraints.dwg | AC1014 | OK | 2 | 0 | 2 | 14 | {"line":1,"circle":1} |
| open | Leader.dwg | AC1014 | OK | 5 | 1 | 2 | 11 | {"mleader":2,"mtext":1,"line":1,"polyline":1} |
| open | v.dwg | AC1014 | OK | 17 | 0 | 0 | 4 | {"line":16,"text":1} |
| save | sample (R2000 DXF) | R14 | OK | 16 | 2 | 2 | 10 | dim style unit/arrow block not kept (R14 has no DIMLUNIT/DIMBLK handle) |
| save | sample (R2000 DXF) | R2000 | OK | 16 | 2 | 2 | 9 | all entities back |
| save | sample (R2000 DXF) | R2004 | OK | 16 | 2 | 2 | 9 | all entities back |
| save | sample (R2000 DXF) | R2007 | OK | 16 | 2 | 2 | 11 | all entities back |
| save | sample (R2000 DXF) | R2010 | OK | 16 | 2 | 2 | 9 | all entities back |
| save | sample (R2000 DXF) | R2013 | OK | 16 | 2 | 2 | 10 | all entities back |
| save | sample (R2000 DXF) | R2018 | OK | 16 | 2 | 2 | 9 | all entities back |
| save | sample (R12 DXF) | R2000 | OK | 16 | 1 | 1 | 9 | layouts 1/2 |
| save | sample (R12 DXF) | R2018 | OK | 16 | 1 | 1 | 9 | layouts 1/2 |
| open+save | example_2000.dwg | R2000 | OK | 55 | 7 | 2 | 161 | all entities back |
| open+save | example_2000.dwg | R2018 | OK | 55 | 7 | 2 | 140 | all entities back |
| open+save | example_2018.dwg | R2000 | OK | 55 | 7 | 2 | 130 | all entities back |
| open+save | example_2018.dwg | R2018 | OK | 55 | 7 | 2 | 142 | all entities back |
