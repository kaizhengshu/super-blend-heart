import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const reply = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw new Error('request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function startQA({ project, openapi }) {
  const suiteId = randomUUID();
  const stored = new Map();
  const mapCases = new Map(project.cases.map(item => [item.id, item]));
  if (mapCases.size !== project.cases.length) throw new Error('duplicate QA case IDs');
  const operation = openapi.paths[project.path]?.post;
  if (openapi.openapi !== '3.1.0' || operation?.operationId !== project.operation) {
    throw new Error('测试环境 OpenAPI 未发现预期业务接口');
  }
  const missingStatus = project.cases.find(item => !Object.hasOwn(operation.responses, item.status));
  if (missingStatus) throw new Error('测试环境 OpenAPI 缺少用例响应类型：' + missingStatus.id);

  const server = createServer(async (req, res) => {
    const base = '/v1/suites/' + suiteId;
    if (req.url === base + '/discovery' && req.method === 'GET') {
      return reply(res, 200, { project: project.id, endpoint: project.path, method: 'POST', operation });
    }
    if (req.url === base + '/cases' && req.method === 'GET') {
      return reply(res, 200, { project: project.id, endpoint: project.path, cases: [...mapCases.values()] });
    }
    if (req.url === base + '/cases' && req.method === 'POST') {
      try {
        const entry = await readJson(req);
        if (!entry || typeof entry.id !== 'string' || !/^[A-Z0-9-]{1,40}$/.test(entry.id) ||
            typeof entry.title !== 'string' || !entry.title.trim() || entry.title.length > 200 ||
            !Number.isInteger(entry.status) || !Object.hasOwn(operation.responses, entry.status) ||
            !entry.body || typeof entry.body !== 'object' || Array.isArray(entry.body) ||
            !entry.expected || typeof entry.expected !== 'object' || Array.isArray(entry.expected) ||
            Object.keys(entry.expected).length === 0) {
          return reply(res, 422, { error: 'invalid case or undeclared response' });
        }
        if (mapCases.has(entry.id) || stored.size > 0) {
          return reply(res, 409, { error: 'duplicate case or suite already started' });
        }
        mapCases.set(entry.id, entry);
        return reply(res, 201, entry);
      } catch (error) {
        return reply(res, 400, { error: error.message });
      }
    }
    if (req.url === base + '/results' && req.method === 'GET') {
      const results = [...stored.values()];
      return reply(res, 200, { results, passed: results.filter(x => x.pass).length,
        total: mapCases.size, complete: stored.size === mapCases.size });
    }
    if (req.url === base + '/results' && req.method === 'POST') {
      try {
        const { id, status, body, elapsedMs } = await readJson(req);
        const item = mapCases.get(id);
        if (!item || stored.has(id) || !Number.isInteger(status) || !Number.isFinite(elapsedMs) ||
            elapsedMs < 0 || !body || typeof body !== 'object') {
          return reply(res, 422, { error: 'invalid or duplicate result' });
        }
        const mismatches = Object.keys(item.expected).filter(k => body[k] !== item.expected[k]);
        const absent = status === 200 ? project.successFields.filter(k => !Object.hasOwn(body, k)) : [];
        const result = { id, title: item.title, expectedStatus: item.status, expected: item.expected, status, body,
          elapsedMs, mismatches, absent, pass: item.status === status && mismatches.length === 0 && absent.length === 0 };
        stored.set(id, result);
        return reply(res, 201, result);
      } catch (error) {
        return reply(res, 400, { error: error.message });
      }
    }
    return reply(res, 404, { error: 'not found' });
  });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const base = `http://127.0.0.1:${server.address().port}/v1/suites/${suiteId}`;
  return { base, suiteId, close: () => new Promise(resolve => server.close(resolve)) };
}
