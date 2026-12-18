/**
 * 环境门禁全链路集成：配置 → 探测 → agent/融融两版 → 批跑/融融提示词拼装
 * Run: node verification/scripts/test-bh-env-integration.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { composeRunPrompt } from "../../tools/bh-batch-runner/opencode-completion-lib.mjs";
import { composeRongrongIdlePrompt } from "../../.opencode/lib/bh-supervisor-prompt-lib.js";
import {
  saveLocalEnvConfig,
  resolveAgentEnvGate,
  resolveSupervisorEnvGate,
} from "../../.opencode/lib/bh-local-env-lib.js";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "bh-env-int-"));
}

function fakeMvnJava(root) {
  fs.mkdirSync(path.join(root, "bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "bin", "mvn.cmd"), "");
  fs.mkdirSync(path.join(root, "jdk", "bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "jdk", "bin", "java.exe"), "");
  return {
    mvnPath: path.join(root, "bin", "mvn.cmd"),
    javaPath: path.join(root, "jdk"),
  };
}

// A. 本地数据库连接关闭：执行 Agent 与融融同一事实、不同措辞
{
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  const { mvnPath, javaPath } = fakeMvnJava(root);
  saveLocalEnvConfig(root, {
    env_version: 1,
    tools: {
      mvn: { enabled: true, path: mvnPath },
      java_home: { enabled: true, path: javaPath },
      mysql: { enabled: false },
    },
  });

  const agentGate = await resolveAgentEnvGate(root);
  const supervisorGate = await resolveSupervisorEnvGate(root);
  assert(agentGate.includes("缺失：本地数据库连接"), "A agent missing fact");
  assert(supervisorGate.includes("缺失：本地数据库连接"), "A supervisor same fact");
  assert(agentGate.includes("禁止一切"), "A agent prohibit");
  assert(supervisorGate.includes("不要反复催办"), "A supervisor nag rule");

  const batch = composeRunPrompt("续跑本题：读 topic-progress.md", { envGate: agentGate });
  assert(batch.includes("## 四、本机工具环境"), "A env gate as section four");
  assert(batch.includes("可用：mvn、JAVA_HOME"), "A batch has agent gate facts");
  assert(!batch.includes("【批跑运行纪律】"), "A discipline moved to system standards");

  const sup = composeRongrongIdlePrompt({
    instruction: "先读任务",
    jobPrompt: "续跑本题",
    latestReply: '{"batch_completion":{"completed":false,"blocked_reason":"本机未启用数据库连接"}}',
    round: 1,
    maxRounds: 5,
    envFacts: supervisorGate,
  });
  assert(sup.includes("【本机工具环境约束】"), "A supervisor prompt has gate");
  assert(sup.includes("非执行 Agent 失职"), "A supervisor reason present");
}

// B. 全部可用：无禁止语
{
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  const { mvnPath, javaPath } = fakeMvnJava(root);
  saveLocalEnvConfig(root, {
    env_version: 1,
    tools: {
      mvn: { enabled: true, path: mvnPath },
      java_home: { enabled: true, path: javaPath },
      mysql: { enabled: true },
    },
  });
  const agentGate = await resolveAgentEnvGate(root);
  assert(agentGate.includes("可用：mvn、JAVA_HOME、本地数据库连接"), "B all available");
  assert(agentGate.includes("缺失：（无）"), "B no missing");
  assert(!agentGate.includes("禁止一切"), "B no prohibit");
}

// C. 未配置任何工具：不生成也不拼接环境门禁
{
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  saveLocalEnvConfig(root, {
    env_version: 1,
    tools: {
      mvn: { enabled: false, path: "" },
      java_home: { enabled: false, path: "" },
      mysql: { enabled: false },
    },
  });
  const agentGate = await resolveAgentEnvGate(root);
  const supervisorGate = await resolveSupervisorEnvGate(root);
  assert(agentGate === "", "C agent gate empty when unconfigured");
  assert(supervisorGate === "", "C supervisor gate empty when unconfigured");

  const batch = composeRunPrompt("续跑本题：读 topic-progress.md", { envGate: agentGate });
  assert(!batch.includes("四、本机工具环境"), "C batch omits env section");
  assert(!batch.includes("bh-env-gate"), "C batch has no gate block");

  const sup = composeRongrongIdlePrompt({
    instruction: "先读任务",
    jobPrompt: "续跑本题",
    latestReply: "done",
    round: 1,
    maxRounds: 5,
    envFacts: supervisorGate,
  });
  assert(!sup.includes("本机工具环境约束"), "C supervisor omits gate");
}

console.log("test-bh-env-integration: PASS");
