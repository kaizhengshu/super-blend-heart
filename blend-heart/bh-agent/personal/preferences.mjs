import fs from 'node:fs';
import path from 'node:path';
import { ensureRongrongUserData } from './user-storage.mjs';
const ids = ['sheep-toolbox','fox','cloud','treasure','portrait','toolbox'];
export function readPreferences(root) {
  const file = path.join(ensureRongrongUserData(root), 'preferences.json');
  try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch (error) { if (error.code === 'ENOENT') return {}; throw Object.assign(new Error('融融偏好文件无法读取，原文件已保留。'),{status:503}); }
}
export function savePreferences(root, input) {
  const next = { ...readPreferences(root) };
  if (input.appearance) {
    const a = input.appearance;
    if (!ids.includes(a.selectedId) || typeof a.animated !== 'boolean') throw Object.assign(new Error('外观设置无效。'),{status:400});
    next.appearance = { version:1, selectedId:a.selectedId, animated:a.animated };
  }
  if (input.fab) {
    if (![input.fab.w,input.fab.h].every(x=>Number.isFinite(x)&&x>=240&&x<=5000)) throw Object.assign(new Error('浮窗尺寸无效。'),{status:400});
    next.fab = {w:input.fab.w,h:input.fab.h};
  }
  const file = path.join(ensureRongrongUserData(root), 'preferences.json');
  fs.writeFileSync(file+'.tmp', JSON.stringify(next,null,2)+'\n',{mode:0o600}); fs.renameSync(file+'.tmp',file); return next;
}
