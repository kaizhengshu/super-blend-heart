/** Display clocks must follow a reply's parent, not the earlier HTTP request start time. */
const infoOf = row => row?.info || row?.message?.info || row || {};
const createdOf = row => Number(infoOf(row).time?.created ?? row?.createdAt ?? 0) || 0;

export function normalizeChatMessageTimes(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const byId = new Map(list.map(row => [infoOf(row).id, row]).filter(([id]) => id));
  const times = new Map(), visiting = new Set();
  function effective(row) {
    if (times.has(row)) return times.get(row);
    if (visiting.has(row)) return createdOf(row);
    visiting.add(row);
    const info = infoOf(row), parent = byId.get(info.parentID);
    let value = createdOf(row);
    if (info.role === 'assistant' && parent && parent !== row) value = Math.max(value, effective(parent) + 1);
    visiting.delete(row); times.set(row, value); return value;
  }
  let previous = 0;
  return list.map(row => {
    let time = effective(row);
    // Legacy records can omit parentID as well as time; keep their API sequence intact.
    if (!time) time = previous ? previous + 1 : 0;
    previous = Math.max(previous, time);
    if (row.info) return { ...row, info: { ...row.info, time: { ...row.info.time, created: time } } };
    if (row.message?.info) return { ...row, message: { ...row.message, info: { ...row.message.info, time: { ...row.message.info.time, created: time } } } };
    return { ...row, time: { ...row.time, created: time } };
  });
}

/** Stable merge: local command pairs never reorder the already parent-ordered remote transcript. */
export function mergeChatRows(remote, local) {
  function monotonic(rows) {
    let previous = 0;
    return rows.map(row => {
      const raw = Number(row.time) || 0;
      const time = raw > 0 ? Math.max(previous, raw) : previous ? previous + 1 : 0;
      previous = time; return { ...row, time };
    });
  }
  const left = monotonic(remote), right = monotonic(local);
  const merged = []; let a = 0, b = 0;
  while (a < left.length || b < right.length) {
    if (b >= right.length || (a < left.length && left[a].time <= right[b].time)) merged.push(left[a++]);
    else merged.push(right[b++]);
  }
  return merged;
}
