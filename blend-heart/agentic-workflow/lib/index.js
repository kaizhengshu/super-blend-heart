/**
 * superagent 模块入口：特性开关 + 统一导出。
 */
export const FEATURE_FLAG = "SUPERAGENT_ENABLED";

export function isEnabled() {
  return process.env[FEATURE_FLAG] === "1";
}

export { Mission, createMission, validatePlan, NODE_KINDS } from "./engine.js";
export { createStubPort, buildPrompt } from "./port.js";
export { parseCommand, createTranscriptStore, createLocalChannel } from "./channel.js";
export { inWindow, windowLabel, beijingNow } from "./time.js";
export { createMemory, memGet, memSet, assertMemoryRead, assertMemoryWrite } from "./memory.js";
export { stateDir, missionDir, saveMission, loadMission, appendEvent, readEvents, saveCheckpoint, loadCheckpoint } from "./state.js";
export { listTemplates, loadTemplate, resolveTemplate, instantiate, preview } from "./templates.js";
export { matchTemplate, proposePlan, attributeFailure, proposeRetro, butlerAsk } from "./butler.js";
export { createConsoleClient, nodeJobOf, entryJobOf, createConsolePort, collectConsoleOutputs } from "./bh.js";
export { listMissions, missionContext, registerMission, tickOne } from "./runner.js";
