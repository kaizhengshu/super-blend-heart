/**
 * MissionEngine 薄引擎（自研）：确定性 tick，节点 = 普通 BH job，Pack 在节点内执行。
 * 语义：依赖/准入/时间窗/人工审批/跳过/回退/循环/跨节点记忆/验收/进出提示词/提问权限/卡点自动跳过。
 */
import { inWindow, windowLabel } from "./time.js";
import { buildPrompt } from "./port.js";
import { parseCommand } from "./channel.js";

export const NODE_KINDS = ["workflow", "prompt", "script", "gate", "loop"];
const SKIP_DONE = new Set(["done", "skipped_manual", "skipped_stuck"]);
const TERMINAL = { succeeded: true, failed: true, cancelled: true };

let seq = 0;
const uid = (p = "m") => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

export function validatePlan(plan) {
  const errors = [];
  if (!plan || !Array.isArray(plan.nodes) || !plan.nodes.length) {
    return { ok: false, errors: ["plan.nodes 不能为空"] };
  }
  const ids = new Set();
  for (const n of plan.nodes) {
    if (!n.id) { errors.push("节点缺 id"); continue; }
    if (ids.has(n.id)) { errors.push("节点 id 重复: " + n.id); continue; }
    ids.add(n.id);
    if (n.kind && !NODE_KINDS.includes(n.kind)) errors.push(`${n.id} kind 非法: ${n.kind}`);
  }
  for (const n of plan.nodes) {
    for (const d of n.depends || []) {
      if (!ids.has(d)) errors.push(`${n.id} 依赖不存在: ${d}`);
    }
  }
  // 环检测
  const seen = new Set(), stack = new Set();
  const dfs = (id) => {
    if (stack.has(id)) return true;
    if (seen.has(id)) return false;
    stack.add(id);
    const n = plan.nodes.find((x) => x.id === id);
    for (const d of n?.depends || []) if (dfs(d)) return true;
    stack.delete(id);
    seen.add(id);
    return false;
  };
  for (const n of plan.nodes) if (dfs(n.id)) { errors.push("DAG 存在环"); break; }
  return { ok: errors.length === 0, errors };
}

function nodeMap(plan) {
  const m = {};
  for (const n of plan.nodes) {
    m[n.id] = {
      ...n,
      depends: n.depends || [],
      attempt: 1,
      status: (n.dispatchAt ?? 0) > 0 ? "scheduled" : "pending",
      progress: 0,
      startedAt: null,
      finishedAt: null,
      stuckMs: 0,
      iterations: 0,
      report: null,
      skippedReason: null,
      recovered: false,
      configRev: 1,
      audit: [],
      chat: [],
      instructions: [],
    };
  }
  return m;
}

export function createMission(plan, opts = {}) {
  const v = validatePlan(plan);
  if (!v.ok) throw new Error("plan 非法: " + v.errors.join("; "));
  return new Mission(plan, opts);
}

export class Mission {
  constructor(plan, opts = {}) {
    this.id = opts.id || uid();
    this.plan = JSON.parse(JSON.stringify(plan));
    this.opts = Object.assign({
      autoApprove: false,
      maxParallel: plan.maxParallel || 2,
      minPerMs: 0.001,          // 1 模拟分钟 = 1000ms（测试可调）
      port: null,
      facts: {},                // 准入事实（真实实现由 BhPort 提供）
      persist: false,
      onStuck: "ask",           // ask | autoSkip
      mode: "sim",              // sim（引擎推进进度）| console（进度由 run 结果驱动）
    }, opts);
    this.port = this.opts.port || null;
    this.nodes = nodeMap(this.plan);
    this.status = "draft";
    this.events = [];
    this.attentions = [];
    this.memory = Object.assign({}, plan.memory || {});
    this.tokens = 0;
    this.elapsedMs = 0;
    this.clockMin = 0;
    this.final = null;
  }

  emit(kind, nodeId, msg, extra = {}) {
    const e = { i: this.events.length + 1, at: this.elapsedMs, clock: Math.round(this.clockMin), kind, nodeId, msg, ...extra };
    this.events.push(e);
    if (this.opts.persist && this.opts.persistEvents) this.opts.persistEvents(this.id, e);
    return e;
  }

  start() {
    if (this.status === "draft") {
      this.status = "running";
      this.emit("mission", null, `Mission ${this.id} 准入，开始调度（${this.plan.nodes.length} 个节点）`);
    }
    return this;
  }

  depsDone(id) {
    const n = this.nodes[id];
    return (n.depends || []).every((d) => SKIP_DONE.has(this.nodes[d].status));
  }

  inWindowNow(id, now) {
    const win = this.nodes[id].timeWindow || this.plan.defaultWindow;
    return inWindow(win, now);
  }

  admissionOk(id) {
    const n = this.nodes[id];
    if (!this.port || !this.port.checkAdmission) return { ok: true, missing: [] };
    const depStatus = {};
    for (const [k, v] of Object.entries(this.nodes)) depStatus[k] = v.status;
    return this.port.checkAdmission(n, { facts: this.opts.facts, depStatus });
  }

  runningCount() {
    return Object.values(this.nodes).filter((n) => n.status === "running").length;
  }

  /** 主循环：dtMs 为真实毫秒；now 注入用于时间窗测试 */
  tick(dtMs = 1000, now = new Date()) {
    if (this.status === "paused" || TERMINAL[this.status]) return this;
    this.elapsedMs += dtMs;
    this.clockMin += dtMs * this.opts.minPerMs;

    // 0) 到点：scheduled -> pending / waiting_window
    for (const n of Object.values(this.nodes)) {
      if (n.status === "scheduled" && this.clockMin >= (n.dispatchAt ?? 0)) {
        if (!this.inWindowNow(n.id, now)) { n.status = "waiting_window"; this.emit("window", n.id, "等待可执行时间段 " + windowLabel(n.timeWindow || this.plan.defaultWindow)); }
        else { n.status = "pending"; this.emit("due", n.id, "到点 " + n.dispatchAt + "，检查依赖与准入"); }
      }
      if (n.status === "waiting_window" && this.inWindowNow(n.id, now)) {
        n.status = "pending";
        this.emit("window", n.id, "进入可执行时间段，转为待派工");
      }
    }

    // 1) 闸门
    for (const n of Object.values(this.nodes)) {
      if (n.kind === "gate" && n.status === "pending" && this.depsDone(n.id)) {
        if (this.opts.autoApprove) { n.status = "done"; this.emit("gate", n.id, "闸门自动通过"); }
        else { n.status = "awaiting"; this.attentions.push({ nodeId: n.id, kind: "gate", question: n.gate?.question || "是否继续？", options: n.gate?.options || ["通过", "驳回"], impact: n.gate?.impact || "" }); this.emit("attention", n.id, "闸门等待人工"); }
      }
    }

    // 2) 派工
    let running = this.runningCount();
    for (const n of Object.values(this.nodes)) {
      if (n.status !== "pending" || n.kind === "gate") continue;
      if (running >= this.opts.maxParallel) break;
      if (!this.depsDone(n.id)) continue;
      if (!this.inWindowNow(n.id, now)) { n.status = "waiting_window"; this.emit("window", n.id, "不在可执行时间段，等待 " + windowLabel(n.timeWindow || this.plan.defaultWindow)); continue; }
      const adm = this.admissionOk(n.id);
      if (!adm.ok) {
        const sig = adm.missing.join("；");
        if (n.lastAdmission !== sig) { n.lastAdmission = sig; this.emit("admission", n.id, "准入不满足：" + sig); }
        continue;
      }
      if (n.attempt > (n.maxAttempts ?? 3)) { n.status = "failed"; this.emit("fail", n.id, "超过重试上限"); continue; }
      n.status = "running";
      n.startedAt = this.elapsedMs;
      n.stuckMs = 0;
      n.progress = Math.max(n.progress, 0.01);
      this.emit("dispatch", n.id, `派工 ${n.pack || "core"}·${n.kind}（第 ${n.attempt} 次）`);
      running++;
    }

    // 3) 推进 / 卡点检测
    const consoleMode = this.opts.mode === "console";
    for (const n of Object.values(this.nodes)) {
      if (n.status !== "running") continue;
      if (consoleMode) continue; // 进度由 applyReport 驱动
      const prev = n.progress;
      const simMs = Math.max(400, n.simMs || 3000);
      n.progress = Math.min(1, n.progress + dtMs / simMs);
      const moved = n.progress - prev > 1e-9;
      if (moved) n.stuckMs = 0;
      else {
        n.stuckMs += dtMs;
        const afterMs = ((n.autoSkipOnStuck?.afterMin) ?? 0) * 60_000;
        if (n.autoSkipOnStuck && afterMs > 0 && n.stuckMs >= afterMs && (n.autoSkipOnStuck.maxSkip ?? 1) > 0) {
          n.status = "skipped_stuck";
          n.skippedReason = "卡点自动跳过";
          this.emit("skip", n.id, "卡点自动跳过（stuck " + Math.round(n.stuckMs / 1000) + "s）");
          continue;
        }
        const stuckAfter = (n.stuckAfterMin ?? 20) * 60_000;
        if (n.stuckMs >= stuckAfter && !this.attentions.some((a) => a.nodeId === n.id && a.kind === "stuck")) {
          if (n.canAsk === "never" || this.opts.onStuck === "autoSkip") {
            n.status = n.autoSkipOnStuck ? "skipped_stuck" : "failed";
            n.skippedReason = "禁止提问且卡点，自动处理";
            this.emit("skip", n.id, "禁提问节点卡点，自动" + n.status);
          } else {
            this.attentions.push({ nodeId: n.id, kind: "stuck", question: `「${n.name || n.id}」没有进展，怎么处理？`, options: ["继续等", "催办", "跳过", "重试", "转人工"], impact: "" });
            this.emit("stuck", n.id, "卡点，等待人工");
          }
        }
      }
      if (n.progress >= 1) this.finishNode(n);
    }

    // 4) Mission 状态
    this.recompute();
    return this;
  }

  finishNode(n) {
    const ctx = { memoryView: JSON.stringify(this.memory), facts: this.opts.facts, instructions: n.instructions };
    const prompt = this.port ? buildPrompt(n, ctx) : "";
    if (n.failOnce && n.attempt === 1 && !n.recovered) {
      n.status = "failed";
      this.emit("fail", n.id, "失败（第一次故意失败，等待重试）");
      return;
    }
    if (n.kind === "loop") {
      const report = this.port ? this.port.runNode(n, { ...ctx, prompt }) : { memory: {} };
      this.mergeMemory(n, report);
      const cond = this.loopTrue(n);
      if (cond && n.iterations + 1 < (n.maxLoops ?? 5)) {
        n.iterations += 1;
        n.progress = 0;
        this.emit("loop", n.id, "循环第 " + n.iterations + " 轮");
        return;
      }
      if (cond) { n.status = "failed"; this.emit("fail", n.id, "循环超过 maxLoops"); return; }
      n.status = "done";
      n.report = report;
      this.finalizeDone(n, report);
      return;
    }
    if (n.approval === "human" && !this.opts.autoApprove) {
      n.status = "awaiting";
      n.progress = 1;
      this.attentions.push({ nodeId: n.id, kind: "approval", question: `「${n.name || n.id}」已完成，是否接受？`, options: ["通过", "驳回"], impact: "通过解锁下游；驳回卡住下游" });
      this.emit("attention", n.id, "等待人工验收");
      return;
    }
    n.status = "done";
    const report = this.port ? this.port.runNode(n, { ...ctx, prompt }) : { status: "success", output: n.name + " 完成", evidence: n.evidence || [], tokens: n.tokens ?? 0, memory: n.reportMemory || {} };
    // 端口回报失败（如 qa-e2e 卡点拦截）→ 节点失败，不掩盖
    if (report && report.status === "failed") {
      n.status = "failed";
      n.report = report;
      this.emit("fail", n.id, "执行回报失败：" + (report.output || ""));
      this.recompute();
      return;
    }
    this.finalizeDone(n, report);
  }

  loopTrue(n) {
    const c = n.loopWhile;
    if (!c) return n.iterations === 0; // 无条件默认执行一次
    const val = this.memory[c.key];
    if (c.op === "!==") return val !== c.value;
    if (c.op === "===") return val === c.value;
    if (c.op === "truthy") return !!val;
    return false;
  }

  mergeMemory(n, report) {
    for (const [k, v] of Object.entries(report?.memory || {})) {
      if ((n.memoryWrite || []).includes(k)) { this.memory[k] = v; this.emit("memory", n.id, "写入记忆 " + k); }
      else this.emit("warn", n.id, "忽略未声明写入的记忆键 " + k);
    }
  }

  finalizeDone(n, report) {
    n.report = report;
    n.finishedAt = this.elapsedMs;
    this.tokens += report.tokens || 0;
    this.mergeMemory(n, report);
    this.emit("done", n.id, `${n.name || n.id} 完成 · ${report.tokens || 0}k tokens${report.evidence?.length ? " · 证据 " + report.evidence.length + " 个" : ""}`);
  }

  /** console 模式：外部（BhPort/控制台）回报 run 结果，驱动节点完成 */
  applyReport(nodeId, report) {
    const n = this.nodes[nodeId];
    if (!n || n.status !== "running") return false;
    n.progress = 1;
    if (report.status === "failed") {
      n.status = "failed";
      this.emit("fail", nodeId, "run 失败：" + (report.output || report.error || ""));
      this.recompute();
      return true;
    }
    if (n.failOnce && n.attempt === 1 && !n.recovered) {
      n.status = "failed";
      this.emit("fail", nodeId, "失败（第一次故意失败，等待重试）");
      this.recompute();
      return true;
    }
    if (n.approval === "human" && !this.opts.autoApprove) {
      n.status = "awaiting";
      this.attentions.push({ nodeId: n.id, kind: "approval", question: `「${n.name || n.id}」已完成，是否接受？`, options: ["通过", "驳回"], impact: "通过解锁下游；驳回卡住下游" });
      this.emit("attention", nodeId, "run 完成，等待人工验收");
      this.recompute();
      return true;
    }
    n.status = "done";
    this.finalizeDone(n, report);
    this.recompute();
    return true;
  }

  recompute() {
    if (TERMINAL[this.status]) return;
    const all = Object.values(this.nodes);
    const done = (s) => SKIP_DONE.has(s);
    if (all.every((n) => done(n.status))) {
      this.status = "succeeded";
      const evidence = all.flatMap((n) => (n.report?.evidence || []));
      this.final = { summary: `${all.length} 个节点全部完成，交付 ${evidence.length} 个产物`, evidence };
      this.emit("mission", null, "收口：" + this.final.summary);
      return;
    }
    if (this.attentions.length) { this.status = "waiting_human"; return; }
    if (all.some((n) => n.status === "failed") && !all.some((n) => ["running", "pending"].includes(n.status))) { this.status = "failed"; return; }
    this.status = "running";
  }

  skip(nodeId, reason) {
    const n = this.nodes[nodeId];
    if (!n || SKIP_DONE.has(n.status)) return false;
    n.status = "skipped_manual";
    n.skippedReason = reason || "人工跳过";
    this.attentions = this.attentions.filter((a) => a.nodeId !== nodeId);
    this.emit("skip", nodeId, "人工跳过" + (reason ? "：" + reason : ""));
    this.recompute();
    return true;
  }

  _resetFrom(nodeId) {
    const kill = new Set([nodeId]);
    const stack = [nodeId];
    while (stack.length) {
      const cur = stack.pop();
      for (const n of Object.values(this.nodes)) {
        if ((n.depends || []).includes(cur) && !kill.has(n.id)) { kill.add(n.id); stack.push(n.id); }
      }
    }
    for (const id of kill) {
      const n = this.nodes[id];
      n.status = (n.dispatchAt ?? 0) > 0 ? "scheduled" : "pending";
      n.progress = 0; n.stuckMs = 0; n.report = null; n.finishedAt = null;
      n.attempt += 1; // 重跑视为新一次尝试
    }
    this.attentions = this.attentions.filter((a) => !kill.has(a.nodeId));
    return kill;
  }

  retry(nodeId) {
    const n = this.nodes[nodeId];
    if (!n || !["failed", "done"].includes(n.status)) return false;
    n.recovered = true;
    const kill = this._resetFrom(nodeId);
    this.status = "running";
    this.emit("retry", nodeId, `重跑 ${nodeId} 及下游 ${kill.size - 1} 个节点（attempt=${n.attempt}）`);
    return true;
  }

  rewind(nodeId) {
    if (!this.nodes[nodeId]) return false;
    const kill = this._resetFrom(nodeId);
    this.status = "running";
    this.emit("rewind", nodeId, `回退到 ${nodeId}，重置 ${kill.size} 个节点（上游保留）`);
    return true;
  }

  approve(nodeId, decision = "通过", note = "") {
    const n = this.nodes[nodeId];
    if (!n || n.status !== "awaiting") return false;
    const att = this.attentions.find((a) => a.nodeId === nodeId);
    this.attentions = this.attentions.filter((a) => a.nodeId !== nodeId);
    if (att?.kind === "approval") {
      n.status = "done";
      const report = this.port ? this.port.runNode(n, { memoryView: JSON.stringify(this.memory) }) : { tokens: n.tokens ?? 0 };
      n.report = report;
      this.tokens += report.tokens || 0;
      this.mergeMemory(n, report);
      this.emit("approve", nodeId, "人工验收通过" + (note ? " · " + note : ""));
    } else {
      n.status = "done";
      this.emit("approve", nodeId, `人工决定：${decision}${note ? " · " + note : ""}`);
    }
    this.recompute();
    return true;
  }

  reject(nodeId, reason) {
    const n = this.nodes[nodeId];
    if (!n || n.status !== "awaiting") return false;
    n.status = "failed";
    this.attentions = this.attentions.filter((a) => a.nodeId !== nodeId);
    this.emit("reject", nodeId, "驳回" + (reason ? "：" + reason : ""));
    this.recompute();
    return true;
  }

  resume() {
    if (this.status !== "paused") return false;
    this.status = "running";
    this.emit("mission", null, "恢复调度");
    return true;
  }

  pause(reason) {
    this.status = "paused";
    this.emit("mission", null, "暂停：" + (reason || "人工"));
    return true;
  }

  cancel(reason) {
    this.status = "cancelled";
    for (const n of Object.values(this.nodes)) {
      if (["running", "pending", "scheduled", "waiting_window"].includes(n.status)) n.status = "cancelled";
    }
    this.attentions = [];
    this.emit("mission", null, "取消：" + (reason || "人工"));
    return true;
  }

  /* ---------- 节点级人工操作：聊天 / 变更 / 恢复 / 命令 ---------- */

  /**
   * 对节点发简易命令（BH 自己的会话层，脱离 OpenCode TUI）：
   * 内置：继续/停止/重试/跳过/状态；其余文本 = 补充指令，并入下次运行【人工指令】。
   */
  nodeCommand(nodeId, text, meta = {}) {
    const n = this.nodes[nodeId];
    if (!n) return { ok: false, error: "节点不存在: " + nodeId };
    const { builtin, instruction } = parseCommand(text);
    if (this.opts.channel && typeof this.opts.channel.sendCommand === "function") {
      this.opts.channel.sendCommand(nodeId, text, meta);
    }
    this.audit(nodeId, "command", text, meta.by || "human");
    this.emit("command", nodeId, text);
    switch (builtin) {
      case "status": {
        const reply = `状态=${n.status} · attempt=${n.attempt} · progress=${Math.round(n.progress * 100)}% · rev=${n.configRev}`;
        this.noteChat(nodeId, { by: "system", message: text, reply });
        return { ok: true, builtin, reply };
      }
      case "continue": {
        if (n.status !== "held") return { ok: false, error: "节点未处于停止状态" };
        n.status = "pending";
        this.attentions = this.attentions.filter((a) => !(a.nodeId === nodeId && a.kind === "held"));
        this.emit("mission", nodeId, "人工指令：继续");
        this.recompute();
        return { ok: true, builtin };
      }
      case "stop": {
        if (!["running", "pending"].includes(n.status)) return { ok: false, error: "当前状态不可停止" };
        n.status = "held";
        this.attentions.push({ nodeId, kind: "held", question: "节点已被停止（人工指令），等待继续/重试/跳过", options: ["继续", "重试", "跳过"], impact: "" });
        this.emit("mission", nodeId, "人工指令：停止");
        this.recompute();
        return { ok: true, builtin };
      }
      case "retry":
        return { ...this.recover(nodeId, "retry", { reason: "人工指令：重试", by: meta.by }), builtin };
      case "skip":
        return { ...this.recover(nodeId, "skip", { reason: "人工指令：跳过", by: meta.by }), builtin };
      default: {
        n.instructions = n.instructions || [];
        n.instructions.push(instruction);
        if (n.instructions.length > 10) n.instructions.shift();
        this.noteChat(nodeId, { by: meta.by || "human", message: instruction, reply: "已接收：并入下一次运行的【人工指令】" });
        return { ok: true, builtin: null, queued: n.instructions.length };
      }
    }
  }

  audit(nodeId, action, detail, by = "human") {
    const n = this.nodes[nodeId];
    if (!n) return;
    n.audit.push({ at: Math.round(this.clockMin), by, action, detail, rev: n.configRev });
    if (n.audit.length > 50) n.audit.shift();
  }

  /** 聊天记录（融融管家回复由调用方注入；引擎只记录并留痕） */
  noteChat(nodeId, entry) {
    const n = this.nodes[nodeId];
    if (!n) return false;
    const rec = { at: Math.round(this.clockMin), by: entry.by || "human", message: String(entry.message || ""), reply: entry.reply || "" };
    n.chat.push(rec);
    if (n.chat.length > 50) n.chat.shift();
    this.emit("chat", nodeId, rec.message + (rec.reply ? " → " + rec.reply : ""));
    return true;
  }

  /** 可变更字段白名单；EXEC_KEYS 影响执行内容（变更后需回退才对新产物生效） */
  static get CHANGE_KEYS() {
    return ["name", "pack", "prompt", "entryPrompt", "exitPrompt", "acceptance", "admission", "timeWindow", "canAsk", "maxAttempts", "autoSkipOnStuck", "memoryRead", "memoryWrite", "approval", "schedule", "depends"];
  }
  static get EXEC_KEYS() {
    return ["prompt", "entryPrompt", "exitPrompt", "acceptance", "admission", "pack", "approval"];
  }

  /**
   * 变更节点配置（带审计；依赖变更重校验 DAG）。
   * @returns {{ok:true, needsRewind:boolean, changed:string[]} | {ok:false, error:string}}
   */
  changeNode(nodeId, patch, meta = {}) {
    const n = this.nodes[nodeId];
    if (!n) return { ok: false, error: "节点不存在: " + nodeId };
    const changed = [];
    for (const k of Object.keys(patch || {})) {
      if (!Mission.CHANGE_KEYS.includes(k)) return { ok: false, error: "不允许变更字段: " + k };
      if (JSON.stringify(n[k]) !== JSON.stringify(patch[k])) changed.push(k);
    }
    if (!changed.length) return { ok: false, error: "无有效变更" };

    // 依赖变更：重校验 DAG（环/缺依赖）
    if ("depends" in patch) {
      const trial = JSON.parse(JSON.stringify(this.plan));
      const tn = trial.nodes.find((x) => x.id === nodeId);
      if (tn) tn.depends = patch.depends;
      const v = validatePlan(trial);
      if (!v.ok) return { ok: false, error: "依赖变更非法：" + v.errors.join("；") };
    }

    Object.assign(n, patch);
    if ("depends" in patch) {
      const pn = this.plan.nodes.find((x) => x.id === nodeId);
      if (pn) pn.depends = patch.depends;
    }
    n.configRev += 1;
    this.audit(nodeId, "change", changed.join(",") + (meta.reason ? " · " + meta.reason : ""), meta.by || "human");
    this.emit("change", nodeId, "变更字段 " + changed.join(",") + "（rev=" + n.configRev + "）" + (meta.reason ? "：" + meta.reason : ""));

    // 执行类字段变更且节点已产生过产物 → 需回退重跑才保证产出正确
    const execTouched = changed.some((k) => Mission.EXEC_KEYS.includes(k));
    const hasOutput = ["done", "awaiting", "running"].includes(n.status);
    return { ok: true, needsRewind: execTouched && hasOutput, changed };
  }

  /**
   * 恢复异常节点。action: retry | rewind | skip | fail | nudge | ask(转人工)
   * 全部留审计，保证流程与产出正确性可追溯。
   */
  recover(nodeId, action, meta = {}) {
    const n = this.nodes[nodeId];
    if (!n) return { ok: false, error: "节点不存在: " + nodeId };
    const reason = meta.reason || "";
    switch (action) {
      case "retry": {
        if (!this.retry(nodeId)) return { ok: false, error: "当前状态不可重试" };
        this.audit(nodeId, "recover:retry", reason, meta.by);
        return { ok: true };
      }
      case "rewind": {
        if (!this.rewind(nodeId)) return { ok: false, error: "节点不存在" };
        this.audit(nodeId, "recover:rewind", reason, meta.by);
        return { ok: true };
      }
      case "skip": {
        if (!this.skip(nodeId, reason)) return { ok: false, error: "当前状态不可跳过" };
        this.audit(nodeId, "recover:skip", reason, meta.by);
        return { ok: true };
      }
      case "fail": {
        n.status = "failed";
        n.finishedAt = this.elapsedMs;
        this.audit(nodeId, "recover:fail", reason, meta.by);
        this.emit("fail", nodeId, "人工标记失败" + (reason ? "：" + reason : ""));
        this.recompute();
        return { ok: true };
      }
      case "nudge": {
        this.attentions.push({ nodeId, kind: "nudge", question: meta.question || "请尽快处理该节点", options: ["处理", "延后"], impact: "" });
        this.audit(nodeId, "recover:nudge", reason, meta.by);
        this.emit("nudge", nodeId, "催办" + (reason ? "：" + reason : ""));
        this.recompute();
        return { ok: true };
      }
      case "ask": {
        this.attentions.push({ nodeId, kind: "human", question: meta.question || "需要人工介入处理", options: ["我来处理", "跳过", "失败"], impact: "" });
        this.audit(nodeId, "recover:ask", reason, meta.by);
        this.emit("attention", nodeId, "转人工：" + (meta.question || ""));
        this.recompute();
        return { ok: true };
      }
      default:
        return { ok: false, error: "未知动作: " + action };
    }
  }

  /** 产出聚合（交付台数据源）：按节点/按 Pack 聚合证据产物与外部链接 */
  aggregateOutputs() {
    const files = [];
    const byNode = {};
    const byPack = {};
    for (const n of Object.values(this.nodes)) {
      const ev = (n.report && n.report.evidence && n.report.evidence.length ? n.report.evidence : n.evidence) || [];
      byNode[n.id] = ev.map((p) => ({ path: p, pack: n.pack || "core", status: n.status }));
      const pk = n.pack || "core";
      byPack[pk] = byPack[pk] || [];
      for (const p of ev) {
        files.push({ nodeId: n.id, path: p, pack: pk });
        byPack[pk].push({ nodeId: n.id, path: p });
      }
    }
    const external = this.jobIds
      ? Object.values(this.jobIds).map((jobId) => `/batch/runs?jobId=${encodeURIComponent(jobId)}`)
      : [];
    return {
      status: this.status,
      files,
      byNode,
      byPack,
      external,
      memory: Object.assign({}, this.memory),
      tokens: this.tokens,
      final: this.final,
    };
  }

  toJSON() {
    return {
      id: this.id,
      plan: this.plan,
      status: this.status,
      nodes: Object.values(this.nodes),
      events: this.events,
      attentions: this.attentions,
      memory: this.memory,
      tokens: this.tokens,
      elapsedMs: this.elapsedMs,
      clockMin: this.clockMin,
      final: this.final,
      autoApprove: this.opts.autoApprove,
      onStuck: this.opts.onStuck,
      jobIds: this.jobIds || {},
      entryJobId: this.entryJobId || "",
    };
  }

  /** 从持久化状态恢复（port 等运行时依赖由调用方注入） */
  static restore(json, opts = {}) {
    const m = new Mission(json.plan, {
      id: json.id,
      autoApprove: json.autoApprove ?? opts.autoApprove ?? false,
      onStuck: json.onStuck ?? opts.onStuck ?? "ask",
      mode: opts.mode || "console",
      ...opts,
    });
    m.status = json.status || "draft";
    m.nodes = {};
    const nodesArr = Array.isArray(json.nodes) ? json.nodes : Object.values(json.nodes || {});
    for (const n of nodesArr) m.nodes[n.id] = n;
    m.events = json.events || [];
    m.attentions = json.attentions || [];
    m.memory = json.memory || {};
    m.tokens = json.tokens || 0;
    m.elapsedMs = json.elapsedMs || 0;
    m.clockMin = json.clockMin || 0;
    m.final = json.final || null;
    m.jobIds = json.jobIds || {};
    m.entryJobId = json.entryJobId || "";
    return m;
  }

  state() {
    return {
      id: this.id,
      status: this.status,
      clockMin: Math.round(this.clockMin),
      tokens: this.tokens,
      final: this.final,
      attentions: this.attentions.slice(),
      memory: Object.assign({}, this.memory),
      jobIds: Object.assign({}, this.jobIds || {}),
      entryJobId: this.entryJobId || "",
      nodes: Object.values(this.nodes).map((n) => ({
        id: n.id, name: n.name || n.id, kind: n.kind, status: n.status, pack: n.pack || "",
        attempt: n.attempt, progress: Math.round(n.progress * 100),
        window: windowLabel(n.timeWindow || this.plan.defaultWindow),
        canAsk: n.canAsk || "always",
        skippedReason: n.skippedReason,
        configRev: n.configRev || 1,
        audit: (n.audit || []).slice(-5),
        chat: (n.chat || []).slice(-5),
        instructions: (n.instructions || []).slice(-5),
        prompt: n.prompt || "",
        acceptance: n.acceptance || [],
      })),
      events: this.events.slice(-50),
      outputs: this.aggregateOutputs(),
    };
  }
}
