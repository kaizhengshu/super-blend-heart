/**
 * 自包含 cron 解析/校验/下次执行时间（零外部依赖，供调度与保存校验共用）。
 * 仅支持 5 段（分 时 日 月 周）。调度器默认每 60 秒 tick 一次，
 * 不提供秒级触发语义，避免 tick 漂移造成漏跑。
 * 字段语法：*、step 步进、a-b、a-b/step、列表，月/周英文名，常用宏。
 */

const MONTHS = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

const DOWS = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};

const MACROS = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

function normNames(token, map) {
  const key = String(token).trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  return null;
}

/**
 * @param {string} raw
 * @param {number} min
 * @param {number} max
 * @param {Record<string, number>} [names]
 * @returns {{ ok: boolean, allowed: number[]|null, error?: string }}
 */
function parseField(raw, min, max, names = {}) {
  const field = String(raw || "").trim().toUpperCase();
  if (field === "") return { ok: false, error: "字段为空" };
  if (field === "*") return { ok: true, allowed: null };
  if (field === "?") return { ok: true, allowed: null };

  const allowed = new Set();
  for (const part of field.split(",")) {
    const p = part.trim();
    if (!p) return { ok: false, error: "列表含空项" };
    let step = 1;
    let range = p;
    if (p.includes("/")) {
      const [r, s] = p.split("/");
      range = r;
      step = Number(s);
      if (!Number.isInteger(step) || step < 1) {
        return { ok: false, error: `步进非法：${p}（/ 后应为正整数）` };
      }
    }
    let lo;
    let hi;
    if (range === "*") {
      lo = min;
      hi = max;
    } else if (range.includes("-")) {
      const [a, b] = range.split("-");
      const an = normNames(a, names);
      const bn = normNames(b, names);
      lo = an != null ? an : Number(a);
      hi = bn != null ? bn : Number(b);
      if (!Number.isInteger(lo) || !Number.isInteger(hi)) {
        return { ok: false, error: `范围非法：${p}（应为 a-b，两端为数字或英文名）` };
      }
    } else {
      const n = normNames(range, names);
      lo = n != null ? n : Number(range);
      hi = lo;
      if (!Number.isInteger(lo)) {
        return { ok: false, error: `取值非法：${range}（应为 *、数字、a-b、a-b/step 或逗号列表）` };
      }
    }
    if (lo < min || hi > max || lo > hi) {
      return { ok: false, error: `越界：${p}（应 ${min}-${max}）` };
    }
    for (let v = lo; v <= hi; v += step) allowed.add(v);
  }
  return { ok: true, allowed: [...allowed].sort((a, b) => a - b) };
}

/**
 * @param {string} schedule
 * @returns {{ ok: boolean, error?: string, fields?: { second:null, minute:number[]|null, hour:number[]|null, dom:number[]|null, mon:number[]|null, dow:number[]|null }, hasSeconds?: false }}
 */
export function validateCron(schedule) {
  let s = String(schedule || "").trim();
  if (!s) return { ok: false, error: "cron 表达式为空：请填写，例如「0 4 * * *」表示每天 04:00" };
  if (Object.prototype.hasOwnProperty.call(MACROS, s.toLowerCase())) {
    s = MACROS[s.toLowerCase()];
  }
  const parts = s.split(/\s+/).filter(Boolean);
  if (parts.length !== 5) {
    return {
      ok: false,
      error:
        `cron 段数不对：仅支持 5 段（分 时 日 月 周），不支持秒级 cron；` +
        `当前是 ${parts.length} 段；示例「0 4 * * *」= 每天 04:00`,
    };
  }
  const [min, hour, dom, mon, dow] = parts;
  const res = {};
  res.minute = parseField(min, 0, 59);
  if (!res.minute.ok) return { ok: false, error: `分字段（分 0-59）：${res.minute.error}` };
  res.hour = parseField(hour, 0, 23);
  if (!res.hour.ok) return { ok: false, error: `时字段（时 0-23）：${res.hour.error}` };
  res.dom = parseField(dom, 1, 31);
  if (!res.dom.ok) return { ok: false, error: `日字段（日 1-31）：${res.dom.error}` };
  res.mon = parseField(mon, 1, 12, MONTHS);
  if (!res.mon.ok) return { ok: false, error: `月字段（月 1-12，可用 JAN-DEC）：${res.mon.error}` };
  res.dow = parseField(dow, 0, 6, DOWS);
  if (!res.dow.ok) return { ok: false, error: `周字段（周 0-6，0=周日，可用 SUN-SAT）：${res.dow.error}` };
  return {
    ok: true,
    hasSeconds: false,
    fields: {
      second: null,
      minute: res.minute.allowed,
      hour: res.hour.allowed,
      dom: res.dom.allowed,
      mon: res.mon.allowed,
      dow: res.dow.allowed,
    },
  };
}

function inField(value, allowed) {
  return allowed === null || allowed.includes(value);
}

/**
 * @param {string} schedule
 * @param {Date} date
 */
export function cronMatches(schedule, date) {
  const v = validateCron(schedule);
  if (!v.ok || !v.fields) return false;
  const f = v.fields;
  if (f.second && !inField(date.getSeconds(), f.second)) return false;
  if (!inField(date.getMinutes(), f.minute)) return false;
  if (!inField(date.getHours(), f.hour)) return false;
  if (!inField(date.getDate(), f.dom)) return false;
  if (!inField(date.getMonth() + 1, f.mon)) return false;
  if (!inField(date.getDay(), f.dow)) return false;
  return true;
}

/**
 * @param {string} schedule
 * @param {number} count
 * @param {Date} [from]
 * @returns {Date[]}
 */
export function nextRuns(schedule, count, from = new Date()) {
  const v = validateCron(schedule);
  if (!v.ok || !v.fields) return [];
  const unitMs = 60000;
  const maxSteps = 366 * 24 * 60;
  const out = [];
  let cursor = new Date(from.getTime());
  cursor.setMilliseconds(0);
  cursor.setSeconds(0, 0);
  for (let i = 0; i < maxSteps && out.length < count; i++) {
    cursor = new Date(cursor.getTime() + unitMs);
    if (cronMatches(schedule, cursor)) out.push(new Date(cursor.getTime()));
  }
  return out;
}
