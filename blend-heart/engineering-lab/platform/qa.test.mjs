import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startQA } from './qa.mjs';

test('a discovered API can receive custom QA cases before testing starts', async t => {
  const project = { id: 'mock', path: '/api/mock', operation: 'mock', successFields: ['answer'], cases: [] };
  const openapi = { openapi: '3.1.0', paths: { [project.path]: { post: {
    operationId: 'mock', responses: { 200: { description: 'success' } },
  } } } };
  const qa = await startQA({ project, openapi });
  t.after(qa.close);
  const post = (path, payload) => fetch(qa.base + path, { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const discovery = await (await fetch(qa.base + '/discovery')).json();
  assert.equal(discovery.operation.operationId, 'mock');
  const newCase = { id: 'MOCK-01', title: 'Live result', body: { input: 1 }, status: 200, expected: { answer: 2 } };
  assert.equal((await post('/cases', newCase)).status, 201);
  assert.equal((await post('/cases', newCase)).status, 409);
  assert.equal((await post('/cases', { ...newCase, id: 'MOCK-02', status: 202 })).status, 422);
  assert.equal((await post('/results', { id: 'MOCK-01', status: 200, body: { answer: 2 }, elapsedMs: 1 })).status, 201);
  assert.deepEqual(await (await fetch(qa.base + '/results')).json(), {
    results: [{ id: 'MOCK-01', title: 'Live result', expectedStatus: 200, expected: { answer: 2 }, status: 200,
      body: { answer: 2 }, elapsedMs: 1, mismatches: [], absent: [], pass: true }],
    passed: 1, total: 1, complete: true,
  });
});
