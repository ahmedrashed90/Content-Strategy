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

// A key shared with another integration is refused (each integration has its own key).
process.env.MZJ_STRATEGY_AGENT_KEY = process.env.MZJ_STRATEGY_READ_KEY;
assert.equal((await call({ key: process.env.MZJ_STRATEGY_READ_KEY, body: { operation: 'overview' } })).status, 503);

// Static: the gateway source contains no write call of any kind.
const src = readFileSync(new URL('../api/agent-gateway.js', import.meta.url), 'utf8');
for (const forbidden of ['.set(', '.update(', '.delete(', '.add(', 'batch(', 'recursiveDelete', 'storeSnapshot', 'savePublication', 'deletePublicationAgenda', 'FieldValue']) {
  assert.ok(!src.includes(forbidden), `gateway must not use ${forbidden}`);
}
console.log('agent gateway test passed');
