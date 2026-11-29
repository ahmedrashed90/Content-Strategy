/**
 * AI Agent gateway (reads + ONE write: push_idea, which adds an approved idea to the idea bank).
 *
 * Server-to-server only. The marketing project's agent calls this with the shared key
 * MZJ_STRATEGY_AGENT_KEY. It exposes a tiny allowlist of read operations and nothing else:
 * no create, no update, no delete, no scheduling, and never any date change.
 * Anything not on the allowlist is refused before any Firebase call.
 */
import { timingSafeEqual } from 'node:crypto';
import { pushAgentIdea, reviewAgentIdea, confirmIdeaCars, markAssignmentPending, linkIdeaUsage } from './_agent-push-idea.js';
import { env, json, uuid, agendaRef, listAgendas, agendaDetails, readDb, PublicationError } from './_publication-store.js';

/** The ONLY operations this gateway will run. */
const READ_OPERATIONS = new Set(['overview', 'agenda', 'inspirations', 'ideas', 'idea_stock', 'ideas_list', 'idea_detail']);
/** The single write operation the agent has: add one idea to the idea bank (after the owner approved it). */
const WRITE_OPERATIONS = new Set(['push_idea', 'review_idea', 'confirm_cars', 'mark_assignment_pending', 'link_idea_usage']);
const PLAN_ID = 'mzj-2026-launch-cycle-01';
const INSPIRATION_STATUSES = new Set(['جديد', 'تم التوليد', 'مؤرشف']);
/** Operations that exist elsewhere in Strategy and are explicitly forbidden for the agent. */
const FORBIDDEN_OPERATIONS = new Set([
  'schedule', 'reschedule', 'save-copy', 'save-idea', 'refresh', 'delete', 'create', 'update',
  'assign', 'publish', 'set-date', 'update-date',
]);
const MAX_ENTRIES = 200;

function requireAgentKey(req) {
  const configured = env('MZJ_STRATEGY_AGENT_KEY');
  const others = ['MZJ_STRATEGY_READ_KEY', 'MZJ_STRATEGY_ASSIGN_KEY', 'MZJ_STRATEGY_PUBLISH_SYNC_KEY'].map(env).filter(Boolean);
  if (configured.length < 32 || configured.length > 512 || others.includes(configured))
    throw new PublicationError(503, 'مفتاح الـ Agent غير مهيأ على سيرفر الاستراتيجية');
  const candidate = /^Bearer ([A-Za-z0-9._~-]{32,512})$/.exec(String(req.headers?.authorization || ''))?.[1] || '';
  const left = Buffer.from(configured), right = Buffer.from(candidate);
  if (left.length !== right.length || !timingSafeEqual(left, right)) throw new PublicationError(401, 'مفتاح الـ Agent غير مصرح به');
}

async function jobStates(agendaId) {
  const snap = await agendaRef(agendaId).collection('scheduleJobs').get();
  const byEntry = {}, counts = {};
  for (const doc of snap.docs) {
    const data = doc.data();
    const state = String(data.state || 'unknown');
    counts[state] = (counts[state] || 0) + 1;
    if (data.entryId) byEntry[String(data.entryId)] = state;
  }
  return { counts, byEntry };
}

async function overview() {
  const agendas = (await listAgendas()).slice(0, 12);
  const rows = [];
  for (const row of agendas) {
    const jobs = await jobStates(row.id).catch(() => ({ counts: {} }));
    rows.push({
      id: row.id, planNo: row.agenda?.planNo || '', name: row.agenda?.name || '',
      publishFrom: row.agenda?.publishFrom || null, publishTo: row.agenda?.publishTo || null,
      reviewStatus: row.agenda?.reviewStatus || '', totals: row.totals, syncedAt: row.syncedAt,
      scheduleJobs: jobs.counts,
    });
  }
  return { ok: true, agendas: rows };
}

async function agenda(agendaId) {
  const detail = await agendaDetails(agendaId);
  const jobs = await jobStates(agendaId).catch(() => ({ counts: {}, byEntry: {} }));
  const entries = detail.entries.slice(0, MAX_ENTRIES).map(entry => ({
    id: entry.id, requestNo: entry.requestNo, idea: entry.strategyIdeaTitle || entry.ideaName,
    scheduledOn: entry.scheduledOn, platform: entry.platform?.name || '', postType: entry.postType?.name || '',
    mediaKind: entry.mediaKind, fileStatus: entry.fileStatus, publishStatus: entry.publishStatus,
    captionLength: String(entry.caption || '').length, captionPreview: String(entry.caption || '').slice(0, 200),
    hashtagsLength: String(entry.hashtags || '').length, copyEditedInStrategy: Boolean(entry.strategyCopyEdited),
    scheduleJob: jobs.byEntry[entry.id] || null,
  }));
  return {
    ok: true, agenda: detail.agenda, totals: detail.totals, syncedAt: detail.syncedAt,
    scheduleJobs: jobs.counts, entries, truncated: detail.entries.length > MAX_ENTRIES,
  };
}

async function inspirations(params) {
  const status = String(params.status || 'جديد').trim();
  if (!INSPIRATION_STATUSES.has(status)) throw new PublicationError(400, 'حالة غير صالحة');
  const snap = await readDb().collection('contentPlans').doc(PLAN_ID).collection('inspirations').where('status', '==', status).limit(40).get();
  const items = snap.docs.map(doc => { const d = doc.data(); return { id: d.id || doc.id, type: d.type || '', text: String(d.text || '').slice(0, 800), tags: (d.tags || []).slice(0, 10), status: d.status || '', ideasCount: (d.generatedIdeas || []).length }; });
  return { ok: true, status, total: items.length, items };
}

/** Firestore values -> plain JSON (timestamps become ISO strings). */
function plain(value) {
  if (value == null) return value;
  if (typeof value.toDate === 'function') { try { return value.toDate().toISOString(); } catch { return null; } }
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, plain(v)]));
  return value;
}
const LIST_FIELDS = ['code', 'title', 'kind', 'marketingCategory', 'source', 'reviewStatus', 'imageCount', 'message', 'audienceAndGoal', 'hook', 'platforms', 'executor',
  'marketingTaskId', 'marketingTaskNo', 'marketingExecutorName', 'dueDate', 'retiredFromIdeaBank', 'requiresVerification', 'sourceStatus', 'creativeApprovedAt', 'inspirationId', 'createdAt'];

/** Read-only list of ideas with only the fields the idea cards need (same as the strategy ideas page). */
async function ideasList() {
  const snap = await readDb().collection('contentPlans').doc(PLAN_ID).collection('assets').get();
  const ideas = [];
  for (const doc of snap.docs) {
    const d = doc.data();
    if (d.kind === 'carousel_slide' || d.retiredFromIdeaBank) continue;
    const row = {};
    for (const key of LIST_FIELDS) if (d[key] !== undefined) row[key] = plain(d[key]);
    row.previousTasksCount = (d.previousMarketingTasks || []).length;
    ideas.push(row);
  }
  ideas.sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
  return { ok: true, total: ideas.length, ideas };
}

/** Read-only full brief of one idea. */
async function ideaDetail(params) {
  const code = String(params.code || '').trim();
  if (!/^[A-Za-z0-9_-]{3,44}$/.test(code) || Object.keys(params).length !== 1) throw new PublicationError(400, 'code مطلوب فقط');
  const snap = await readDb().collection('contentPlans').doc(PLAN_ID).collection('assets').doc(code).get();
  if (!snap.exists) throw new PublicationError(404, 'الفكرة غير موجودة');
  const { integrationDraft, ...rest } = plain(snap.data());
  return { ok: true, idea: rest };
}

const STOCK_CATEGORIES = ['بيعي - قسط', 'بيعي - كاش', 'تعريفي - بالبراند', 'تعريفي - مواصفات السيارات', 'تعريفي - بالويب سايت'];

/** Read-only stock of approved + unused ideas per marketing category (same rules as the assignment screen). */
async function ideaStock() {
  const snap = await readDb().collection('contentPlans').doc(PLAN_ID).collection('assets').get();
  const stock = Object.fromEntries(STOCK_CATEGORIES.map(c => [c, { approvedUnused: 0, approvedUsed: 0, pendingReview: 0, video: 0, image: 0 }]));
  for (const doc of snap.docs) {
    const d = doc.data();
    if (d.kind === 'carousel_slide' || d.retiredFromIdeaBank || d.requiresVerification || d.sourceStatus === 'موقوف') continue;
    const row = stock[String(d.marketingCategory || '')];
    if (!row) continue;
    if (d.reviewStatus !== 'معتمد') { if (d.reviewStatus === 'بانتظار المراجعة') row.pendingReview += 1; continue; }
    const used = Boolean(d.marketingTaskId) || (d.previousMarketingTasks || []).length > 0;
    if (used) { row.approvedUsed += 1; continue; }
    row.approvedUnused += 1;
    if (d.kind === 'video') row.video += 1; else row.image += 1;
  }
  const sales = ['بيعي - قسط', 'بيعي - كاش'];
  const total = key => sales.reduce((n, c) => n + stock[c][key], 0);
  return { ok: true, perTask: 9, videosPerTask: 4, imagesPerTask: 5, stock, salesCombined: { approvedUnused: total('approvedUnused'), video: total('video'), image: total('image') } };
}

async function ideas(params) {
  const category = String(params.category || '').trim().slice(0, 60);
  const query = String(params.query || '').trim().slice(0, 60);
  const limit = Math.max(1, Math.min(150, Math.floor(Number(params.limit) || 100)));
  const snap = await readDb().collection('contentPlans').doc(PLAN_ID).collection('assets').get();
  const rows = snap.docs.map(doc => doc.data())
    .filter(d => (!category || String(d.marketingCategory || '') === category) && (!query || String(d.title || '').includes(query)))
    .map(d => ({ code: d.code, title: String(d.title || '').slice(0, 90), kind: d.kind || '', category: d.marketingCategory || '', reviewStatus: d.reviewStatus || '', source: d.source || '' }));
  const codes = rows.map(r => String(r.code || '')).filter(Boolean);
  const maxCode = Math.max(0, ...codes.map(c => Number(/^MZJ-(\d{4,6})$/.exec(c)?.[1] || 0)));
  return { ok: true, total: rows.length, highestMzjCodeNumber: maxCode || null, truncated: rows.length > limit, ideas: rows.slice(0, limit) };
}

export default async function handler(req, res) {
  if (String(req.method || '').toUpperCase() !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { ok: false, error: 'Method not allowed' }); }
  try {
    requireAgentKey(req);
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const operation = String(body.operation || '').trim();
    const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
    if (FORBIDDEN_OPERATIONS.has(operation)) throw new PublicationError(403, 'هذه العملية غير مسموحة للـ Agent: البوابة للقراءة فقط');
    if (!READ_OPERATIONS.has(operation) && !WRITE_OPERATIONS.has(operation)) throw new PublicationError(403, 'عملية غير معروفة: البوابة للقراءة فقط');
    if (operation === 'overview') {
      if (Object.keys(params).length) throw new PublicationError(400, 'هذه العملية لا تقبل مدخلات');
      return json(res, 200, await overview());
    }
    if (operation === 'ideas_list') {
      if (Object.keys(params).length) throw new PublicationError(400, 'ideas_list بدون معاملات');
      return json(res, 200, await ideasList());
    }
    if (operation === 'idea_detail') return json(res, 200, await ideaDetail(params));
    if (operation === 'idea_stock') {
      if (Object.keys(params).length) throw new PublicationError(400, 'idea_stock بدون معاملات');
      return json(res, 200, await ideaStock());
    }
    if (operation === 'inspirations' || operation === 'ideas') {
      const allowed = operation === 'inspirations' ? ['status'] : ['category', 'query', 'limit'];
      if (Object.keys(params).some(k => !allowed.includes(k))) throw new PublicationError(400, 'مدخلات غير مسموحة');
      return json(res, 200, operation === 'inspirations' ? await inspirations(params) : await ideas(params));
    }
    if (operation === 'review_idea') return json(res, 200, await reviewAgentIdea(params));
    if (operation === 'confirm_cars') return json(res, 200, await confirmIdeaCars(params));
    if (operation === 'mark_assignment_pending') return json(res, 200, await markAssignmentPending(params));
    if (operation === 'link_idea_usage') return json(res, 200, await linkIdeaUsage(params));
    if (operation === 'push_idea') {
      if (Object.keys(params).length !== 1 || !('idea' in params)) throw new PublicationError(400, 'أرسل idea فقط');
      return json(res, 200, await pushAgentIdea(params.idea));
    }
    const keys = Object.keys(params);
    if (keys.length !== 1 || keys[0] !== 'agendaId' || !uuid(params.agendaId)) throw new PublicationError(400, 'أرسل agendaId صالحًا فقط');
    return json(res, 200, await agenda(params.agendaId));
  } catch (err) {
    if (err instanceof PublicationError) return json(res, err.status, { ok: false, error: err.message });
    if (err instanceof SyntaxError) return json(res, 400, { ok: false, error: 'طلب غير صالح' });
    console.error('Agent gateway error', { kind: err?.name || 'error' });
    return json(res, 500, { ok: false, error: 'تعذر قراءة بيانات الاستراتيجية' });
  }
}
