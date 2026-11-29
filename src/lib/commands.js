// ── Command registry ─────────────────────────────────────────────────────────
// One flat list of every action in the app (roadmap §4: "the release valve
// for feature growth — new things don't need their own button, they just
// need to be in the palette"). The palette, and anything else that wants a
// searchable action list, consumes getCommands(ctx).
//
// ctx = {
//   state, dispatch, set   — the store triple
//   actions                — App-level helpers (exports, save, navigation…)
// }
// Each command: { id, section, title, keywords, when?(ctx), run(ctx) }.
// `when` gates availability (e.g. bar-only toggles) so the palette never
// offers something that would no-op.

export function getCommands(ctx) {
  const { state } = ctx;
  const inEditor = state.screen === 'editor';
  const isBar = state.chartType === 'bar';

  const cmds = [
    // ── Navigate ──
    { id: 'nav.home', section: 'navigate', title: 'Go to home gallery', keywords: 'home gallery library graphs',
      when: () => inEditor, run: c => c.actions.goHome() },
    { id: 'nav.plot', section: 'navigate', title: 'Show plot view', keywords: 'chart plot view',
      when: () => inEditor && state.viewMode !== 'plot', run: c => c.set('viewMode', 'plot') },
    { id: 'nav.data', section: 'navigate', title: 'Show data view', keywords: 'table data view rows',
      when: () => inEditor && state.viewMode !== 'data', run: c => c.set('viewMode', 'data') },

    // ── Graph ──
    { id: 'graph.new', section: 'graph', title: 'New graph', keywords: 'create blank new graph',
      run: c => c.actions.newGraph() },
    { id: 'graph.pointLabels', section: 'graph',
      title: () => `Point labels on chart: ${state.pointLabels ? 'off' : 'on'}`,
      keywords: 'point labels text annotations names',
      when: () => inEditor && !isBar, run: c => c.set('pointLabels', !state.pointLabels) },
    { id: 'graph.import', section: 'graph', title: 'Import data (CSV / paste) as a graph', keywords: 'import csv paste data llm datasets series upload file',
      run: c => c.actions.openImport() },
    { id: 'tools.code', section: 'graph',
      title: () => (inEditor ? 'Chart type: code (paste code → image)' : 'New code graph (paste code → image)'),
      keywords: 'code snippet screenshot image syntax highlight carbon export png picture source',
      when: () => state.chartType !== 'code' || !inEditor, run: c => c.actions.openCode() },
    { id: 'graph.sample', section: 'graph', title: 'Load sample data', keywords: 'sample demo reset example',
      run: c => c.actions.loadSample() },
    { id: 'graph.save', section: 'graph', title: 'Save to library', keywords: 'save store persist',
      when: () => inEditor, run: c => c.actions.saveNow() },
    { id: 'graph.saveAs', section: 'graph', title: 'Save as new graph (fork)', keywords: 'save as copy fork duplicate graph',
      when: () => inEditor, run: c => c.actions.saveAsCopy() },
    { id: 'graph.type.scatter', section: 'graph', title: 'Chart type: points only', keywords: 'scatter points chart type',
      when: () => inEditor && state.chartType !== 'scatter', run: c => c.set('chartType', 'scatter') },
    { id: 'graph.type.line', section: 'graph', title: 'Chart type: connected line', keywords: 'line connected chart type',
      when: () => inEditor && state.chartType !== 'line', run: c => c.set('chartType', 'line') },
    { id: 'graph.type.bar', section: 'graph', title: 'Chart type: bars', keywords: 'bar bars categorical column chart type',
      when: () => inEditor && state.chartType !== 'bar', run: c => c.set('chartType', 'bar') },
    { id: 'graph.bar.valueLabels', section: 'graph',
      title: () => `Bar value labels: ${state.bar?.valueLabels ? 'off' : 'on'}`,
      keywords: 'bar value labels numbers toggle',
      when: () => inEditor && isBar,
      run: c => c.dispatch({ type: 'SET_BAR', patch: { valueLabels: !state.bar.valueLabels } }) },
    { id: 'graph.bar.axisBreak', section: 'graph',
      title: () => `Axis break: ${state.bar?.axisBreak ? 'off' : 'on'}`,
      keywords: 'axis break squiggle zero gap toggle',
      when: () => inEditor && isBar,
      run: c => c.dispatch({ type: 'SET_BAR', patch: { axisBreak: !state.bar.axisBreak } }) },
    { id: 'graph.bar.orientation', section: 'graph',
      title: () => `Bars: ${state.bar?.orientation === 'horizontal' ? 'vertical' : 'horizontal'} orientation`,
      keywords: 'horizontal vertical orientation flip bars',
      when: () => inEditor && isBar,
      run: c => c.dispatch({ type: 'SET_BAR', patch: { orientation: state.bar.orientation === 'horizontal' ? 'vertical' : 'horizontal' } }) },
    { id: 'graph.dataset.add', section: 'graph', title: 'Add dataset tab (duplicate current)', keywords: 'dataset tab add duplicate variant',
      when: () => inEditor, run: c => c.dispatch({ type: 'ADD_DATASET' }) },
    { id: 'graph.titleAlign', section: 'graph',
      title: () => {
        const next = { left: 'center', center: 'right', right: 'left' }[state.titleAlign || 'left'];
        return `Title alignment: ${next}`;
      },
      keywords: 'title subtitle align left center right',
      when: () => inEditor,
      run: c => c.set('titleAlign', { left: 'center', center: 'right', right: 'left' }[state.titleAlign || 'left']) },
    { id: 'graph.legend.cycle', section: 'graph',
      title: 'Cycle color key placement',
      keywords: 'legend key placement bottom floating corner hidden',
      when: () => inEditor,
      run: c => {
        const order = ['bottom', 'top-right', 'bottom-right', 'bottom-left', 'top-left', 'hidden'];
        const cur = order.indexOf(state.legendPosition || 'bottom');
        c.set('legendPosition', order[(cur + 1) % order.length]);
      } },
    { id: 'graph.legend.gradient', section: 'graph',
      title: 'Add gradient range to color key',
      keywords: 'legend key gradient range temperature ramp scale',
      when: () => inEditor,
      run: c => c.dispatch({ type: 'ADD_LEGEND_EXTRA', kind: 'gradient' }) },
    { id: 'graph.fonts.reset', section: 'graph',
      title: 'Reset type sizes',
      keywords: 'font size typography title subtitle axis tick reset',
      when: () => inEditor,
      run: c => c.set('fontSizes', { title: 21, subtitle: 13, axis: 12, tick: 10 }) },
    { id: 'graph.xy.axisBreak', section: 'graph',
      title: () => `Axis break (scatter/line): ${state.xyAxisBreak ? 'off' : 'on'}`,
      keywords: 'axis break baseline truncated zigzag scatter line',
      when: () => inEditor && !isBar,
      run: c => c.set('xyAxisBreak', !state.xyAxisBreak) },
    { id: 'graph.resetZoom', section: 'graph', title: 'Reset zoom', keywords: 'zoom reset pan fit view',
      when: () => inEditor && !isBar, run: c => c.actions.resetZoom() },

    // ── Series ──
    { id: 'series.add', section: 'series', title: 'Add series', keywords: 'series add new data',
      when: () => inEditor, run: c => c.dispatch({ type: 'ADD_SERIES' }) },

    // ── Export & share ──
    { id: 'export.png', section: 'export', title: 'Export as PNG', keywords: 'png image export download picture',
      when: () => inEditor, run: c => c.actions.exportPng() },
    { id: 'export.pdf', section: 'export', title: 'Export as PDF', keywords: 'pdf print export paper document',
      when: () => inEditor, run: c => c.actions.exportPdf() },
    { id: 'export.csv', section: 'export', title: 'Export data as CSV', keywords: 'csv excel sheets export data table',
      when: () => inEditor, run: c => c.actions.exportCsv() },
    { id: 'export.xlsx', section: 'export', title: 'Export data as Excel (.xlsx)', keywords: 'xlsx excel spreadsheet workbook export fit results',
      when: () => inEditor, run: c => c.actions.exportXlsx() },
    { id: 'export.json', section: 'export', title: 'Export project file (.json)', keywords: 'json project file export backup',
      when: () => inEditor, run: c => c.actions.exportJson() },
    { id: 'export.html', section: 'export', title: 'Export interactive HTML', keywords: 'html standalone interactive share static export',
      when: () => inEditor, run: c => c.actions.exportHtml() },
    { id: 'export.copy', section: 'export', title: 'Copy chart image to clipboard', keywords: 'copy clipboard image paste slides docs',
      when: () => inEditor && state.viewMode === 'plot', run: c => c.actions.copyImage() },
    { id: 'share.link', section: 'export', title: 'Copy shareable link', keywords: 'share link url send copy',
      when: () => inEditor, run: c => c.actions.shareLink() },

    // ── App ──
    { id: 'app.theme', section: 'app', title: 'Toggle light / dark mode', keywords: 'theme dark light mode appearance',
      run: c => c.actions.toggleTheme() },
  ];

  return cmds.filter(cmd => !cmd.when || cmd.when());
}

// Simple, predictable filtering: every whitespace-separated query token must
// appear in the command's searchable text; results rank by earliest match
// position then title length (shorter = more specific). No fuzzy scoring —
// predictability beats cleverness in a 30-item list.
export function filterCommands(commands, query) {
  const q = query.trim().toLowerCase();
  const resolve = c => (typeof c.title === 'function' ? c.title() : c.title);
  if (!q) return commands.map(c => ({ ...c, _title: resolve(c) }));
  const tokens = q.split(/\s+/);
  return commands
    .map(c => {
      const title = resolve(c);
      const hay = (title + ' ' + (c.keywords || '')).toLowerCase();
      let pos = 0;
      for (const t of tokens) {
        const i = hay.indexOf(t);
        if (i === -1) return null;
        pos = Math.max(pos, i);
      }
      return { ...c, _title: title, _pos: pos };
    })
    .filter(Boolean)
    .sort((a, b) => a._pos - b._pos || a._title.length - b._title.length);
}
