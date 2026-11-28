/**
 * AI Agent gateway (Phase 1, READ ONLY).
 *
 * Server-to-server only. The marketing project's agent calls this with the shared key
 * MZJ_STRATEGY_AGENT_KEY. It exposes a tiny allowlist of read operations and nothing else:
 * no create, no update, no delete, no scheduling, and never any date change.
 * Anything not on the allowlist is refused before any Firebase call.
 */
import { timingSafeEqual } from 'node:crypto';
import { env, json, uuid, agendaRef, listAgendas, agendaDetails, PublicationError } from './_publication-store.js';

/** The ONLY operations this gateway will run. */
const READ_OPERATIONS = new Set(['overview', 'agenda']);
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

export default async function handler(req, res) {
  if (String(req.method || '').toUpperCase() !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { ok: false, error: 'Method not allowed' }); }
  try {
    requireAgentKey(req);
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const operation = String(body.operation || '').trim();
    const params = body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
    if (FORBIDDEN_OPERATIONS.has(operation)) throw new PublicationError(403, 'هذه العملية غير مسموحة للـ Agent: البوابة للقراءة فقط');
    if (!READ_OPERATIONS.has(operation)) throw new PublicationError(403, 'عملية غير معروفة: البوابة للقراءة فقط');
    if (operation === 'overview') {
      if (Object.keys(params).length) throw new PublicationError(400, 'هذه العملية لا تقبل مدخلات');
      return json(res, 200, await overview());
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
