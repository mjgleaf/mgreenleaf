// Shared component kit. Every screen builds from these so buttons, fields,
// dialogs and notices look and behave the same everywhere.
import { useEffect, useRef, useState, useId, createContext, useContext, useCallback, cloneElement, isValidElement, Children } from 'react';
import Icon from './Icon';
import { friendlyError } from '../utils/friendlyError';

export { Icon };

const cx = (...c) => c.filter(Boolean).join(' ');

export function Button({ variant, size, icon, iconRight, block, children, className, type = 'button', ...rest }) {
  const iconOnly = icon && !children;
  return (
    <button
      type={type}
      className={cx('o-btn', variant, size, block && 'block', iconOnly && 'icon', className)}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 15 : 17} />}
      {children}
      {iconRight && <Icon name={iconRight} size={15} />}
    </button>
  );
}

export function Card({ title, actions, children, pad = true, className, style, bodyStyle }) {
  return (
    <section className={cx('o-card', !title && pad && 'pad', className)} style={style}>
      {title && (
        <div className="o-card-head">
          <h3>{title}</h3>
          <div className="o-spacer" />
          {actions}
        </div>
      )}
      {title ? <div className={pad ? 'o-card-body' : undefined} style={bodyStyle}>{children}</div> : children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, children }) {
  return (
    <header className="o-page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <div className="sub">{subtitle}</div>}
      </div>
      {children}
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}

export function Field({ label, hint, error, children, style, className }) {
  const id = useId();
  // Give the first child control an id so the label is clickable/accessible.
  const kids = Children.toArray(children);
  const first = kids[0];
  const controlId = isValidElement(first) ? (first.props.id || id) : id;
  return (
    <div className={cx('o-field', className)} style={style}>
      {label && <label htmlFor={controlId}>{label}</label>}
      {isValidElement(first) && !first.props.id ? cloneElement(first, { id }) : first}
      {kids.slice(1)}
      {error ? <div className="err">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function Input({ size, className, ...rest }) {
  return <input className={cx('o-input', size, className)} {...rest} />;
}

export function Textarea({ className, ...rest }) {
  return <textarea className={cx('o-textarea', className)} {...rest} />;
}

// options: array of strings or { value, label, disabled }
export function Select({ options = [], size, className, placeholder, children, ...rest }) {
  return (
    <select className={cx('o-select', size, className)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map(o => {
        const opt = typeof o === 'object' ? o : { value: o, label: o };
        return <option key={String(opt.value)} value={opt.value} disabled={opt.disabled}>{opt.label}</option>;
      })}
      {children}
    </select>
  );
}

export function Checkbox({ label, checked, onChange, disabled }) {
  return (
    <label className="o-check">
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange?.(e.target.checked)} />
      {label}
    </label>
  );
}

export function Switch({ label, checked, onChange, disabled }) {
  return (
    <label className="o-switch" style={disabled ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange?.(e.target.checked)} />
      <span className="track" />
      {label && <span>{label}</span>}
    </label>
  );
}

// options: [{ value, label }] or strings
export function Segmented({ value, onChange, options, disabled, title }) {
  return (
    <div className="o-seg" role="radiogroup" title={title}>
      {options.map(o => {
        const opt = typeof o === 'object' ? o : { value: o, label: o };
        return (
          <button
            key={opt.value} type="button" role="radio" aria-checked={value === opt.value}
            className={value === opt.value ? 'on' : undefined} disabled={disabled}
            onClick={() => value !== opt.value && onChange(opt.value)}
          >{opt.label}</button>
        );
      })}
    </div>
  );
}

export function Badge({ tone, children, style, ...rest }) {
  return <span className={cx('o-badge', tone)} style={style} {...rest}>{children}</span>;
}

export function Dot({ tone, pulse, title }) {
  return <span className={cx('o-dot', tone, pulse && 'pulse')} title={title} />;
}

export function Stat({ label, value, unit, foot, className, style }) {
  return (
    <div className={cx('o-stat', className)} style={style}>
      <div className="label">{label}</div>
      <div className="value">{value}{unit && <small>{unit}</small>}</div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}

export function EmptyState({ icon = 'info', title, children, action }) {
  return (
    <div className="o-empty">
      <div className="ico"><Icon name={icon} size={36} stroke={1.5} /></div>
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Callout({ tone = 'info', title, children, actions, icon }) {
  const ico = icon || (tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'alert');
  return (
    <div className={cx('o-callout', tone)} role={tone === 'bad' ? 'alert' : undefined}>
      <span className="ico"><Icon name={ico} size={17} /></span>
      <div className="body">
        {title && <b>{title}</b>}
        {children}
      </div>
      {actions && <div className="o-row">{actions}</div>}
    </div>
  );
}

// An error in plain language, with the technical text tucked under Details and
// a "Sign in again" button when the fix is signing in.
export function ErrorCallout({ error, title }) {
  if (!error) return null;
  const f = friendlyError(error);
  return (
    <Callout tone="bad" title={title}
      actions={f.action === 'signin' ? <Button size="sm" onClick={() => window.dispatchEvent(new CustomEvent('oscar:signin'))}>Sign in again</Button> : undefined}>
      {f.text}
      {f.detail && <details className="o-toast-detail"><summary>Details</summary>{f.detail}</details>}
    </Callout>
  );
}

export function Tabs({ value, onChange, tabs }) {
  return (
    <div className="o-tabs" role="tablist">
      {tabs.map(t => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={value === t.value ? 'on' : undefined} onClick={() => onChange(t.value)}>
          {t.icon && <Icon name={t.icon} size={15} />}{t.label}
          {t.badge != null && <Badge tone={value === t.value ? 'brand' : undefined}>{t.badge}</Badge>}
        </button>
      ))}
    </div>
  );
}

export function Spinner({ style }) { return <span className="o-spin" style={style} />; }

// ── Modal ──────────────────────────────────────────────────────────────
export function Modal({ open = true, title, onClose, children, footer, size, dismissable = true, icon }) {
  useEffect(() => {
    if (!open || !dismissable) return;
    const onKey = e => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, dismissable, onClose]);
  if (!open) return null;
  return (
    <div className="o-overlay no-print" onMouseDown={e => { if (dismissable && e.target === e.currentTarget) onClose?.(); }}>
      <div className={cx('o-modal', size)} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        {title && (
          <div className="o-modal-head">
            {icon && <Icon name={icon} size={20} />}
            <h2>{title}</h2>
            {dismissable && onClose && <Button variant="ghost" size="sm" icon="x" onClick={onClose} aria-label="Close" />}
          </div>
        )}
        <div className="o-modal-body">{children}</div>
        {footer && <div className="o-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ── Dropdown menu ──────────────────────────────────────────────────────
// items: [{ label, icon, onClick, danger, disabled } | 'divider']
export function Menu({ trigger, items, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="o-menu-wrap" ref={ref}>
      {trigger({ open, toggle: () => setOpen(o => !o) })}
      {open && (
        <div className={cx('o-menu', align === 'left' && 'left')} role="menu">
          {items.filter(Boolean).map((it, i) => it === 'divider' ? <hr key={i} /> : (
            <button key={i} role="menuitem" className={it.danger ? 'danger' : undefined} disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick?.(); }}>
              {it.icon && <Icon name={it.icon} size={16} />}{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Click-to-open panel for grouped settings (e.g. graph options).
export function Popover({ trigger, children, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="o-menu-wrap" ref={ref}>
      {trigger({ open, toggle: () => setOpen(o => !o) })}
      {open && <div className="o-popover" style={align === 'left' ? { left: 0, right: 'auto' } : undefined}>{children}</div>}
    </div>
  );
}

// ── Promise-based confirm / prompt (replaces window.confirm/prompt) ────
const DialogCtx = createContext(null);

export function DialogProvider({ children }) {
  const [dlg, setDlg] = useState(null);
  const [text, setText] = useState('');

  const open = useCallback((opts) => new Promise(resolve => {
    setText(opts.defaultValue || '');
    setDlg({ ...opts, resolve });
  }), []);

  const api = useRef({
    confirm: (opts) => open({ kind: 'confirm', ...(typeof opts === 'string' ? { message: opts } : opts) }),
    prompt: (opts) => open({ kind: 'prompt', ...(typeof opts === 'string' ? { message: opts } : opts) }),
    alert: (opts) => open({ kind: 'alert', ...(typeof opts === 'string' ? { message: opts } : opts) }),
  }).current;

  const done = (value) => { dlg?.resolve(value); setDlg(null); };
  const submit = () => {
    if (dlg.kind === 'prompt') {
      if (dlg.validate) { const err = dlg.validate(text); if (err) { setDlg({ ...dlg, error: err }); return; } }
      done(text);
    } else done(true);
  };

  return (
    <DialogCtx.Provider value={api}>
      {children}
      {dlg && (
        <Modal
          title={dlg.title || (dlg.kind === 'confirm' ? 'Are you sure?' : dlg.kind === 'alert' ? 'Notice' : 'Enter a value')}
          icon={dlg.danger ? 'alert' : undefined}
          onClose={() => done(dlg.kind === 'prompt' ? null : false)}
          footer={<>
            {dlg.kind !== 'alert' && <Button onClick={() => done(dlg.kind === 'prompt' ? null : false)}>{dlg.cancelLabel || 'Cancel'}</Button>}
            <Button variant={dlg.danger ? 'danger' : 'primary'} onClick={submit}>{dlg.confirmLabel || (dlg.kind === 'alert' ? 'OK' : dlg.kind === 'prompt' ? 'Save' : 'Confirm')}</Button>
          </>}
        >
          {dlg.message && <p style={{ margin: '0 0 12px', whiteSpace: 'pre-line', color: 'var(--muted)' }}>{dlg.message}</p>}
          {dlg.kind === 'prompt' && (
            <Field label={dlg.label} error={dlg.error} hint={dlg.hint}>
              <Input autoFocus value={text} placeholder={dlg.placeholder}
                onChange={e => { setText(e.target.value); if (dlg.error) setDlg({ ...dlg, error: null }); }}
                onKeyDown={e => { if (e.key === 'Enter') submit(); }} />
            </Field>
          )}
        </Modal>
      )}
    </DialogCtx.Provider>
  );
}

export const useDialog = () => useContext(DialogCtx);
