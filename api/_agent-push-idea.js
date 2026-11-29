/**
 * The ONE write the AI agent may perform on the strategy system: add a single idea to the idea bank.
 *
 * - Reuses the existing /api/inspirations push-ideas handler in-process, so validation, wording rules,
 *   duplicate detection and linking to the inspiration are exactly the same as the Claude skill's path.
 * - Accepts only an allowlist of text fields. No dates, no executor, no code (the code is assigned here).
 * - After the idea is saved, marks it «معتمد» exactly like the strategy review screen does, because the
 *   owner pressed "موافقة" in the marketing approvals inbox. Without it the idea cannot be picked in an assignment.
 * - Never edits, deletes or reschedules anything that already exists.
 */
import { env, readDb, PublicationError } from './_publication-store.js';
import inspirationsHandler from './inspirations.js';

export const AGENT_INSPIRATION_ID = 'INS-AGENT';
const PLAN_ID = 'mzj-2026-launch-cycle-01';
const CATEGORIES = ['تعريفي - بالبراند', 'تعريفي - بالويب سايت', 'تعريفي - مواصفات السيارات', 'بيعي - قسط', 'بيعي - كاش'];
const PLATFORM_KEYS = ['facebook', 'instagram', 'tiktok', 'snapchat'];
const TEXT_LIMITS = {
  title: 200, category: 120, audienceAndGoal: 3000, message: 3000, hook: 3000, creativeTreatment: 5000,
  visualDescription: 7000, screenText: 5000, script: 18000, productionNotes: 5000, qualityNotes: 5000, executionMethod: 200, shootingAssets: 5000,
};
const ALLOWED_KEYS = new Set(['type', 'marketingCategory', 'imageCount', 'platforms', 'imageSlides', 'scenes', 'captionsByPlatform', 'hashtagsByPlatform', ...Object.keys(TEXT_LIMITS)]);
const SLIDE_LIMITS = { title: 160, screenText: 5000, visualDescription: 7000, supportingText: 3000, notes: 3000 };
const SCENE_TEXT_KEYS = ['title', 'goal', 'location', 'visual', 'voiceOver', 'screenText', 'camera', 'sound', 'transition'];

function cleanText(value, max, label) {
  if (value == null) return '';
  if (typeof value !== 'string') throw new PublicationError(400, `${label} يجب أن يكون نصًا`);
  const out = value.trim().slice(0, max);
  if (ISO_DATE_INSIDE.test(out)) throw new PublicationError(400, `${label} يحتوي تاريخًا، والـ Agent لا يرسل تواريخ`);
  return out;
}
const ISO_DATE_INSIDE = /\d{4}-\d{2}-\d{2}/;

/** Validate and clean the agent's idea. Throws PublicationError(400) before any database call. */
export function sanitizeAgentIdea(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PublicationError(400, 'أرسل فكرة واحدة كاملة');
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYS.has(key)) throw new PublicationError(400, `الحقل ${key} غير مسموح (لا تواريخ ولا منفذ ولا كود)`);
  }
  const idea = {};
  for (const [key, max] of Object.entries(TEXT_LIMITS)) {
    if (raw[key] == null) continue;
    if (typeof raw[key] !== 'string') throw new PublicationError(400, `الحقل ${key} يجب أن يكون نصًا`);
    const value = raw[key].trim().slice(0, max);
    if (ISO_DATE_INSIDE.test(value)) throw new PublicationError(400, `الحقل ${key} يحتوي تاريخًا، والـ Agent لا يرسل تواريخ`);
    if (value) idea[key] = value;
  }
  if (!idea.title || idea.title.length < 4) throw new PublicationError(400, 'عنوان الفكرة ناقص');
  if (!CATEGORIES.includes(raw.marketingCategory)) throw new PublicationError(400, 'تصنيف الفكرة (marketingCategory) غير صالح');
  idea.marketingCategory = raw.marketingCategory;
  if (!['image', 'video'].includes(raw.type)) throw new PublicationError(400, 'النوع يجب أن يكون image أو video');
  idea.type = raw.type;
  if (raw.type === 'image') {
    if (!Array.isArray(raw.imageSlides) || !raw.imageSlides.length || raw.imageSlides.length > 24) throw new PublicationError(400, 'فكرة الصور تحتاج imageSlides من 1 إلى 24 بلوكًا');
    idea.imageSlides = raw.imageSlides.map((slide, i) => {
      if (!slide || typeof slide !== 'object' || Array.isArray(slide)) throw new PublicationError(400, `الصورة ${i + 1} غير صالحة`);
      for (const key of Object.keys(slide)) if (!(key in SLIDE_LIMITS)) throw new PublicationError(400, `الحقل ${key} غير مسموح داخل imageSlides`);
      const out = {};
      for (const [key, max] of Object.entries(SLIDE_LIMITS)) { const v = cleanText(slide[key], max, `imageSlides[${i + 1}].${key}`); if (v) out[key] = v; }
      if (!out.screenText || !out.visualDescription) throw new PublicationError(400, `الصورة ${i + 1} تحتاج screenText وvisualDescription`);
      return out;
    });
    if (raw.imageCount != null && Number(raw.imageCount) !== raw.imageSlides.length) throw new PublicationError(400, 'imageCount لا يطابق عدد imageSlides');
    idea.imageCount = raw.imageSlides.length;
  }
  if (raw.type === 'video') {
    if (raw.imageSlides != null) throw new PublicationError(400, 'imageSlides لفكرة الصور فقط');
    if (!Array.isArray(raw.scenes) || !raw.scenes.length || raw.scenes.length > 30) throw new PublicationError(400, 'فكرة الفيديو تحتاج scenes من 1 إلى 30 مشهدًا');
    const okKeys = new Set([...SCENE_TEXT_KEYS, 'startSecond', 'endSecond']);
    idea.scenes = raw.scenes.map((scene, i) => {
      if (!scene || typeof scene !== 'object' || Array.isArray(scene)) throw new PublicationError(400, `المشهد ${i + 1} غير صالح`);
      for (const key of Object.keys(scene)) if (!okKeys.has(key)) throw new PublicationError(400, `الحقل ${key} غير مسموح داخل scenes`);
      const out = { number: i + 1 };
      for (const key of SCENE_TEXT_KEYS) { const v = cleanText(scene[key], 4000, `scenes[${i + 1}].${key}`); if (v) out[key] = v; }
      for (const key of ['startSecond', 'endSecond']) if (scene[key] != null) { const n = Number(scene[key]); if (!Number.isFinite(n) || n < 0 || n > 600) throw new PublicationError(400, `scenes[${i + 1}].${key} غير صالح`); out[key] = n; }
      for (const key of ['visual', 'voiceOver', 'screenText', 'camera', 'sound', 'transition']) if (!out[key]) throw new PublicationError(400, `المشهد ${i + 1} يحتاج ${key} (اكتب «بدون» لو غير موجود)`);
      return out;
    });
  }
  for (const [field, max] of [['captionsByPlatform', 3000], ['hashtagsByPlatform', 1000]]) {
    if (raw[field] == null) continue;
    if (!raw[field] || typeof raw[field] !== 'object' || Array.isArray(raw[field])) throw new PublicationError(400, `${field} يجب أن يكون كائنًا بمفاتيح المنصات`);
    const out = {};
    for (const [platform, value] of Object.entries(raw[field])) {
      if (!PLATFORM_KEYS.includes(platform)) throw new PublicationError(400, `${field}: منصة غير معتمدة ${platform}`);
      const v = cleanText(value, max, `${field}.${platform}`);
      if (v) out[platform] = v;
    }
    if (Object.keys(out).length) idea[field] = out;
  }
  if (raw.platforms != null) {
    if (!Array.isArray(raw.platforms) || raw.platforms.some(p => !PLATFORM_KEYS.includes(p))) throw new PublicationError(400, 'منصات غير معتمدة');
    idea.platforms = [...new Set(raw.platforms)];
  }
  return idea;
}

function callInspirations(body) {
  return new Promise((resolve, reject) => {
    const req = { method: 'POST', headers: { authorization: `Bearer ${env('MZJ_INSPIRATIONS_API_KEY')}` }, query: { action: 'push-ideas' }, body };
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(payload) { resolve({ status: this.statusCode, payload }); return this; } };
    Promise.resolve(inspirationsHandler(req, res)).catch(reject);
  });
}

async function ensureAgentInspiration(db) {
  const ref = db.collection('contentPlans').doc(PLAN_ID).collection('inspirations').doc(AGENT_INSPIRATION_ID);
  const snap = await ref.get();
  if (!snap.exists) {
    await ref.create({ id: AGENT_INSPIRATION_ID, type: 'other', text: 'أفكار مدير التسويق الذكي (تُرفع بعد موافقة المالك)', tags: ['مدير-التسويق-الذكي'], status: 'جديد', generatedIdeas: [], notes: '', createdAt: new Date(), updatedAt: new Date() });
  }
}

export async function pushAgentIdea(rawIdea) {
  const idea = sanitizeAgentIdea(rawIdea);
  if (env('MZJ_INSPIRATIONS_API_KEY').length < 32) throw new PublicationError(503, 'مفتاح الأفكار غير مهيأ على سيرفر الاستراتيجية');
  const db = readDb();
  await ensureAgentInspiration(db);
  const assets = await db.collection('contentPlans').doc(PLAN_ID).collection('assets').get();
  const highest = Math.max(2000, ...assets.docs.map(doc => Number(/^MZJ-(\d{4,6})$/.exec(String(doc.data().code || ''))?.[1] || 0)));
  const code = `MZJ-${highest + 1}`;
  const { status, payload } = await callInspirations({ inspirationId: AGENT_INSPIRATION_ID, ideas: [{ ...idea, code }], notes: 'رفع من صندوق موافقات مدير التسويق الذكي' });
  if (status !== 200 || !payload?.ok) throw new PublicationError(400, String(payload?.error || 'تعذر رفع الفكرة للاستراتيجية'));
  if (!payload.savedIdeas) throw new PublicationError(409, 'الفكرة موجودة بنفس العنوان أو الكود (مكررة)، لم تُرفع');
  // Owner pressed "موافقة" -> same fields the strategy review screen writes for «معتمد».
  let approved = false;
  try {
    const owner = env('MZJ_STRATEGY_OWNER_UID');
    const at = new Date().toISOString();
    await db.collection('contentPlans').doc(PLAN_ID).collection('assets').doc(code).update({
      reviewStatus: 'معتمد', reviewNotes: '', reviewedAt: at, reviewedByUid: owner,
      reviewHistory: [{ status: 'معتمد', at, reviewedByUid: owner, via: 'marketing-agent-inbox' }],
    });
    approved = true;
  } catch { approved = false; }
  return { ok: true, code, approved, inspirationId: AGENT_INSPIRATION_ID };
}

/**
 * Owner decision on ONE idea from the marketing idea page: approve or reject a pending idea.
 * Mirrors the strategy review screen (site/app.js): same fields, same refusals. Restoring an idea to review
 * (which unlinks tasks) is intentionally NOT available here; that stays in the strategy system.
 */
export async function reviewAgentIdea(params) {
  const keys = Object.keys(params || {});
  if (keys.length !== 2 || !('code' in params) || !('decision' in params)) throw new PublicationError(400, 'أرسل code وdecision فقط');
  const code = String(params.code || '').trim();
  const decision = String(params.decision || '');
  if (!/^[A-Za-z0-9_-]{3,44}$/.test(code)) throw new PublicationError(400, 'كود الفكرة غير صالح');
  if (!['معتمد', 'مرفوض'].includes(decision)) throw new PublicationError(400, 'القرار يجب أن يكون معتمد أو مرفوض');
  const owner = env('MZJ_STRATEGY_OWNER_UID');
  if (!owner) throw new PublicationError(503, 'MZJ_STRATEGY_OWNER_UID غير مضبوط');
  const ref = readDb().collection('contentPlans').doc(PLAN_ID).collection('assets').doc(code);
  const snap = await ref.get();
  if (!snap.exists) throw new PublicationError(404, 'الفكرة غير موجودة');
  const asset = snap.data();
  if (asset.kind === 'carousel_slide' || asset.retiredFromIdeaBank) throw new PublicationError(409, 'الفكرة خارج بنك الأفكار النشط');
  const current = asset.reviewStatus === 'معتمد' ? 'معتمد' : asset.reviewStatus === 'مرفوض' ? 'مرفوض' : 'بانتظار المراجعة';
  if (current !== 'بانتظار المراجعة') throw new PublicationError(409, `الفكرة حالتها «${current}». القرار هنا للأفكار بانتظار المراجعة فقط، وإعادتها للمراجعة من سيستم الاستراتيجية`);
  if (decision === 'معتمد' && (asset.requiresVerification || asset.sourceStatus === 'موقوف')) throw new PublicationError(409, 'هذه الفكرة موقوفة لحين اعتماد شروطها ومعلوماتها الأصلية');
  if (asset.integrationRequestKey && !asset.marketingTaskId) throw new PublicationError(409, 'فيه طلب تكليف غير محسوم لهذه الفكرة');
  const at = new Date().toISOString();
  const history = [...(Array.isArray(asset.reviewHistory) ? asset.reviewHistory : []).slice(-49), { status: decision, at, reviewedByUid: owner, via: 'marketing-ideas-page' }];
  const changes = { reviewStatus: decision, reviewNotes: '', reviewedAt: at, reviewedByUid: owner, reviewHistory: history, updatedAt: new Date() };
  if (decision !== 'معتمد') Object.assign(changes, { creativeApprovedAt: null, approvedCarMode: '', approvedVehicles: [] });
  await ref.update(changes);
  return { ok: true, code, reviewStatus: decision };
}

const CODE_RE = /^[A-Za-z0-9_-]{3,44}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function assetRef(code) { return readDb().collection('contentPlans').doc(PLAN_ID).collection('assets').doc(code); }
async function loadActiveApprovedAsset(code) {
  if (!CODE_RE.test(code)) throw new PublicationError(400, 'كود الفكرة غير صالح');
  const ref = assetRef(code);
  const snap = await ref.get();
  if (!snap.exists) throw new PublicationError(404, 'الفكرة غير موجودة');
  const asset = snap.data();
  if (asset.kind === 'carousel_slide' || asset.retiredFromIdeaBank) throw new PublicationError(409, 'الفكرة خارج بنك الأفكار النشط');
  if (asset.reviewStatus !== 'معتمد') throw new PublicationError(409, 'الفكرة غير معتمدة');
  return { ref, asset };
}

/** Same rule as the strategy screen: car confirmation for an APPROVED idea only. */
export async function confirmIdeaCars(params) {
  const keys = Object.keys(params || {}).sort().join(',');
  if (keys !== 'code,mode,vehicles') throw new PublicationError(400, 'أرسل code وmode وvehicles فقط');
  const code = String(params.code || '').trim();
  const mode = String(params.mode || '');
  const vehicles = params.vehicles;
  if (!['none', 'single', 'compare'].includes(mode) || !Array.isArray(vehicles) || vehicles.length > 30) throw new PublicationError(400, 'اختيار السيارات غير صحيح');
  if ((mode === 'single' && vehicles.length < 1) || (mode === 'compare' && vehicles.length < 2) || (mode === 'none' && vehicles.length)) throw new PublicationError(400, 'عدد السيارات لا يطابق نوع الاختيار');
  const clean = vehicles.map(v => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new PublicationError(400, 'سيارة غير صالحة');
    const out = {};
    for (const key of ['car_name', 'statement', 'model_year', 'exterior_color', 'interior_color']) out[key] = String(v[key] ?? '').trim().slice(0, 120);
    return out;
  });
  const { ref, asset } = await loadActiveApprovedAsset(code);
  if (asset.integrationDraft?.pending === true) throw new PublicationError(409, 'يوجد طلب تكليف غير مكتمل لهذه الفكرة؛ استكمله أولًا');
  await ref.update({ approvedVehicles: clean, approvedCarMode: mode, creativeApprovedAt: new Date().toISOString(), integrationRequestKey: '', updatedAt: new Date() });
  return { ok: true, code, mode, vehicles: clean.length };
}

/** Marks the ideas of one assignment as «in flight» so a retry reuses the same request key. */
export async function markAssignmentPending(params) {
  const keys = Object.keys(params || {}).sort().join(',');
  if (keys !== 'codes,requestKey') throw new PublicationError(400, 'أرسل codes وrequestKey فقط');
  const codes = params.codes;
  if (!Array.isArray(codes) || !codes.length || codes.length > 100 || new Set(codes).size !== codes.length) throw new PublicationError(400, 'قائمة الأفكار غير صالحة');
  if (!UUID_RE.test(String(params.requestKey))) throw new PublicationError(400, 'requestKey غير صالح');
  const loaded = [];
  for (const code of codes) loaded.push(await loadActiveApprovedAsset(String(code)));
  for (const { ref } of loaded) await ref.update({ integrationRequestKey: String(params.requestKey), integrationDraft: { pending: true, via: 'marketing-assignments-page', ideaCodes: codes }, updatedAt: new Date() });
  return { ok: true, marked: codes.length };
}

/** Writes the usage of an idea (the task that took it) back to the strategy system. */
export async function linkIdeaUsage(params) {
  const keys = Object.keys(params || {});
  if (keys.length !== 1 || keys[0] !== 'links') throw new PublicationError(400, 'أرسل links فقط');
  const links = params.links;
  if (!Array.isArray(links) || !links.length || links.length > 100) throw new PublicationError(400, 'links غير صالحة');
  const seen = new Set();
  const prepared = [];
  for (const link of links) {
    if (!link || typeof link !== 'object' || Object.keys(link).sort().join(',') !== 'code,executorName,itemId,newDueDate,taskId,taskNo') throw new PublicationError(400, 'بيانات ربط غير صالحة');
    const code = String(link.code || '');
    if (seen.has(code)) throw new PublicationError(400, 'فكرة مكررة في الربط');
    seen.add(code);
    if (!UUID_RE.test(String(link.taskId)) || !UUID_RE.test(String(link.itemId))) throw new PublicationError(400, 'معرّف التاسك أو المطلوب غير صالح');
    const due = String(link.newDueDate || '');
    if (due && !/^20\d\d-\d\d-\d\d$/.test(due)) throw new PublicationError(400, 'تاريخ غير صالح');
    const { ref, asset } = await loadActiveApprovedAsset(code);
    const history = [...(Array.isArray(asset.previousMarketingTasks) ? asset.previousMarketingTasks : [])];
    if (asset.marketingTaskId && asset.marketingTaskId !== link.taskId) {
      history.push({ taskId: asset.marketingTaskId, taskNo: asset.marketingTaskNo || '', itemId: asset.marketingItemId || '', executorName: asset.marketingExecutorName || '', linkedAt: plainDate(asset.marketingLinkedAt), dueDate: asset.dueDate || '' });
    }
    prepared.push({ ref, data: {
      marketingTaskId: String(link.taskId), marketingTaskNo: String(link.taskNo || '').slice(0, 40), marketingItemId: String(link.itemId),
      marketingExecutorName: String(link.executorName || '').slice(0, 300), previousMarketingTasks: history.slice(-30), dueDate: due,
      integrationRequestKey: '', integrationDraft: null, marketingLinkedAt: new Date(), updatedAt: new Date() } });
  }
  for (const { ref, data } of prepared) await ref.update(data);
  return { ok: true, linked: prepared.length };
}
function plainDate(v) { try { return v && typeof v.toDate === 'function' ? v.toDate().toISOString() : (typeof v === 'string' ? v : ''); } catch { return ''; } }
