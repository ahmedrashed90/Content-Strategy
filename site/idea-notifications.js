// Read-only notifications for new idea documents. Receipt state is local to the
// authenticated owner/browser; no Firestore schema, rules or business writes.
export function timestampMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (typeof value.seconds === 'number') return value.seconds * 1000 + (value.nanoseconds || 0) / 1e6;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}
const storageKey = uid => `mzj.strategy.idea-notifications.v1.${uid}`;
export function newIdeaNotifications(uid = '') {
  let saved = null;
  if (uid) try { saved = JSON.parse(localStorage.getItem(storageKey(uid)) || 'null'); } catch { /* storage is optional */ }
  const known = Array.isArray(saved?.known) ? new Set(saved.known.filter(x => typeof x === 'string')) : new Set();
  const unread = Array.isArray(saved?.unread) ? new Set(saved.unread.filter(x => known.has(x))) : new Set();
  const notified = new Set(Array.isArray(saved?.notified) ? saved.notified.filter(x => known.has(x)) : [...unread]);
  return { uid, initialized: saved?.initialized === true, known, unread, notified, ideas: new Map(), open: false, status: 'loading' };
}
function persist(state) {
  if (!state.uid) return;
  try { localStorage.setItem(storageKey(state.uid), JSON.stringify({ initialized: state.initialized, known: [...state.known], unread: [...state.unread], notified: [...state.notified] })); } catch { /* storage is optional */ }
}
export function receiveIdeaSnapshot(state, assets) {
  const entries = (assets || []).filter(a => a?.code && a.kind !== 'carousel_slide');
  state.ideas = new Map(entries.filter(a => !a.retiredFromIdeaBank && a.reviewStatus !== 'مرفوض').map(a => [a.code, a]));
  const added = [];
  for (const item of entries) {
    if (state.known.has(item.code)) continue;
    state.known.add(item.code);
    if (state.initialized && state.ideas.has(item.code)) { state.unread.add(item.code); state.notified.add(item.code); added.push(item.code); }
  }
  for (const code of state.unread) if (!state.ideas.has(code)) state.unread.delete(code);
  state.initialized = true;
  state.status = 'live';
  persist(state);
  return added;
}
export function readIdeaNotification(state, code) {
  if (code == null) state.unread.clear(); else state.unread.delete(code);
  persist(state);
}
export function notificationEntries(state) {
  return [...state.notified].map(code => state.ideas.get(code)).filter(Boolean)
    .sort((a,b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt) || a.code.localeCompare(b.code));
}
export function notificationSource(idea) {
  return idea.inspirationId === 'INS-AGENT' ? 'مدير التسويق الذكي' : idea.source === 'claude' ? 'Claude' : idea.source === 'manual' ? 'إضافة يدوية' : 'بنك الأفكار';
}
