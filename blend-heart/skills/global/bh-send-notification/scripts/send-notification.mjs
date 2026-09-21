#!/usr/bin/env node
import fs from "node:fs";

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log("Usage: node send-notification.mjs --file <message.json> [--url http://127.0.0.1:8787]");
  } else {
    const options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!["--file", "--url"].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith("--") || options[args[i]]) {
        throw new Error("Expected --file <message.json> [--url <local console URL>]");
      }
      options[args[i]] = args[i + 1];
    }
    if (!options["--file"]) throw new Error("--file is required");
    const message = JSON.parse(fs.readFileSync(options["--file"], "utf8").replace(/^\uFEFF/, ""));
    if (!message || Array.isArray(message) || typeof message !== "object" ||
        typeof message.title !== "string" || !message.title.trim() ||
        typeof message.content !== "string" || !message.content.trim()) {
      throw new Error("title and content must be non-empty strings");
    }
    if (message.metadata?.prompt || (message.messageKind && message.messageKind !== "notification")) {
      throw new Error("This skill only sends ordinary notifications");
    }
    const base = new URL(options["--url"] || process.env.BH_CONSOLE_URL || "http://127.0.0.1:8787");
    if (!['http:', 'https:'].includes(base.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password) {
      throw new Error("Console URL must be a local loopback HTTP(S) URL");
    }
    const response = await fetch(new URL("/api/v1/notifications", base), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...message, source: message.source || { kind: "skill", id: "bh-send-notification" } }),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    const result = await response.json();
    if (!response.ok || result.ok !== true || !result.id) {
      throw new Error(`Notification write failed (${response.status}): ${result.error || "missing success receipt"}`);
    }
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: String(error?.message || error) }));
  process.exitCode = 1;
}
