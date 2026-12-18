/**
 * 跨节点记忆：Mission 级 key/value，节点按 memoryRead/memoryWrite 白名单读写。
 */

export function createMemory(initial = {}) {
  return Object.assign({}, initial || {});
}

export function assertMemoryRead(node, key) {
  const allow = Array.isArray(node?.memoryRead) ? node.memoryRead : [];
  if (!allow.includes(key)) {
    throw new Error(`节点 ${node?.id || "?"} 未声明读取记忆键 "${key}"`);
  }
}

export function assertMemoryWrite(node, key) {
  const allow = Array.isArray(node?.memoryWrite) ? node.memoryWrite : [];
  if (!allow.includes(key)) {
    throw new Error(`节点 ${node?.id || "?"} 未声明写入记忆键 "${key}"`);
  }
}

export function memGet(memory, node, key) {
  assertMemoryRead(node, key);
  return memory[key];
}

export function memSet(memory, node, key, value) {
  assertMemoryWrite(node, key);
  memory[key] = value;
  return memory;
}
