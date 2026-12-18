/**
 * channel.js — RunnerChannel 抽象：OpenCode 只是一层可替换接口。
 *
 * BH 保有自己的「简要会话层」：
 * - 每个节点一份 transcript（BH 侧 JSONL，脱离 OpenCode TUI 可立即查看）；
 * - 简易命令直接从流程页面对节点发出（继续/停止/重试/跳过/状态/任意补充指令），
 *   页面即时看到反馈；补充指令并入下一次运行的【人工指令】。
 *
 * 可替换性：把 run/sendCommand/transcript 换成任何执行后端（未来非 OpenCode 也成立）。
 */
import fs from "node:fs";
import path from "node:path";

const BUILTINS = {
  continue: "continue", 继续: "continue",
  stop: "stop", 停止: "stop", 暂停: "stop",
  retry: "retry", 重试: "retry",
  skip: "skip", 跳过: "skip",
  status: "status", 状态: "status",
};

/** 简易命令解析：内置命令 vs 补充指令（原样并入人工指令） */
export function parseCommand(text) {
  const t = String(text || "").trim();
  const key = t.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(BUILTINS, t)) return { builtin: BUILTINS[t], instruction: null };
  if (Object.prototype.hasOwnProperty.call(BUILTINS, key)) return { builtin: BUILTINS[key], instruction: null };
  return { builtin: null, instruction: t };
}

/** BH 侧会话存根（JSONL），节点级简要对话，页面即时可看 */
export function createTranscriptStore(dir) {
  const fileOf = (nodeId) => {
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, String(nodeId) + ".jsonl");
  };
  return {
    dir,
    append(nodeId, entry) {
      fs.appendFileSync(fileOf(nodeId), JSON.stringify(entry) + "\n", "utf8");
      return entry;
    },
    tail(nodeId, limit = 20) {
      try {
        return fs.readFileSync(fileOf(nodeId), "utf8").trim().split("\n").filter(Boolean).slice(-limit).map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
  };
}

/**
 * 本地通道（默认）：BH 拥有会话与命令反馈；执行走 port。
 * OpenCode 适配器只需换 run/sendCommand 的实现（sendToRunner 钩子），其余不变。
 */
export function createLocalChannel({ port, transcripts, now = () => Date.now(), sendToRunner = null }) {
  return {
    kind: "local",
    port,
    transcripts,
    run(node, ctx) {
      const report = port.runNode(node, ctx);
      transcripts.append(node.id, { role: "agent", text: report.output || "完成", at: now(), runId: report.runId || null });
      return report;
    },
    /** 对节点发命令：BH 侧立即留痕；有后端会话时透传（OpenCode session 绑定在此扩展） */
    sendCommand(nodeId, text, meta = {}) {
      const at = now();
      transcripts.append(nodeId, { role: "user", text, at, by: meta.by || "human" });
      let ack = { ok: true, received: true };
      if (typeof sendToRunner === "function") {
        try { ack = sendToRunner(nodeId, text, meta) || ack; } catch (e) { ack = { ok: false, error: String(e?.message || e) }; }
      }
      return { ok: true, at, ack };
    },
    transcript(nodeId, limit = 20) {
      return transcripts.tail(nodeId, limit);
    },
  };
}
