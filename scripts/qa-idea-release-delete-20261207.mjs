// Release a used idea (make it «unused» again) and permanently delete an idea: logic + wiring checks.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { usageReleaseChanges, ideaWasUsed } from "../site/planner.js";

const asset = { code: "MZJ-2001", reviewStatus: "معتمد", marketingTaskId: "T1", marketingTaskNo: "TSK-9", marketingItemId: "I1", marketingExecutorName: "بلال",
  dueDate: "2027-03-04", previousMarketingTasks: [{ taskId: "T0", taskNo: "TSK-3" }], reviewHistory: [{ status: "معتمد", at: "x" }] };
const changes = usageReleaseChanges(asset, "2026-12-07T00:00:00Z", "uid1");
const after = { ...asset, ...changes };
assert.equal(ideaWasUsed({ assets: [asset] }, "MZJ-2001") ?? true, true);
assert.equal(after.marketingTaskId, "");
assert.deepEqual(after.previousMarketingTasks, []);
assert.equal(after.reviewStatus, "معتمد", "approval is kept");
const last = after.reviewHistory.at(-1);
assert.deepEqual(last.releasedTasks.map((t) => t.taskId), ["T0", "T1"], "released tasks are kept in the history");
// only fields the Firestore rules already allow
const allowed = new Set(["marketingTaskId","marketingTaskNo","marketingItemId","marketingExecutorName","marketingLinkedAt","integrationRequestKey","integrationDraft","previousMarketingTasks","reviewHistory"]);
for (const k of Object.keys(changes)) assert.ok(allowed.has(k), `field ${k} must be allowed by firestore.rules`);
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
for (const k of allowed) assert.ok(rules.includes(`'${k}'`), `${k} is in firestore.rules`);

const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8"), planner = readFileSync(new URL("../site/planner.js", import.meta.url), "utf8");
assert.ok(app.includes("idea-release-usage") && planner.includes("data-action=\"idea-release-usage\""));
assert.ok(app.includes("idea-delete") && planner.includes("data-action=\"idea-delete\""));
assert.ok(app.includes("window.confirm(`مسح الفكرة نهائيًا"), "permanent delete asks for confirmation");
console.log("idea release / delete OK");
