#!/usr/bin/env node
/**
 * 冷启动扳机仍短；正式开题改走 /bh-start-topic，不要求扳机含「调 question」。
 */
import { WELCOME_BOOT_TRIGGER } from "../../.opencode/lib/bh-route-lib.js";

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed++;
  } else {
    console.log("OK  ", msg);
  }
}

assert(
  WELCOME_BOOT_TRIGGER === "——融核。开发作业序列启动。请提交模式决议。" ||
    WELCOME_BOOT_TRIGGER.includes("融核"),
  "trigger mentions 融核",
);
assert(WELCOME_BOOT_TRIGGER.length < 80, "trigger short enough for TUI");
assert(!WELCOME_BOOT_TRIGGER.includes("\n"), "single line");

if (failed) process.exit(1);
console.log("test-welcome-boot-trigger: OK");
