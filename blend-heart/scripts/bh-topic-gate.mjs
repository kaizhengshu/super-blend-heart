#!/usr/bin/env node
// ↑ shebang：在 Unix 上可直接 ./bh-topic-gate.mjs 用 node 跑；Windows 仍用 node 命令
/**
 * bh-dev-assist 产物 / 开工门禁（只读检查，不改 stage）
 *
 *   node scripts/bh-topic-gate.mjs --topic merchant-crud
 *   node scripts/bh-topic-gate.mjs --topic merchant-crud --stage approve
 *   node scripts/bh-topic-gate.mjs --topic merchant-crud --stage start
 *   node scripts/bh-topic-gate.mjs --topic merchant-crud --stage start --json
 *
 * --stage:
 *   artifacts  默认：澄清确认 + 总/分规格 + 分计划 + plan 待办
 *   approve    同上（批准前自检；不要求 stage=approved）
 *   start      同上 + stage 须在 approved|execute|verify|deliver（对照 /bh-start-work）
 */
import path from "node:path"; // Node 路径工具（join / resolve / dirname）
import { fileURLToPath } from "node:url"; // 把 import.meta.url 转成本地文件路径
import { createTopicStageManager } from "../.opencode/lib/bh-dev-runtime/topic-stage-manager.js"; // 题目录 / 产物门禁 / stage 管理
import { checkTopic } from "../.opencode/lib/bh-topic-contract-lib.js"; // 校验 task-topic.md 契约

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // 本脚本在 scripts/，上一级 = blend-heart 根

function arg(name, def = null) {
  // 读 --name 后面的值；没有该参数则返回 def
  const i = process.argv.indexOf(`--${name}`); // 在命令行参数里找 --name 的下标
  if (i < 0) return def; // 没找到 → 用默认值
  return process.argv[i + 1] ?? def; // 找到 → 取下一个参数；若缺省也回退 def
}
function flag(name) {
  // 读布尔开关：命令行里有没有 --name
  return process.argv.includes(`--${name}`); // true/false
}

const topic = arg("topic"); // 必填：题名，如 merchant-crud
const workflow = arg("workflow", "bh-dev-assist"); // Pack/workflow，默认日常开发助手
const stageMode = String(arg("stage", "artifacts") || "artifacts").toLowerCase(); // 检查档：artifacts|approve|start
const wantJson = flag("json"); // 是否 JSON 输出（给 agent/CI）

if (!topic) {
  // 没给 --topic：打印用法并失败退出
  console.error(
    "用法: node scripts/bh-topic-gate.mjs --topic <名> [--workflow bh-dev-assist] [--stage artifacts|approve|start] [--json]",
  ); // 用人话说明怎么调
  process.exit(1); // exit 1 = 参数错误
}

if (!["artifacts", "approve", "start"].includes(stageMode)) {
  // --stage 写错了也不往下跑
  console.error(`未知 --stage=${stageMode}（仅 artifacts|approve|start）`); // 提示合法取值
  process.exit(1); // 同样按参数错误退出
}

const contract = checkTopic(root, { topic, workflow }); // ① 查 task-topic.md 契约是否合法
const mgr = createTopicStageManager(root); // ② 创建 Topic/Stage 管理器（绑到 blend-heart 根）
const resolved = mgr.resolveTopic(topic); // ③ 解析题目录：design-docs/bh-dev-assist/<topic>

/** @type {{ code: string, message: string }[]} */
const errors = []; // 收集失败项（契约错 + 产物缺 + stage 不对）
/** @type {string[]} */
const hints = []; // 给人看的下一步提示（不计入 ok/fail 判定以外的说明）

if (!contract.ok) {
  // 契约检查没过：把契约错误并进 errors
  for (const e of contract.errors) {
    // 逐条拷贝
    errors.push({ code: e.code || "T", message: e.message }); // 无 code 时用 "T"
  }
}

if (!resolved) {
  // 题目录找不到
  errors.push({
    code: "G01", // gate 自有错误码：解析失败
    message: `无法解析题目录：${workflow}/${topic}`, // 写清期望路径语义
  });
} else {
  // 题目录存在：做产物与待办检查
  const status = mgr.readStatus(resolved.dir); // 读 agent_status.json（可能为 null）
  const artifacts = mgr.assertTopicArtifacts(resolved.dir, status); // 澄清确认 + 总/分规格 + 分计划
  const hasTodos = mgr.planHasTodos(resolved.dir); // plan.md 是否有 ## 待办与勾选行
  const stage = String(status?.stage || ""); // 当前 stage 字符串；无 status 则空串

  if (!artifacts.ok) {
    // 产物不完整或人确认未勾
    for (const e of artifacts.errors) {
      // 语义错误（如人确认未勾）
      errors.push({ code: "G10", message: e }); // G10 = 产物语义问题
    }
    for (const m of artifacts.missing) {
      // 缺文件列表
      errors.push({ code: "G11", message: `缺少 ${m}` }); // G11 = 缺相对路径文件
    }
  }
  if (!hasTodos) {
    // 没有可勾选待办也不能批准/开工
    errors.push({
      code: "G12", // G12 = plan 待办结构不对
      message: "plan.md 缺少「## 待办」或可勾选条目（- [ ] / - [x]）",
    });
  }

  if (stageMode === "approve") {
    // approve 档：检查集与 artifacts 相同，只多给 hint
    hints.push(
      artifacts.ok && hasTodos
        ? "产物齐：人批准后把 agent_status.stage 写成 approved，再 /bh-start-work" // 通过时的下一步
        : "先补齐产物与人确认，再请人批准", // 未通过时的下一步
    );
  }

  if (stageMode === "start") {
    // start 档：还要对照 /bh-start-work 的 stage 要求
    const okStage = ["approved", "execute", "verify", "deliver"].includes(stage); // 这四档才允许开工/重入
    if (!okStage) {
      // stage 还在 align/plan 等 → 拒绝
      errors.push({
        code: "G20", // G20 = stage 未到可开工
        message: `stage=${stage || "(空)"}，开工须先到 approved（人批准）`,
      });
    }
    hints.push(
      errors.length === 0
        ? "可打 /bh-start-work 或调 bh_runtime_start_work" // 全绿
        : "补齐后重跑本命令 --stage start", // 还有错
    );
  }

  if (stageMode === "artifacts" && errors.length === 0) {
    // 默认档全绿时的说明：特意提醒没查 approved
    hints.push("产物门禁通过（未检查 stage 是否已批准）");
  }

  const payload = {
    // 统一结果对象（给人读 / --json）
    ok: errors.length === 0, // 无 errors 才算通过
    topic, // 题名回显
    workflow, // workflow 回显
    dir: resolved.dir, // 题目录绝对路径
    stageMode, // 本次用的检查档
    stage: stage || null, // 盘上 stage；空则 null
    systems: artifacts.systems || [], // 解析到的系统 ID 列表
    planHasTodos: hasTodos, // 待办结构是否 OK
    artifactsOk: artifacts.ok, // 产物断言是否 OK
    errors, // 错误明细
    hints, // 提示明细
  };

  if (wantJson) {
    // CI / agent：整包 JSON
    console.log(JSON.stringify(payload, null, 2)); // 缩进 2 方便读
  } else {
    // 终端人读格式
    if (payload.ok) {
      // 通过
      console.log(`OK  ${workflow}/${topic}  [--stage ${stageMode}]  stage=${stage || "?"}`); // 一行总览
      if (payload.systems.length) {
        // 有系统列表就打印
        console.log(`  systems: ${payload.systems.join(", ")}`); // 逗号拼接
      }
      for (const h of hints) console.log(`  → ${h}`); // 逐条 hint
    } else {
      // 失败
      console.log(`FAIL ${workflow}/${topic}  [--stage ${stageMode}]  stage=${stage || "?"}`); // 一行总览
      for (const e of errors) console.log(`  [${e.code}] ${e.message}`); // 带错误码
      for (const h of hints) console.log(`  → ${h}`); // 失败时也给下一步
    }
  }

  process.exit(payload.ok ? 0 : 2); // 0=通过；2=门禁未过（与契约脚本习惯一致）
}

// 走到这里说明 resolved 为 null（上面 else 已 exit）；G01 已推进 errors
if (wantJson) {
  // 无题目录时的 JSON 失败包
  console.log(
    JSON.stringify(
      {
        ok: false, // 固定失败
        topic, // 回显
        workflow, // 回显
        stageMode, // 回显
        errors, // 含 G01 等
        hints, // 通常为空
      },
      null,
      2,
    ),
  );
} else {
  // 人读失败
  console.log(`FAIL ${workflow}/${topic}`); // 简短失败头
  for (const e of errors) console.log(`  [${e.code}] ${e.message}`); // 打印错误
}
process.exit(2); // 无题目录一律失败退出
