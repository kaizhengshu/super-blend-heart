/**
 * 开题宿主直控：口播 / 弹窗桥接 / 确认文案。
 * OpenCode 1.18.x 无 POST /question/ask；弹窗仍需一次极短 question 工具调用，
 * 选项与 initTopic 由宿主完成，不经模型组稿。
 */

import {
  WIZARD_STEP,
  buildIntentQuestionSpec,
  resolveWizardQuestionsByStep,
} from "./bh-welcome-wizard-lib.js";
import {
  buildPhase1BootPayload,
  loadPackWelcomeAfter,
  loadPackUsageNote,
  shortFlowName,
  splitUsageNote,
  summarizeProjectMap,
  PHASE2_ASK,
} from "./bh-route-lib.js";

/**
 * 开题桥接回合的工具声明：只声明调用 question。
 * 不再向 input.tools 写其它工具的 false——OpenCode 1.18 会把 prompt 级
 * tools 覆盖合并进会话权限且粘住不释放，导致切到 Pack Agent 后
 * read/edit/bash 仍被 deny。其它工具由 bh-session-welcome 的
 * tool.execute.before 在武装期拦截。
 */
export const QUESTION_BRIDGE_TOOLS = { question: true };

/**
 * 用户气泡可见文案（勿写「调用 question / 宿主拦截」等机器指令）。
 * 真正约束在 QUESTION_BRIDGE_SYSTEM / 插件 system 注入。
 */
export const QUESTION_BRIDGE_PROMPT = "开始任务。";

/** 仅送模、不对用户展示：逼一次 question，禁长思考（尽量短，避免模型先想再调） */
export const QUESTION_BRIDGE_SYSTEM =
  "【宿主 · 开始任务】禁长思考、禁止任何分析过程。宿主已备好全部选项，你的 question 参数会被宿主整体替换，无需组稿、无需读文件、无需解释。唯一动作：立刻调用一次 question，对用户 0 字。任何文字输出都会被宿主丢弃。禁止调用其它任何工具，尤其禁止 bh_choose_route / bh_switch_agent / read——开题向导有多个步骤，每一步都会重新桥接本指令，每收到一次都要再调一次 question。调完停。";

/**
 * 桥接回合请求参数（chat.params output.options / prompt body.options）。
 * 本回合只产生一次 question 工具调用，不需要推理：
 * - reasoningEffort: minimal → OpenAI 系（GPT-5.x / DeepSeek / Qwen 等）压推理预算
 * - thinking.type: disabled → Anthropic 系关扩展思考
 * 对不支持这些键的 provider 会被忽略，不会报错。
 */
export const QUESTION_BRIDGE_OPTIONS = {
  reasoningEffort: "minimal",
  thinking: { type: "disabled" },
};

/**
 * 桥接回合最大输出 token：够一次 question 工具调用即可，防模型长篇自述；
 * 不能太紧——deepseek 系会在工具调用前先写一段引导语，1024 会被截断导致多一轮重试。
 */
export const QUESTION_BRIDGE_MAX_OUTPUT_TOKENS = 2048;

/**
 * 宿主直弹探测的「不可用」负结果缓存。
 * OpenCode 1.18 无 /question/ask，探测每步都跑（最多 4 base × 2 路径 × 1.5s）；
 * 缓存失败结果让两步向导的后续步骤直接走 postText 桥接，行为与真实失败完全一致。
 * 只缓存全探测失败；成功路径永不缓存、每步真实探测。
 */
const HOST_ASK_TRANSIENT_TTL_MS = 60_000;
export const HOST_ASK_TOTAL_BUDGET_MS = 350;
/** basesKey -> until；Infinity 表示本进程已明确无直弹路由 */
const hostAskUnavailableUntil = new Map();

/**
 * 规范化单题 UI（与插件 normalizeWizardQuestionForUi 对齐）。
 * @param {object} spec
 */
export function normalizeWizardQuestionForHost(spec) {
  const header = String(spec?.header || "");
  const isTopic = header === "任务名";
  const isContinuePick = header === "选择任务";
  return {
    header,
    question: String(spec.question || ""),
    multiple: Boolean(spec.multiple),
    custom: isTopic || isContinuePick ? true : false,
    options: isTopic
      ? []
      : (spec.options || []).map((o) => {
          const label = String(o.label || "");
          const description = String(o.description ?? "").trim();
          return { label, description: description || " " };
        }),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {{ step?: string }} [opts]
 * @returns {{ spokenExact: string, questions: object[], phase1: object }}
 */
export function buildHostOpenBoot(blendHeartRoot, opts = {}) {
  const phase1 = buildPhase1BootPayload(blendHeartRoot);
  const step = opts.step || WIZARD_STEP.INTENT;
  const raw = resolveWizardQuestionsByStep(blendHeartRoot, step);
  const questions = raw.map((spec) => normalizeWizardQuestionForHost(spec));
  return { spokenExact: phase1.spokenExact, questions, phase1 };
}

/**
 * 冷启动第一轮仅 INTENT 单题（兼容旧调用）。
 * @param {string} blendHeartRoot
 */
export function buildHostIntentQuestion(blendHeartRoot) {
  return normalizeWizardQuestionForHost(buildIntentQuestionSpec(blendHeartRoot));
}

/**
 * 尝试宿主直弹（1.18.14 通常不可用；探测成功则零模型）。
 * @returns {Promise<{ ok: boolean, method?: string, error?: string, id?: string }>}
 */
export async function tryHostQuestionAsk(client, serverUrl, sessionID, questions) {
  if (!sessionID || !questions?.length) {
    return { ok: false, error: "missing session or questions" };
  }
  const body = { sessionID, questions, awaitAnswers: false };
  const bases = [
    String(serverUrl || "").replace(/\/$/, ""),
    String(client?._baseUrl || client?.baseUrl || "").replace(/\/$/, ""),
    String(process.env.OPENCODE_SERVER_URL || "").replace(/\/$/, ""),
  ].filter(Boolean);

  const basesKey = [...new Set(bases)].join("|");
  const unavailableUntil = hostAskUnavailableUntil.get(basesKey);
  if (unavailableUntil && Date.now() < unavailableUntil) {
    return { ok: false, method: "cached-unavailable" };
  }

  const paths = ["/question/ask", "/api/question/ask"];
  const deadline = Date.now() + HOST_ASK_TOTAL_BUDGET_MS;
  let definitiveHttpMisses = 0;
  let attemptedHttp = 0;

  const remaining = () => Math.max(0, deadline - Date.now());

  if (typeof client?.question?.ask === "function") {
    try {
      // SDK 直弹探测必须限时：部分版本 awaitAnswers:false 仍可能挂起，
      // 一旦悬挂，fireOpenQuestionBridge 后面的同回合改写/自动重试永远到不了，
      // 首次 /bh-start-topic 会“没拉起 question”。
      const res = await Promise.race([
        Promise.resolve(client.question.ask({ body })).catch(() => null),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("question.ask probe timeout")),
            Math.min(100, Math.max(1, remaining())),
          ),
        ),
      ]);
      if (res && !res.error) {
        return { ok: true, method: "client.question.ask", id: res.id || res.data?.id };
      }
    } catch {
      /* fall through */
    }
  }

  for (const base of [...new Set(bases)]) {
    for (const p of paths) {
      const timeoutMs = remaining();
      if (timeoutMs <= 0) break;
      attemptedHttp += 1;
      try {
        const res = await fetch(`${base}${p}`, {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          // 宿主 API 不可用时尽快失败，别让一次悬挂探测拖住桥接
          signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
        });
        const ct = res.headers.get("content-type") || "";
        if (!res.ok || !ct.includes("json")) {
          if (
            res.status === 404 ||
            res.status === 405 ||
            (res.ok && !ct.includes("json"))
          ) {
            definitiveHttpMisses += 1;
          }
          continue;
        }
        const data = await res.json().catch(() => null);
        if (data) {
          return {
            ok: true,
            method: `http:${p}`,
            id: data.id || data.data?.id,
          };
        }
      } catch {
        /* next */
      }
    }
  }
  const expectedHttp = [...new Set(bases)].length * paths.length;
  const definitive =
    expectedHttp > 0 &&
    attemptedHttp === expectedHttp &&
    definitiveHttpMisses === expectedHttp;
  hostAskUnavailableUntil.set(
    basesKey,
    definitive ? Number.POSITIVE_INFINITY : Date.now() + HOST_ASK_TRANSIENT_TTL_MS,
  );
  return { ok: false, error: "question ask API unavailable" };
}

/**
 * 去掉 Markdown 标记（Zen 1.18 对宿主 noReply / 部分助手气泡不渲染 MD，源码刺眼）。
 * @param {string} md
 */
export function stripMarkdownForTui(md) {
  return String(md || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\|[-:\s|]+\|$/gm, "")
    .replace(/^\|\s*/gm, "")
    .replace(/\s*\|$/gm, "")
    .replace(/\s*\|\s*/g, "  ·  ")
    .replace(/^\s*[-*]\s+/gm, "· ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 开题/续跑确认是否已落到时间线（finalize 切 Agent + reload 的门闩）。
 * 续跑文案必须也能命中，否则会一直停在 bh-welcome，Pack 技能树装不上。
 */
export function looksLikePackReadySpeech(blob) {
  const s = String(blob || "");
  const locked =
    s.includes("开题决议：已锁定") ||
    s.includes("续跑决议：已锁定") ||
    s.includes("已按「") ||
    s.includes("开发作业模式「") ||
    s.includes("已决议锁定") ||
    s.includes("开题选择已应用") ||
    s.includes("续跑已接上") ||
    s.includes("续跑已锁定") ||
    s.includes("你现在在这一路") ||
    (s.includes("——融核系统") && s.includes("Pack："));
  if (!locked) return false;
  return (
    s.includes("业务系统") ||
    s.includes("本机已登记") ||
    s.includes("本题档案") ||
    s.includes("接下来用几句话") ||
    s.includes("请陈述") ||
    s.includes("请确认本趟")
  );
}

/**
 * 对人直说的开题/续跑确认（纯文本，单次贴出；不依赖 Zen Markdown 渲染）。
 * 续跑与新开共用结构，好让宿主识别后切入口 Agent 并 reload 挂 Pack 技能。
 */
export function buildHostAppliedSpeech(result, blendHeartRoot, topicInfo = null) {
  const pack = result.active_pack || result.packId;
  const agent = result.agent || "build";
  const label = result.label || pack;
  const short = shortFlowName(label);
  const root = blendHeartRoot || result.blendHeartRoot || process.cwd();
  const mapSummary = summarizeProjectMap(root);
  const info = topicInfo && typeof topicInfo === "object" ? topicInfo : {};
  const isContinue =
    result?.kind === "continue" || info.continue === true;
  const topic = info.topic || result.topic || null;
  const taskId = info.task_id || result.task_id || null;
  const rel = info.rel || result.rel || null;
  const contract = info.contract || result.contract || null;
  const systemIds = info.system_ids || result.system_ids || [];

  /** @type {string[]} */
  const lines = [
    "——融核系统。",
    "",
    isContinue ? "续跑决议：已锁定。" : "开题决议：已锁定。",
    "",
    `模式：${short}（${label}）`,
    `入口 Agent：${agent}`,
    `Pack：${pack}`,
  ];

  if (topic || taskId || rel || contract) {
    lines.push("", "本题档案", "");
    if (topic) lines.push(`题名：${topic}`);
    if (taskId) lines.push(`task_id：${taskId}`);
    if (rel) lines.push(`路径：${rel}`);
    if (contract) lines.push(`契约：${contract}`);
    lines.push(
      Array.isArray(systemIds) && systemIds.length
        ? `系统：${systemIds.join("、")}`
        : "系统：暂不指定",
    );
  }

  lines.push("", "本机已登记业务系统", "");
  if (mapSummary.rows?.length) {
    for (const r of mapSummary.rows) {
      const guide = r.guide && r.guide !== "-" ? `  ${r.guide}` : "";
      lines.push(`${r.id}  ${r.path}${guide}`);
    }
  } else {
    lines.push("（暂无登记）");
  }

  lines.push(
    "",
    isContinue
      ? "请确认本趟目标，或补充修正说明后继续。"
      : PHASE2_ASK,
  );

  const packAfter = loadPackWelcomeAfter(root, pack, { label, short });
  if (packAfter) {
    lines.push("", "补充说明", "", stripMarkdownForTui(packAfter));
  }
  // Pack 使用说明（依赖 + 简单使用教程）：与开题/续跑口播一致，欢迎词后引用第二部分
  const usageNote = loadPackUsageNote(root, pack, { label, short });
  if (usageNote) {
    const { tutorial } = splitUsageNote(usageNote);
    if (tutorial) lines.push("", "简单使用教程", "", stripMarkdownForTui(tutorial));
  }

  if (isContinue && result.check_ok === false && result.check_errors?.length) {
    lines.push("", "契约检查未完全通过：");
    for (const e of result.check_errors) {
      lines.push(`- [${e.code || "?"}] ${e.message || e}`);
    }
  }

  lines.push(
    "",
    isContinue
      ? "就绪。随后切入本 Pack 入口并装载技能树。"
      : "就绪。请给出需求要点，或确认既有说明后继续。",
  );
  return lines.join("\n");
}
