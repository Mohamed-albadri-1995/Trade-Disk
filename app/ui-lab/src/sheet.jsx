// A full-screen panel on a phone, a centred one on a computer. Escape, ✕ or Done closes it.
import React, { useEffect, useRef } from 'react';
export default function Sheet({ title, onClose, children, done = 'Done' }) {
  const box = useRef(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const before = document.activeElement, k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } }, o = document.body.style.overflow;
    window.addEventListener('keydown', k); document.body.style.overflow = 'hidden'; box.current?.focus();
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = o; before?.focus?.(); };
  }, []);
  return (
    <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <header><b>{title}</b><button className="iconbtn" onClick={onClose} aria-label="Close">✕</button></header>
        <div className="sheet-body">{children}</div>
        {done && <footer><button className="btn primary" onClick={onClose}>{done}</button></footer>}
      </section>
    </div>
  );
}
