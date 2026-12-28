// 2DCAD — ribbon definitions and builder. Tabs → panels → columns. A column is either one large tool
// or a stack of up to three small tools / widgets. Split tools run their current variant; the arrow
// lists the variants and the last one picked becomes the face of the button.
//
// Item shapes:
//   { cmd: 'LINE', label: 'Line' }                        run a command (icon = ICONS[cmd] unless icon given)
//   { cmd: 'CIRCLE', kw: '2P', label, icon }              run a command, then answer its first prompt with an option
//   { act: 'toggleLayers', label, icon, toggle: 'layers' } app action (toggle → shows an on/off state)
//   { split: 'circle', items: [ ...variants ] }           split button
//   { widget: 'layerPicker' }                             custom element built by the app
//   { note: 'text' }                                      plain text (placeholder panels)

export const RIBBON = [
  { tab: 'Home', panels: [
    { title: 'Draw', pri: 10, cols: [
      { big: { cmd: 'LINE', label: 'Line' } },
      { big: { cmd: 'PLINE', label: 'Polyline' } },
      { big: { split: 'circle', items: [
        { cmd: 'CIRCLE', label: 'Circle', sub: 'Center, Radius' },
        { cmd: 'CIRCLE', kw: 'CD', label: 'Circle', sub: 'Center, Diameter', key: 'CIRCLE#CD' },
        { cmd: 'CIRCLE', kw: '2P', label: 'Circle', sub: '2-Point', icon: 'CIRCLE2P', key: 'CIRCLE#2P' },
        { cmd: 'CIRCLE', kw: '3P', label: 'Circle', sub: '3-Point', icon: 'CIRCLE3P', key: 'CIRCLE#3P' },
        { cmd: 'CIRCLE', kw: 'Ttr', label: 'Circle', sub: 'Tan, Tan, Radius', icon: 'CIRCLE2P', key: 'CIRCLE#Ttr' },
        { cmd: 'CIRCLE', kw: 'TTT', label: 'Circle', sub: 'Tan, Tan, Tan', icon: 'CIRCLE3P', key: 'CIRCLE#TTT' }] } },
      { big: { split: 'arc', items: [
        { cmd: 'ARC', kw: '3P', label: 'Arc', sub: '3-Point', key: 'ARC#3P' },
        { cmd: 'ARC', kw: 'SCE', label: 'Arc', sub: 'Start, Center, End', icon: 'ARCCSE', key: 'ARC#SCE' },
        { cmd: 'ARC', kw: 'SCA', label: 'Arc', sub: 'Start, Center, Angle', icon: 'ARCCSE', key: 'ARC#SCA' },
        { cmd: 'ARC', kw: 'SCL', label: 'Arc', sub: 'Start, Center, Length', icon: 'ARCCSE', key: 'ARC#SCL' },
        { cmd: 'ARC', kw: 'SEA', label: 'Arc', sub: 'Start, End, Angle', key: 'ARC#SEA' },
        { cmd: 'ARC', kw: 'SED', label: 'Arc', sub: 'Start, End, Direction', key: 'ARC#SED' },
        { cmd: 'ARC', kw: 'SER', label: 'Arc', sub: 'Start, End, Radius', key: 'ARC#SER' },
        { cmd: 'ARC', kw: 'CSE', label: 'Arc', sub: 'Center, Start, End', icon: 'ARCCSE', key: 'ARC#Center' },
        { cmd: 'ARC', kw: 'CSA', label: 'Arc', sub: 'Center, Start, Angle', icon: 'ARCCSE', key: 'ARC#CSA' },
        { cmd: 'ARC', kw: 'CSL', label: 'Arc', sub: 'Center, Start, Length', icon: 'ARCCSE', key: 'ARC#CSL' },
        { cmd: 'ARC', kw: 'CONT', label: 'Arc', sub: 'Continue', key: 'ARC#CONT' }] } },
      { stack: [
        { ico: true, split: 'rect', items: [{ cmd: 'RECT', label: 'Rectangle' }, { cmd: 'POLYGON', label: 'Polygon' }] },
        { ico: true, split: 'hatch', items: [{ cmd: 'HATCH', label: 'Hatch' }, { cmd: 'GRADIENT', label: 'Gradient' }, { cmd: 'BOUNDARY', label: 'Boundary', key: 'BOUNDARY2' }] },
        { ico: true, split: 'ellipse', items: [{ cmd: 'ELLIPSE', label: 'Ellipse' }, { cmd: 'SPLINE', label: 'Spline', key: 'SPLINE2' }] }] },
    ], more: [
      { stack: [
        { cmd: 'SPLINE', label: 'Spline' },
        { split: 'xline', items: [{ cmd: 'XLINE', label: 'Construction Line' }, { cmd: 'RAY', label: 'Ray' }] },
        { cmd: 'MPOINT', label: 'Multiple Points' }] },
      { stack: [{ cmd: 'DONUT', label: 'Donut' }, { cmd: 'REVCLOUD', label: 'Revision Cloud' }, { cmd: 'TEXT', label: 'Text' }] },
      { stack: [
        { split: 'boundary', items: [{ cmd: 'BOUNDARY', label: 'Boundary' }, { cmd: 'REGION', label: 'Region' }] },
        { cmd: 'WIPEOUT', label: 'Wipeout' },
        { cmd: 'MLINE', label: 'Multiline' }] },
      { stack: [{ cmd: 'POINT', label: 'Point', key: 'POINT1' }, { split: 'regionbool', items: [{ cmd: 'UNION', label: 'Union' }, { cmd: 'SUBTRACT', label: 'Subtract' }, { cmd: 'INTERSECT', label: 'Intersect', icon: 'REGION' }] }] },
    ] },
    { title: 'Modify', pri: 9, cols: [
      { stack: [{ cmd: 'MOVE', label: 'Move' }, { cmd: 'COPY', label: 'Copy' }, { cmd: 'STRETCH', label: 'Stretch' }] },
      { stack: [{ cmd: 'ROTATE', label: 'Rotate' }, { cmd: 'MIRROR', label: 'Mirror' }, { cmd: 'SCALE', label: 'Scale' }] },
      { stack: [
        { split: 'trim', items: [{ cmd: 'TRIM', label: 'Trim' }, { cmd: 'EXTEND', label: 'Extend' }] },
        { split: 'fillet', items: [{ cmd: 'FILLET', label: 'Fillet' }, { cmd: 'CHAMFER', label: 'Chamfer' }, { cmd: 'BLEND', label: 'Blend Curves', key: 'BLEND1' }] },
        { split: 'array', items: [{ cmd: 'ARRAYRECT', label: 'Array', sub: 'Rectangular', icon: 'ARRAYRECT' }, { cmd: 'ARRAYPATH', label: 'Array', sub: 'Path', icon: 'ARRAYRECT', key: 'ARRAYPATH1' }, { cmd: 'ARRAYPOLAR', label: 'Array', sub: 'Polar', icon: 'ARRAYPOLAR' }] }] },
      { stack: [{ cmd: 'ERASE', label: 'Erase', ico: true }, { cmd: 'EXPLODE', label: 'Explode', ico: true }, { cmd: 'OFFSET', label: 'Offset', ico: true }] },
    ], more: [
      { stack: [{ cmd: 'JOIN', label: 'Join' }, { cmd: 'BREAK', label: 'Break' }, { cmd: 'LENGTHEN', label: 'Lengthen' }] },
      { stack: [{ cmd: 'BREAKATPOINT', label: 'Break at Point' }, { cmd: 'OOPS', label: 'Oops' }, { cmd: 'TEXTALIGN', label: 'Text Align' }] },
      { stack: [{ cmd: 'ARRAYEDIT', label: 'Edit Array', icon: 'ARRAYRECT', key: 'ARRAYEDIT1' }, { cmd: 'MLEADEREDIT', label: 'Add / Remove Leader', icon: 'MLEADER', key: 'MLEADEREDIT1' }] },
      { stack: [{ cmd: 'ALIGN', label: 'Align' }, { cmd: 'PEDIT', label: 'Edit Polyline' }, { cmd: 'REVERSE', label: 'Reverse' }] },
      { stack: [{ cmd: 'OVERKILL', label: 'Delete Duplicates', tipCmd: 'OVERKILL' }, { cmd: 'BLEND', label: 'Blend Curves' },
        { cmd: 'DRAWORDER', label: 'Draw Order' }] },
    ] },
    { title: 'Annotation', pri: 7, cols: [
      { big: { split: 'text', items: TEXTS('Text') } },
      { big: { split: 'dim', items: DIMS() } },
      { stack: [{ cmd: 'MLEADER', label: 'Leader', icon: 'MLEADER', ico: true }, { cmd: 'TABLE', label: 'Table', ico: true, key: 'TABLE1' }, { cmd: 'DIMCONTINUE', label: 'Continue', ico: true, key: 'DIMCONTINUE1' }] },
    ], more: [
      { stack: [{ widget: 'textStylePicker' }, { widget: 'dimStylePicker' }, { widget: 'mlStylePicker' }, { widget: 'tableStylePicker' }] },
    ] },
    { title: 'Layers', pri: 8, cols: [
      { big: { act: 'layerMgr', label: 'Layer Properties', icon: 'LAYERS', tipCmd: 'LAYER' } },
      { stack: [
        { row: [{ cmd: 'LAYOFF', label: 'Off', icon: 'LAYOFF' }, { cmd: 'LAYISO', label: 'Isolate', icon: 'LAYISO' }, { cmd: 'LAYFRZ', label: 'Freeze', icon: 'LAYFRZ' }, { cmd: 'LAYLCK', label: 'Lock', icon: 'LAYLCK' }, { cmd: 'LAYMCUR', label: 'Make Current', icon: 'LAYMCUR' }, { cmd: 'LAYMCH', label: 'Match Layer', icon: 'LAYMCH' }] },
        { widget: 'layerPicker' },
        { row: [{ cmd: 'LAYON', label: 'On', icon: 'LAYON' }, { cmd: 'LAYUNISO', label: 'Unisolate', icon: 'LAYUNISO' }, { cmd: 'LAYTHW', label: 'Thaw', icon: 'LAYTHW' }, { cmd: 'LAYULK', label: 'Unlock', icon: 'LAYULK' }, { cmd: 'LAYMRG', label: 'Merge', icon: 'LAYMRG' }, { cmd: 'LAYERSTATE', label: 'Layer States', icon: 'LAYERSTATE' }] }] },
    ] },
    { title: 'Block', pri: 5, cols: [
      { big: { cmd: 'INSERT', label: 'Insert' } },
      { stack: [{ cmd: 'BLOCK', label: 'Create' }, { cmd: 'BEDIT', label: 'Edit', icon: 'BEDIT' }, { cmd: 'EATTEDIT', label: 'Attributes', icon: 'EATTEDIT' }] },
    ] },
    { title: 'Properties', pri: 6, cols: [
      { big: { cmd: 'MATCHPROP', label: 'Match Properties' } },
      { stack: [{ widget: 'colorPicker' }, { widget: 'ltypePicker' }, { widget: 'lwPicker' }] },
    ], more: [
      { stack: [{ widget: 'transpPicker' }, { cmd: 'LIST', label: 'List', key: 'LIST2' }] },
    ] },
    { title: 'Groups', pri: 2, cols: [
      { big: { cmd: 'GROUP', label: 'Group' } },
      { stack: [{ cmd: 'UNGROUP', label: 'Ungroup', ico: true }, { cmd: 'GROUPEDIT', label: 'Group Edit', ico: true }, { act: 'togglePickstyle', label: 'Group Selection', icon: 'GROUP', toggle: 'pickstyle', tipCmd: 'PICKSTYLE', keys: 'Ctrl+Shift+A', ico: true }] },
    ] },
    { title: 'Utilities', pri: 4, cols: [
      { big: { split: 'measure', items: [
        { cmd: 'MEASUREGEOM', kw: 'Quick', label: 'Measure', sub: 'Quick', icon: 'MEASUREGEOM', key: 'MEASUREGEOM#Quick' },
        { cmd: 'MEASUREGEOM', kw: 'Distance', label: 'Measure', sub: 'Distance', icon: 'DIST', key: 'MEASUREGEOM#Distance' },
        { cmd: 'MEASUREGEOM', kw: 'Radius', label: 'Measure', sub: 'Radius', icon: 'DIMRAD', key: 'MEASUREGEOM#Radius' },
        { cmd: 'MEASUREGEOM', kw: 'Angle', label: 'Measure', sub: 'Angle', icon: 'DIMANGULAR', key: 'MEASUREGEOM#Angle' },
        { cmd: 'MEASUREGEOM', kw: 'ARea', label: 'Measure', sub: 'Area', icon: 'AREA', key: 'MEASUREGEOM#ARea' }] } },
      { stack: [{ cmd: 'QSELECT', label: 'Quick Select', icon: 'QSELECT', ico: true }, { cmd: 'SELECTALL', label: 'Select All', ico: true }, { cmd: 'ID', label: 'ID Point', ico: true }] },
    ], more: [
      { stack: [{ cmd: 'LIST', label: 'List' }, { cmd: 'AREA', label: 'Area' }, { cmd: 'DIST', label: 'Distance', icon: 'DIST', key: 'DIST' }] },
      { stack: [{ cmd: 'MASSPROP', label: 'Region/Mass Properties' }, { cmd: 'DIVIDE', label: 'Divide' }, { cmd: 'MEASURE', label: 'Measure', key: 'MEASURE' }] },
      { stack: [{ cmd: 'PTYPE', label: 'Point Style' }] },
    ] },
    { title: 'Clipboard', pri: 3, cols: [
      { big: { cmd: 'PASTECLIP', label: 'Paste', icon: 'PASTE', keys: 'Ctrl+V' } },
      { stack: [{ cmd: 'COPYCLIP', label: 'Copy Clip', icon: 'CLIPCOPY', ico: true, keys: 'Ctrl+C' }, { cmd: 'CUTCLIP', label: 'Cut', icon: 'CUT', ico: true, keys: 'Ctrl+X' }] },
    ] },
    { title: 'View', pri: 1, cols: [
      { big: { cmd: 'ZE', label: 'Extents', icon: 'ze', tipCmd: 'ZOOM' } },
      { stack: [{ cmd: 'ZOOM', kw: 'Window', label: 'Zoom Window', icon: 'ZW', key: 'ZOOM#Window', ico: true }, { cmd: 'ZOOM', kw: 'Previous', label: 'Zoom Previous', icon: 'ZP', key: 'ZOOM#Previous', ico: true }, { cmd: 'PAN', label: 'Pan', ico: true }] },
    ] },
  ] },
  { tab: 'Insert', panels: [
    { title: 'Block', cols: [
      { big: { cmd: 'INSERT', label: 'Insert' } },
      { stack: [{ cmd: 'BEDIT', label: 'Edit', icon: 'BEDIT' }, { cmd: 'EATTEDIT', label: 'Edit Attribute', icon: 'EATTEDIT' }, { cmd: 'EXPLODE', label: 'Explode' }] },
      { stack: [{ cmd: 'BLOCKSPALETTE', label: 'Blocks Palette', icon: 'BLOCKSPALETTE' }, { cmd: 'ATTSYNC', label: 'Synchronize', icon: 'ATTSYNC' }] },
    ] },
    { title: 'Block Definition', cols: [
      { big: { cmd: 'BLOCK', label: 'Create Block' } },
      { stack: [{ cmd: 'ATTDEF', label: 'Define Attributes', icon: 'ATTDEF' }, { cmd: 'BATTMAN', label: 'Manage Attributes', icon: 'ATTDEF' }, { cmd: 'BEDIT', label: 'Block Editor', icon: 'BEDIT', key: 'BEDIT2' }] },
      { stack: [{ cmd: 'WBLOCK', label: 'Write Block', icon: 'WBLOCK' }] },
    ] },
    { title: 'Reference', cols: [
      { big: { split: 'attach', items: [{ cmd: 'XATTACH', label: 'Attach', sub: 'Drawing', icon: 'XATTACH' }, { cmd: 'IMAGEATTACH', label: 'Attach', sub: 'Image', icon: 'IMAGEATTACH' }, { cmd: 'PDFATTACH', label: 'Attach', sub: 'PDF', icon: 'PDFATTACH' }] } },
      { stack: [{ cmd: 'XREF', label: 'External References', icon: 'XREF' }, { split: 'refclip', items: [{ cmd: 'XCLIP', label: 'Clip', sub: 'Reference', icon: 'XCLIP' }, { cmd: 'IMAGECLIP', label: 'Clip', sub: 'Image' }, { cmd: 'PDFCLIP', label: 'Clip', sub: 'PDF', icon: 'PDFCLIP' }] }, { cmd: 'IMAGEFRAME', label: 'Frames', icon: 'IMAGEATTACH', key: 'IMAGEFRAME' }] },
    ], more: [
      { stack: [{ cmd: 'PDFADJUST', label: 'Adjust', icon: 'PDFADJUST' }, { cmd: 'PDFSNAP', label: 'Snap to Underlays', icon: 'PDFSNAP' }] },
    ] },
    { title: 'Data', cols: [
      { big: { cmd: 'FIELD', label: 'Field', icon: 'FIELD' } },
      { stack: [{ cmd: 'UPDATEFIELD', label: 'Update Fields', icon: 'UPDATEFIELD' }, { cmd: 'DATAEXTRACTION', label: 'Extract Data', icon: 'DATAEXTRACTION', tipCmd: 'DATAEXTRACTION' }, { cmd: 'COUNT', label: 'Count', icon: 'COUNT', key: 'COUNT2' }] },
    ] },
    { title: 'Import', cols: [
      { big: { cmd: 'OPEN', label: 'Open DWG', icon: 'DWG', key: 'OPENDWG' } },
      { stack: [{ cmd: 'OPEN', label: 'Open DXF', icon: 'DXF', key: 'OPENDXF' }] },
    ] },
  ] },
  { tab: 'Annotate', panels: [
    { title: 'Text', cols: [
      { big: { split: 'text', items: TEXTS('Multiline Text') } },
      { stack: [{ widget: 'textStylePicker2' }, { cmd: 'STYLE', label: 'Text Style' }, { cmd: 'TEXTEDIT', label: 'Edit' }] },
      { stack: [{ cmd: 'FIND', label: 'Find Text' }, { cmd: 'SPELL', label: 'Check Spelling', icon: 'SPELL' }] },
    ] },
    { title: 'Dimensions', cols: [
      { big: { cmd: 'DIM', label: 'Dimension' } },
      { stack: [
        { split: 'dimlin', items: DIMS().map((v) => ({ ...v, label: v.sub, sub: undefined })) },
        { split: 'dimcont', items: [{ cmd: 'DIMCONTINUE', label: 'Continue' }, { cmd: 'DIMBASELINE', label: 'Baseline' }] },
        { widget: 'dimStylePicker2' }, { widget: 'dimLayerPicker' }] },
      { stack: [{ cmd: 'DIMSTYLE', label: 'Dimension Style' }, { cmd: 'DIMTEDIT', label: 'Text Angle' }, { cmd: 'DIMEDIT', label: 'Oblique' }] },
    ], more: [
      { stack: [{ cmd: 'DIMORDINATE', label: 'Ordinate' }, { cmd: 'DIMARC', label: 'Arc Length' }, { cmd: 'DIMJOGGED', label: 'Jogged' }] },
      { stack: [{ cmd: 'QDIM', label: 'Quick Dimension' }, { cmd: 'DIMSPACE', label: 'Adjust Space' }, { cmd: 'TOLERANCE', label: 'Tolerance', icon: 'DIMTOL' }] },
      { stack: [{ cmd: 'DIMBREAK', label: 'Break', icon: 'DIMBREAK' }] },
    ] },
    { title: 'Centerlines', cols: [
      { stack: [{ cmd: 'CENTERMARK', label: 'Center Mark', icon: 'DIMCENTER' }, { cmd: 'CENTERLINE', label: 'Centerline', icon: 'LINE' }] },
    ] },
    { title: 'Leaders', cols: [
      { big: { cmd: 'MLEADER', label: 'Multileader' } },
      { stack: [{ cmd: 'MLEADEREDIT', label: 'Add Leader', icon: 'MLEADER', key: 'MLEADEREDIT2' }, { cmd: 'MLEADERREMOVE', label: 'Remove Leader', icon: 'MLEADER' }, { cmd: 'MLEADERALIGN', label: 'Align', icon: 'MLEADER' }] },
      { stack: [{ cmd: 'MLEADERCOLLECT', label: 'Collect', icon: 'MLEADER' }] },
      { stack: [{ cmd: 'MLEADERSTYLE', label: 'Multileader Style', icon: 'MLEADER' }, { cmd: 'QLEADER', label: 'Quick Leader', icon: 'MLEADER' }, { cmd: 'LEADER', label: 'Leader' }] },
    ] },
    { title: 'Tables', cols: [
      { big: { cmd: 'TABLE', label: 'Table' } },
      { stack: [{ cmd: 'TABLESTYLE', label: 'Table Style' }, { cmd: 'TABLEDIT', label: 'Edit Cell', icon: 'TABLE', key: 'TABLEDIT' }] },
    ] },
    { title: 'Markup', cols: [{ big: { cmd: 'REVCLOUD', label: 'Revision Cloud' } }, { stack: [{ cmd: 'WIPEOUT', label: 'Wipeout' }] }] },
    { title: 'Annotation Scaling', cols: [
      { stack: [{ act: 'annoAddCur', label: 'Add Current Scale', icon: 'SCALE' }, { act: 'annoDelCur', label: 'Delete Current Scale', icon: 'SCALE' }, { cmd: 'OBJECTSCALE', label: 'Add/Delete Scales', icon: 'SCALE' }] },
      { stack: [{ widget: 'annoScalePicker' }, { act: 'annoSync', label: 'Sync Scale Positions', icon: 'SCALE' }] },
    ] },
  ] },
  { tab: 'Parametric', panels: [
    { title: 'Geometric', cols: [
      { big: { cmd: 'AUTOCONSTRAIN', label: 'Auto Constrain' } },
      { stack: [{ cmd: 'GCCOINCIDENT', label: 'Coincident' }, { cmd: 'GCHORIZONTAL', label: 'Horizontal' }, { cmd: 'GCVERTICAL', label: 'Vertical' }] },
      { stack: [{ cmd: 'GCPARALLEL', label: 'Parallel' }, { cmd: 'GCPERPENDICULAR', label: 'Perpendicular' }, { cmd: 'GCTANGENT', label: 'Tangent' }] },
      { stack: [{ cmd: 'GCCONCENTRIC', label: 'Concentric' }, { cmd: 'GCEQUAL', label: 'Equal' }, { cmd: 'GCFIX', label: 'Fix' }] },
    ], more: [
      { stack: [{ cmd: 'CONSTRAINTBAR', kw: 'Showall', label: 'Show All', key: 'CONSTRAINTBAR#Showall' }, { cmd: 'CONSTRAINTBAR', kw: 'Hideall', label: 'Hide All', key: 'CONSTRAINTBAR#Hideall' }] },
    ] },
    { title: 'Dimensional', cols: [
      { big: { split: 'dcon', items: [
        { cmd: 'DCLINEAR', label: 'Linear' },
        { cmd: 'DCHORIZONTAL', label: 'Linear', sub: 'Horizontal', icon: 'DCLINEAR' },
        { cmd: 'DCVERTICAL', label: 'Linear', sub: 'Vertical', icon: 'DCLINEAR' }] } },
      { stack: [{ cmd: 'DCALIGNED', label: 'Aligned' }, { cmd: 'DCRADIUS', label: 'Radius' }, { cmd: 'DCDIAMETER', label: 'Diameter' }] },
      { stack: [{ cmd: 'DCANGULAR', label: 'Angular' }, { cmd: 'DCDISPLAY', kw: 'Show', label: 'Show All', key: 'DCDISPLAY#Show' }, { cmd: 'DCDISPLAY', kw: 'Hide', label: 'Hide All', key: 'DCDISPLAY#Hide' }] },
    ] },
    { title: 'Manage', cols: [
      { big: { cmd: 'DELCON', label: 'Delete Constraints' } },
      { big: { cmd: 'PARAMETERS', label: 'Parameters Manager' } },
    ] },
  ] },
  { tab: 'View', panels: [
    { title: 'Viewport Tools', cols: [
      { big: { cmd: 'UCSICON', label: 'UCS Icon', icon: 'UCSORIGIN', key: 'UCSICON#VT' } },
      { big: { cmd: 'NAVBAR', label: 'Navigation Bar', icon: 'PAN' } },
    ] },
    { title: 'Navigate', cols: [
      { big: { cmd: 'ZE', label: 'Zoom Extents', icon: 'ze' } },
      { stack: [
        { cmd: 'ZOOM', kw: 'Window', label: 'Zoom Window', icon: 'ZW', key: 'ZOOM#Window' },
        { cmd: 'ZOOM', kw: 'Previous', label: 'Zoom Previous', icon: 'ZP', key: 'ZOOM#Previous' },
        { cmd: 'PAN', label: 'Pan' }] },
    ] },
    { title: 'Named Views', cols: [
      { big: { cmd: 'VIEW', label: 'View Manager' } },
      { stack: [{ cmd: '-VIEW', kw: 'Save', label: 'New View', icon: 'VIEW', key: '-VIEW#Save' }, { cmd: '-VIEW', kw: 'Restore', label: 'Restore View', icon: 'VIEW', key: '-VIEW#Restore' }] },
    ] },
    { title: 'Model Viewports', cols: [
      { big: { split: 'vports', items: [
        { cmd: '-VPORTS', kw: 'SIngle', label: 'Viewport Configuration', sub: 'Single', icon: 'VPORTS1', key: 'VPORTS#Single' },
        { cmd: '-VPORTS', kw: '2', label: 'Viewport Configuration', sub: 'Two: Vertical', icon: 'VPORTS', key: 'VPORTS#2' },
        { cmd: '-VPORTS', kw: '3', label: 'Viewport Configuration', sub: 'Three: Right', icon: 'VPORTS3', key: 'VPORTS#3' },
        { cmd: '-VPORTS', kw: '4', label: 'Viewport Configuration', sub: 'Four: Equal', icon: 'VPORTS4', key: 'VPORTS#4' }] } },
      { stack: [{ cmd: '-VPORTS', kw: 'Join', label: 'Join', icon: 'VPORTS2H', key: 'VPORTS#Join' }] },
    ] },
    { title: 'Coordinates', cols: [
      { big: { cmd: 'UCS', label: 'UCS' } },
      { stack: [{ cmd: 'UCS', kw: 'World', label: 'World', icon: 'UCSWORLD', key: 'UCS#World' }, { cmd: 'UCS', kw: 'Z', label: 'Z', icon: 'UCSZ', key: 'UCS#Z' }, { cmd: 'UCS', kw: '3point', label: '3 Point', icon: 'UCS', key: 'UCS#3point' }] },
    ], more: [
      { stack: [{ cmd: 'UCS', kw: 'Previous', label: 'Previous', icon: 'UCS', key: 'UCS#Previous' }, { cmd: 'UCSICON', label: 'UCS Icon', icon: 'UCSORIGIN' }, { cmd: 'PLAN', label: 'Plan View' }] },
    ] },
    { title: 'Palettes', cols: [
      { big: { act: 'toggleLayers', label: 'Layers', icon: 'LAYERS', toggle: 'layers', tipCmd: 'LAYER' } },
      { big: { act: 'toggleProps', label: 'Properties', icon: 'PROPS', toggle: 'props', tipCmd: 'PROPERTIES', keys: 'Ctrl+1' } },
      { stack: [{ act: 'layerMgr', label: 'Layer Properties', icon: 'LAYERS', tipCmd: 'LAYER', key: 'LAYERMGR' }, { act: 'blocksPal', label: 'Blocks', icon: 'BLOCKSPALETTE', tipCmd: 'BLOCKSPALETTE' }, { act: 'xrefPal', label: 'External References', icon: 'XREF', tipCmd: 'XREF' }] },
      { big: { act: 'toggleCmdLine', label: 'Command Line', icon: 'CMDLINE', toggle: 'cmdline', tipCmd: 'COMMANDLINE', keys: 'Ctrl+9' } },
    ], more: [
      { stack: [{ cmd: 'SHEETSET', label: 'Sheet Set Manager', icon: 'SHEETSET', keys: 'Ctrl+4' }, { cmd: 'COUNT', label: 'Count', icon: 'COUNT' }, { cmd: 'RESETPALETTES', label: 'Reset Palettes', icon: 'reset' }] },
    ] },
    { title: 'Interface', cols: [
      { stack: [{ cmd: 'FILETABTOGGLE', label: 'File Tabs', icon: 'CMDLINE' }, { cmd: 'LAYOUTTABTOGGLE', label: 'Layout Tabs', icon: 'CMDLINE' }, { cmd: 'SWITCHWINDOWS', label: 'Switch Windows', icon: 'CMDLINE' }] },
      { big: { act: 'toggleGrid', label: 'Grid', icon: 'GRID', toggle: 'grid', keys: 'F7' } },
      { big: { act: 'toggleLwt', label: 'Lineweight', icon: 'LWT', toggle: 'lwt', tipCmd: 'LWDISPLAY' } },
      { stack: [{ act: 'toggleFullCursor', label: 'Full Crosshair', icon: 'CROSSHAIR', toggle: 'fullcursor', tipCmd: 'CURSORSIZE' }] },
    ] },
  ] },
  { tab: 'Manage', panels: [
    { title: 'Action Recorder', cols: [
      { big: { cmd: 'ACTRECORD', label: 'Record' } },
      { stack: [{ cmd: 'ACTSTOP', label: 'Stop' }] },
    ] },
    { title: 'Customization', cols: [{ big: { cmd: 'ALIASEDIT', label: 'Edit Aliases', icon: 'ALIASEDIT' } }, { stack: [{ cmd: 'TOOLPALETTES', label: 'Tool Palettes', icon: 'BLOCKSPALETTE' }, { cmd: 'ADCENTER', label: 'Content Browser', icon: 'XREF' }, { cmd: 'SCALELISTEDIT', label: 'Scale List', icon: 'LTSCALE' }] }] },
    { title: 'CAD Standards', cols: [{ stack: [{ cmd: 'LAYRECONCILE', label: 'Reconcile Layers', icon: 'LAYERSTATE' }, { cmd: 'AUDIT', label: 'Check', icon: 'LIST' }] }] },
    { title: 'Applications', cols: [{ big: { cmd: 'SCRIPT', label: 'Run Script' } }] },
    { title: 'Cleanup', cols: [{ big: { cmd: 'PURGE', label: 'Purge' } }] },
    { title: 'Settings', cols: [
      { stack: [{ cmd: 'LINETYPE', label: 'Linetype', icon: 'LTYPE' }, { cmd: 'LWEIGHT', label: 'Lineweight', icon: 'LWEIGHT' }, { cmd: 'LTSCALE', label: 'Linetype Scale', icon: 'LTSCALE' }] },
    ], more: [
      { stack: [{ cmd: 'MLSTYLE', label: 'Multiline Style', icon: 'MLINE' }, { cmd: 'MLEDIT', label: 'Edit Multiline' }, { cmd: 'OPTIONS', label: 'Options' }] },
    ] },
  ] },
  { tab: 'Output', panels: [
    { title: 'Plot', cols: [
      { big: { cmd: 'PRINT', label: 'Plot', icon: 'print', tipCmd: 'PLOT', keys: 'Ctrl+P' } },
      { stack: [{ cmd: 'PUBLISH', label: 'Batch Plot', icon: 'PUBLISH' }, { cmd: 'PREVIEW', label: 'Preview', icon: 'PREVIEW' }, { cmd: '-PLOT', label: 'Command-line Plot', icon: 'CMDLINE' }] },
      { stack: [{ cmd: 'PAGESETUP', label: 'Page Setup Manager', icon: 'PAGESETUP' }, { cmd: 'VIEWDETAILS', label: 'View Details', icon: 'LIST' }] },
    ] },
    { title: 'Export to DWF/PDF', cols: [{ big: { cmd: 'EXPORT', label: 'Export', icon: 'PDF' } }] },
    { title: 'Export', cols: [
      { stack: [{ cmd: 'EXPORTPDF', label: 'Export PDF', icon: 'PDF' }, { cmd: 'EXPORTSVG', label: 'Export SVG', icon: 'SVG' }, { cmd: 'EXPORTDXF', label: 'Export DXF', icon: 'DXF' }] },
      { big: { cmd: 'EXPORTDWG', label: 'Export DWG', icon: 'DWG' } },
    ] },
  ] },
  // contextual: shown while the multiline text editor is open on the drawing
  { tab: 'Text Editor', contextual: true, panels: [
    { title: 'Style', cols: [{ stack: [{ widget: 'txStyle' }, { widget: 'txHeight' }, { widget: 'txFont' }] }, { stack: [{ act: 'txAnno', label: 'Annotative', icon: 'SCALE', toggle: 'txAnno' }, { act: 'txMask', label: 'Mask', icon: 'TEXT', toggle: 'txMask' }] }] },
    { title: 'Formatting', cols: [
      { stack: [{ act: 'txBold', label: 'Bold', icon: 'TXBOLD', ico: true }, { act: 'txItalic', label: 'Italic', icon: 'TXITALIC', ico: true }, { act: 'txUnder', label: 'Underline', icon: 'TXUNDER', ico: true }] },
      { stack: [{ act: 'txOver', label: 'Overline', icon: 'TXOVER', ico: true }, { act: 'txStack', label: 'Stack', icon: 'TXSTACK', ico: true }, { widget: 'txColor' }] },
    ] },
    { title: 'Paragraph', cols: [
      { stack: [{ act: 'txLeft', label: 'Left', icon: 'TXLEFT', ico: true }, { act: 'txCenter', label: 'Center', icon: 'TXCENTER', ico: true }, { act: 'txRight', label: 'Right', icon: 'TXRIGHT', ico: true }] },
      { stack: [{ act: 'txSpacing', label: 'Line Spacing', icon: 'TXSPACE' }, { act: 'txWidth', label: 'Columns / Width', icon: 'TXLEFT' }, { act: 'txBullets', label: 'Bullets and Numbering', icon: 'TXLEFT' }] },
      { big: { act: 'txJustify', label: 'Justification', icon: 'TXCENTER' } },
    ] },
    { title: 'Insert', cols: [{ big: { act: 'txSymbol', label: 'Symbol', icon: 'TXSYMBOL' } }, { stack: [{ act: 'txField', label: 'Field', icon: 'FIELD' }, { act: 'txImport', label: 'Import Text', icon: 'open' }] }] },
    { title: 'Spell Check', cols: [{ big: { act: 'txSpell', label: 'Spell Check', icon: 'SPELL' } }] },
    { title: 'Tools', cols: [{ stack: [{ act: 'txFind', label: 'Find & Replace', icon: 'FIND' }, { act: 'txUpper', label: 'UPPERCASE', icon: 'TEXT' }, { act: 'txAutoCaps', label: 'AutoCAPS', icon: 'TEXT', toggle: 'txAutoCaps' }] }] },
    { title: 'Options', cols: [{ stack: [{ act: 'txRuler', label: 'Ruler', icon: 'TXLEFT', toggle: 'txRuler' }, { act: 'txUndo', label: 'Undo', icon: 'undo' }, { act: 'txRedo', label: 'Redo', icon: 'redo' }] }, { stack: [{ act: 'txMore', label: 'More', icon: 'chevDown' }] }] },
    { title: 'Close', cols: [{ big: { act: 'txClose', label: 'Close Text Editor', icon: 'TXCLOSE' } }] },
  ] },
  // contextual: shown while HATCH runs
  { tab: 'Hatch Creation', contextual: true, panels: [
    { title: 'Boundaries', cols: [
      { big: { act: 'hcPick', label: 'Pick Points', icon: 'HCPICK' } },
      { stack: [{ act: 'hcSelect', label: 'Select', icon: 'HCSELECT' }, { act: 'hcUndo', label: 'Remove', icon: 'HCREMOVE' }] },
    ], more: [{ stack: [{ widget: 'hcRetain' }] }] },
    { title: 'Pattern', cols: [{ stack: [{ widget: 'hcGallery' }] }, { stack: [{ act: 'patLoad', label: 'Load Patterns…', icon: 'HATCH', key: 'PATLOAD1' }] }] },
    { title: 'Properties', cols: [{ stack: [{ widget: 'hcType' }, { widget: 'hcColors' }, { widget: 'hcBg' }] }, { stack: [{ widget: 'hcTransp' }, { widget: 'hcAngle' }, { widget: 'hcScale' }] }],
      more: [{ stack: [{ widget: 'hcLayer' }, { act: 'hcPaper', label: 'Relative to Paper Space', icon: 'SCALE', toggle: 'hcPaper' }, { widget: 'hcIso' }] }, { stack: [{ widget: 'hcDouble' }] }] },
    { title: 'Origin', cols: [{ big: { act: 'hcOrigin', label: 'Set Origin', icon: 'HCORIGIN' } }],
      more: [{ stack: [{ act: 'hcOrgBL', label: 'Bottom Left', icon: 'HCORIGIN' }, { act: 'hcOrgBR', label: 'Bottom Right', icon: 'HCORIGIN' }, { act: 'hcOrgTL', label: 'Top Left', icon: 'HCORIGIN' }] },
        { stack: [{ act: 'hcOrgTR', label: 'Top Right', icon: 'HCORIGIN' }, { act: 'hcOrgC', label: 'Center', icon: 'HCORIGIN' }, { act: 'hcOrgCur', label: 'Use Current Origin', icon: 'HCORIGIN' }] },
        { stack: [{ act: 'hcOrgStore', label: 'Store as Default Origin', icon: 'HCORIGIN', toggle: 'hcOrgStore' }] }] },
    { title: 'Options', cols: [
      { stack: [{ act: 'hcAssoc', label: 'Associative', icon: 'HCASSOC', toggle: 'hcAssoc' }, { act: 'hcMatch', label: 'Match Properties', icon: 'HCMATCH' }, { widget: 'hcIslands' }] },
      { stack: [{ act: 'hcSeparate', label: 'Separate Hatches', icon: 'HATCH', toggle: 'hcSeparate' }, { act: 'hcAnno', label: 'Annotative', icon: 'SCALE', toggle: 'hcAnno' }, { widget: 'hcGap' }] },
      { stack: [{ widget: 'hcOrder' }] },
    ] },
    { title: 'Close', cols: [{ big: { act: 'hcClose', label: 'Close Hatch Creation', icon: 'TXCLOSE' } }] },
  ] },
  // contextual: shown while one hatch is selected
  { tab: 'Hatch Editor', contextual: true, panels: [
    { title: 'Boundaries', cols: [{ stack: [{ cmd: 'HATCHEDIT', label: 'Edit Hatch', icon: 'HATCHEDIT', key: 'HATCHEDIT3' }, { cmd: '-HATCHEDIT', kw: 'Boundary', label: 'Recreate', icon: 'BOUNDARY', key: 'HEBOUND' }] }] },
    { title: 'Pattern', cols: [{ stack: [{ widget: 'hePattern' }, { widget: 'heScale' }, { widget: 'heAngle' }] }, { stack: [{ act: 'patLoad', label: 'Load Patterns…', icon: 'HATCH', key: 'PATLOAD2' }] }] },
    { title: 'Properties', cols: [{ stack: [{ widget: 'heColor' }, { widget: 'heBg' }, { widget: 'heTransp' }] }] },
    { title: 'Origin', cols: [{ big: { act: 'heOrigin', label: 'Set Origin', icon: 'HCORIGIN' } }] },
    { title: 'Options', cols: [{ stack: [{ act: 'heAssoc', label: 'Associative', icon: 'HATCHEDIT', toggle: 'heAssoc' }, { act: 'heAnno', label: 'Annotative', icon: 'SCALE', toggle: 'heAnno' }, { cmd: 'MATCHPROP', label: 'Match Properties', key: 'MATCHPROP3' }] }] },
    { title: 'Close', cols: [{ big: { act: 'heClose', label: 'Close Hatch Editor', icon: 'TXCLOSE' } }] },
  ] },
  // contextual: shown while one associative array is selected
  { tab: 'Array', contextual: true, panels: [
    { title: 'Properties', cols: [{ stack: [{ widget: 'arCount' }, { widget: 'arSpacing' }] }] },
    { title: 'Options', cols: [{ stack: [{ cmd: 'ARRAYEDIT', kw: 'Source', label: 'Edit Source', icon: 'BEDIT', key: 'AREDSRC' }, { cmd: 'ARRAYEDIT', kw: 'REPlace', label: 'Replace Item', icon: 'ARRAYRECT', key: 'ARREPL' }, { cmd: 'ARRAYEDIT', kw: 'RESet', label: 'Reset Array', icon: 'ARRAYRECT', key: 'ARRESET' }] }] },
    { title: 'Close', cols: [{ big: { act: 'arClose', label: 'Close Array', icon: 'TXCLOSE' } }] },
  ] },
  // contextual: shown while a table is selected
  { tab: 'Table Cell', contextual: true, panels: [
    { title: 'Rows', cols: [{ stack: [{ act: 'tcRowAbove', label: 'Insert Above', icon: 'TABLE' }, { act: 'tcRowBelow', label: 'Insert Below', icon: 'TABLE' }, { act: 'tcRowDel', label: 'Delete Row(s)', icon: 'ERASE' }] }] },
    { title: 'Columns', cols: [{ stack: [{ act: 'tcColLeft', label: 'Insert Left', icon: 'TABLE' }, { act: 'tcColRight', label: 'Insert Right', icon: 'TABLE' }, { act: 'tcColDel', label: 'Delete Column(s)', icon: 'ERASE' }] }] },
    { title: 'Edit', cols: [{ big: { cmd: 'TABLEDIT', label: 'Edit Cell Text', icon: 'TABLE', key: 'TABLEDIT3' } }] },
    { title: 'Close', cols: [{ big: { act: 'tcClose', label: 'Close Table Cell', icon: 'TXCLOSE' } }] },
  ] },
  // contextual: shown while the block editor is open
  { tab: 'Block Editor', contextual: true, panels: [
    { title: 'Open/Save', cols: [
      { big: { cmd: 'BSAVE', label: 'Save Block', icon: 'BSAVE' } },
      { stack: [{ cmd: 'BSAVEAS', label: 'Save Block As', icon: 'BSAVEAS' }, { cmd: 'WBLOCK', label: 'Write Block', icon: 'WBLOCK', key: 'WBLOCK2' }] },
    ] },
    { title: 'Attributes', cols: [
      { big: { cmd: 'ATTDEF', label: 'Attribute Definition', icon: 'ATTDEF', key: 'ATTDEF2' } },
      { stack: [{ cmd: 'BASE', label: 'Base Point', icon: 'BASE' }, { cmd: 'QSELECT', label: 'Quick Select', icon: 'QSELECT', key: 'QSELECT2' }] },
    ] },
    { title: 'Action Parameters', cols: [
      { big: { split: 'bparam', items: [
        { cmd: 'BPARAMETER', kw: 'Linear', label: 'Parameter', sub: 'Linear', icon: 'BPLINEAR', key: 'BPARAMETER#Linear' },
        { cmd: 'BPARAMETER', kw: 'Point', label: 'Parameter', sub: 'Point', icon: 'BPPOINT', key: 'BPARAMETER#Point' },
        { cmd: 'BPARAMETER', kw: 'Rotation', label: 'Parameter', sub: 'Rotation', icon: 'BPROTATION', key: 'BPARAMETER#Rotation' },
        { cmd: 'BPARAMETER', kw: 'Flip', label: 'Parameter', sub: 'Flip', icon: 'BPFLIP', key: 'BPARAMETER#Flip' },
        { cmd: 'BPARAMETER', kw: 'Visibility', label: 'Parameter', sub: 'Visibility', icon: 'BPVIS', key: 'BPARAMETER#Visibility' },
        { cmd: 'BPARAMETER', kw: 'looKup', label: 'Parameter', sub: 'Lookup', icon: 'BPLOOKUP', key: 'BPARAMETER#looKup' }] } },
      { big: { cmd: 'BACTION', label: 'Action', icon: 'BACTION' } },
      { stack: [{ cmd: 'BLOOKUPTABLE', label: 'Lookup Table', icon: 'BLOOKUPTABLE' }] },
    ] },
    { title: 'Visibility', cols: [
      { big: { cmd: 'BVSTATE', label: 'Visibility States', icon: 'BVSTATE' } },
      { stack: [{ cmd: 'BVSHOW', label: 'Make Visible', icon: 'BVSHOW' }, { cmd: 'BVHIDE', label: 'Make Invisible', icon: 'BVHIDE' }, { cmd: 'BVMODE', label: 'Visibility Mode', icon: 'BVMODE' }] },
    ] },
    { title: 'Close', cols: [{ big: { cmd: 'BCLOSE', label: 'Close Block Editor', icon: 'BCLOSE' } }] },
  ] },
  // contextual: shown while a layout tab is current
  { tab: 'Layout', contextual: true, panels: [
    { title: 'Layout', cols: [
      { big: { cmd: 'LAYOUT', kw: 'New', label: 'New Layout', icon: 'LAYOUTNEW', key: 'LAYOUT#New' } },
      { stack: [{ cmd: 'PRINT', label: 'Page Setup', icon: 'PAGESETUP', tipCmd: 'PLOT', key: 'PAGESETUP' }, { cmd: 'TITLEBLOCK', label: 'Title Block', icon: 'TITLEBLOCK' }, { cmd: 'LAYOUT', kw: 'Rename', label: 'Rename', icon: 'LAYOUT', key: 'LAYOUT#Rename' }] },
    ] },
    { title: 'Layout Viewports', cols: [
      { big: { split: 'mview', items: [
        { cmd: 'MVIEW', label: 'Viewport', sub: 'Rectangular' },
        { cmd: 'MVIEW', kw: 'Fit', label: 'Viewport', sub: 'Fit to Sheet', icon: 'MVIEWFIT', key: 'MVIEW#Fit' },
        { cmd: 'MVIEW', kw: '2', label: 'Viewports', sub: 'Two', icon: 'MVIEW2', key: 'MVIEW#2' },
        { cmd: 'MVIEW', kw: '4', label: 'Viewports', sub: 'Four', icon: 'MVIEW4', key: 'MVIEW#4' }] } },
      { stack: [{ cmd: 'MVIEW', kw: 'Lock', label: 'Lock', icon: 'VPLOCK', key: 'MVIEW#Lock' }, { cmd: 'VPLAYER', label: 'Freeze in Viewport', icon: 'VPLAYER' }, { cmd: 'MVIEW', kw: 'OFF', label: 'Viewport Off', icon: 'MVIEWOFF', key: 'MVIEW#OFF' }] },
    ] },
    { title: 'Space', cols: [
      { stack: [{ cmd: 'MSPACE', label: 'Model Space', icon: 'MSPACE' }, { cmd: 'PSPACE', label: 'Paper Space', icon: 'PSPACE' }] },
    ] },
    { title: 'Plot', cols: [
      { big: { cmd: 'PRINT', label: 'Plot', icon: 'print', tipCmd: 'PLOT', key: 'PLOT' } },
      { stack: [{ cmd: 'PREVIEW', label: 'Preview', icon: 'PREVIEW' }, { cmd: 'PUBLISH', label: 'All Layouts', icon: 'PUBLISH' }] },
    ] },
  ] },
];

function TEXTS(label) {
  return [
    { cmd: 'MTEXT', label, sub: 'Multiline Text' },
    { cmd: 'TEXT', label, sub: 'Single Line Text', key: 'TEXT' },
  ];
}

function DIMS() {
  return [
    { cmd: 'DIMLIN', label: 'Dimension', sub: 'Linear' },
    { cmd: 'DIMALIGNED', label: 'Dimension', sub: 'Aligned' },
    { cmd: 'DIMANGULAR', label: 'Dimension', sub: 'Angular' },
    { cmd: 'DIMRAD', label: 'Dimension', sub: 'Radius' },
    { cmd: 'DIMDIA', label: 'Dimension', sub: 'Diameter' },
  ];
}

/**
 * Build the ribbon into `tabsEl` / `bodyEl`.
 * api: { h, icon(key)->svg, tip(item)->string, fire(item), widget(name)->Element, menu(anchor, items),
 *        register(key, el), onTab(name) }
 * A panel shows its main columns; its `more` columns sit in a slide-out under the panel, opened from the
 * panel title ("Draw ▾"). When the window is too narrow for every panel, panels fold into a single
 * dropdown button, the least important (lowest `pri`) first.
 * Returns { select(tabName), refresh(stateFn), fit() } where stateFn(toggleName) -> bool.
 */
export function buildRibbon(tabsEl, bodyEl, api, defs = RIBBON) {
  const { h } = api;
  const tabBtns = [], pages = [], toggles = [], panels = [];
  const splitState = {};
  const closeAll = (except) => { for (const p of panels) if (p.el !== except) { p.el.classList.remove('open'); p.el.classList.remove('popped'); } };
  defs.forEach((t, ti) => {
    const tb = h('button', { class: `rb-tab${t.contextual ? ' ctx' : ''}`, role: 'tab', 'data-tab': t.tab }); tb.textContent = t.tab;
    if (t.contextual) tb.hidden = true;
    tb.addEventListener('click', () => select(t.tab, true));
    tb.addEventListener('dblclick', () => api.onTabDbl && api.onTabDbl());
    tabsEl.appendChild(tb); tabBtns.push(tb);
    const page = h('div', { class: 'rb-page', role: 'tabpanel', 'data-tab': t.tab });
    page.hidden = ti !== 0;
    t.panels.forEach((p, pi) => page.appendChild(panel(t.tab, p, t.panels.length - pi)));
    bodyEl.appendChild(page); pages.push(page);
  });
  function cols(tab, title, list, cls) {
    const row = h('div', { class: cls });
    for (const col of list) {
      if (col.big) row.appendChild(tool(tab, title, col.big, 'big'));
      else {
        const st = h('div', { class: 'rb-stack' });
        for (const it of col.stack) st.appendChild(tool(tab, title, it, it.ico ? 'icon' : 'small'));
        row.appendChild(st);
      }
    }
    return row;
  }
  function panel(tab, p, defPri) {
    const el = h('section', { class: `rb-panel${p.disabled ? ' disabled' : ''}`, 'data-panel': p.title });
    const first = p.cols[0] && (p.cols[0].big || (p.cols[0].stack && p.cols[0].stack[0])) || {};
    const firstItem = first.split ? first.items[0] : first.row ? first.row[0] : first;
    const cbtn = h('button', { class: 'rb-cbtn', title: `${p.title} tools` });
    cbtn.innerHTML = `${api.icon(p.icon || firstItem.icon || firstItem.cmd || 'LINE')}<span class="rb-label">${p.title}</span>${api.icon('chevDown')}`;
    const main = h('div', { class: 'rb-main' });
    main.appendChild(cols(tab, p.title, p.cols, 'rb-cols'));
    const ttl = h('button', { class: `rb-title${p.more ? ' has-more' : ''}`, title: p.more ? `More ${p.title} tools` : p.title, tabindex: p.more ? '0' : '-1' });
    ttl.innerHTML = `<span>${p.title}</span>${p.more ? api.icon('chevDown') : ''}`;
    main.appendChild(ttl);
    if (p.more) main.appendChild(cols(tab, p.title, p.more, 'rb-cols rb-more'));
    el.append(cbtn, main);
    if (p.more) ttl.addEventListener('click', (e) => { if (e && e.stopPropagation) e.stopPropagation(); const on = !el.classList.contains('open'); closeAll(el); el.classList.toggle('open', on); });
    cbtn.addEventListener('click', (e) => { if (e && e.stopPropagation) e.stopPropagation(); const on = !el.classList.contains('popped'); closeAll(el); el.classList.toggle('popped', on); });
    // a tool picked from a slide-out or a folded panel closes it
    main.addEventListener('click', (e) => { const b = e && e.target && e.target.closest ? e.target.closest('.rb-btn') : null; if (b && !b.classList.contains('rb-title')) { el.classList.remove('open'); el.classList.remove('popped'); } });
    panels.push({ el, tab, pri: p.pri != null ? p.pri : defPri });
    return el;
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('pointerdown', (e) => { const t = e.target; if (t && t.closest && (t.closest('.rb-panel.open') || t.closest('.rb-panel.popped') || t.closest('.popwrap') || t.closest('#colorPop'))) return; closeAll(null); });
  }
  function face(b, it, size) {
    b.innerHTML = size === 'icon' ? api.icon(it.icon || it.cmd) : `${api.icon(it.icon || it.cmd)}<span class="rb-label">${it.label}</span>`;
    b.title = api.tip(it);
  }
  function tool(tab, ptitle, it, size) {
    if (it.widget) { const w = api.widget(it.widget); w.classList.add('rb-widget'); return w; }
    if (it.note) { const n = h('div', { class: 'rb-note' }); n.textContent = it.note; return n; }
    if (it.row) { const r = h('div', { class: 'rb-row' }); for (const x of it.row) r.appendChild(tool(tab, ptitle, x, 'icon')); return r; }
    if (it.split) return split(tab, ptitle, it, size);
    const b = h('button', { class: `rb-btn rb-${size}`, 'data-cmd': it.cmd || '' });
    face(b, it, size);
    if (it.disabled) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
    b.addEventListener('click', () => { if (!it.disabled) api.fire(it); });
    if (it.toggle) { b.dataset.toggle = it.toggle; toggles.push(b); }
    api.register(`${tab}/${ptitle}/${it.key || it.cmd || it.act}`, b);
    return b;
  }
  function split(tab, ptitle, it, size) {
    const wrap = h('div', { class: `rb-split rb-${size}` });
    const main = h('button', { class: `rb-btn rb-${size} rb-main-btn` });
    const arrow = h('button', { class: 'rb-arrow', title: 'More options' }, api.icon('chevDown'));
    const set = (v) => { splitState[it.split] = v; main.dataset.cmd = v.cmd; face(main, v, size); };
    set(it.items[0]);
    main.addEventListener('click', () => api.fire(splitState[it.split]));
    arrow.addEventListener('click', (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      api.menu(arrow, it.items.map((v) => ({ label: v.sub ? `${v.label}: ${v.sub}` : v.label, icon: v.icon || v.cmd, title: api.tip(v), run: () => { set(v); api.fire(v); } })));
    });
    wrap.append(main, arrow);
    api.register(`${tab}/${ptitle}/${it.items[0].cmd}`, main);
    for (const v of it.items) {
      const key = `${tab}/${ptitle}/${v.key || v.cmd}`;
      if (v !== it.items[0] || v.key) api.register(key, { click: () => { set(v); api.fire(v); } });
    }
    return wrap;
  }
  let current = defs[0] && defs[0].tab;
  /** Fold panels into dropdown buttons until the current tab fits across the ribbon (real browsers only). */
  function fit() {
    if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return;
    const page = pages.find((p) => !p.hidden); if (!page) return;
    const avail = bodyEl.clientWidth; if (!(avail > 0)) return;
    const mine = panels.filter((p) => p.tab === current);
    for (const p of mine) p.el.classList.remove('collapsed');
    const order = [...mine].sort((a, b) => a.pri - b.pri);
    let i = 0;
    while (page.scrollWidth > avail + 1 && i < order.length) order[i++].el.classList.add('collapsed');
  }
  function select(name, fromClick) {
    current = name;
    closeAll(null);
    tabBtns.forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    pages.forEach((p) => { p.hidden = p.dataset.tab !== name; });
    fit();
    if (api.onTab) api.onTab(name, fromClick);
  }
  select(current, false);
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', () => fit());
  return {
    select, fit,
    get current() { return current; },
    refresh(state) { for (const b of toggles) b.classList.toggle('on', !!state(b.dataset.toggle)); },
    /** Show or hide a contextual tab; hiding the current one goes back to the first tab. */
    setTabVisible(name, on) {
      const b = tabBtns.find((x) => x.dataset.tab === name); if (!b) return;
      const was = !b.hidden; b.hidden = !on;
      if (on && !was) select(name, false);
      else if (!on && current === name) select(defs[0].tab, false);
    },
  };
}
