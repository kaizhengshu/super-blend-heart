import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import * as domain from './domain.mjs';

const spec = JSON.parse(readFileSync(new URL('./service.json', import.meta.url), 'utf8'));
const build = process.env.LAB_BUILD_SHA || 'source';
const environment = process.env.LAB_ENV || 'development';
const errorResponses = Object.fromEntries(spec.responses.map(status =>
  [String(status), { description: status === 200 ? '成功' : '业务拒绝' }]));
const schema = {
  openapi: '3.1.0', info: { title: spec.name, version: '1.0.0' },
  paths: { [spec.path]: { post: { operationId: spec.operation,
    requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
    responses: errorResponses } } },
};

function json(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  const mediaType = String(request.headers['content-type']).split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw Object.assign(new Error('JSON required'), { status: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const item of request.iterator({ destroyOnReturn: false })) {
    size += item.length;
    if (size > 16384) {
      request.resume();
      throw Object.assign(new Error('Body too large'), { status: 413 });
    }
    chunks.push(item);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (request, response) => {
  if (request.url === '/healthz' && request.method === 'GET') {
    return json(response, 200, { ready: true, project: spec.id, environment, build });
  }
  if (request.url === '/openapi.json' && request.method === 'GET') return json(response, 200, schema);
  if (request.url !== spec.path || request.method !== 'POST') return json(response, 404, { code: 'NOT_FOUND' });
  let body;
  try { body = await readJson(request); }
  catch (error) {
    return json(response, error.status ?? 400, { code: error.status === 415 ? 'JSON_REQUIRED' :
      error.status === 413 ? 'BODY_TOO_LARGE' : 'INVALID_JSON' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json(response, 400, { code: 'INVALID_JSON' });
  try {
    const { status, ...record } = domain[spec.operation](body);
    return json(response, status, record);
  } catch {
    return json(response, 500, { code: 'UNEXPECTED_ERROR' });
  }
});
server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
  console.log(JSON.stringify({ url: 'http://127.0.0.1:' + server.address().port, build, environment }));
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
