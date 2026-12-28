// 2DCAD — round 17 system variables (no imports, so r14lib can take them without a cycle).
// [name, default, type, saved-in, description] — same layout as r14lib VAR_DEFS
export const VAR_DEFS17 = [
  ['DRAGMODE', 2, 'int', 'user', 'Show objects while dragging: 0 never, 1 when asked, 2 always'],
  ['VIEWRES', 1000, 'int', 'drawing', 'Circle and arc smoothness on screen, percent (1-20000)'],
  ['TRACKPATH', 0, 'int', 'user', 'Tracking paths: 0 full screen, 1 to the point, 2 no polar path, 3 none'],
  ['POLARMODE', 0, 'int', 'user', 'Polar bits: 1 angles relative to the last segment, 2 track with polar angles, 4 use additional angles, 8 Shift acquires'],
  ['FILLMODE', 1, 'int', 'drawing', 'Fill solids, wide polylines and solid hatches (1) or show their outlines (0)'],
  ['QTEXTMODE', 0, 'int', 'drawing', 'Show text as boxes (1)'],
  ['XDWGFADECTL', 70, 'int', 'user', 'Fading of external references in percent (0-90; negative = off)'],
  ['TILEMODE', 1, 'int', 'drawing', 'Model tab (1) or the last layout (0)'],
  ['CTABLESTYLE', 'Standard', 'str', 'drawing', 'Current table style'],
  ['DATE', 0, 'real', 'read-only', 'Current date and time as a Julian day number'], ['MILLISECS', 0, 'int', 'read-only', 'Milliseconds since the program started'],
  ['CMDHISTLINES', 3, 'int', 'user', 'History lines shown above the floating command line (0-50)'],
  ['CMDINPUTHISTORYMAX', 20, 'int', 'user', 'Inputs kept for the up-arrow list'],
  ['VTENABLE', 3, 'int', 'user', 'Smooth view transitions (0 off, 1 pan and zoom, 2 rotation, 3 both)'], ['VTDURATION', 750, 'int', 'user', 'Smooth view transition time in milliseconds (0-5000)'],
  ['LWUNITS', 1, 'int', 'user', 'Lineweights shown in inches (0) or millimeters (1)'], ['LWDEFAULT', 25, 'int', 'user', 'Default lineweight in mm x 100'],
  ['LAYERNOTIFY', 0, 'int', 'user', 'Warn about new unreconciled layers (bit code, 0 = off)'], ['LAYEREVAL', 0, 'int', 'drawing', 'New layers are checked against the list (1 = xrefs, 2 = any)'],
  ['PICKADD', 2, 'int', 'user', 'Picks add to the selection (1, 2) or replace it (0)'],
  ['UCSICONSIZE', 50, 'int', 'user', 'UCS icon size (5-95)'], ['UCSICONCOLOR', 0, 'int', 'user', 'UCS icon color in model space (ACI, 0 = default)'],
  ['LOCKUI', 0, 'int', 'user', 'Locked palettes and toolbars (bit code)'],
  ['STATUSBARLAYOUTTABS', 0, 'int', 'user', 'Model and layout tabs above the status bar (0) or inline with it (1)'],
  ['HYPERLINKBASE', '', 'str', 'drawing', 'Base address for relative hyperlinks'],
  ['APBOX', 0, 'int', 'user', 'Show the object snap aperture box in the crosshairs (1)'],
  ['DONUTID', 0.5, 'real', 'drawing', 'Default inside diameter of a donut'], ['DONUTOD', 1, 'real', 'drawing', 'Default outside diameter of a donut'],
];
export const RANGES17 = { DRAGMODE: [0, 2], VIEWRES: [1, 20000], TRACKPATH: [0, 3], FILLMODE: [0, 1], QTEXTMODE: [0, 1], TILEMODE: [0, 1], CMDHISTLINES: [0, 50],
  VTENABLE: [0, 7], VTDURATION: [0, 5000], LWUNITS: [0, 1], PICKADD: [0, 2], UCSICONSIZE: [5, 95], UCSICONCOLOR: [0, 255], STATUSBARLAYOUTTABS: [0, 1], APBOX: [0, 1], LAYERNOTIFY: [0, 63], LAYEREVAL: [0, 2] };

