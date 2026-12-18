import test from "node:test";
import assert from "node:assert/strict";
import { inWindow, windowLabel, beijingNow } from "../lib/time.js";

test("beijingNow：UTC 转北京时间", () => {
  // 2026-12-15 12:00 UTC = 北京 20:00
  const t = beijingNow(new Date("2026-12-15T12:00:00Z"));
  assert.equal(t.hour, 20);
  assert.equal(t.day, 15);
});

test("inWindow：当日区间", () => {
  const win = { from: "09:00", to: "18:00" };
  assert.equal(inWindow(win, new Date("2026-12-15T02:00:00Z")), true);  // 北京 10:00
  assert.equal(inWindow(win, new Date("2026-12-15T12:00:00Z")), false); // 北京 20:00
});

test("inWindow：跨天区间（夜间免费）", () => {
  const win = { from: "20:00", to: "08:00" };
  assert.equal(inWindow(win, new Date("2026-12-15T12:00:00Z")), true);  // 北京 20:00
  assert.equal(inWindow(win, new Date("2026-12-14T16:00:00Z")), true);  // 北京 00:00
  assert.equal(inWindow(win, new Date("2026-12-15T04:00:00Z")), false); // 北京 12:00
});

test("inWindow：按星期过滤", () => {
  const win = { days: [1], from: "00:00", to: "23:59" }; // 只周一
  // 2026-12-14 是周一（UTC 周一 00:00 → 北京周一 08:00）
  assert.equal(inWindow(win, new Date("2026-12-14T00:00:00Z")), true);
  assert.equal(inWindow(win, new Date("2026-12-15T00:00:00Z")), false);
});

test("windowLabel", () => {
  assert.match(windowLabel({ from: "20:00", to: "08:00" }), /20:00–08:00/);
  assert.equal(windowLabel(null), "不限时段");
});
