#!/usr/bin/env node
/** Regression: the platform editor uses PATCH for both creation and updates. */
import assert from "node:assert/strict";

const base = (process.env.BH_CONSOLE_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const id = `platform-create-${suffix}`;
const customId = `platform-conflict-${suffix}`;
const platformPath = `/api/v1/batch/templates/platform/${id}`;
const definition = { name: "Platform creation regression", kind: "prompt", agentId: "build", prompt: "Regression fixture; do not execute", schedule: "0 4 * * *" };
async function request(path, method = "GET", payload) {
  const response = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  return { status: response.status, body: await response.json() };
}
try {
  const created = await request(platformPath, "PATCH", { ...definition, id });
  assert.equal(created.status, 200, `creation failed: ${JSON.stringify(created.body)}`);
  assert.equal(created.body.id, id);
  assert.equal(created.body.scope, "base");
  assert.equal(created.body.distribution, "git");
  assert.equal(created.body.reviewStatus, "pending");
  assert.equal(created.body.lineageId, id);
  const reviewed = await request(`${platformPath}/review`, "POST", { status: "published", note: "Regression fixture" });
  assert.equal(reviewed.status, 200);
  const updated = await request(platformPath, "PATCH", { desc: "Updated regression fixture" });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.name, definition.name);
  assert.equal(updated.body.prompt, definition.prompt);
  assert.equal(updated.body.reviewStatus, "pending");
  assert.equal(updated.body.lineageId, id);
  const listed = await request("/api/v1/batch/templates");
  assert.equal(listed.body.platform.filter((item) => item.id === id).length, 1);
  const invalid = await request(`${platformPath}-invalid`, "PATCH", { name: "Incomplete" });
  assert.equal(invalid.status, 422);
  assert.equal(invalid.body.error, "validation_failed");
  const custom = await request("/api/v1/batch/templates/custom", "POST", { ...definition, id: customId });
  assert.equal(custom.status, 201);
  const conflict = await request(`/api/v1/batch/templates/platform/${customId}`, "PATCH", definition);
  assert.equal(conflict.status, 422);
  assert.ok(conflict.body.details.some((error) => error.code === "id_conflict_custom"));
  const deleted = await request(platformPath, "DELETE");
  assert.equal(deleted.status, 200);
  const finalList = await request("/api/v1/batch/templates");
  assert.ok(!finalList.body.platform.some((item) => item.id === id));
  console.log("test-platform-template-create-api: ALL PASS (create, edit, review, list, validation, conflict, delete)");
} finally {
  await request(platformPath, "DELETE");
  await request(`${platformPath}-invalid`, "DELETE");
  await request(`/api/v1/batch/templates/platform/${customId}`, "DELETE");
  await request(`/api/v1/batch/templates/custom/${customId}`, "DELETE");
}
