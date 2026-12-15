/**
 * Welcome topic wizard helpers.
 * 开题：两步向导（续跑 vs Pack → 选任务 / 系统+任务名）。
 */

import {
  buildRouteQuestionSpec,
  parseRouteChoice,
  summarizeProjectMap,
} from "./bh-route-lib.js";
import {
  formatTodoProgress,
  isContinueMenuChoice,
  listTopicsNewestFirst,
  parseContinueCell,
  validateTopicName,
} from "./bh-topic-contract-lib.js";

export const WIZARD_STEP = {
  /** 第一轮：续跑 vs Pack */
  INTENT: "intent",
  /** 第二轮续跑：选 task_id */
  CONTINUE_PICK: "continue_pick",
  /** 第二轮新开：系统 + 任务名（Pack 已锁定） */
  NEW_TOPIC: "new_topic",
  PACK: "pack",
  TOPIC_NAME: "topic_name",
  SYSTEMS: "systems",
  /** @deprecated 旧一轮三题 bundle */
  OPEN_BUNDLE: "open_bundle",
};

/** Packs that skip topic creation after route */
export const WIZARD_SKIP_TOPIC_PACKS = new Set(["chat"]);

export const SYSTEMS_NONE_DESC = "_none_";

/**
 * @param {string} packId
 */
export function packNeedsTopicWizard(packId) {
  const id = String(packId || "").trim();
  if (!id) return false;
  return !WIZARD_SKIP_TOPIC_PACKS.has(id);
}

/** 禁止当作任务名的占位选项文案（含历史措辞） */
export const TOPIC_NAME_PLACEHOLDERS = new Set([
  "在下方输入题名（推荐）",
  "在下方输入识别名",
  "在下方输入任务名",
  "在下方输入任务名（推荐）",
  "Type your own answer",
  "type your own answer",
  "custom",
  "（请用下方 Type your own answer 输入）",
  "（暂无近期任务，请用 Type your own 输入 task_id）",
]);

export function buildTopicNameQuestionSpec() {
  return {
    header: "任务名",
    question:
      "最后一步：请给本次任务起个名字（例如：订单超时优化、库存对账修复）。",
    multiple: false,
    custom: true,
    options: [],
  };
}

/**
 * @param {string} blendHeartRoot
 * @returns {{ spec: object|null, skip: boolean }}
 */
export function buildSystemsQuestionSpec(blendHeartRoot) {
  const map = summarizeProjectMap(blendHeartRoot);
  const rows = map.rows || [];
  if (!rows.length) {
    return { spec: null, skip: true };
  }
  /** @type {Array<{label:string,description:string}>} */
  const options = [{
    label: "暂不确定（以最终设计文档为准）",
    description: SYSTEMS_NONE_DESC,
  }, ...rows.map((r) => ({
    label: r.guide && r.guide !== "-" ? `${r.id} — ${r.guide}` : r.id,
    description: r.id,
  }))];
  return {
    skip: false,
    spec: {
      header: "业务系统",
      question:
        "可选，仅用于启动时帮助收敛。请直接点选列表项，请勿手动输入；若出现 Type your own answer，请勿选择。尚不确定可选第一项，实际涉及范围以最终设计文档为准。",
      multiple: true,
      custom: false,
      options,
    },
  };
}

/**
 * 续跑选项（最近 N 题）；label 首段固定 task_id，供 parseContinueCell 切段解析。
 * @param {string} blendHeartRoot
 * @param {number} [limit]
 * @returns {Array<{label:string,description:string}>}
 */
export function buildContinueTopicOptions(blendHeartRoot, limit = 3) {
  let list = [];
  try {
    list = listTopicsNewestFirst(blendHeartRoot, { limit }) || [];
  } catch {
    list = [];
  }
  return list.map((it) => {
    const tail = [it.topic, it.pack_id, formatTodoProgress(it)]
      .map((x) => String(x || "").trim())
      .filter(Boolean)
      .join(" · ");
    return {
      label: `续跑 ${it.task_id}${tail ? ` · ${tail}` : ""}`,
      description: "",
    };
  });
}

/**
 * 第一轮：继续已有任务 + 各 Pack（不含最近 3 题列表）。
 * @param {string} blendHeartRoot
 */
export function buildIntentQuestionSpec(blendHeartRoot) {
  const spec = buildRouteQuestionSpec(blendHeartRoot);
  spec.question =
    "请选择：继续已有任务，或新开一种开发方式。请直接点选 1-5 项；第 6 项 Type your own answer 是宿主固定项，不可用。";
  spec.custom = false;
  return spec;
}

/**
 * 第二轮续跑：最近 3 题 + 手输 task_id。
 * @param {string} blendHeartRoot
 */
export function buildContinuePickQuestionSpec(blendHeartRoot) {
  const opts = buildContinueTopicOptions(blendHeartRoot, 3);
  /** @type {Array<{label:string,description:string}>} */
  const options = opts.length
    ? opts
    : [
        {
          label: "（暂无近期任务，请用 Type your own 输入 task_id）",
          description: "",
        },
      ];
  return {
    header: "选择任务",
    question:
      "请选择要续跑的任务：可点选最近题目，或直接粘贴任务 ID（从研发任务列表复制）。",
    multiple: false,
    custom: true,
    options,
  };
}

/**
 * 第二轮新开：业务系统 + 任务名（Pack 已在 wizard state）。
 * @param {string} blendHeartRoot
 * @returns {object[]}
 */
export function buildNewTopicWizardQuestions(blendHeartRoot) {
  /** @type {object[]} */
  const qs = [];
  const sys = buildSystemsQuestionSpec(blendHeartRoot);
  if (!sys.skip && sys.spec) qs.push(sys.spec);
  qs.push(buildTopicNameQuestionSpec());
  return qs;
}

/**
 * 按向导步取题目（宿主 / 插件共用）。
 * @param {string} blendHeartRoot
 * @param {string} [step]
 * @returns {object[]}
 */
export function resolveWizardQuestionsByStep(blendHeartRoot, step) {
  const s = String(step || WIZARD_STEP.INTENT);
  if (s === WIZARD_STEP.CONTINUE_PICK) {
    return [buildContinuePickQuestionSpec(blendHeartRoot)];
  }
  if (s === WIZARD_STEP.NEW_TOPIC) {
    return buildNewTopicWizardQuestions(blendHeartRoot);
  }
  if (s === WIZARD_STEP.TOPIC_NAME) {
    return [buildTopicNameQuestionSpec()];
  }
  if (s === WIZARD_STEP.SYSTEMS) {
    const sys = buildSystemsQuestionSpec(blendHeartRoot);
    return sys.skip || !sys.spec
      ? [buildTopicNameQuestionSpec()]
      : [sys.spec];
  }
  if (s === WIZARD_STEP.OPEN_BUNDLE) {
    return buildOpenWizardQuestions(blendHeartRoot);
  }
  return [buildIntentQuestionSpec(blendHeartRoot)];
}

/**
 * @deprecated 旧一轮三题；Q1 不再混排续跑项。保留供 interpretOpenWizardBundle 降级。
 * @param {string} blendHeartRoot
 * @returns {object[]}
 */
export function buildOpenWizardQuestions(blendHeartRoot) {
  /** @type {object[]} */
  const qs = [buildIntentQuestionSpec(blendHeartRoot)];
  const sys = buildSystemsQuestionSpec(blendHeartRoot);
  if (!sys.skip && sys.spec) qs.push(sys.spec);
  qs.push(buildTopicNameQuestionSpec());
  return qs;
}

/**
 * 第一轮答案：续跑菜单 / Pack / 手输 task_id 直通。
 * @param {string} blendHeartRoot
 * @param {string} cell
 * @returns {{ kind: "continue" } | { kind: "pack", choice: object } | { kind: "continue-direct", hit: object } | null}
 */
export function interpretIntentAnswer(blendHeartRoot, cell) {
  const raw = String(cell || "")
    .trim()
    .replace(/^["']|["']$/g, "");
  if (!raw) return null;

  const choice = parseRouteChoice(raw, blendHeartRoot);
  if (choice) return { kind: "pack", choice };

  if (isContinueMenuChoice(raw)) return { kind: "continue" };

  const hit = parseContinueCell(blendHeartRoot, raw);
  if (hit) return { kind: "continue-direct", hit };

  return null;
}

/**
 * 第二轮续跑答案 → topic item | null。
 * @param {string} blendHeartRoot
 * @param {string} cell
 */
export function interpretContinuePickAnswer(blendHeartRoot, cell) {
  return parseContinueCell(blendHeartRoot, cell);
}

/**
 * 新开第二轮 bundle（系统 + 任务名）解析。
 * @param {string[][]} matrix
 * @param {string} blendHeartRoot
 * @param {{ packId?: string, label?: string }} packChoice
 * @returns {{ ok: true, topic: string, system_ids: string[], packChoice: object } | { ok: false, error: string, kind?: string }}
 */
export function parseNewTopicBundle(matrix, blendHeartRoot, packChoice) {
  if (!matrixHasUserAnswers(matrix)) {
    return { ok: false, error: "未作答", kind: "unanswered" };
  }

  const packLabels = (buildIntentQuestionSpec(blendHeartRoot).options || []).map(
    (o) => String(o.label || ""),
  );
  const parsed = resolveTopicAnswerFromMatrix(matrix, {
    forbiddenExact: packLabels,
  });
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  const sysQ = buildSystemsQuestionSpec(blendHeartRoot);
  const systemsAns = (() => {
    if (sysQ.skip || !sysQ.spec || matrix.length < 2) return [];
    const mid = matrix[0] || [];
    const midHasSystem = mid.some((x) => {
      const t = String(x || "").trim();
      return (
        t === SYSTEMS_NONE_DESC ||
        t.includes("暂不指定") ||
        /^[a-z][a-z0-9-]*$/.test(t) ||
        t.includes(" — ") ||
        t.includes(" - ")
      );
    });
    return midHasSystem ? mid : matrix[0] || [];
  })();

  const system_ids = sysQ.skip
    ? []
    : parseSystemsAnswer(systemsAns, sysQ.spec?.options || []);

  return {
    ok: true,
    topic: parsed.topic,
    system_ids,
    packChoice: packChoice || {},
  };
}

/**
 * bundle 答案统一决策（旧一轮三题降级；插件主路径已分步）。
 * @param {string[][]} matrix
 * @param {string} blendHeartRoot
 */
export function interpretOpenWizardBundle(matrix, blendHeartRoot) {
  const rows = Array.isArray(matrix) ? matrix : [];
  const cellsOf = (row) =>
    (Array.isArray(row) ? row : [])
      .map((x) => String(x ?? "").trim())
      .filter((x) => x && !/^unanswered$/i.test(x));
  const packRow = cellsOf(rows[0]);
  const allCells = rows.flatMap(cellsOf);
  const isContinueOptionLabel = (c) => /^续跑\s/.test(c);

  for (const c of packRow) {
    if (!isContinueOptionLabel(c)) continue;
    const hit = parseContinueCell(blendHeartRoot, c);
    if (hit) return { kind: "continue-direct", hit };
  }
  for (const c of packRow) {
    if (isContinueOptionLabel(c)) continue;
    const choice = parseRouteChoice(c, blendHeartRoot);
    if (choice) return { kind: "pack", choice };
  }
  const menuCell = packRow.find((c) => isContinueMenuChoice(c));
  if (menuCell) {
    for (const c of allCells) {
      if (isContinueMenuChoice(c)) continue;
      const hit = parseContinueCell(blendHeartRoot, c);
      if (hit) return { kind: "continue-direct", hit };
    }
    return { kind: "continue-menu" };
  }
  for (const c of packRow) {
    const hit = parseContinueCell(blendHeartRoot, c);
    if (hit) return { kind: "continue-direct", hit };
  }
  for (const c of allCells) {
    const hit = parseContinueCell(blendHeartRoot, c);
    if (hit) return { kind: "continue-direct", hit };
  }
  for (const c of allCells) {
    if (isContinueMenuChoice(c)) return { kind: "continue-menu" };
    if (isContinueOptionLabel(c)) continue;
    const choice = parseRouteChoice(c, blendHeartRoot);
    if (choice) return { kind: "pack", choice };
  }
  return { kind: "unrecognized" };
}

/**
 * @param {string} answerText
 * @param {{ forbiddenExact?: string[] }} [opts]
 */
export function parseTopicNameAnswer(answerText, opts = {}) {
  let t = String(answerText || "").trim();
  if (TOPIC_NAME_PLACEHOLDERS.has(t)) {
    return {
      ok: false,
      error:
        "任务名无效：你提交的是选项说明而不是任务名。请直接在输入框填写任务名。",
    };
  }
  t = t.split(/\r?\n/)[0].trim();
  if (
    t.startsWith("#") ||
    t.includes("题名无效") ||
    t.includes("题名已锁定") ||
    t.includes("【宿主")
  ) {
    return { ok: false, error: "请输入本题任务名（不要提交系统提示或标题）。" };
  }
  const forbidden = (opts.forbiddenExact || [])
    .map((x) => String(x || "").trim())
    .filter(Boolean);
  for (const f of forbidden) {
    if (t === f || t.toLowerCase() === f.toLowerCase()) {
      return {
        ok: false,
        error: "请输入本题自己的任务名，不要直接使用开发方式（Pack）名称。",
      };
    }
  }
  if (!opts.fromTopicSlot && /^\d+$/.test(t)) {
    return { ok: false, error: "请输入有意义的任务名（至少 2 字）。" };
  }
  if (t.length < 2) {
    return { ok: false, error: "请输入有意义的任务名（至少 2 字）。" };
  }
  // 短码拦截只用于「非任务名槽位」的答案（防 bundle 里系统答案串到题名）；
  // 最后一题 / 单题「任务名」槽位里用户真填的短名（如 rwre）应放行。
  if (!opts.fromTopicSlot && /^[a-z][a-z0-9-]*$/.test(t)) {
    return { ok: false, error: "请输入任务名，不要填业务系统短码。" };
  }
  const err = validateTopicName(t);
  if (err) return { ok: false, error: err };
  return { ok: true, topic: t };
}

/**
 * @param {string|string[]} answer
 * @param {Array<{label:string,description:string}>} options
 * @returns {string[]}
 */
export function parseSystemsAnswer(answer, options) {
  /** @type {string[]} */
  const parts = [];
  const pushSplit = (s) => {
    for (const p of String(s || "")
      .split(/[,，、\n;/|]+/)
      .map((x) => x.trim())
      .filter(Boolean)) {
      parts.push(p);
    }
  };
  if (Array.isArray(answer)) {
    for (const a of answer) pushSplit(a);
  } else {
    pushSplit(answer);
  }

  const opts = options || [];
  const byDesc = new Map(opts.map((o) => [String(o.description), o]));
  const byLabel = new Map(opts.map((o) => [String(o.label), o]));

  /** @type {string[]} */
  const ids = [];
  let none = false;
  for (const p of parts) {
    if (
      p === SYSTEMS_NONE_DESC ||
      p.includes("暂不指定") ||
      p.includes("暂不确定")
    ) {
      none = true;
      continue;
    }
    let hit = byDesc.get(p) || byLabel.get(p);
    if (!hit) {
      hit = opts.find((o) => {
        const id = String(o.description);
        const lab = String(o.label);
        return (
          p === id ||
          lab === p ||
          lab.startsWith(`${id} —`) ||
          lab.startsWith(`${id} -`) ||
          lab.startsWith(`${id}—`) ||
          p.startsWith(`${id} `) ||
          p.startsWith(`${id}—`) ||
          p.startsWith(`${id} -`)
        );
      });
    }
    if (hit) {
      if (hit.description === SYSTEMS_NONE_DESC) {
        none = true;
        continue;
      }
      ids.push(String(hit.description));
      continue;
    }
    if (/^[a-z][a-z0-9-]*$/.test(p)) ids.push(p);
  }
  if (none && !ids.length) return [];
  if (none && ids.length) return ids;
  return [...new Set(ids)];
}

/**
 * @param {string} step
 */
export function wizardNextQuestionNudge(step) {
  if (
    step === WIZARD_STEP.INTENT ||
    step === WIZARD_STEP.OPEN_BUNDLE ||
    step === WIZARD_STEP.PACK
  ) {
    return [
      "【宿主 · 开题】调用一次 question（宿主强制：先选续跑或 Pack）。",
      "答完前停住，勿连调、勿 route、勿 read、勿复述口播。",
    ].join("");
  }
  if (step === WIZARD_STEP.CONTINUE_PICK) {
    return [
      "【宿主 · 开题】再调一次 question（选要续跑的任务）。勿连调、勿 route。",
    ].join("");
  }
  if (step === WIZARD_STEP.NEW_TOPIC) {
    return [
      "【宿主 · 开题】再调一次 question（业务系统 + 任务名）。勿连调、勿 route。",
    ].join("");
  }
  if (step === WIZARD_STEP.TOPIC_NAME) {
    return [
      "【宿主 · 开题】任务名无效时再调一次 question（须含有效任务名）。勿连调、勿 route。",
    ].join("");
  }
  if (step === WIZARD_STEP.SYSTEMS) {
    return [
      "【宿主 · 开题】缺系统时再调一次 question 并勾选。勿连调、勿 route。",
    ].join("");
  }
  return "";
}

/**
 * @param {string[][]|null|undefined} matrix
 */
export function matrixHasUserAnswers(matrix) {
  if (!Array.isArray(matrix) || !matrix.length) return false;
  return matrix.some(
    (row) =>
      Array.isArray(row) &&
      row.some((x) => {
        const s = String(x ?? "").trim();
        return s && !/^unanswered$/i.test(s);
      }),
  );
}

/**
 * @param {string[][]} matrix
 * @param {{ forbiddenExact?: string[] }} [opts]
 */
export function resolveTopicAnswerFromMatrix(matrix, opts = {}) {
  const rows = Array.isArray(matrix) ? matrix : [];
  const tryList = (list, extraOpts = {}) => {
    let last = null;
    for (const c of list) {
      last = parseTopicNameAnswer(c, { ...opts, ...extraOpts });
      if (last.ok) return last;
    }
    return last;
  };

  if (rows.length >= 2) {
    const lastRow = (rows[rows.length - 1] || [])
      .map((x) => String(x ?? "").trim())
      .filter(Boolean);
    // 现行 bundle 顺序：… → 业务系统 → 任务名；最后一格就是任务名槽位。
    const fromLast = tryList(lastRow, { fromTopicSlot: true });
    if (fromLast?.ok) return fromLast;
  }

  if (rows.length >= 2) {
    const legacy = (rows[1] || [])
      .map((x) => String(x ?? "").trim())
      .filter(Boolean);
    const fromLegacy = tryList(legacy);
    if (fromLegacy?.ok) return fromLegacy;
  }

  /** @type {string[]} */
  const extras = [];
  for (let i = 1; i < rows.length; i++) {
    for (const cell of rows[i] || []) {
      const t = String(cell || "").trim();
      if (!t || /^unanswered$/i.test(t)) continue;
      if (t.includes("暂不指定")) continue;
      if (/^[a-z][a-z0-9-]*$/.test(t)) continue;
      if (!extras.includes(t)) extras.push(t);
    }
  }
  const fromExtras = tryList(extras);
  if (fromExtras?.ok) return fromExtras;

  return {
    ok: false,
    error:
      "请到最后一题「任务名」填写任务名后提交。",
  };
}
