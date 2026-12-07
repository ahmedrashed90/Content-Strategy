// Inspirations (مصادر الإلهام) — owner writes inspiration sources,
// Claude reads them via API and pushes back generated ideas.
import { connectFirebase } from './firebase.js';
import { PLAN_ID } from './plan-firebase.js';
import { escapeText } from './planner.js';
import { timestampMillis } from './idea-notifications.js';
import { knowledgePanel } from './knowledge-panel.js';

const e = escapeText;

export const INSPIRATION_TYPES = [
  { id: 'customer_question',  label: 'سؤال عميل' },
  { id: 'new_model',          label: 'موديل جديد / تحديث' },
  { id: 'seasonal_offer',     label: 'عرض موسمي' },
  { id: 'sales_note',         label: 'ملاحظة من المبيعات' },
  { id: 'market_trend',       label: 'ترند / اتجاه سوق' },
  { id: 'competitor',         label: 'حركة منافس' },
  { id: 'internal_idea',      label: 'فكرة داخلية' },
  { id: 'other',              label: 'أخرى' },
];
const typeLabel = id => INSPIRATION_TYPES.find(t => t.id === id)?.label || id;

export const INSPIRATION_STATUSES = ['جديد', 'تم التوليد', 'مؤرشف'];

// ─── SDK helper (same pattern as plan-firebase.js) ───────────────

const base = ['contentPlans', PLAN_ID];

async function sdk() {
  const connection = await connectFirebase();
  return { db: connection.firestore, api: connection.api.dbSdk };
}

// ─── Firestore operations ────────────────────────────────────────

export async function loadInspirations() {
  const { db, api } = await sdk();
  const ref = api.collection(db, ...base, 'inspirations');
  const q = api.query(ref, api.orderBy('createdAt', 'desc'));
  const snap = await api.getDocs(q);
  return snap.docs.map(doc => ({ ...doc.data(), _id: doc.id }));
}


// Same owner-only Firestore collection and ordering as the manual refresh.
export async function watchInspirations(onItems,onError) {
  const {db,api}=await sdk();
  const q=api.query(api.collection(db,...base,'inspirations'),api.orderBy('createdAt','desc'));
  return api.onSnapshot(q,{includeMetadataChanges:true},snapshot=>{
    if(snapshot.metadata.hasPendingWrites)return;
    onItems(snapshot.docs.map(doc=>({...doc.data(),_id:doc.id})));
  },onError);
}


// Structured generation request saved with the inspiration (topic is the inspiration text).
export const REQUEST_CATEGORIES = ['تعريفي - بالبراند', 'تعريفي - بالويب سايت', 'تعريفي - مواصفات السيارات', 'بيعي - قسط', 'بيعي - كاش'];
export const REQUEST_KINDS = [{ id: 'image', label: 'صور' }, { id: 'video', label: 'فيديو' }];
export function cleanRequest(raw) {
  const kinds = (Array.isArray(raw?.kinds) ? raw.kinds : []).filter(k => REQUEST_KINDS.some(x => x.id === k));
  const categories = (Array.isArray(raw?.categories) ? raw.categories : []).filter(c => REQUEST_CATEGORIES.includes(c));
  return {
    count: Math.max(1, Math.min(20, Math.floor(Number(raw?.count)) || 3)),
    kinds: kinds.length ? kinds : ['image', 'video'],
    categories,
    notes: String(raw?.notes || '').trim().slice(0, 800),
  };
}
const requestSummary = r => {
  if (!r) return '';
  const kinds = (r.kinds || []).map(k => REQUEST_KINDS.find(x => x.id === k)?.label || k).join(' + ');
  const cats = (r.categories || []).length ? r.categories.join('، ') : 'أي تصنيف';
  return `${r.count} فكرة · ${kinds} · ${cats}`;
};

export async function createInspiration({ type, text, tags, request }) {
  const { db, api } = await sdk();
  const id = `INS-${Date.now().toString(36).toUpperCase()}`;
  const ref = api.doc(api.collection(db, ...base, 'inspirations'), id);
  const data = {
    id,
    type: type || 'other',
    text: String(text || '').trim().slice(0, 2000),
    tags: Array.isArray(tags) ? tags.slice(0, 10).map(t => String(t).trim().slice(0, 50)) : [],
    status: 'جديد',
    generatedIdeas: [],
    notes: '',
    ...(request ? { request: cleanRequest(request) } : {}),
    createdAt: api.serverTimestamp(),
    updatedAt: api.serverTimestamp(),
  };
  await api.setDoc(ref, data);
  return { ...data, _id: id };
}

export async function updateInspiration(id, changes) {
  const { db, api } = await sdk();
  const allowed = ['text', 'type', 'tags', 'status', 'generatedIdeas', 'notes'];
  const filtered = {};
  for (const key of allowed) {
    if (key in changes) filtered[key] = changes[key];
  }
  filtered.updatedAt = api.serverTimestamp();
  const ref = api.doc(db, ...base, 'inspirations', id);
  await api.updateDoc(ref, filtered);
}

// Delete goes through the server API (Admin SDK) with the owner's ID token,
// because Firestore rules keep client-side deletes closed.
// Permanently deletes an idea (all its assets) through the server with the owner's ID token. Marketing tasks are not touched.
export async function deleteIdeaPermanently(codes) {
  const { auth } = await connectFirebase();
  const user = auth.currentUser;
  if (!user) throw Error('سجل الدخول أولًا');
  const token = await user.getIdToken();
  const result = await fetch('/api/inspirations?action=delete-ideas', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ codes, force: true }),
    cache: 'no-store',
  });
  const data = await result.json().catch(() => null);
  if (!result.ok || !data?.ok) throw Error(data?.error || 'تعذر مسح الفكرة');
  return data;
}

export async function deleteInspiration(id, { deleteIdeas = false } = {}) {
  const { auth } = await connectFirebase();
  const user = auth.currentUser;
  if (!user) throw Error('سجل الدخول أولًا');
  const token = await user.getIdToken();
  const result = await fetch('/api/inspirations?action=delete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, deleteIdeas }),
    cache: 'no-store',
  });
  const data = await result.json().catch(() => null);
  if (!result.ok || !data?.ok) throw Error(data?.error || 'تعذر حذف مصدر الإلهام');
  return data;
}

// ─── State ───────────────────────────────────────────────────────

export function newInspirationState() {
  return {
    items: [],
    loading: false,
    loaded: false,
    error: '',
    filter: 'all',      // all | جديد | تم التوليد | مؤرشف
    typeFilter: 'all',
    formOpen: false,
    formType: 'customer_question',
    formText: '',
    formTags: '',
    formCount: 3,
    formKinds: ['image', 'video'],
    formCats: [],
    formNotes: '',
    formNoPeople: false,
    saving: false,
  };
}

export async function refreshInspirations(insState) {
  if (insState.loading) return;
  insState.loading = true;
  insState.error = '';
  try {
    insState.items = await loadInspirations();
    insState.loaded = true;
  } catch (err) {
    insState.error = err?.message || 'تعذر تحميل مصادر الإلهام';
  } finally {
    insState.loading = false;
  }
}

// ─── UI page ─────────────────────────────────────────────────────

const opt = (value, label, current) =>
  `<option value="${e(value)}" ${String(value) === String(current) ? 'selected' : ''}>${e(label)}</option>`;

const statusPill = status => {
  const cls = status === 'تم التوليد' ? 'p-ready' : status === 'مؤرشف' ? 'p-error' : 'p-neutral';
  return `<span class="plan-pill ${cls}">${e(status)}</span>`;
};

const typePill = id =>
  `<span class="plan-pill p-platform">${e(typeLabel(id))}</span>`;

export function inspirationStatusFilters(ins) {
  const statuses=[['all','الكل',ins.items.length],...INSPIRATION_STATUSES.map(status=>[status,status,ins.items.filter(i=>i.status===status).length])];
  return statuses.map(([value,label,count])=>`<button type="button" class="ins-kpi ${ins.filter===value?'ins-kpi-active':''}" data-action="ins-filter-status" data-status="${e(value)}" aria-pressed="${ins.filter===value}"><span>${e(label)}</span><strong>${count}</strong></button>`).join('');
}

export function inspirationResults(ins) {
  const visible = ins.items.filter(item =>
    (ins.filter==='all'||item.status===ins.filter) && (ins.typeFilter==='all'||item.type===ins.typeFilter)
  ).sort((a,b)=>timestampMillis(b.createdAt)-timestampMillis(a.createdAt));
  const rows = visible.map(item => {
    const stamp=timestampMillis(item.createdAt);
    const date=stamp?new Intl.DateTimeFormat('ar-EG-u-nu-latn',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Riyadh'}).format(new Date(stamp)):'—';
    const genCount=Array.isArray(item.generatedIdeas)?item.generatedIdeas.length:0;
    const tags=Array.isArray(item.tags)&&item.tags.length?`<div class="ins-tags">${item.tags.map(t=>`<span class="ins-tag">${e(t)}</span>`).join('')}</div>`:'';
    return `<article class="ins-card">
      <div class="ins-item-main"><div class="ins-card-head">${statusPill(item.status)}${typePill(item.type)}</div>
        <h3 class="ins-text">${e(item.text)}</h3>
        ${item.request?`<div class="ins-request">${e(requestSummary(item.request))}</div>`:''}${tags}</div>
      <div class="ins-item-meta"><span class="ins-date">${e(date)}</span><span class="ins-gen-count"><strong>${genCount}</strong> فكرة مولّدة</span></div>
      <div class="ins-card-foot p-actions">
        ${item.status==='جديد'?`<button class="btn p-small" data-action="ins-archive" data-id="${e(item.id)}">أرشفة</button>`:''}
        ${item.status==='مؤرشف'?`<button class="btn p-small" data-action="ins-reactivate" data-id="${e(item.id)}">استرجاع</button>`:''}
        <button class="btn p-small btn-danger" data-action="ins-delete" data-id="${e(item.id)}" data-gen="${genCount}">حذف</button>
      </div>
    </article>`;
  }).join('');
  return `${ins.error?`<div class="notice warning" role="alert">${e(ins.error)}</div>`:''}${rows||`<div class="ins-empty" role="status">${ins.loading?'جارٍ تحميل الأفكار…':ins.error?'تعذر تحميل الأفكار':'لا توجد أفكار مطابقة'}</div>`}`;
}

export function inspirationsPage(state) {
  const ins=state.inspirations;
  const form=ins.formOpen?`<section class="ins-form-panel" aria-labelledby="ins-form-title">
    <div class="ins-form-heading"><h2 id="ins-form-title">بحث عن فكرة جديدة</h2><button type="button" class="btn p-small" data-action="ins-cancel-form" aria-label="إغلاق النموذج">إغلاق</button></div>
    <form id="inspiration-form" class="p-edit-form ins-form">
      <div class="ins-form-row"><label>الفكرة أو الموضوع المطلوب<input name="text" type="text" maxlength="500" required placeholder="مثال: عيد الأم" value="${e(ins.formText)}" /></label>
      <label>عدد الأفكار<select name="count">${Array.from({length:12},(_,i)=>opt(i+1,i+1,ins.formCount)).join('')}</select></label></div>
      <fieldset class="ins-fieldset"><legend>نوع المحتوى</legend><div class="ins-choice-row">${REQUEST_KINDS.map(k=>`<label class="ins-check"><input type="checkbox" name="kinds" value="${e(k.id)}" ${ins.formKinds.includes(k.id)?'checked':''}/><span>${e(k.label)}</span></label>`).join('')}</div></fieldset>
      <fieldset class="ins-fieldset"><legend>التصنيف</legend><div class="ins-choice-row">${REQUEST_CATEGORIES.map(c=>`<label class="ins-check"><input type="checkbox" name="cats" value="${e(c)}" ${ins.formCats.includes(c)?'checked':''}/><span>${e(c)}</span></label>`).join('')}</div></fieldset>
      <div class="ins-form-bottom"><label class="ins-people"><input type="checkbox" name="nopeople" ${ins.formNoPeople?'checked':''}/> بدون ممثلين أو أشخاص حقيقيين</label>
      <details class="ins-optional" ${ins.formNotes?'open':''}><summary>توجيهات إضافية</summary><label><input name="notes" type="text" maxlength="600" aria-label="توجيهات إضافية" value="${e(ins.formNotes)}"/></label></details></div>
      <div class="ins-form-actions"><button type="submit" class="btn btn-primary" ${ins.saving?'disabled':''}>${ins.saving?'جارٍ الحفظ…':'احفظ الطلب'}</button><button type="button" class="btn" data-action="ins-cancel-form">إلغاء</button></div>
    </form></section>`:'';
  return `<section class="ins-workspace">
    <header class="ins-hero"><div><span class="ins-hero-mark">MZJ · CONTENT STUDIO</span><h1>الأفكار الجديدة</h1></div><div class="ins-hero-actions"><button class="btn btn-primary" data-action="ins-open-form" aria-expanded="${ins.formOpen}">${ins.formOpen?'إغلاق النموذج':'بحث عن الأفكار'}</button><button class="btn" data-action="ins-refresh" ${ins.loading?'disabled':''}>تحديث</button></div></header>
    ${form}
    <div class="ins-list-surface"><div class="ins-list-toolbar"><div id="ins-status-filters" class="ins-kpis" aria-label="حالة الأفكار">${inspirationStatusFilters(ins)}</div><label class="ins-type-select">نوع المصدر<select id="ins-type-filter"><option value="all" ${ins.typeFilter==='all'?'selected':''}>كل الأنواع</option>${INSPIRATION_TYPES.map(t=>opt(t.id,t.label,ins.typeFilter)).join('')}</select></label></div>
    <div id="ins-results" class="ins-grid" aria-live="polite">${inspirationResults(ins)}</div></div>
    ${state.knowledge?knowledgePanel(state.knowledge):''}
  </section>`;
}
