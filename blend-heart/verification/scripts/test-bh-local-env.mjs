/**
 * 本机工具环境门禁 — 单测
 * Run: node verification/scripts/test-bh-local-env.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadLocalEnvConfig,
  saveLocalEnvConfig,
  getLocalUserId,
  buildEnvGate,
  probeLocalEnv,
  applyEnvNudgeToSystemNudge,
  isLocalEnvConfigured,
  ENV_GATE_BEGIN,
  ENV_GATE_END,
} from "../../.opencode/lib/bh-local-env-lib.js";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "bh-env-test-"));
}

// 1. buildEnvGate：两角色 + 无路径/密钥泄漏
{
  const snap = { available: ["mvn", "java_home"], missing: ["mysql"] };
  const agent = buildEnvGate(snap, "agent");
  assert(agent.includes("缺失：本地数据库连接"), "agent missing list");
  assert(agent.includes("禁止一切"), "agent prohibition");
  assert(!agent.includes("C:/") && !agent.includes("D:/"), "agent leaks abs path");
  assert(!agent.includes("password") && !agent.includes("密码"), "agent leaks secret");

  const sup = buildEnvGate(snap, "supervisor");
  assert(sup.includes("非执行 Agent 失职"), "supervisor marks environment");
  assert(sup.includes("不要反复催办"), "supervisor forbids nagging");

  const allMissing = buildEnvGate({ available: [], missing: ["mvn", "java_home", "mysql"] }, "agent");
  assert(allMissing.includes("mvn、JAVA_HOME、本地数据库连接"), "all missing list");
  assert(allMissing.includes("禁止一切"), "all missing prohibit");

  // 未配置（显式 configured=false）不生成门禁块
  assert(buildEnvGate({ configured: false, available: [], missing: ["mvn"] }, "agent") === "", "unconfigured agent gate empty");
  assert(buildEnvGate({ configured: false, available: [], missing: ["mvn"] }, "supervisor") === "", "unconfigured supervisor gate empty");
  assert(isLocalEnvConfigured({ tools: { mvn: { enabled: false }, java_home: { enabled: false }, mysql: { enabled: false } } }) === false, "all disabled is unconfigured");
  assert(isLocalEnvConfigured({ tools: { mvn: { enabled: true }, java_home: { enabled: false }, mysql: { enabled: false } } }) === true, "any enabled is configured");
}

// 2. 配置读写往返
{
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  saveLocalEnvConfig(root, {
    env_version: 1,
    tools: {
      mvn: { enabled: true, path: "D:/mvn.cmd" },
      mysql: { enabled: true },
    },
    identity: { userId: "U-042" },
  });
  const loaded = loadLocalEnvConfig(root);
  assert(loaded.tools.mvn.enabled === true, "mvn enabled roundtrip");
  assert(loaded.tools.mvn.path === "D:/mvn.cmd", "mvn path roundtrip");
  assert(loaded.tools.mysql.enabled === true, "mysql capability switch roundtrip");
  assert(!Object.hasOwn(loaded.tools.mysql, "user"), "mysql must not persist credentials");
  assert(loaded.identity?.userId === "U-042", "userId roundtrip");
  assert(getLocalUserId(root) === "U-042", "getLocalUserId reads configured id");
  const cleared = saveLocalEnvConfig(root, { env_version: 1, tools: {} });
  assert(cleared.identity?.userId === "", "missing identity resets to empty userId");

  // 数据库连接信息不会进入本地环境配置或提示词
  const gate = buildEnvGate({ available: [], missing: ["mysql"] }, "agent");
  assert(!gate.includes("mall"), "gate must not leak mysql user/password");
}

// 3. probe 确定性（文件存在 → 可用；未启用 → 缺失）
{
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, "bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "bin", "mvn.cmd"), "");
  fs.mkdirSync(path.join(root, "jdk", "bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "jdk", "bin", "java.exe"), "");
  const snap = await probeLocalEnv(root, {
    env_version: 1,
    tools: {
      mvn: { enabled: true, path: path.join(root, "bin", "mvn.cmd") },
      java_home: { enabled: true, path: path.join(root, "jdk") },
      mysql: { enabled: false },
    },
  });
  assert(snap.available.includes("mvn"), "mvn available");
  assert(snap.available.includes("java_home"), "java_home available");
  assert(snap.missing.includes("mysql"), "mysql missing");
  assert(snap.details?.mvn?.ok === true, "mvn detail ok");
  assert(snap.details?.java_home?.ok === true, "java_home detail ok");
  assert(snap.details?.mysql?.ok === false, "mysql detail not ok");
  assert(String(snap.details?.mysql?.reason).includes("未声明支持"), "mysql reason explains disabled");

  // enabled 但路径无效 → 按缺失处理（安全默认）
  const bad = await probeLocalEnv(root, {
    env_version: 1,
    tools: {
      mvn: { enabled: true, path: path.join(root, "does-not-exist.cmd") },
      java_home: { enabled: false, path: "" },
      mysql: { enabled: false },
    },
  });
  assert(bad.missing.includes("mvn"), "enabled-but-invalid mvn counts missing");
  assert(bad.details?.mvn?.ok === false, "bad mvn detail not ok");
  assert(String(bad.details?.mvn?.reason).includes("路径不存在"), "bad mvn reason explains path");

  const mysqlEnabled = await probeLocalEnv(root, {
    tools: { mysql: { enabled: true } },
  });
  assert(mysqlEnabled.available.includes("mysql"), "mysql switch declares capability available");
  assert(mysqlEnabled.details?.mysql?.reason.includes("已声明支持"), "mysql reason explains switch");

  // 全部未启用 → snapshot.configured=false，门禁块为空
  const unconfigured = await probeLocalEnv(root, {
    tools: {
      mvn: { enabled: false, path: "" },
      java_home: { enabled: false, path: "" },
      mysql: { enabled: false },
    },
  });
  assert(unconfigured.configured === false, "unconfigured snapshot flag");
  assert(buildEnvGate(unconfigured, "agent") === "", "unconfigured probe yields empty gate");
}

// 4. nudge 幂等写入：两次只留一个区间
{
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, "registry"), { recursive: true });
  const file = path.join(root, "registry", "system-nudge.md");
  fs.writeFileSync(file, "base\n", "utf8");
  const block = `${ENV_GATE_BEGIN}\nX\n${ENV_GATE_END}`;

  const r1 = applyEnvNudgeToSystemNudge(root, block);
  assert(r1.ok && r1.created === true, "first apply creates");
  const b1 = fs.readFileSync(file, "utf8");
  assert(b1.split(ENV_GATE_BEGIN).length - 1 === 1, "one section after first");

  const r2 = applyEnvNudgeToSystemNudge(root, block);
  assert(r2.ok && r2.created === false, "second apply updates");
  const b2 = fs.readFileSync(file, "utf8");
  assert(b2.split(ENV_GATE_BEGIN).length - 1 === 1, "one section after second");
  assert(b2.split(ENV_GATE_END).length - 1 === 1, "one end after second");

  // 未配置（空门禁）→ 移除已有门禁块，不留空块
  const r3 = applyEnvNudgeToSystemNudge(root, "");
  assert(r3.ok && r3.removed === true, "empty block removes gate");
  const b3 = fs.readFileSync(file, "utf8");
  assert(!b3.includes(ENV_GATE_BEGIN) && !b3.includes(ENV_GATE_END), "gate removed");
  assert(b3.trim() === "base", "base content preserved after removal");

  const r4 = applyEnvNudgeToSystemNudge(root, "");
  assert(r4.ok && r4.removed === false, "empty block on clean file is no-op");
  assert(fs.readFileSync(file, "utf8").trim() === "base", "no-op keeps content");
}

console.log("test-bh-local-env: PASS");
