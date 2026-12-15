/**
 * 用户级本机配置位置与旧版配置迁移。
 *
 * 用户配置默认落在 ~\.config\blend-heart（os.homedir()；BH_CONFIG_HOME 可覆盖）。
 * 用户文件缺失时尝试迁移旧文件；复制校验成功后删除旧文件，失败则保留回退。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const USER_CONFIG_HOME_ENV = "BH_CONFIG_HOME";
export const USER_CONFIG_HOME_REL = ".config/blend-heart";

/**
 * 解析用户配置目录。BH_CONFIG_HOME 只用于测试或企业部署覆盖。
 * @returns {string}
 */
export function resolveUserConfigDir() {
  const override = String(process.env[USER_CONFIG_HOME_ENV] || "").trim();
  return override ? path.resolve(override) : path.join(os.homedir(), ".config", "blend-heart");
}

/**
 * @param {string} fileName
 * @returns {string}
 */
export function resolveUserConfigPath(fileName) {
  const name = path.basename(String(fileName || "").trim());
  if (!name || name === "." || name === "..") throw new Error("invalid user config file name");
  return path.join(resolveUserConfigDir(), name);
}

function sameBytes(a, b) {
  try {
    return fs.readFileSync(a).equals(fs.readFileSync(b));
  } catch {
    return false;
  }
}

/**
 * 仅在用户文件不存在时从旧路径迁移。复制完成且内容校验一致后才删除旧文件。
 * @param {{ root: string, fileName: string, legacyRel: string }} opts
 * @returns {{ abs: string, userAbs: string, legacyAbs: string, source: "user"|"migrated"|"legacy"|"new", exists: boolean, migrated: boolean, legacyRemoved: boolean, migrationError?: string }}
 */
export function resolveUserConfig({ root, fileName, legacyRel }) {
  const userAbs = resolveUserConfigPath(fileName);
  const legacyAbs = path.resolve(root, legacyRel);

  if (fs.existsSync(userAbs)) {
    if (fs.existsSync(legacyAbs) && sameBytes(legacyAbs, userAbs)) {
      try {
        fs.unlinkSync(legacyAbs);
      } catch {
        /* cleanup is retried on the next resolution */
      }
    }
    return {
      abs: userAbs,
      userAbs,
      legacyAbs,
      source: "user",
      exists: true,
      migrated: false,
      legacyRemoved: false,
    };
  }

  if (!fs.existsSync(legacyAbs)) {
    return {
      abs: userAbs,
      userAbs,
      legacyAbs,
      source: "new",
      exists: false,
      migrated: false,
      legacyRemoved: false,
    };
  }

  let copied = false;
  try {
    fs.mkdirSync(path.dirname(userAbs), { recursive: true });
    fs.copyFileSync(legacyAbs, userAbs, fs.constants.COPYFILE_EXCL);
    copied = true;
    if (!sameBytes(legacyAbs, userAbs)) {
      throw new Error("migration verification failed");
    }
    fs.unlinkSync(legacyAbs);
    return {
      abs: userAbs,
      userAbs,
      legacyAbs,
      source: "migrated",
      exists: true,
      migrated: true,
      legacyRemoved: true,
    };
  } catch (error) {
    if (!copied && fs.existsSync(userAbs)) {
      return {
        abs: userAbs,
        userAbs,
        legacyAbs,
        source: "user",
        exists: true,
        migrated: false,
        legacyRemoved: false,
      };
    }
    // 保留旧文件作为只读回退，避免复制失败时丢失用户配置。
    try {
      if (copied && fs.existsSync(userAbs) && !sameBytes(legacyAbs, userAbs)) fs.unlinkSync(userAbs);
    } catch {
      /* best effort cleanup */
    }
    return {
      abs: legacyAbs,
      userAbs,
      legacyAbs,
      source: "legacy",
      exists: true,
      migrated: false,
      legacyRemoved: false,
      migrationError: String(error?.message || error),
    };
  }
}
