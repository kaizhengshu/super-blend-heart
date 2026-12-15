/** Keep the managed host's automatic discovery separate from the user's native skills. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse, printParseErrorCode } from 'jsonc-parser';

function pluginSpec(value, sourceDir) {
  if (Array.isArray(value)) return [pluginSpec(value[0], sourceDir), ...value.slice(1)];
  if (typeof value !== 'string' || !/^\.{1,2}[\\/]/.test(value)) return value;
  return pathToFileURL(path.resolve(sourceDir, value)).href;
}

export function rebaseHostConfig(text, sourceFile) {
  const errors = [];
  const config = parse(text, errors, { allowTrailingComma: true });
  if (errors.length || !config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`Invalid OpenCode config: ${sourceFile} (${errors.map(e => printParseErrorCode(e.error)).join(',') || 'expected object'})`);
  }
  const sourceDir = path.dirname(sourceFile);
  // Config variables resolve relative to the source file. Preserve that after projection.
  const visit = value => {
    if (typeof value === 'string') return value.replace(/\{file:([^}]+)\}/g, (match, name) =>
      path.isAbsolute(name) || name.startsWith('~/') ? match : `{file:${path.resolve(sourceDir, name).replace(/\\/g, '/')}}`);
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, visit(v)]));
    return value;
  };
  const projected = visit(config);
  if (Array.isArray(projected.plugin)) projected.plugin = projected.plugin.map(p => pluginSpec(p, sourceDir));
  if (Array.isArray(projected.instructions)) projected.instructions = projected.instructions.map(p =>
    typeof p === 'string' && !path.isAbsolute(p) && !p.startsWith('~/') && !/^https?:/.test(p)
      ? path.resolve(sourceDir, p).replace(/\\/g, '/') : p);
  // BH supplies explicit paths from its own mount configuration; global skills/urls are not mounts.
  delete projected.skills;
  return projected;
}

/** No HOME/data/cache/auth rewrite. Only the config discovery root changes in this child process. */
export function prepareOpencodeEnvironment(root, sourceEnv = process.env, home = os.homedir()) {
  const isolated = path.resolve(root, '.opencode/.bh-host-config');
  const target = path.join(isolated, 'opencode');
  fs.mkdirSync(target, { recursive: true });
  const original = sourceEnv.BH_OPENCODE_SOURCE_CONFIG_HOME || sourceEnv.XDG_CONFIG_HOME || path.join(home, '.config');
  const source = path.join(original, 'opencode');
  if (path.resolve(source) === path.resolve(target)) throw new Error('OpenCode source config must not be the generated host profile');
  for (const name of ['config.json', 'opencode.json', 'opencode.jsonc']) {
    const input = path.join(source, name), output = path.join(target, name);
    if (!fs.existsSync(input)) { if (fs.existsSync(output)) fs.unlinkSync(output); continue; }
    const content = JSON.stringify(rebaseHostConfig(fs.readFileSync(input, 'utf8'), input), null, 2) + '\n';
    if (!fs.existsSync(output) || fs.readFileSync(output, 'utf8') !== content) fs.writeFileSync(output, content, { mode: 0o600 });
  }
  return {
    ...sourceEnv,
    BH_OPENCODE_SOURCE_CONFIG_HOME: original,
    XDG_CONFIG_HOME: isolated,
    OPENCODE_CONFIG_DIR: path.resolve(root, '.opencode'),
    OPENCODE_DISABLE_EXTERNAL_SKILLS: 'true',
  };
}
