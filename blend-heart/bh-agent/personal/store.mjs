/** Personal data boundary: synchronous transactions, atomic replace, fail closed on corruption. */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ensureRongrongUserData } from './user-storage.mjs';

export const DEFAULT_SETTINGS = Object.freeze({ enabled: true, proactive: true, timeZone: 'Asia/Shanghai', morningTime: '08:30', eveningTime: '20:30', quietStart: '23:00', quietEnd: '07:00', nightStart: '18:00', nightEnd: '09:00', maxModelRunsPerDay: 8 });
const memoryCategories = ['preference', 'fact', 'goal'];
export function personalError(message, status = 400) { return Object.assign(new Error(message), { status }); }
export function personalDir(root) {
  return path.join(ensureRongrongUserData(root), 'personal');
}
export function emptyPersonalState() {
  return { version: 1, revision: 0, epoch: randomUUID(), profile: { name: '', bio: '' }, settings: { ...DEFAULT_SETTINGS }, memories: [], commitments: [], inbox: [], jobs: {}, runtime: { status: 'idle', lastTickAt: null, lastSuccessAt: null, lastError: '', activeId: null, nextRetryAt: null } };
}
function isObject(x) { return x && typeof x === 'object' && !Array.isArray(x); }
function validateState(state) {
  if (!isObject(state) || state.version !== 1 || !Number.isInteger(state.revision) || typeof state.epoch !== 'string' || !isObject(state.profile) || !isObject(state.settings) || !isObject(state.jobs) || !isObject(state.runtime) || !['memories', 'commitments', 'inbox'].every(k => Array.isArray(state[k]))) throw personalError('个人数据文件格式无效，已停止写入，请从导出或备份恢复。', 503);
  if (!state.memories.every(x => isObject(x) && typeof x.id === 'string' && typeof x.text === 'string') || !state.commitments.every(x => isObject(x) && typeof x.id === 'string' && typeof x.title === 'string' && Number.isFinite(Date.parse(x.dueAt))) || !state.inbox.every(x => isObject(x) && typeof x.id === 'string' && typeof x.body === 'string')) throw personalError('个人数据条目损坏，已停止写入。', 503);
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (typeof state.settings[key] !== typeof value || (typeof value === 'string' && key !== 'timeZone' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(state.settings[key]))) throw personalError('个人设置数据损坏，已停止写入。', 503);
  }
  if (state.settings.timeZone !== 'Asia/Shanghai' || !Number.isInteger(state.settings.maxModelRunsPerDay) || state.settings.maxModelRunsPerDay < 1 || state.settings.maxModelRunsPerDay > 24) throw personalError('个人设置数据损坏，已停止写入。', 503);
  return state;
}
export function readPersonalState(root) {
  try {
    const file = path.join(personalDir(root), 'state.json');
    const stat = fs.statSync(file);
    if (stat.size > 8 * 1024 * 1024) throw personalError('个人数据文件超过读取上限，已停止写入。', 503);
    return validateState(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return emptyPersonalState();
    if (error.status) throw error;
    throw personalError('无法读取个人数据，已保留原文件并停止写入。', 503);
  }
}
function acquireWriteLock(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'write.lock');
  try {
    if (fs.existsSync(file)) {
      let owner;
      try { owner = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* Incomplete lock: never overwrite while potentially active. */ }
      if (!owner && Date.now() - fs.statSync(file).mtimeMs > 60000) fs.rmSync(file);
      if (owner?.pid) { let live = true; try { process.kill(owner.pid, 0); } catch (error) { if (error.code === 'ESRCH') live = false; } if (!live) fs.rmSync(file); }
    }
    const fd = fs.openSync(file, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid }));
    return { file, fd };
  }
  catch (error) { throw personalError(error.code === 'EEXIST' ? '个人数据正在保存，请重试。' : '个人数据目录不可写。', 503); }
}
export function updatePersonalState(root, mutate) {
  const dir = personalDir(root);
  const lock = acquireWriteLock(dir);
  const tmp = path.join(dir, `state.${randomUUID()}.tmp`);
  try {
    const state = readPersonalState(root);
    mutate(state);
    state.revision += 1;
    validateState(state);
    const file = path.join(dir, 'state.json');
    // Keep the newest results within a byte budget; character limits alone undercount Chinese text.
    let inboxBytes = state.inbox.reduce((sum, item) => sum + Buffer.byteLength(JSON.stringify(item)), 0);
    while (inboxBytes > 4 * 1024 * 1024 && state.inbox.length > 1) inboxBytes -= Buffer.byteLength(JSON.stringify(state.inbox.pop()));
    const encoded = `${JSON.stringify(state, null, 2)}\n`;
    if (Buffer.byteLength(encoded) > 8 * 1024 * 1024) throw personalError('个人数据超过存储上限，请先导出并整理旧内容。', 503);
    fs.writeFileSync(tmp, encoded, { mode: 0o600 });
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dir, 'state.backup.json'));
    fs.renameSync(tmp, file);
    return state;
  } finally { fs.rmSync(tmp, { force: true }); fs.closeSync(lock.fd); fs.rmSync(lock.file, { force: true }); }
}
function payloadObject(value) { if (!isObject(value)) throw personalError('请求内容必须是对象。'); return value; }
function text(value, label, max, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) throw personalError(`${label}须为${allowEmpty ? '不超过' : '1—'}${max}字的文本。`);
  return value.trim();
}
function enumeration(value, values, label) { if (!values.includes(value)) throw personalError(`${label}无效。`); return value; }
function find(state, field, id) { const item = state[field].find(x => x.id === id); if (!item) throw personalError('条目不存在。', 404); return item; }
export function patchProfile(root, input) {
  const value = payloadObject(input);
  return updatePersonalState(root, state => { if ('name' in value) state.profile.name = text(value.name, '称呼', 40, true); if ('bio' in value) state.profile.bio = text(value.bio, '自我介绍', 2000, true); });
}
export function patchSettings(root, input) {
  const value = payloadObject(input);
  return updatePersonalState(root, state => {
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (!(key in value)) continue;
      if (['enabled', 'proactive'].includes(key)) { if (typeof value[key] !== 'boolean') throw personalError('开关值须为布尔值。'); }
      else if (key === 'timeZone') { if (value[key] !== 'Asia/Shanghai') throw personalError('当前支持 Asia/Shanghai 时区。'); }
      else if (key === 'maxModelRunsPerDay') { if (!Number.isInteger(value[key]) || value[key] < 1 || value[key] > 24) throw personalError('每日模型次数须为 1—24 的整数。'); }
      else if (typeof value[key] !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value[key])) throw personalError('时间须使用 HH:mm 格式。');
      state.settings[key] = value[key];
    }
    if (state.settings.nightStart === state.settings.nightEnd) throw personalError('充裕时段的起止时间不能相同。');
    if ('maxModelRunsPerDay' in value && state.runtime.lastError?.startsWith('今日模型调用次数已达上限')) Object.assign(state.runtime, { status: 'idle', lastError: '', nextRetryAt: null });
    if (!state.settings.enabled) state.runtime.status = 'paused';
    else if (state.runtime.status === 'paused') state.runtime.status = 'idle';
  });
}
export function addMemory(root, input) {
  const value = payloadObject(input);
  const body = text(value.text, '记忆', 2000);
  const category = enumeration(value.category ?? 'fact', memoryCategories, '记忆类型');
  let item;
  updatePersonalState(root, state => {
    item = state.memories.find(x => x.text === body && x.category === category);
    if (item) return;
    if (state.memories.length >= 200) throw personalError('最多保留 200 条记忆，请先整理旧记忆。');
    const at = new Date().toISOString();
    item = { id: randomUUID(), text: body, category, createdAt: at, updatedAt: at };
    state.memories.unshift(item);
  });
  return item;
}
export function patchMemory(root, id, input) {
  const value = payloadObject(input);
  return updatePersonalState(root, state => { const item = find(state, 'memories', id); if ('text' in value) item.text = text(value.text, '记忆', 2000); if ('category' in value) item.category = enumeration(value.category, memoryCategories, '记忆类型'); item.updatedAt = new Date().toISOString(); });
}
function commitmentInput(value, partial = false) {
  payloadObject(value); const out = {};
  if (!partial || 'title' in value) out.title = text(value.title, '事项名称', 160);
  if (!partial || 'kind' in value) out.kind = enumeration(value.kind ?? 'reminder', ['reminder', 'research'], '事项类型');
  if (!partial || 'instruction' in value) out.instruction = text(value.instruction ?? '', '委托说明', 6000, true);
  if (!partial || 'repeat' in value) out.repeat = enumeration(value.repeat ?? 'none', ['none', 'daily', 'weekly'], '重复方式');
  if (!partial || 'dueAt' in value) {
    if (typeof value.dueAt !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(value.dueAt) || !Number.isFinite(Date.parse(value.dueAt))) throw personalError('请提供含时区的有效执行时间。');
    out.dueAt = new Date(value.dueAt).toISOString();
  }
  if ('status' in value) out.status = enumeration(value.status, ['active', 'paused', 'done'], '事项状态');
  return out;
}
export function addCommitment(root, input) {
  const fields = commitmentInput(input); let item;
  updatePersonalState(root, state => {
    if (state.commitments.length >= 100) throw personalError('最多保留 100 项委托，请先整理旧事项。');
    const at = new Date().toISOString();
    item = { id: randomUUID(), ...fields, status: fields.status || 'active', createdAt: at, updatedAt: at, lastRunAt: null, lastError: '', nextRetryAt: null, attempts: 0 };
    state.commitments.unshift(item);
  }); return item;
}
export function patchCommitment(root, id, input) {
  const fields = commitmentInput(input, true);
  return updatePersonalState(root, state => { const item = find(state, 'commitments', id); Object.assign(item, fields, { updatedAt: new Date().toISOString(), nextRetryAt: null, lastError: '', attempts: 0 }); if ('dueAt' in fields || 'instruction' in fields || 'status' in fields || 'kind' in fields) item.runToken = null; });
}
export function deletePersonalItem(root, field, id) {
  if (!['memories', 'commitments', 'inbox'].includes(field)) throw personalError('集合无效。');
  return updatePersonalState(root, state => { find(state, field, id); state[field] = state[field].filter(x => x.id !== id); });
}
export function markInboxRead(root, id) { return updatePersonalState(root, state => { find(state, 'inbox', id).readAt = new Date().toISOString(); }); }
export function appendInbox(state, input) {
  const item = { id: randomUUID(), readAt: null, createdAt: new Date().toISOString(), silent: false, ...input };
  state.inbox.unshift(item); state.inbox = state.inbox.slice(0, 200); return item;
}
export function resetPersonalData(root) {
  const state = updatePersonalState(root, current => {
    const blank = emptyPersonalState(); blank.settings.enabled = false; blank.runtime.status = 'paused';
    // Retain only the safety pointer until a potentially accepted model turn is confirmed stopped.
    if ((current.runtime.status === 'running' || current.runtime.recoveryPending) && current.runtime.lastSessionId && current.runtime.activeBase) Object.assign(blank.runtime, { recoveryPending: true, lastSessionId: current.runtime.lastSessionId, activeBase: current.runtime.activeBase });
    Object.keys(current).forEach(k => delete current[k]); Object.assign(current, blank);
  });
  fs.rmSync(path.join(personalDir(root), 'state.backup.json'), { force: true });
  return state;
}
