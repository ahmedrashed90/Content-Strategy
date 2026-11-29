// Agent gateway is read-only: every refusal below happens BEFORE any Firebase call.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.MZJ_STRATEGY_AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
process.env.MZJ_STRATEGY_READ_KEY = 'read-key-0123456789-0123456789-0123456789-x';
const { default: handler } = await import('../api/agent-gateway.js');

function call({ method = 'POST', key, body } = {}) {
  return new Promise(resolve => {
    const headers = key === undefined ? {} : { authorization: `Bearer ${key}` };
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); } };
    Promise.resolve(handler({ method, headers, body }, res)).catch(e => resolve({ status: 'threw', body: String(e) }));
  });
}
const good = process.env.MZJ_STRATEGY_AGENT_KEY;

assert.equal((await call({ method: 'GET', key: good })).status, 405);
assert.equal((await call({ body: { operation: 'overview' } })).status, 401);
assert.equal((await call({ key: 'wrong-key-0123456789-0123456789-0123456789', body: { operation: 'overview' } })).status, 401);
for (const operation of ['schedule', 'reschedule', 'save-copy', 'save-idea', 'refresh', 'delete', 'create', 'update', 'assign', 'publish', 'set-date', 'update-date', 'anything-else']) {
  const r = await call({ key: good, body: { operation } });
  assert.equal(r.status, 403, operation);
}
assert.equal((await call({ key: good, body: { operation: 'overview', params: { date: '2026-12-01' } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'agenda', params: { agendaId: 'not-a-uuid' } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'inspirations', params: { dueDate: '2026-12-01' } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'ideas', params: { scheduledOn: '2026-12-01' } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'inspirations', params: { status: 'x' } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'agenda', params: { agendaId: '11111111-1111-4111-8111-111111111111', publishAt: '2026-12-01' } } })).status, 400);

// New read-only idea operations validate their params before any Firebase call.
assert.equal((await call({ key: good, body: { operation: 'idea_stock', params: { x: 1 } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'ideas_list', params: { limit: 5 } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'idea_detail', params: { code: 'a' } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'idea_detail', params: { code: 'MZJ-2001', extra: 1 } } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'idea_detail', params: {} } })).status, 400);
// review_idea: only code + decision(معتمد|مرفوض), refused before any Firebase call otherwise.
for (const params of [{}, { code: 'MZJ-2001' }, { code: 'MZJ-2001', decision: 'بانتظار المراجعة' }, { code: 'MZJ-2001', decision: 'معتمد', reviewedAt: 'x' }, { code: 'a', decision: 'معتمد' }]) {
  assert.equal((await call({ key: good, body: { operation: 'review_idea', params } })).status, 400, JSON.stringify(params));
}
// Assignment write-back ops: strict params, refused before any Firebase call.
const U = '11111111-1111-4111-8111-111111111111';
for (const [operation, params] of [
  ['confirm_cars', {}], ['confirm_cars', { code: 'MZJ-2001', mode: 'single', vehicles: [] }], ['confirm_cars', { code: 'MZJ-2001', mode: 'compare', vehicles: [{}] }],
  ['confirm_cars', { code: 'MZJ-2001', mode: 'none', vehicles: [{}] }], ['confirm_cars', { code: 'MZJ-2001', mode: 'x', vehicles: [] }], ['confirm_cars', { code: 'MZJ-2001', mode: 'none', vehicles: [], extra: 1 }],
  ['mark_assignment_pending', {}], ['mark_assignment_pending', { codes: [], requestKey: U }], ['mark_assignment_pending', { codes: ['MZJ-2001'], requestKey: 'x' }], ['mark_assignment_pending', { codes: ['MZJ-2001', 'MZJ-2001'], requestKey: U }],
  ['link_idea_usage', {}], ['link_idea_usage', { links: [] }], ['link_idea_usage', { links: [{ code: 'MZJ-2001' }] }],
  ['link_idea_usage', { links: [{ code: 'MZJ-2001', taskId: 'x', taskNo: '1', itemId: U, executorName: 'a', newDueDate: '2026-12-01' }] }],
  ['link_idea_usage', { links: [{ code: 'MZJ-2001', taskId: U, taskNo: '1', itemId: U, executorName: 'a', newDueDate: 'غدا' }] }],
  ['link_idea_usage', { links: [{ code: 'MZJ-2001', taskId: U, taskNo: '1', itemId: U, executorName: 'a', newDueDate: '', extra: 1 }] }],
]) assert.equal((await call({ key: good, body: { operation, params } })).status, 400, operation + JSON.stringify(params));
// push_idea: everything below is refused BEFORE any Firebase call.
const okIdea = { title: 'عنوان فكرة تجريبية', type: 'video', marketingCategory: 'بيعي - كاش', hook: 'هوك', scenes: [{ visual: 'لقطة', voiceOver: 'ص', screenText: 'ن', camera: 'ك', sound: 'م', transition: 'cut' }] };
const push = idea => call({ key: good, body: { operation: 'push_idea', params: { idea } } });
assert.equal((await call({ key: good, body: { operation: 'push_idea', params: {} } })).status, 400);
assert.equal((await call({ key: good, body: { operation: 'push_idea', params: { idea: okIdea, dueDate: '2026-12-01' } } })).status, 400);
for (const bad of [{ ...okIdea, dueDate: '2026-12-01' }, { ...okIdea, executor: 'محمود' }, { ...okIdea, code: 'MZJ-1' }, { ...okIdea, scheduledOn: 'x' },
  { ...okIdea, hook: 'ينزل 2026-12-01' }, { ...okIdea, title: 'abc' }, { ...okIdea, marketingCategory: 'تفاعلي' }, { ...okIdea, type: 'carousel' },
  { ...okIdea, platforms: ['google'] }, { ...okIdea, type: 'image', imageCount: 99 }, { ...okIdea, type: 'image', scenes: undefined }, { ...okIdea, type: 'image', scenes: undefined, imageSlides: [{ screenText: 'x' }] }, { ...okIdea, scenes: undefined }, { ...okIdea, scenes: [{ visual: 'x', startAt: 'يوم' }] }, { ...okIdea, captionsByPlatform: { google: 'x' } }, [], 'x']) {
  assert.equal((await push(bad)).status, 400, JSON.stringify(bad));
}

// A key shared with another integration is refused (each integration has its own key).
process.env.MZJ_STRATEGY_AGENT_KEY = process.env.MZJ_STRATEGY_READ_KEY;
assert.equal((await call({ key: process.env.MZJ_STRATEGY_READ_KEY, body: { operation: 'overview' } })).status, 503);

// Static: the gateway source contains no write call of any kind.
const src = readFileSync(new URL('../api/agent-gateway.js', import.meta.url), 'utf8');
const pushSrc = readFileSync(new URL('../api/_agent-push-idea.js', import.meta.url), 'utf8');
for (const forbidden of ['.delete(', 'recursiveDelete', 'batch(', '.set(', 'scheduledOn', 'publishAt']) {
  assert.ok(!pushSrc.includes(forbidden), `push module must not use ${forbidden}`);
}
assert.ok(pushSrc.includes('ALLOWED_KEYS') && !/ALLOWED_KEYS = new Set\([^)]*(dueDate|executor|code)/.test(pushSrc), 'allowlist excludes dates, executor, code');
for (const forbidden of ['.set(', '.update(', '.delete(', '.add(', 'batch(', 'recursiveDelete', 'storeSnapshot', 'savePublication', 'deletePublicationAgenda', 'FieldValue']) {
  assert.ok(!src.includes(forbidden), `gateway must not use ${forbidden}`);
}
console.log('agent gateway test passed');
