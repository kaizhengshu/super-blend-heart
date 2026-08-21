/**
 * 展示用北京时间（Asia/Shanghai）。机器字段仍用 UTC ISO。
 */

export const BEIJING_TZ = "Asia/Shanghai";

/**
 * @param {string|number|Date|null|undefined} value
 * @returns {string} `YYYY-MM-DD HH:mm:ss`，无效则原样或空
 */
export function formatBeijingTime(value) {
  if (value == null || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d
    .toLocaleString("sv-SE", { timeZone: BEIJING_TZ, hour12: false })
    .replace("T", " ");
}

export function nowBeijingTime() {
  return formatBeijingTime(new Date());
}

/**
 * 把文本里的 UTC ISO（…Z）换成北京时间，便于旧日志/存档直接看。
 * @param {string} text
 */
export function rewriteIsoToBeijing(text) {
  return String(text || "").replace(
    /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g,
    (iso) => formatBeijingTime(iso),
  );
}
