// مراجع التوليد: دليل الخبرة والبريفات الإبداعية. Claude reads them (API: inspirations list / knowledge)
// before generating any idea from an inspiration. The owner edits them here.
import { connectFirebase } from './firebase.js';
import { escapeText } from './planner.js';

const e = escapeText;
export const KNOWLEDGE_SECTIONS = [
  { key: 'experience_guide', title: 'دليل الخبرة', hint: 'ما نجح وما لا يُكرَّر، وأسلوب الأفكار المعتمد. يُقرأ قبل كل توليد.' },
  { key: 'creative_briefs', title: 'البريفات الإبداعية', hint: 'تصنيفات المحتوى ومواصفات بريف الفيديو والصورة. يُقرأ قبل كل توليد.' },
];

export function newKnowledgeState() {
  return { open: false, loading: false, loaded: false, saving: '', error: '', message: '', data: {}, drafts: {} };
}

async function call(path, options = {}) {
  const { auth } = await connectFirebase();
  const user = auth.currentUser;
  if (!user) throw Error('سجل الدخول أولًا');
  const token = await user.getIdToken();
  const response = await fetch(`/api/inspirations?action=${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) throw Error(data?.error || 'تعذر تنفيذ الطلب');
  return data;
}

export async function loadKnowledge(kn) {
  if (kn.loading) return;
  kn.loading = true; kn.error = '';
  try {
    const result = await call('knowledge');
    kn.data = result.references || {};
    kn.drafts = Object.fromEntries(KNOWLEDGE_SECTIONS.map(s => [s.key, kn.data[s.key]?.body || '']));
    kn.loaded = true;
  } catch (err) { kn.error = err?.message || 'تعذر تحميل المراجع'; }
  finally { kn.loading = false; }
}

export async function saveKnowledge(kn, key, { reset = false } = {}) {
  kn.saving = key; kn.error = ''; kn.message = '';
  try {
    const result = await call('knowledge-save', { method: 'POST', body: JSON.stringify({ key, body: reset ? '' : kn.drafts[key] || '' }) });
    kn.data = result.references || kn.data;
    kn.drafts[key] = kn.data[key]?.body || '';
    kn.message = reset ? 'تمت العودة للنص الافتراضي.' : 'تم حفظ المرجع.';
  } catch (err) { kn.error = err?.message || 'تعذر الحفظ'; }
  finally { kn.saving = ''; }
}

export function knowledgePanel(kn) {
  const body = !kn.open ? '' : `
    ${kn.loading && !kn.loaded ? '<p>جارٍ التحميل…</p>' : ''}
    ${kn.error ? `<div class="notice warning">${e(kn.error)}</div>` : ''}
    ${kn.message ? `<div class="notice">${e(kn.message)}</div>` : ''}
    ${kn.loaded ? KNOWLEDGE_SECTIONS.map(s => {
      const info = kn.data[s.key] || {};
      const draft = kn.drafts[s.key] ?? '';
      return `<div class="p-edit-form">
        <label><strong>${e(s.title)}</strong> <small>${info.source === 'saved' ? 'معدَّل منك' : 'النص الافتراضي'} · ${draft.length} حرف</small>
          <small>${e(s.hint)}</small>
          <textarea rows="12" data-kn-key="${e(s.key)}" maxlength="60000">${e(draft)}</textarea>
        </label>
        <div class="p-actions">
          <button type="button" class="btn btn-primary" data-action="kn-save" data-key="${e(s.key)}" ${kn.saving ? 'disabled' : ''}>${kn.saving === s.key ? 'جارٍ الحفظ…' : 'حفظ'}</button>
          <button type="button" class="btn" data-action="kn-reset" data-key="${e(s.key)}" ${kn.saving ? 'disabled' : ''}>رجوع للنص الافتراضي</button>
        </div>
      </div>`;
    }).join('') : ''}`;
  return `<section class="card ins-knowledge">
    <div class="ins-card-head"><strong>مراجع التوليد: دليل الخبرة والبريفات الإبداعية</strong>
      <button type="button" class="btn p-small" data-action="kn-toggle">${kn.open ? 'إغلاق' : 'فتح وتعديل'}</button></div>
    <small>أي توليد أفكار من مصادر الإلهام يقرأ هذين المرجعين أولًا ويلتزم بهما.</small>
    ${body}
  </section>`;
}
