/** Isolated minute loop: deterministic reminders + bounded, idempotent overnight model work. */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { personalDir, readPersonalState, updatePersonalState, appendInbox } from './store.mjs';
import { personalPolicy, localClock, briefDue, nextDue, retryAt } from './policy.mjs';
import { runPersonalModel, abortPersonalSession } from './model.mjs';

const active = new Map();
const instances = new Map();
function lease(root) {
  const dir = personalDir(root); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'runtime.lock');
  if (fs.existsSync(file)) {
    let owner; try { owner = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { if (Date.now() - fs.statSync(file).mtimeMs <= 300000) return null; fs.rmSync(file); }
    if (!owner) return lease(root);
    let live = true; try { process.kill(owner.pid, 0); } catch (error) { if (error.code === 'ESRCH') live = false; }
    if (live) return null;
    fs.rmSync(file, { force: true });
  }
  try { const fd = fs.openSync(file, 'wx'); fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() })); return () => { fs.closeSync(fd); fs.rmSync(file, { force: true }); }; }
  catch (error) { if (error.code === 'EEXIST') return null; throw error; }
}
function finishCommitment(item, now) {
  const next = nextDue(item.dueAt, item.repeat, now);
  if (next) item.dueAt = next; else item.status = 'done';
  Object.assign(item, { lastRunAt: now.toISOString(), updatedAt: now.toISOString(), nextRetryAt: null, attempts: 0, lastError: '', runToken: null });
}
export function cancelPersonalRuntime(root) { active.get(root)?.abort(new Error('个人助手已暂停或清空，停止本轮后台任务。')); }
export function personalRuntimeBusy(root) { return active.has(root); }
export function personalSnapshot(root, now = new Date()) {
  const state = readPersonalState(root);
  return { ...state, runtime: { ...state.runtime, modelRunsToday: state.jobs[`usage:${localClock(now).date}`]?.attempts || 0, modelRunLimit: state.settings.maxModelRunsPerDay }, policy: personalPolicy(state.settings, now) };
}
export async function personalTick(root, { now = new Date(), model = runPersonalModel, abortSession = abortPersonalSession } = {}) {
  if (active.has(root)) return { accepted: false, busy: true };
  const release = lease(root);
  if (!release) return { accepted: false, busy: true };
  const controller = new AbortController(); active.set(root, controller);
  try {
    let state = readPersonalState(root);
    // After an API process restart a model session may still be working: stop it first.
    if (state.runtime.status === 'running' || state.runtime.recoveryPending) {
      if (state.runtime.recoveryPending && Date.parse(state.runtime.nextRetryAt) > now) return { accepted: true, backingOff: true };
      const stopped = await abortSession(state.runtime.activeBase, state.runtime.lastSessionId);
      if (!stopped) {
        updatePersonalState(root, current => Object.assign(current.runtime, { status: 'blocked', recoveryPending: true, lastError: '尚未确认上一次个人工作会话已停止，稍后重试恢复。', nextRetryAt: retryAt(1, now) }));
        return { accepted: true, recoveryPending: true };
      }
      state = updatePersonalState(root, current => {
        const message = '上一次个人任务因服务重启中断，将退避后重试。';
        for (const item of current.commitments.filter(x => x.runToken)) { item.runToken = null; item.lastError = message; item.nextRetryAt = retryAt(item.attempts || 1, now); }
        for (const job of Object.values(current.jobs).filter(x => x.status === 'running')) { job.status = 'blocked'; job.lastError = message; job.nextRetryAt = retryAt(job.attempts || 1, now); }
        Object.assign(current.runtime, { status: 'blocked', recoveryPending: false, activeId: null, lastSessionId: null, activeBase: null, lastError: message, nextRetryAt: retryAt(1, now) });
      });
    }
    const policy = personalPolicy(state.settings, now);
    if (!state.settings.enabled) {
      if (state.runtime.status !== 'paused') updatePersonalState(root, current => { current.runtime.status = 'paused'; });
      return { accepted: true, paused: true };
    }
    // Reminder delivery and recurrence update are one transaction, so a restart cannot redeliver.
    state = updatePersonalState(root, current => {
      current.runtime.lastTickAt = now.toISOString();
      for (const item of current.commitments) {
        if (item.kind !== 'reminder' || item.status !== 'active' || Date.parse(item.dueAt) > now || policy.quiet) continue;
        appendInbox(current, { kind: 'reminder', title: item.title, body: item.instruction || item.title, commitmentId: item.id, createdAt: now.toISOString() });
        finishCommitment(item, now);
      }
      // Bound idempotency keys and accounting history to recent dates.
      const cutoff = new Date(now.getTime() - 14 * 86400000).toISOString().slice(0, 10);
      for (const key of Object.keys(current.jobs)) if (key.slice(-10) < cutoff) delete current.jobs[key];
    });
    if (!policy.inNightWindow) return { accepted: true, waitingForWindow: true };
    if (state.runtime.nextRetryAt && Date.parse(state.runtime.nextRetryAt) > now) return { accepted: true, backingOff: true };
    const date = localClock(now).date;
    const accounting = state.jobs[`usage:${date}`] || { attempts: 0 };
    if (accounting.attempts >= state.settings.maxModelRunsPerDay) {
      updatePersonalState(root, current => Object.assign(current.runtime, { status: 'blocked', lastError: '今日模型调用次数已达上限，明天自动继续；提醒照常检查。', nextRetryAt: new Date(new Date(`${date}T00:00:00+08:00`).getTime() + 86400000).toISOString() }));
      return { accepted: true, budgetReached: true };
    }
    const item = state.commitments.find(x => x.kind === 'research' && x.status === 'active' && Date.parse(x.dueAt) <= now && (!x.nextRetryAt || Date.parse(x.nextRetryAt) <= now));
    const brief = !item && !policy.quiet ? briefDue(state, now) : null;
    if (!item && !brief) return { accepted: true, idle: true };
    const key = item ? `commitment:${item.id}:${item.dueAt}` : brief.key;
    const token = randomUUID(), epoch = state.epoch;
    const work = item ? { ...item } : { kind: brief.kind, title: brief.kind === 'morning' ? '早安，今天慢慢来' : '今晚，收好这一天' };
    state = updatePersonalState(root, current => {
      current.jobs[`usage:${date}`] = { attempts: accounting.attempts + 1 };
      if (item) { const target = current.commitments.find(x => x.id === item.id); target.runToken = token; target.attempts = (target.attempts || 0) + 1; }
      else current.jobs[key] = { status: 'running', attempts: (current.jobs[key]?.attempts || 0) + 1, token };
      Object.assign(current.runtime, { status: 'running', activeId: item?.id || key, lastError: '', nextRetryAt: null, lastSessionId: null, activeBase: null });
    });
    try {
      const result = await model(root, state, work, { signal: controller.signal, onSession: ({ sessionId, base }) => updatePersonalState(root, current => { if (current.epoch === epoch) Object.assign(current.runtime, { lastSessionId: sessionId, activeBase: base }); }) });
      if (controller.signal.aborted) throw controller.signal.reason;
      updatePersonalState(root, current => {
        if (current.epoch !== epoch || !current.settings.enabled) return;
        const target = item && current.commitments.find(x => x.id === item.id);
        if (item && (!target || target.status !== 'active' || target.runToken !== token)) { Object.assign(current.runtime, { status: 'idle', activeId: null }); return; }
        appendInbox(current, { kind: work.kind, title: work.title, body: result.body, sessionId: result.sessionId || null, commitmentId: item?.id || null, silent: policy.quiet, createdAt: now.toISOString() });
        if (item) finishCommitment(target, now); else current.jobs[key] = { status: 'done', at: now.toISOString() };
        Object.assign(current.runtime, { status: 'idle', activeId: null, lastSuccessAt: now.toISOString(), lastError: '', nextRetryAt: null });
      });
      return { accepted: true, completed: true };
    } catch (error) {
      const message = String(error?.message || error).slice(0, 600);
      updatePersonalState(root, current => {
        if (current.epoch !== epoch) return;
        let attempts = 1;
        if (item) { const target = current.commitments.find(x => x.id === item.id); if (target?.runToken === token) { attempts = target.attempts; Object.assign(target, { runToken: null, lastError: message, nextRetryAt: retryAt(attempts, now) }); } }
        else { attempts = current.jobs[key]?.attempts || 1; current.jobs[key] = { status: 'blocked', attempts, lastError: message, nextRetryAt: retryAt(attempts, now) }; }
        Object.assign(current.runtime, { status: current.settings.enabled ? 'blocked' : 'paused', recoveryPending: error?.code === 'cancel_unconfirmed', activeId: null, lastError: message, nextRetryAt: retryAt(attempts, now) });
      });
      return { accepted: true, blocked: true, error: message };
    }
  } finally { active.delete(root); release(); }
}
export function startPersonalRuntime(root, { intervalMs = 60000, log = () => {} } = {}) {
  if (instances.has(root)) return instances.get(root);
  const run = () => personalTick(root).catch(error => log(String(error?.message || error)));
  const first = setTimeout(run, 5000); first.unref?.();
  const timer = setInterval(run, intervalMs); timer.unref?.();
  const stop = () => { clearTimeout(first); clearInterval(timer); cancelPersonalRuntime(root); instances.delete(root); };
  instances.set(root, stop); return stop;
}
