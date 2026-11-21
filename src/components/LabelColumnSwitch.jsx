// Shared with the per-series paste dialog: the Label column is text on
// single points by default; this flips it into a grouping column.
export default function LabelColumnSwitch({ value, onChange, suggest }) {
  return (
    <div className="label-col-switch">
      <span className="toggle-label">label column</span>
      <div className="seg">
        <button className={value === 'labels' ? 'on' : ''} onClick={() => onChange('labels')}
          title="Text drawn on individual points, e.g. med / high">point labels</button>
        <button className={value === 'series' ? 'on' : ''} onClick={() => onChange('series')}
          title="Each distinct label becomes its own series">split into series</button>
      </div>
      {suggest && value === 'labels' && (
        <span className="label-col-hint">the same few labels repeat on every row — maybe they are series?</span>
      )}
    </div>
  );
}
