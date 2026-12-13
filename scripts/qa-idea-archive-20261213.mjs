// «archive-ideas» API action: archives Claude ideas to «أرشيف الأفكار» (reviewStatus «مرفوض») without touching task links.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { archiveChangesFor, ARCHIVE_STATUS } from "../api/_idea-archive.js";

const T = "2026-12-13T00:00:00.000Z";
const linked = { code: "SPEC-001", source: "claude", reviewStatus: "معتمد", marketingTaskId: "T1", marketingTaskNo: "TSK-9",
  marketingItemId: "I1", creativeApprovedAt: "x", approvedCarMode: "m", approvedVehicles: ["a"], reviewHistory: [{ status: "معتمد", at: "x" }] };
const out = archiveChangesFor(linked, T);
assert.ok(out.changes, "linked idea is archived");
const after = { ...linked, ...out.changes };
assert.equal(after.reviewStatus, ARCHIVE_STATUS);
assert.equal(after.marketingTaskId, "T1", "task link kept");
assert.equal(after.marketingTaskNo, "TSK-9");
assert.equal(after.marketingItemId, "I1");
assert.equal(after.creativeApprovedAt, null);
assert.deepEqual(after.approvedVehicles, []);
assert.equal(after.reviewHistory.at(-1).status, ARCHIVE_STATUS);
assert.equal(after.reviewHistory.length, 2, "history is appended, not replaced");
for (const k of ["marketingTaskId", "marketingTaskNo", "marketingItemId", "marketingExecutorName", "marketingLinkedAt", "previousMarketingTasks", "integrationRequestKey", "integrationDraft", "retiredFromIdeaBank"])
  assert.ok(!(k in out.changes), `${k} must not be touched`);

assert.deepEqual(archiveChangesFor({ code: "X", source: "" }, T), { skip: "protected" }, "non-Claude ideas are protected");
assert.deepEqual(archiveChangesFor({ code: "X", source: "claude", reviewStatus: "مرفوض" }, T), { skip: "alreadyArchived" });
assert.deepEqual(archiveChangesFor({ code: "X", source: "claude", integrationRequestKey: "k" }, T), { skip: "pendingAssignment" });
assert.deepEqual(archiveChangesFor(null, T), { skip: "notFound" });
const long = { source: "claude", reviewHistory: Array.from({ length: 80 }, (_, i) => ({ status: "s", at: String(i) })) };
assert.equal(archiveChangesFor(long, T).changes.reviewHistory.length, 50, "history capped at 50 like the dashboard");

// every written field is allowed by the Firestore rules used by the dashboard review flow
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
for (const k of ["reviewStatus", "reviewNotes", "reviewedAt", "reviewedByUid", "reviewHistory", "creativeApprovedAt", "approvedCarMode", "approvedVehicles"])
  assert.ok(rules.includes(`'${k}'`), `${k} is in firestore.rules`);

const api = readFileSync(new URL("../api/inspirations.js", import.meta.url), "utf8");
assert.ok(api.includes("action === 'archive-ideas'") && api.includes("archiveChangesFor"), "route is wired");
assert.ok(api.includes("delete-ideas, archive-ideas"), "action is listed in the unknown-action message");
assert.ok(/reviewStatus: d\.reviewStatus/.test(api), "ideas listing exposes reviewStatus");
console.log("idea archive OK");
