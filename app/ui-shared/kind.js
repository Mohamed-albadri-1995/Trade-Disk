// Trade-Disk — stocks or futures: one switch for the whole tool, remembered on this device. The two never share a list.
// h is React.createElement: this file belongs to several front ends, each with a React of its own.
export const KEY = 'radar-kind';
export const readKind = () => { try { return localStorage.getItem(KEY) === 'futures' ? 'futures' : 'stocks'; } catch { return 'stocks'; } };
export const keepKind = (k) => { try { localStorage.setItem(KEY, k); } catch { /* private window: not remembered */ } };
export const makeKindBar = (h, say) => function KindBar({ kind, onKind }) {
  return h('div', { className: `kindbar ${kind}` }, h('div', { className: 'kindswitch', role: 'group', 'aria-label': 'Stocks or futures' }, [['stocks', 'Stocks'], ['futures', 'Futures']].map(([k, label]) => h('button', { key: k, type: 'button', 'aria-pressed': kind === k, onClick: () => onKind(k) }, label))), h('span', null, say[kind]));
};
