#!/usr/bin/env node
// 外网执行。Git 仅列出源码，Python 标准库负责跨平台 UTF-8 ZIP。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { DEFAULT_EXCLUDE, makeFilters, isPathInScope, buildFileMap, computeDigest,
  renderExternalDiff, extractRemovedMarkers, assertCrossCaseCollisions,
  assertNoCaseCollisions, resolveBaseRoot } from "./sync-merge.mjs";
import { verifyPackage } from "./verify-package.mjs";

const hash = data => createHash("sha256").update(data).digest("hex");
const json = data => JSON.stringify(data, null, 2) + "\n";
const save = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data, { flag: "wx" });
};
const exclude = [...DEFAULT_EXCLUDE, "skills/local/**", "verification/reports/**",
  "**/.npmrc", "**/.pypirc", "**/*.pem", "**/*.key", "**/*.pfx", "**/*.p12",
  "**/*.jks", "**/*.bak", "**/*.zip", "**/*.sqlite*", "**/.ssh/**", "**/credentials.json"];
const all = makeFilters({ exclude, include: [] });

function sourceFiles(root) {
  const raw = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 ** 2 });
  const files = new Map();
  for (const rel of raw.split("\0").filter(Boolean).sort()) {
    if (!isPathInScope(rel, all)) continue;
    const abs = path.join(root, rel);
    const stat = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!stat) continue;
    if (!stat.isFile() || fs.realpathSync(abs) !== abs || /[\r\n]/.test(rel)) throw new Error("先核对非普通路径 " + rel);
    const data = fs.readFileSync(abs);
    files.set(rel, { abs, sha256: hash(data), bytes: data.length });
  }
  assertNoCaseCollisions(files, "外网源码");
  if (!files.has("registry/packs.yaml")) throw new Error("未找到可分发的 registry/packs.yaml");
  return files;
}

function dependencyChanges(rel, old, next) {
  if (!/(^|\/)package\.json$/.test(rel)) return [];
  const parse = data => data ? JSON.parse(data.toString().replace(/^\uFEFF/, "")) : {};
  const a = parse(old), b = parse(next), changes = [];
  for (const key of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    for (const name of new Set([...Object.keys(a[key] || {}), ...Object.keys(b[key] || {})])) {
      const before = a[key]?.[name], after = b[key]?.[name];
      if (before !== after) changes.push(rel + " " + key + " " + name + " " + (before ?? "无") + " → " + (after ?? "无"));
    }
  }
  return changes;
}

function archive(dir, target) {
  const script = `import sys,zipfile,pathlib
root=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2],"x",zipfile.ZIP_DEFLATED) as z:
 for p in sorted(root.rglob("*")):
  z.write(p,p.relative_to(root).as_posix())
with zipfile.ZipFile(sys.argv[2]) as z:
 assert z.testzip() is None
`;
  execFileSync(process.platform === "win32" ? "py" : "python3", ["-c", script, dir, target]);
  save(target + ".sha256", hash(fs.readFileSync(target)) + "  " + path.basename(target) + "\n");
}

export function pack({ source = ".", mode, base, out, name, brief, include = [], preview = false }) {
  if (!["full", "partial"].includes(mode) || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(name || "")) {
    throw new Error("指定 --mode full|partial 和 --name 英文小写批次名");
  }
  if (mode === "partial" && !base) throw new Error("增量包必须指定 --base 上一次验收的外网快照");
  if (mode === "full" && include.length) throw new Error("限定范围请使用 partial");
  const root = fs.realpathSync(resolveBaseRoot(source));
  const dest = path.resolve(out || path.join(root, "../bh-releases"), name);
  const dir = path.join(dest, "package"), snapshot = path.join(dest, "snapshot/blend-heart");
  const current = sourceFiles(root);
  const previous = base ? buildFileMap(resolveBaseRoot(base), all) : new Map();
  if (base) {
    const receipt = path.join(resolveBaseRoot(base), "../snapshot.json");
    if (!fs.existsSync(receipt) || JSON.parse(fs.readFileSync(receipt, "utf8")).nextDigest !== computeDigest(previous)) {
      throw new Error("请指定上次验收的原始 snapshot，缺少 snapshot.json 或内容已变化");
    }
  }
  assertCrossCaseCollisions(previous, current);
  const scope = makeFilters({ exclude, include });
  const next = new Map(previous), payload = new Map(), changes = [], deleted = [];
  const paths = [...new Set([...previous.keys(), ...current.keys()])].sort();
  for (const rel of paths) {
    if (!isPathInScope(rel, scope)) continue;
    const before = previous.get(rel), after = current.get(rel);
    if (after) next.set(rel, after);
    else next.delete(rel);
    if (after && (mode === "full" || before?.sha256 !== after.sha256)) payload.set(rel, after);
    if (before?.sha256 === after?.sha256) continue;
    if (!after) deleted.push(rel);
    changes.push({ rel, type: !base ? "起点" : !before ? "新增" : !after ? "待确认删除" : "修改" });
  }
  if (!next.has("registry/packs.yaml")) throw new Error("缺少完整快照标志");
  if (mode === "partial" && !changes.length) throw new Error("无可打包增量，请核对前置快照和范围");
  for (const pattern of include) {
    if (!changes.some(c => isPathInScope(c.rel, makeFilters({ exclude, include: [pattern] })))) {
      throw new Error("范围内没有改动 " + pattern);
    }
  }
  const sync = { format: "bh-sync-v1", mode, baseDigest: base ? computeDigest(previous) : null,
    payloadDigest: computeDigest(payload), nextDigest: computeDigest(next) };
  if (preview) return { sync, changes, files: [...payload.keys()] };
  if (!brief) throw new Error("请用 --brief 指定外网研发说明 JSON");
  const info = JSON.parse(fs.readFileSync(brief, "utf8").replace(/^\uFEFF/, ""));
  for (const k of ["purpose", "steps", "preserve", "tests", "results"]) {
    if (typeof info[k] !== "string" || !info[k].trim()) throw new Error("研发说明缺少 " + k);
  }
  if (fs.existsSync(dest)) throw new Error("批次已存在，请换名，避免覆盖已交付快照");
  if (info.results.includes("示例，出包前替换")) throw new Error("请先填写真实测试记录");
  const files = [], risks = [], deps = [], rows = [], diffs = [];
  const add = (rel, data, group = "-", status = "辅助", note = "供审阅") => {
    save(path.join(dir, rel), data);
    files.push({ rel, group, status, note, bytes: Buffer.byteLength(data), sha256: hash(data) });
  };
  const read = file => {
    if (!file) return null;
    const data = fs.readFileSync(file.abs);
    if (hash(data) !== file.sha256) throw new Error("出包时文件变化 " + file.abs);
    return data;
  };
  for (const [rel, file] of next) {
    const data = read(file);
    save(path.join(snapshot, rel), data);
    if (!payload.has(rel)) continue;
    const old = previous.get(rel);
    const fresh = !!base && !old;
    add("blend-heart/" + rel, data, fresh ? "A" : "B",
      !base ? "起点" : fresh ? "新增" : old.sha256 === file.sha256 ? "未变" : "修改",
      fresh ? "公司无同名文件才新增" : "保留公司逻辑，按差异合入，未变项跳过");
  }
  fs.mkdirSync(path.join(dir, "blend-heart"), { recursive: true });
  if (base) for (const { rel, type } of changes) {
    const old = read(previous.get(rel)), data = read(current.get(rel));
    deps.push(...dependencyChanges(rel, old, data));
    if (old) {
      for (const m of extractRemovedMarkers(rel, old, data ?? Buffer.alloc(0))) risks.push(rel + " 移除 " + m.kind + " " + m.name);
    }
    if (/^(registry|packs|control|config)\/|lock\.|package\.json$|\.bat$/.test(rel)) risks.push(rel + " 核对注册、配置或离线运行条件");
    let evidence = !old ? "读新增原文" : !data ? "核对公司引用，默认保留" : "二进制或格式变化，人工核对";
    if (old && data) {
      const diff = renderExternalDiff(rel, old, data);
      if (diff) {
        const file = "patches/" + String(diffs.length + 1).padStart(4, "0") + ".diff";
        diffs.push(file);
        add(file, diff);
        evidence = "[" + file + "](" + file + ")";
      }
    }
    rows.push("- " + type + " `" + rel + "` · " + evidence);
  }
  const list = items => items.length ? items.map(x => "- " + x).join("\n") : "未发现，仍需结合公司代码核对。";
  const guide = [
    "# " + name + " 合并说明书", "## 1. 先判断能否合入",
    (mode === "full" ? "全量" : "增量") + "源码 " + payload.size + " 个文件。" +
      (base ? "本批变化 " + changes.length + " 项，候选删除 " + deleted.length + " 项。" : "首次快照，不推断历史差异，不直接合入。"),
    "前置摘要 " + (sync.baseDigest || "无") + "\n\n目标摘要 " + sync.nextDigest,
    "先核对 ZIP 的 SHA-256，再用公司已安装的 R3 或兼容版本校验清单。以下命令在公司隔离副本的 blend-heart 根用 cmd 运行，替换占位符。",
    "```bat\nnode skills/global/bh-feature-merge/scripts/verify-package.mjs \"<解压目录>\"" +
      (base ? "\nnode skills/global/bh-feature-merge/scripts/sync-merge.mjs plan --package \"<解压目录>\" --company . --store \"<独立库>\"" : "") + "\n```",
    base ? "前置不符立即停下。先看 plan.json 的 semanticReview，再对照 company.diff 和下方对应差异。A 仅公司缺失才新增，B 按点适配。"
      : "仅经维护人确认起点后，使用 baseline init --incoming 指向解压目录下的 blend-heart，历史功能单独移植。",
    "## 2. 研发目标", info.purpose, "## 3. 接入顺序与关键改动", info.steps,
    "## 4. 必须保留的行为", info.preserve, "## 5. 依赖版本变化", list(deps),
    "## 6. 按需阅读的文件差异", rows.join("\n") || (base ? "无变化" : "起点文件见 MANIFEST.json。"),
    "## 7. 人工决策", list([...deleted.map(x => "删除候选 " + x), ...risks]),
    "补查动态注册、权限、数据迁移和公司独有调用。删除、冲突、依赖和行为取舍逐项询问。提案生成后 review，展示 effective.diff 和摘要，等人工确认。不得直接覆盖。",
    "## 8. 验收", info.tests, "外网实测记录（不能替代内网验收）", info.results,
    "内网合并前后运行 node tools/bh-doctor/index.mjs 及相关回归，补测公司定制。" +
      (changes.some(x => x.rel.startsWith("bh-web/")) ? "重建前端、重启并验证页面。" : "") +
      "失败按 Skill 回滚。通过后记录 verification.md 并等人工验收，再 finalize。"
  ].join("\n\n") + "\n";
  add("deleted.json", json(deleted));
  add("合并说明.md", guide);
  const counts = { groupA: files.filter(f => f.group === "A").length, groupB: files.filter(f => f.group === "B").length, total: files.length };
  save(path.join(dir, "MANIFEST.json"), json({ package: name, target: "blend-heart/", generatedAt: new Date().toISOString(), sync, counts, files }));
  const check = verifyPackage(dir);
  if (!check.ok) throw new Error(check.errors.join("\n"));
  save(path.join(dest, "snapshot/snapshot.json"), json({ name, ...sync }));
  const zip = path.join(dest, name + ".zip");
  archive(dir, zip);
  return { zip, guide: path.join(dir, "合并说明.md"), snapshot, sync, counts };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = Object.fromEntries(["source", "mode", "base", "out", "name", "brief"].map(k => [k, { type: "string" }]));
    const { values } = parseArgs({ options: { ...options, include: { type: "string", multiple: true }, preview: { type: "boolean" } } });
    console.log(json(pack(values)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

