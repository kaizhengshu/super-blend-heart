/** Private localhost API. No wildcard CORS for personal data. */
import { readPersonalState, patchProfile, patchSettings, addMemory, patchMemory, addCommitment, patchCommitment, deletePersonalItem, markInboxRead, resetPersonalData, personalError } from './store.mjs';
import { personalSnapshot, personalTick, personalRuntimeBusy, cancelPersonalRuntime } from './runtime.mjs';
import { getToolbox, executeToolbox } from './toolbox/index.mjs';
import { readPreferences, savePreferences } from './preferences.mjs';

const prefix = '/api/v1/agent/personal';
function send(res, status, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(body));
}
export function checkPersonalRequest(req) {
  const address = req.socket?.remoteAddress;
  if (address && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)) throw personalError('个人助手仅允许本机访问。', 403);
  const host = new URL(`http://${req.headers.host || 'localhost'}`);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host.hostname)) throw personalError('个人助手请求来源无效。', 403);
  if (req.headers.origin) {
    let origin;
    try { origin = new URL(req.headers.origin); } catch { throw personalError('个人助手请求来源无效。', 403); }
    const development = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174'];
    if ((origin.host !== host.host && !development.includes(origin.origin)) || !['http:', 'https:'].includes(origin.protocol)) throw personalError('个人助手拒绝跨站请求。', 403);
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') throw personalError('个人助手拒绝跨站请求。', 403);
}
async function readJson(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw personalError('请使用 application/json。', 415);
  let size = 0, chunks = [];
  for await (const chunk of req) { size += chunk.length; if (size > 40000) throw personalError('请求内容超过上限。', 413); chunks.push(chunk); }
  try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
  catch { throw personalError('请求 JSON 格式无效。'); }
}
export async function handlePersonalRoute(root, req, res, pathname) {
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return false;
  try {
    checkPersonalRequest(req);
    const route = pathname.slice(prefix.length) || '/';
    if (req.method === 'GET' && route === '/preferences') { send(res, 200, readPreferences(root)); return true; }
    if (req.method === 'GET' && route === '/toolbox') { send(res, 200, getToolbox()); return true; }
    if (req.method === 'GET' && route === '/') { send(res, 200, personalSnapshot(root)); return true; }
    if (req.method === 'GET' && route === '/export') { send(res, 200, readPersonalState(root), { 'Content-Disposition': 'attachment; filename="rongrong-personal.json"' }); return true; }
    const input = ['POST', 'PATCH', 'DELETE'].includes(req.method) ? await readJson(req) : {};
    if (req.method === 'PATCH' && route === '/preferences') { send(res, 200, savePreferences(root,input)); return true; }
    const tool = /^\/toolbox\/([a-z][a-z0-9-]*)$/.exec(route);
    if (tool && req.method === 'POST') { send(res, 200, executeToolbox(root, tool[1], input)); return true; }
    if (req.method === 'PATCH' && route === '/profile') patchProfile(root, input);
    else if (req.method === 'PATCH' && route === '/settings') { patchSettings(root, input); if (input.enabled === false) cancelPersonalRuntime(root); }
    else if (req.method === 'POST' && route === '/memories') { send(res, 201, addMemory(root, input)); return true; }
    else if (req.method === 'POST' && route === '/commitments') { send(res, 201, addCommitment(root, input)); return true; }
    else if (req.method === 'POST' && route === '/tick') {
      const busy = personalRuntimeBusy(root);
      if (!busy) personalTick(root).catch(() => { /* State reads fail closed; GET reports storage errors. */ });
      send(res, busy ? 200 : 202, { accepted: !busy, busy }); return true;
    }
    else if (req.method === 'DELETE' && route === '/data') { if (input.confirm !== 'DELETE') throw personalError('请明确确认清空个人数据。'); cancelPersonalRuntime(root); resetPersonalData(root); }
    else {
      const match = /^\/(memories|commitments|inbox)\/([\w-]+)(\/read)?$/.exec(route);
      if (!match) { send(res, 404, { error: 'not_found' }); return true; }
      const [, field, id, read] = match;
      if (req.method === 'DELETE' && !read) { const state = deletePersonalItem(root, field, id); if (field === 'commitments' && state.runtime.activeId === id) cancelPersonalRuntime(root); }
      else if (req.method === 'POST' && field === 'inbox' && read === '/read') markInboxRead(root, id);
      else if (req.method === 'PATCH' && field === 'memories' && !read) patchMemory(root, id, input);
      else if (req.method === 'PATCH' && field === 'commitments' && !read) { const state = patchCommitment(root, id, input); if (state.runtime.activeId === id) cancelPersonalRuntime(root); }
      else { send(res, 405, { error: 'method_not_allowed' }); return true; }
    }
    send(res, 200, personalSnapshot(root));
  } catch (error) { send(res, error.status || 500, { error: 'personal_error', message: error.status ? error.message : '个人助手处理失败，原数据已保留。' }); }
  return true;
}
