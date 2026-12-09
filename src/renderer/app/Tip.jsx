import { Icon } from '../ui';
import { useTips } from './settings';

// A short hint shown at the point of use, until the technician hides it.
export default function Tip({ id, title, children, style }) {
  const tips = useTips();
  if (!tips.shown(id)) return null;
  return (
    <div className="o-tip" role="note" style={style}>
      <span className="ico"><Icon name="info" size={16} /></span>
      <div className="body">{title && <b>{title}</b>}{children}</div>
      <button className="x" onClick={() => tips.dismiss(id)} title="Got it — don't show this tip again">Got it</button>
    </div>
  );
}
