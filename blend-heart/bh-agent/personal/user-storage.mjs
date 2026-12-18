import fs from 'node:fs';
import path from 'node:path';
export const RONGRONG_USER_REL = 'config/blend-heart';
/** Copy-once migration: retain originals, never overwrite newer user files or follow links. */
export function ensureRongrongUserData(root) {
  const base = path.join(root, RONGRONG_USER_REL);
  const marker = path.join(base, 'migration-v1.json');
  if (fs.existsSync(marker)) return base;
  function copy(source, target) {
    if (!fs.existsSync(source)) return;
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(source)) if (!name.endsWith('.lock') && !name.endsWith('.tmp') && name !== '.gitkeep') copy(path.join(source, name), path.join(target, name));
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      try { fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
  }
  for (const name of ['write.lock', 'runtime.lock']) if (fs.existsSync(path.join(root, 'control/agents/personal', name))) throw Object.assign(new Error('旧融融服务正在使用个人数据，请停止旧服务后迁移。'), { status: 503 });
  copy(path.join(root, 'control/agents/personal'), path.join(base, 'personal'));
  copy(path.join(root, 'control/agents/rongrong-session.json'), path.join(base, 'chat/session.json'));
  copy(path.join(root, 'bh-agent/reports'), path.join(base, 'reports'));
  copy(path.join(root, 'bh-agent/dialogues'), path.join(base, 'dialogues'));
  copy(path.join(root, 'bh-agent/control/companion.yaml'), path.join(base, 'companion.yaml'));
  fs.mkdirSync(base, { recursive: true });
  try { fs.writeFileSync(marker, JSON.stringify({ version: 1, copiedAt: new Date().toISOString(), originalsRetained: true }) + '\n', { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return base;
}
