import React, { useEffect, useRef } from 'react';
import { api } from './api.js';

// The screener evaluation: the approved report page itself (tools/prices/page.html), shown as part of this one.
// It asks for its numbers through `evaluationPart`, so they travel with the owner's login and are never stored here.
export function Evaluation({ theme }) {
  const frame = useRef(null), watch = useRef(null);
  if (typeof window !== 'undefined') window.evaluationPart = api.evaluation;
  const paint = () => { const d = frame.current?.contentDocument?.documentElement; if (d) d.dataset.theme = theme === 'dark' ? 'dark' : 'light'; };
  useEffect(paint, [theme]);
  useEffect(() => () => watch.current?.disconnect(), []);
  // as tall as its content, so that there is only one thing to scroll
  const onLoad = () => {
    paint();
    const d = frame.current.contentDocument.documentElement, fit = () => { if (frame.current) frame.current.style.height = `${d.offsetHeight}px`; };
    watch.current?.disconnect(); watch.current = new ResizeObserver(fit); watch.current.observe(d); fit();
  };
  return <iframe ref={frame} className="evalframe" title="Screener evaluation" src="/radar/evaluation.html" onLoad={onLoad} />;
}
