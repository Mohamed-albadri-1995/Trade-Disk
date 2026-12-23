// What must survive moving between Lab pages: the strategy being built, and a test to repeat.
const get = (k) => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } }, set = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: it lives only on this page */ } };
export const getDraft = () => get('lab-draft'), setDraft = (d) => set('lab-draft', d);     // { doc, dirty }
export const getRepeat = () => { const r = get('lab-repeat'); set('lab-repeat', null); return r; }, setRepeat = (r) => set('lab-repeat', r);
export const go = (to) => { window.location.hash = to; };
export function route() { const [path, q] = (window.location.hash.replace(/^#\/?/, '') || '').split('?'); const [page = '', id = ''] = path.split('/'); return { page, id: decodeURIComponent(id), q: new URLSearchParams(q || '') }; }
