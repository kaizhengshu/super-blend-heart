import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createControlClient } from "../../bh-web/src/features/control-center/client.js";

// 浏览器通过本机 identity API 获取，任务脚本直接复用本方法。
export async function getControlUm() {
  const um = os.userInfo().username.trim();
  if (!um) throw new Error("无法获取当前 Windows 用户名");
  return um;
}

export async function loadControlService(root) {
  const built = path.join(root, "bh-web/dist/bh-control-config.json");
  const source = path.join(root, "bh-web/public/bh-control-config.json");
  const config = JSON.parse(fs.readFileSync(fs.existsSync(built) ? built : source, "utf8"));
  if (!config.baseUrl) throw new Error("控制中心缺少 baseUrl");
  return { config, client: createControlClient(config), um: await getControlUm() };
}
