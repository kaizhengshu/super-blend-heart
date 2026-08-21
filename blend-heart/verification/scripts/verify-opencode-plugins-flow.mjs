#!/usr/bin/env node
/**
 * 按流程核对 OpenCode 生产三插件加载面（不启动 OpenCode 宿主）。
 *
 * 流程：opencode.json 顺序 → pack-skills mount → welcome tools →
 *       createRuntime(按 Pack 开关) → stub 未注册
 *
 *   cd blend-heart && node verification/scripts/verify-opencode-plugins-flow.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOST_PLUGINS, applyPackRoute } from "../../.opencode/lib/bh-route-lib.js";
import { resolveMount, readActivePack } from "../../.opencode/lib/bh-pack-mount-lib.js";
import { createRuntime } from "../../.opencode/lib/bh-dev-runtime/create-runtime.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ocPath = path.join(ROOT, ".opencode/opencode.json");

/** @type {string[]} */
const fails = [];
/** @type {string[]} */
const oks = [];

function ok(m) {
  oks.push(m);
  console.log("OK ", m);
}
function fail(m) {
  fails.push(m);
  console.error("FAIL", m);
}

function loadOc() {
  return JSON.parse(fs.readFileSync(ocPath, "utf8"));
}

async function loadPluginModule(rel) {
  const abs = path.join(ROOT, ".opencode", rel.replace(/^\.\//, ""));
  return import(pathToFileUrl(abs));
}

function pathToFileUrl(p) {
  const normalized = path.resolve(p).replace(/\\/g, "/");
  return normalized.startsWith("/")
    ? `file://${normalized}`
    : `file:///${normalized}`;
}

async function main() {
  console.log("== 1. opencode.json ↔ HOST_PLUGINS ==");
  const oc = loadOc();
  const plugins = Array.isArray(oc.plugin) ? oc.plugin.map(String) : [];
  if (oc.default_agent !== "build") {
    fail(`default_agent=${oc.default_agent} 期望 build`);
  } else ok("default_agent=build");

  if (JSON.stringify(plugins) !== JSON.stringify([...HOST_PLUGINS])) {
    fail(
      `plugin 顺序/内容与 HOST_PLUGINS 不一致\n  json=${JSON.stringify(plugins)}\n  host=${JSON.stringify(HOST_PLUGINS)}`,
    );
  } else ok("plugin[] === HOST_PLUGINS（挂载→欢迎→运行时）");

  if (plugins.includes("./plugins/bh-compaction-preserve.js")) {
    fail("stub bh-compaction-preserve 不应出现在生产 plugin[]");
  } else ok("未注册 compaction stub");

  console.log("\n== 2. 插件模块可加载 + id ==");
  const packMod = await loadPluginModule("./plugins/bh-pack-skills.js");
  const welcomeMod = await loadPluginModule("./plugins/bh-session-welcome.js");
  const runtimeMod = await loadPluginModule("./plugins/bh-dev-runtime.js");

  if (packMod.default?.id !== "bh.pack-skills") fail("pack-skills id");
  else ok(`bh-pack-skills id=${packMod.default.id}`);
  if (welcomeMod.default?.id !== "bh.session-welcome.server") {
    fail(`welcome id=${welcomeMod.default?.id} 期望 bh.session-welcome.server`);
  } else ok(`bh-session-welcome id=${welcomeMod.default.id}`);
  if (runtimeMod.default?.id !== "bh.dev-runtime") fail("runtime id");
  else ok(`bh-dev-runtime id=${runtimeMod.default.id}`);

  console.log("\n== 3. Pack 挂载流（bh-pack-skills 逻辑） ==");
  const packs = ["chat", "bh-dev-assist", "bmad", "superpowers"];
  for (const p of packs) {
    applyPackRoute(ROOT, p);
    const mount = resolveMount(ROOT);
    if (mount.error === "pack_disabled") {
      ok(`skip ${p}（本机 pack_disabled）`);
      continue;
    }
    if (mount.active_pack !== p || mount.error) {
      fail(`resolveMount(${p}) active=${mount.active_pack} err=${mount.error}`);
    } else {
      ok(
        `mount ${p}: paths=${mount.paths.length} skills≈${mount.skills?.length ?? 0} entry=${mount.entry}`,
      );
    }
    if (p === "bmad" || p === "superpowers") {
      if (mount.paths.length < 3) fail(`${p} 应含 global + hourly + pack`);
      else ok(`${p} skills.paths 含 Pack 技能目录`);
    }
    if (p === "bh-dev-assist" || p === "chat") {
      // common(global) + pack_common(hourly) + 可选 local
      if (mount.paths.length < 2 || mount.paths.length > 3) {
        fail(`${p} 期望 global+hourly（±local），当前 ${mount.paths.length}`);
      } else ok(`${p} paths=${mount.paths.length}（global+hourly±local）`);
      if (!mount.skills?.includes("bh-skill-global-ping")) {
        fail(`${p} 应挂 common 技能 bh-skill-global-ping`);
      } else ok(`${p} 含 bh-skill-global-ping`);
    }
  }

  console.log("\n== 4. Welcome 插件表面（无 client 时工具仍应注册） ==");
  const welcomeServer = welcomeMod.default.server || welcomeMod.BhSessionWelcomePlugin;
  const welcomeApi = await welcomeServer({
    directory: ROOT,
    client: null,
  });
  const wTools = Object.keys(welcomeApi.tool || {});
  for (const t of ["bh_choose_route", "bh_switch_agent"]) {
    if (!wTools.includes(t)) fail(`welcome 缺 tool ${t}`);
    else ok(`welcome tool ${t}`);
  }
  if (typeof welcomeApi.event !== "function") fail("welcome 缺 event hook");
  else ok("welcome event hook 在位");
  if (typeof welcomeApi["chat.message"] !== "function" && typeof welcomeApi.event === "function") {
    // chat.message may exist - check
  }
  const welcomeHooks = Object.keys(welcomeApi).filter((k) => k !== "tool");
  ok(`welcome 其它面: ${welcomeHooks.join(", ") || "(none)"}`);

  console.log("\n== 5. Runtime 装配：仅 bh-dev-assist 重逻辑 ==");
  applyPackRoute(ROOT, "bh-dev-assist");
  const rtOn = createRuntime({ root: ROOT, client: null });
  if (!rtOn.runtimeEnabled) fail("active_pack=bh-dev-assist 时 runtimeEnabled 应为 true");
  else ok("runtimeEnabled=true（bh-dev-assist）");
  for (const t of [
    "bh_runtime_ensure_role",
    "bh_runtime_start_work",
  ]) {
    if (!rtOn.tools[t]) fail(`缺 tool ${t}`);
    else ok(`tool ${t}`);
  }
  if (rtOn.tools.bh_continuation_stop) {
    fail("weak_continuation 默认关时不应注册 bh_continuation_stop");
  } else ok("无 bh_continuation_stop（能力默认关）");
  if (!rtOn.hooks["tool.execute.before"]) fail("缺 tool.execute.before 门禁");
  else ok("tool.execute.before（intent/工人门禁）");
  if (!rtOn.hooks["tool.execute.after"]) fail("proximity 开时缺 tool.execute.after");
  else ok("tool.execute.after（邻近 AGENTS）");
  if (!rtOn.hooks.event) fail("缺 event hook");
  else ok("event hook（压缩/邻近清理）");
  if (!rtOn.hooks["experimental.session.compacting"]) {
    fail("compaction_preserve 开时缺 compacting hook");
  } else ok("experimental.session.compacting");

  applyPackRoute(ROOT, "chat");
  const rtOff = createRuntime({ root: ROOT, client: null });
  if (rtOff.runtimeEnabled) fail("chat Pack 时 runtime 不应 enabled");
  else ok("chat → runtimeEnabled=false（no-op 独有逻辑）");
  if (Object.keys(rtOff.tools).length > 0) fail("chat 时不应暴露 runtime tools");
  else ok("chat → tools 空");
  if (rtOff.hooks["tool.execute.before"]) fail("chat 不应挂 intent 门禁");
  else ok("chat → 无 tool.execute.before");
  if (!rtOff.hooks["tool.execute.after"] && !rtOff.hooks.event) {
    if (rtOff.proximityAgents || rtOff.compactionPreserveEnabled) {
      fail("chat 仍应挂二级共用 hooks（proximity/compaction）");
    } else ok("chat → 共用 hooks 随 Pack 能力关闭");
  } else ok("chat → 仍有共用 hooks");

  applyPackRoute(ROOT, "bmad");
  const rtBmad = createRuntime({ root: ROOT, client: null });
  if (rtBmad.runtimeEnabled || Object.keys(rtBmad.tools).length) {
    fail("bmad 应 no-op runtime");
  } else ok("bmad → runtime no-op");

  applyPackRoute(ROOT, "superpowers");
  const rtSp = createRuntime({ root: ROOT, client: null });
  if (rtSp.runtimeEnabled || Object.keys(rtSp.tools).length) {
    fail("superpowers 应 no-op runtime");
  } else ok("superpowers → runtime no-op");

  console.log("\n== 6. Runtime 插件接线（server 返回面） ==");
  applyPackRoute(ROOT, "bh-dev-assist");
  const runtimeServer = runtimeMod.default.server || runtimeMod.BhDevRuntimePlugin;
  const rtApi = await runtimeServer({ directory: ROOT, client: null });
  if (!rtApi.tool?.bh_runtime_start_work) fail("插件出口缺 start_work");
  else ok("bh-dev-runtime.js 导出 tools");
  if (!rtApi["tool.execute.before"]) fail("插件出口缺 before hook");
  else ok("bh-dev-runtime.js 导出 before hook");
  if (typeof rtApi.dispose !== "function") fail("缺 dispose");
  else ok("dispose 在位");

  console.log("\n== 7. pack-skills config / chat.params Pack system ==");
  applyPackRoute(ROOT, "superpowers");
  let cfgPack = "superpowers";
  if (resolveMount(ROOT).error === "pack_disabled") {
    applyPackRoute(ROOT, "chat");
    cfgPack = "chat";
    ok("config 用 chat 代替（superpowers pack_disabled）");
  }
  const packServer = packMod.default.server || packMod.BhPackSkillsPlugin;
  const packApi = await packServer({ directory: ROOT });
  if (typeof packApi.config !== "function") fail("pack-skills 缺 config hook");
  else ok("pack-skills config hook");
  if (typeof packApi["chat.params"] !== "function") {
    fail("缺 chat.params（Pack system → input.system）");
  } else ok("chat.params 在位（doc-index + 全局/Pack nudge）");
  const cfg = { permission: { "*": "allow" }, skills: {} };
  await packApi.config(cfg);
  if (!Array.isArray(cfg.skills?.paths) || cfg.skills.paths.length < 2) {
    fail(`${cfgPack} config 后 paths 异常: ${JSON.stringify(cfg.skills)}`);
  } else ok(`config 注入 paths×${cfg.skills.paths.length}`);
  const params = { system: "base" };
  await packApi["chat.params"](params);
  const sys = String(params.system || "");
  if (!sys.includes("[bh-doc-index]")) {
    fail("chat.params 未注入 [bh-doc-index]");
  } else ok("chat.params 注入 [bh-doc-index]");
  if (!sys.includes("[bh-system-nudge]")) {
    fail("chat.params 未注入 [bh-system-nudge]");
  } else ok("chat.params 注入 [bh-system-nudge]");

  // restore default
  applyPackRoute(ROOT, "bh-dev-assist");
  if (readActivePack(ROOT) !== "bh-dev-assist") fail("未能恢复 active_pack");
  else ok("恢复 active_pack=bh-dev-assist");

  console.log("\n========");
  console.log(`OK=${oks.length} FAIL=${fails.length}`);
  if (fails.length) {
    console.error("失败项:\n- " + fails.join("\n- "));
    process.exitCode = 1;
  } else {
    console.log("流程核对通过：三插件加载面与 Pack 感知开关符合设计。");
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
