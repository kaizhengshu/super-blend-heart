/**
 * compaction-preserve.js — 上下文压缩保全 + 压缩后恢复（防失忆）
 *
 * 系统框架 + 续跑配置（bh-compaction-preserve-lib：本机主策略 ＜ Pack 覆盖）：
 *   压缩前：把有效配置路径与 read_in_order 注入 output.context
 *   压缩后：注入短恢复 prompt（先 read 配置 → 按序 read → resume_hint）
 *
 * 明确不做：还原完整聊天；切换 Agent；扫描 Pack 独有 plan.md/agent_status。
 *
 * 冷却：同一 session 在 RECOVERY_COOLDOWN_MS 内只 restore 一次。
 * 开关：平台能力 compaction_preserve（create-runtime 按 effective 挂 hook）。
 */

import path from "node:path";
import { resolveCompactionPreserve } from "./bh-compaction-preserve-lib.js";
import { readActivePack } from "./bh-pack-mount-lib.js";
import { notifyUserVisible } from "./bh-user-notify.js";

/** 压缩前注入 context 的标记行 */
export const COMPACTION_MARKER = "[bh-dev-runtime] compaction-preserve";
/** 压缩后恢复 prompt 的标记行 */
export const RECOVERY_MARKER = "[bh-dev-runtime] compaction-restore";
/** 同一会话两次 restore 的最短间隔 */
const RECOVERY_COOLDOWN_MS = 20_000;

/**
 * @param {{
 *   blendHeartRoot: string,
 *   client?: any,
 * }} deps
 */
export function createCompactionPreserve(deps) {
  const root = path.resolve(deps.blendHeartRoot || ".");
  const { client } = deps;

  /**
   * sessionID → 压缩瞬间指针快照
   * @type {Map<string, {
   *   packId: string,
   *   source: string,
   *   configRel: string|null,
   *   resume_hint: string,
   *   read_in_order: string[],
   *   captured_at: string,
   * }>}
   */
  const sessionCheckpoints = new Map();
  /** @type {Map<string, number>} */
  const lastRecoveryAt = new Map();

  /**
   * @param {{ title?: string, message: string, variant?: string, duration?: number, sessionID?: string, chatNotice?: boolean }} opts
   */
  async function toast(opts) {
    await notifyUserVisible(client, {
      title: opts.title || "blend-heart · 压缩保全",
      message: opts.message,
      variant: opts.variant || "info",
      duration: opts.duration ?? 8000,
      sessionID: opts.sessionID,
      chatNotice: opts.chatNotice === true,
    });
  }

  /**
   * @param {string} [sessionID]
   * @returns {{ context: string, pointer: object }}
   */
  function captureAndBuild(sessionID) {
    const ptr = resolveCompactionPreserve(root);
    const captured_at = new Date().toISOString();
    const snap = {
      packId: ptr.packId,
      source: ptr.source,
      configRel: ptr.configRel,
      resume_hint: ptr.resume_hint,
      read_in_order: [...ptr.read_in_order],
      captured_at,
    };
    if (sessionID) {
      sessionCheckpoints.set(String(sessionID), snap);
    }

    const configLine =
      ptr.configRel != null
        ? `\`${ptr.configRel}\`（${ptr.source === "control" ? "本机覆盖" : "Pack 默认"}）`
        : "尚未配置（可在 control/compaction-preserve/compaction-preserve.yaml 或 packs/<pack>/compaction-preserve.yaml 补上）";

    const readLines = snap.read_in_order.length
      ? snap.read_in_order.map((p, i) => `${i + 1}. \`${p}\``)
      : ["（配置里还没列文件；恢复时先读配置，再按其中的提醒核对）"];

    const context = [
      COMPACTION_MARKER,
      "压缩摘要请保留下面这些指针即可，不必复述整段对话。",
      "",
      `Pack：\`${snap.packId || readActivePack(root) || "?"}\``,
      `续跑配置：${configLine}`,
      "",
      "建议重读：",
      ...readLines,
      "",
      snap.resume_hint ? `续跑提醒：${snap.resume_hint}` : null,
      snap.resume_hint ? "" : null,
      "压缩后：以盘上文件为准；不要编造已经压掉的对话；也不要因此换 Agent。",
    ]
      .filter((line) => line != null)
      .join("\n");

    return { context, pointer: snap };
  }

  /**
   * @param {string} sessionID
   */
  function resolveSnapshot(sessionID) {
    const mem = sessionID ? sessionCheckpoints.get(String(sessionID)) : null;
    if (mem) return mem;
    const ptr = resolveCompactionPreserve(root);
    return {
      packId: ptr.packId,
      source: ptr.source,
      configRel: ptr.configRel,
      resume_hint: ptr.resume_hint,
      read_in_order: [...ptr.read_in_order],
      captured_at: new Date().toISOString(),
    };
  }

  /**
   * @param {object} snap
   */
  function buildRecoveryPrompt(snap) {
    const packId = snap.packId || readActivePack(root) || "?";
    const configLine =
      snap.configRel != null
        ? `\`${snap.configRel}\`（${snap.source === "control" ? "本机覆盖" : "Pack 默认"}）`
        : [
            "尚未配置。",
            `需要的话可以补 \`control/compaction-preserve/compaction-preserve.yaml\`，或 Pack 写 \`packs/${packId}/compaction-preserve.yaml\`。`,
          ].join(" ");

    const lines = [
      RECOVERY_MARKER,
      "刚才做了上下文压缩，更早的对话细节可能已经不在窗口里了。别凭印象补对话，以盘上文件为准。",
      "",
      `当前 Pack：\`${packId}\``,
      `续跑配置：${configLine}`,
      "",
    ];

    if (snap.configRel) {
      lines.push(`先 \`read\` 这份配置。`);
    }

    if (snap.read_in_order?.length) {
      lines.push("然后按下面顺序打开文件核对（文件内容优先于任何摘要）：");
      for (let i = 0; i < snap.read_in_order.length; i++) {
        lines.push(`${i + 1}. \`${snap.read_in_order[i]}\``);
      }
      lines.push("");
    }

    if (snap.resume_hint) {
      lines.push(snap.resume_hint);
      lines.push("");
    } else if (!snap.read_in_order?.length) {
      lines.push("确认一下当前目标和下一步，说清楚再继续。");
      lines.push("");
    } else {
      lines.push("看完后用一两句话说明你理解的目标和下一步，再动手。");
      lines.push("");
    }

    lines.push("保持当前 Agent，不必因为压缩去切角色。");

    return lines.join("\n");
  }

  /**
   * @param {string} sessionID
   * @param {string} [reason]
   * @returns {Promise<{ ok: boolean, reason?: string }>}
   */
  async function restore(sessionID, reason = "autocontinue") {
    const sid = String(sessionID || "");
    if (!sid) return { ok: false, reason: "no-session" };

    const now = Date.now();
    const last = lastRecoveryAt.get(sid) || 0;
    if (now - last < RECOVERY_COOLDOWN_MS) {
      return { ok: false, reason: "cooldown" };
    }

    // 恢复当下再解析一次有效配置（覆盖可能在压缩后改过的 yaml）
    const fresh = resolveCompactionPreserve(root);
    const mem = sessionCheckpoints.get(sid);
    const snap = {
      packId: fresh.packId || mem?.packId || "",
      source: fresh.source,
      configRel: fresh.configRel,
      resume_hint: fresh.resume_hint || mem?.resume_hint || "",
      read_in_order: fresh.read_in_order.length
        ? [...fresh.read_in_order]
        : [...(mem?.read_in_order || [])],
      captured_at: mem?.captured_at || new Date().toISOString(),
    };

    lastRecoveryAt.set(sid, now);

    if (!client?.session?.prompt) {
      await toast({
        title: "压缩恢复未完成",
        message: "无 session.prompt；请手动读续跑配置",
        variant: "warning",
        duration: 10000,
      });
      return { ok: false, reason: "no-client-prompt" };
    }

    const text = buildRecoveryPrompt(snap);
    try {
      await client.session.prompt({
        path: { id: sid },
        body: {
          parts: [{ type: "text", text }],
        },
      });
      const n = snap.read_in_order.length;
      await toast({
        title: "压缩已恢复",
        message: `${snap.packId || "pack"} · ${snap.source} · 待读 ${n}`,
        variant: "success",
        duration: 10000,
        sessionID: sid,
        chatNotice: true,
      });
      return { ok: true, reason };
    } catch (e) {
      await toast({
        title: "压缩恢复失败",
        message: String(e?.message || e).slice(0, 120),
        variant: "error",
        duration: 12000,
      });
      return {
        ok: false,
        reason: String(e?.message || e).slice(0, 200),
      };
    }
  }

  /**
   * @param {{ sessionID: string }} input
   * @param {{ context: string[] }} output
   */
  async function onCompacting(input, output) {
    const built = captureAndBuild(input?.sessionID);
    if (!built?.context) return;
    if (!Array.isArray(output.context)) output.context = [];
    output.context.push(built.context);
    const snap = built.pointer;
    const n = snap?.read_in_order?.length || 0;
    await toast({
      title: "已压缩保全",
      message: `${snap?.packId || "pack"} · ${snap?.source || "none"} · 待读 ${n}`,
      variant: "info",
      duration: 8000,
      sessionID: input?.sessionID,
      chatNotice: true,
    });
  }

  /**
   * @param {{ sessionID: string }} input
   * @param {{ enabled: boolean }} output
   */
  async function onAutocontinue(input, output) {
    if (output && typeof output === "object" && output.enabled === false) {
      return;
    }
    if (output && typeof output === "object") {
      output.enabled = true;
    }
    await restore(input?.sessionID, "compaction.autocontinue");
  }

  async function onEvent({ event }) {
    if (!event) return;
    if (event.type === "session.compacted" || event.type === "session.compact") {
      const sid = event.properties?.sessionID;
      if (sid) await restore(sid, event.type);
    }
    if (event.type === "session.deleted") {
      const sid = event.properties?.sessionID;
      if (sid) {
        sessionCheckpoints.delete(String(sid));
        lastRecoveryAt.delete(String(sid));
      }
    }
  }

  function dispose() {
    sessionCheckpoints.clear();
    lastRecoveryAt.clear();
  }

  return {
    captureAndBuild,
    resolveSnapshot,
    buildRecoveryPrompt,
    restore,
    onCompacting,
    onAutocontinue,
    onEvent,
    dispose,
  };
}
