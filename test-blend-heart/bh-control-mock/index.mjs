import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMockTransport } from "./store.mjs";

// 独立服务，持久化与用户本地消息中心完全分开；不连接或改写生产数据。
export function startMockServer({ port = 8791, directory } = {}) {
  const dataDirectory = directory || path.resolve(import.meta.dirname, "data");
  fs.mkdirSync(dataDirectory, { recursive: true });
  const dataPath = path.join(dataDirectory, "state.json");
  const transport = createMockTransport({
    getItem: () => fs.existsSync(dataPath) ? fs.readFileSync(dataPath, "utf8") : null,
    setItem: (_key, value) => {
      fs.writeFileSync(dataPath + ".tmp", value, "utf8");
      fs.renameSync(dataPath + ".tmp", dataPath);
    },
  });
  const server = http.createServer(async (req, res) => {
    // 仅本机控制台可跨域访问，绑定 loopback，避免将测试管理接口暴露到局域网。
    const origin = req.headers.origin;
    const allowed = !origin || /^http:\/\/(127\.0\.0\.1|localhost):(8787|5173)$/.test(origin);
    const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" };
    if (allowed && origin) headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Accept";
    function send(status, body) { res.writeHead(status, headers); res.end(body); }
    if (!allowed) return send(403, JSON.stringify({ code: "FORBIDDEN", message: "仅允许本机控制台访问" }));
    if (req.method === "OPTIONS") return send(204, "");
    if (req.method === "GET" && req.url === "/health") return send(200, JSON.stringify({ ok: true, service: "bh-control-mock" }));
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 1024 * 1024) return send(413, JSON.stringify({ code: "TOO_LARGE", message: "请求内容过大" }));
      }
      const response = await transport(req.url, { method: req.method, body });
      send(response.status, await response.text());
    } catch (error) {
      send(error instanceof SyntaxError ? 400 : 500, JSON.stringify({ code: "ERROR", message: error instanceof SyntaxError ? "请求或存储 JSON 无效" : "模拟服务处理失败" }));
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startMockServer();
  console.log(`BH control mock listening at http://127.0.0.1:${server.address().port}`);
}
