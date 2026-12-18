// Run against the production web build (BH_TEST_DIST can point at a separate Vite build).
// Never start a business project, real model, OS notification or company distributor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { isolatedConsole } from "../../agentic-workflow/tests/helpers/isolated-console.mjs";
import { describe } from "../src/workflows/notifications/model.js";

const screenDir = process.env.BH_TEST_SCREENSHOTS;
const messages = "/api/v1/notifications";
const capture = (page, name) => screenDir && page.screenshot({ path: join(screenDir, "notice-" + name + ".png") });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });

test("消息只定位实例与节点，不携带旧轮次、审批指令或消息中的跳转地址", () => {
  const runId = "wf-" + "a".repeat(32);
  const data = { runId, nodeId: "gate", revision: 4, attempt: 2, action: "approve", url: "/batch" };
  const old = { source: { kind: "workflow", id: runId }, messageKind: "notification",
    metadata: { workflow: data }, workflowActive: false };
  assert.deepEqual(describe(old).target, { path: "/flows/instances/" + runId, query: { node: "gate", inspect: "task" } });
  const unavailable = describe({ ...old, workflowActive: undefined });
  assert.equal(unavailable.target, null);
  assert.equal(unavailable.active, false);
  const other = describe({ ...old, source: { kind: "console" } });
  assert.equal(other.target, null);
  const invalid = describe({ ...old, metadata: { workflow: { ...data, nodeId: "/elsewhere" } } });
  assert.equal(invalid.target, null);
  const mixed = describe({ ...old, messageKind: "executable-prompt" });
  assert.equal(mixed.target, null);
  assert.equal(mixed.prompt, false);
});

async function createApproval(host, title = "门店结算确认") {
  const gate = { id: "gate", name: title, kind: "human", checklist: ["已核对取整规则"] };
  const { template } = await host.api("/templates", {
    template: { name: "门店对账 · " + title, steps: [{ nodes: [gate] }] },
  });
  const body = { source: template.source, templateId: template.id, digest: template.digest, inputs: { requirement: "复核对账结果" } };
  const { token } = await host.api("/preview", body);
  const { run } = await host.api("/runs", { ...body, token, requestKey: randomUUID() });
  const page = await host.http(messages + "?source=workflow");
  const row = page.messages.find(item => item.metadata.workflow.runId === run.id);
  assert.equal(row?.workflowActive, true, "人工节点应该生成本地待办");
  return { row, run };
}

async function openWorkspace(t) {
  const host = await isolatedConsole(t, { web: !process.env.BH_TEST_DIST });
  if (process.env.BH_TEST_DIST) cpSync(process.env.BH_TEST_DIST, join(host.root, "bh-web", "dist"), { recursive: true });
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [], actions = [], expected = [];
  t.after(async () => { await browser.close(); assert.deepEqual(errors, []); assert.deepEqual(actions, expected); });
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, serviceWorkers: "block", reducedMotion: "reduce" });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== host.url) return route.abort();
    if (/\/(commands|accept|reject|execute|cancel)$/.test(url.pathname)) actions.push(url.pathname);
    return route.continue();
  });
  await context.addInitScript(() => {
    window.notices = [];
    window.permissionRequests = 0;
    window.Notification = class {
      static permission = "default";
      static async requestPermission() { window.permissionRequests++; return this.permission = window.allowNotifications ? "granted" : "denied"; }
      constructor(title, options) { window.notices.push({ title, options }); }
      close() {}
    };
  });
  context.setDefaultTimeout(8000);
  context.on("page", p => {
    p.on("pageerror", e => errors.push(e.message));
    p.on("console", m => { if (m.type() === "warning" && m.text().includes("[Vue warn]")) errors.push(m.text().slice(0, 160)); });
  });
  const page = await context.newPage();
  await page.goto(host.url + "/flows/templates");
  await button(page, "打开消息通知").waitFor();
  return { host, page, context, expected };
}

async function reconnect(page) {
  const done = page.waitForResponse(res => res.url().includes("/notifications?") && res.url().includes("source=workflow") && res.ok());
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await done;
}

test("流程提醒只打开最新节点，离线恢复、历史与普通消息互不干扰", async t => {
  const { host, page } = await openWorkspace(t);
  const { row, run } = await createApproval(host);
  const target = "/flows/instances/" + run.id;
  const toast = page.getByRole("status", { name: "流程待办" });
  await reconnect(page);
  await toast.getByText("门店结算确认", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.permissionRequests), 0);
  await capture(page, "toast");
  await button(toast, "查看节点").press("Enter");
  await page.waitForURL(url => url.pathname === target && url.searchParams.get("node") === "gate");
  await page.getByText("已核对取整规则").first().waitFor();
  assert.ok((await host.http(messages + "?source=workflow")).messages[0].readAt);
  await host.api("/runs/" + run.id + "/commands", { type: "approve", checked: ["已核对取整规则"], revision: run.revision, nodeId: "gate" });
  await host.http(messages + "/" + row.id + "/unread", {});
  const [old] = (await host.http(messages + "?source=workflow")).messages;
  assert.equal(old.workflowActive, false);
  await host.http(messages, { title: "已生成对账日报", content: "报告已归档", type: "other" }, 201);
  await page.goto(host.url + "/notifications?messageKind=workflow");
  const listing = page.locator(".notifications-page");
  await listing.getByText("历史提醒", { exact: true }).waitFor();
  assert.equal(await listing.getByText("已生成对账日报").count(), 0);
  assert.equal(await toast.count(), 0);
  await capture(page, "history");
  await button(listing, "查看节点").first().click();
  await page.waitForURL(url => url.pathname === target && url.searchParams.get("node") === "gate");
  await page.locator("[data-node-inspector]").waitFor();
  assert.equal(await button(page, "确认通过").count(), 0);
  await button(page, "收起节点详情").click();
  await page.setViewportSize({ width: 390, height: 850 });
  await button(page, "打开消息通知").click();
  const drawer = page.locator(".notice-drawer");
  await drawer.getByText("已生成对账日报").click();
  await page.locator(".notice-detail-dialog").getByText("报告已归档").waitFor();
  await page.keyboard.press("Escape");
  await drawer.getByText("流程提醒", { exact: true }).click();
  await drawer.getByText("历史提醒", { exact: true }).waitFor();
  await capture(page, "drawer-mobile");
  await button(drawer, "查看节点").click();
  await drawer.waitFor({ state: "hidden" });
  await page.goto(host.url + "/notifications");
  await listing.getByText("已生成对账日报").waitFor();
  await capture(page, "page-mobile");
  assert.equal(await listing.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
});

test("网页提醒合并并跨页去重，桌面提醒仅授权后展示且不包含业务信息", async t => {
  const { page, host, context } = await openWorkspace(t);
  const toast = p => p.getByRole("status", { name: "流程待办" });
  const other = await context.newPage();
  await other.goto(host.url + "/flows/templates");
  await button(other, "打开消息通知").waitFor();
  const blocked = "**/api/v1/notifications?*";
  await context.route(blocked, route => route.fulfill({ status: 503, json: { error: "offline" } }));
  const offline = page.waitForResponse(r => r.status() === 503);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await offline;
  await page.getByTitle("消息连接中断，正在重试").waitFor();
  await createApproval(host, "采购付款");
  await createApproval(host, "月底对账");
  await context.unroute(blocked);
  await Promise.all([reconnect(page), reconnect(other)]);
  await Promise.any([toast(page).waitFor(), toast(other).waitFor()]);
  const active = await toast(page).count() ? page : other;
  assert.equal(await toast(page).count() + await toast(other).count(), 1);
  await toast(active).getByText("有 2 条新的流程提醒").waitFor();
  await button(toast(active), "关闭提醒").press("Space");
  await active.reload();
  await reconnect(active);
  assert.equal(await toast(active).count(), 0);
  await other.close();
  await button(page, "打开消息通知").click();
  const desktop = page.getByRole("switch", { name: "桌面提醒" });
  assert.equal(await desktop.getAttribute("aria-checked"), "false");
  await page.evaluate(() => { window.allowNotifications = true; });
  await desktop.click();
  assert.equal(await page.evaluate(() => window.permissionRequests), 1);
  await page.keyboard.press("Escape");
  await page.locator(".notice-drawer").waitFor({ state: "hidden" });
  await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, value: true }));
  await createApproval(host, "薪酬明细");
  await reconnect(page);
  await page.waitForFunction(() => window.notices.length > 0);
  await reconnect(page);
  const desktopAlerts = await page.evaluate(() => window.notices);
  assert.equal(desktopAlerts.length, 1);
  assert.doesNotMatch(JSON.stringify(desktopAlerts), /薪酬|明细|门店/);
  await page.evaluate(() => { delete document.hidden; });
  await reconnect(page);
  assert.equal(await toast(page).count(), 0);
  await button(page, "打开消息通知").click();
  await desktop.click();
  assert.equal(await desktop.getAttribute("aria-checked"), "false");
  assert.equal(await page.evaluate(() => window.permissionRequests), 1);
});

test("读过的待办实时更新，旧消息可分页查询，普通与可执行消息继续独立使用", async t => {
  const { page, host, expected } = await openWorkspace(t);
  const { run } = await createApproval(host, "分账确认");
  await page.goto(host.url + "/notifications?messageKind=workflow");
  const listing = page.locator(".notifications-page");
  await listing.getByText("待处理", { exact: true }).waitFor();
  await button(listing, "设为已读").click();
  await button(listing, "设为未读").waitFor();
  await listing.getByText("待处理", { exact: true }).waitFor();
  const current = (await host.api("/runs/" + run.id)).run;
  assert.ok(current.controls.nodes.gate.includes("approve"));
  await reconnect(page);
  await host.api("/runs/" + run.id + "/commands", { type: "approve", checked: ["已核对取整规则"], revision: current.revision, nodeId: "gate" });
  await reconnect(page);
  await listing.getByText("历史提醒", { exact: true }).waitFor();
  assert.equal(await listing.getByText(/等待本人确认/).count(), 0);
  await button(listing, "原消息").click();
  await page.locator(".notice-detail-dialog").getByText(/等待本人确认/).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("switch", { name: "桌面提醒" }).click();
  await listing.getByText("桌面提醒已被浏览器阻止").waitFor();
  assert.equal(await page.evaluate(() => window.permissionRequests), 1);
  for (let i = 0; i <= 20; i++) {
    await host.http(messages, { title: "对账通知 " + i, content: "日结记录", type: "other" }, 201);
  }
  const prompt = [
    "核对华东区域门店昨日的收单与结算流水。先按门店编号、交易日期和币种分组，再核对退款发生时间与入账时间。",
    "将已撤销、跨日到账和人工补录的订单分别列出，统计总金额与相差的分数。缺失流水号的记录单独标记，不要据此推断付款失败。",
    "生成一份供财务复核的差异清单，逐项列出来源、检查结果、可能原因和需要确认的负责人。报告中仅展示订单尾号。",
    "如发现门店汇总与总账不一致，暂停出具结论并记录受影响范围。请保留原凭据。",
  ].join("\n");
  const created = await host.http(messages, { title: "导出对账差异报表", content: "请检查", type: "other", metadata: { prompt } }, 201);
  await reconnect(page);
  await listing.getByText("普通消息", { exact: true }).first().click();
  await button(listing, "下一页").click();
  await listing.getByText("对账通知 0", { exact: true }).waitFor();
  assert.equal(await listing.getByText("分账确认").count(), 0);
  await listing.getByText("可执行", { exact: true }).first().click();
  await button(listing, "展开完整提示词").click();
  await listing.getByText(/保留原凭据/).waitFor();
  await button(listing, "接受").waitFor();
  await button(listing, "拒绝").waitFor();
  await capture(page, "prompt");
  expected.push(messages + "/" + created.id + "/reject");
  await button(listing, "拒绝").click();
  await listing.getByText("已拒绝", { exact: true }).waitFor();
  await page.goto(host.url + "/flows/templates");
  await createApproval(host, "拒绝桌面后");
  await reconnect(page);
  await page.getByRole("status", { name: "流程待办" }).getByText("拒绝桌面后", { exact: true }).waitFor();
});

test("筛选普通消息时新流程提醒保持待展示，关闭抽屉后可直达节点", async t => {
  const { host, page } = await openWorkspace(t);
  await button(page, "打开消息通知").click();
  const drawer = page.locator(".notice-drawer");
  await drawer.getByText("普通消息", { exact: true }).first().click();
  await drawer.getByText("欢迎使用融核").waitFor();
  const { run } = await createApproval(host, "补录凭据");
  await reconnect(page);
  await drawer.getByText("2 条未读").waitFor();
  await drawer.getByText("普通消息", { exact: true }).first().press("Escape");
  await drawer.waitFor({ state: "hidden" });
  await reconnect(page);
  const toast = page.getByRole("status", { name: "流程待办" });
  await toast.getByText("补录凭据", { exact: true }).waitFor();
  await button(toast, "查看节点").click();
  await page.waitForURL(url => url.pathname === "/flows/instances/" + run.id && url.searchParams.get("node") === "gate");
});
