import React, { useEffect, useId, useRef, useState } from 'react';

/** Parse a CSS declaration string (as used inline in the vanilla UI) into a React style object. */
export function css(str) {
  if (!str) return undefined;
  const out = {};
  for (const decl of String(str).split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim();
    const val = decl.slice(i + 1).trim();
    if (!prop || !val) continue;
    const key = prop.startsWith('--') ? prop : prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    out[key] = val;
  }
  return out;
}

export function fmtDate(s) {
  if (!s) return '';
  const d = new Date(`${s}T00:00:00Z`);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
export function fmtDateTime(iso) {
  if (!iso) return 'Not updated yet';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const PILL = { "IT'S DONE": 'green', 'ON IT': 'amber', 'NEED DETAILS': 'red' };
export const Pill = ({ status }) => <span className={`pill pill-${PILL[status] || 'grey'}`}>{status || 'Unknown'}</span>;
export const YesNo = ({ v }) => <span className={v ? 'yes' : 'no'}>{v ? 'Yes' : 'No'}</span>;

export function JobLink({ url }) {
  if (!url) return <span className="muted">Link not available</span>;
  let ok = false;
  try { ok = ['http:', 'https:'].includes(new URL(url).protocol); } catch { /* invalid */ }
  if (!ok) return <span className="muted">Link not available</span>;
  return <a href={url} target="_blank" rel="noopener noreferrer">Open job posting</a>;
}

export function Btn({ kind = 'secondary', small, type = 'button', disabled, title, onClick, children, className }) {
  return (
    <button className={className || `btn btn-${kind}${small ? ' btn-sm' : ''}`} type={type} disabled={disabled} title={title} onClick={onClick}>
      {children}
    </button>
  );
}

export function Field({ label, hint, children }) {
  const id = useId();
  const child = React.isValidElement(children) ? React.cloneElement(children, { id: children.props.id || id }) : children;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {child}
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function Select({ options, value, onChange, ...rest }) {
  return (
    <select value={value} onChange={onChange} {...rest}>
      {options.map((o) => {
        const [val, label] = Array.isArray(o) ? o : [o, o];
        return <option key={String(val)} value={val}>{label}</option>;
      })}
    </select>
  );
}

export const Banner = ({ kind, children }) => (
  <div className={`banner banner-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>
);

export function Pager({ p, onPage }) {
  if (!p || p.pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pagination">
      <Btn small disabled={p.page <= 1} onClick={() => onPage(p.page - 1)}>Previous</Btn>
      <span className="muted">Page {p.page} of {p.pages}</span>
      <Btn small disabled={p.page >= p.pages} onClick={() => onPage(p.page + 1)}>Next</Btn>
    </nav>
  );
}

export function Table({ headers, caption, empty, children }) {
  const rows = React.Children.toArray(children);
  return (
    <div className="table-wrap">
      <table className="tbl">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead><tr>{headers.map((x, i) => <th key={i} scope="col">{x}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows : (empty ? <tr><td colSpan={headers.length} className="muted center">{empty}</td></tr> : null)}
        </tbody>
      </table>
    </div>
  );
}

export const qs = (obj) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== '' && v !== undefined && v !== null && v !== false) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

/* ---------------- toast + modal (module-level, wired by UiProvider) ---------------- */
let toastImpl = () => {};
let modalImpl = () => ({ close: () => {} });
export const toast = (message, kind = 'ok') => toastImpl(message, kind);
/** openModal(title, content) where content is a node or (close) => node. Returns { close }. */
export const openModal = (title, content) => modalImpl(title, content);

export function UiProvider({ children }) {
  const [toastState, setToastState] = useState(null);
  const [modal, setModal] = useState(null);
  const toastTimer = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    toastImpl = (message, kind = 'ok') => {
      setToastState({ message, kind, show: true });
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToastState((t) => (t ? { ...t, show: false } : t)), 4500);
    };
    modalImpl = (title, content) => {
      const close = () => setModal(null);
      setModal({ title, content: typeof content === 'function' ? content(close) : content });
      return { close };
    };
    return () => { toastImpl = () => {}; modalImpl = () => ({ close: () => {} }); };
  }, []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (modal && dlg && !dlg.open) dlg.showModal();
    if (!modal && dlg && dlg.open) dlg.close();
  }, [modal]);

  return (
    <>
      {children}
      {toastState ? (
        <div id="toast" role="status" aria-live="polite" className={`toast toast-${toastState.kind}${toastState.show ? ' show' : ''}`}>
          {toastState.message}
        </div>
      ) : null}
      {modal ? (
        <dialog
          ref={dialogRef}
          className="modal"
          aria-label={modal.title}
          onCancel={(e) => { e.preventDefault(); setModal(null); }}
          onClick={(e) => { if (e.target === dialogRef.current) setModal(null); }}
        >
          <div className="modal-head">
            <h2>{modal.title}</h2>
            <button className="icon-btn" type="button" aria-label="Close" onClick={() => setModal(null)}>×</button>
          </div>
          <div className="modal-body">{modal.content}</div>
        </dialog>
      ) : null}
    </>
  );
}

/* ---------------- icons (same path data as the vanilla dashboards) ---------------- */
const PATHS = {
  home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  alert: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M9 12l2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  menu: '<path d="M3 12h18M3 6h18M3 18h18"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  award: '<circle cx="12" cy="8" r="6"/><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
};

export function Icon({ name, size = 18 }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: PATHS[name] || '' }}
    />
  );
}

/** Decorative static SVG (same markup as vanilla innerHTML illustrations; no user data). */
export function RawSvg({ width, height, viewBox, style, className, html }) {
  return (
    <svg
      width={width} height={height} viewBox={viewBox} className={className}
      style={typeof style === 'string' ? css(style) : style}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export const initialsOf = (name, fallback = 'CL') =>
  (name || fallback).split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || fallback;
