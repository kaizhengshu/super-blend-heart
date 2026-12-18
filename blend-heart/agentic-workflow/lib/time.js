/**
 * 北京时间与节点可执行时间段判断（纯函数，无依赖）
 */

const DAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** 当前北京时间（依赖 Intl，Node/浏览器通用） */
export function beijingNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: new Date(
      Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))),
    ).getUTCDay(),
  };
}

/** "HH:mm" -> 分钟数 */
export function hmToMin(hm) {
  const [h, m] = String(hm || "0:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * 判断某时刻是否落在可执行时间段内。
 * window = null 表示无限制。
 * from/to 支持跨天（如 from:"20:00", to:"08:00"）。
 * days 缺省 = [0..6] 每天。
 */
export function inWindow(win, date = new Date()) {
  if (!win || !win.from || !win.to) return true;
  const t = beijingNow(date);
  const days = (Array.isArray(win.days) && win.days.length ? win.days : [0, 1, 2, 3, 4, 5, 6]).map(Number);
  if (!days.includes(t.weekday)) return false;
  const cur = t.hour * 60 + t.minute;
  const from = hmToMin(win.from);
  const to = hmToMin(win.to);
  if (from === to) return true;
  if (from < to) return cur >= from && cur < to; // 当日区间
  return cur >= from || cur < to; // 跨天（如 20:00 次日 08:00）
}

export function windowLabel(win) {
  if (!win || !win.from || !win.to) return "不限时段";
  const days = Array.isArray(win.days) && win.days.length
    ? "周" + win.days.map((d) => DAYS[d]).join("")
    : "每天";
  return days + " " + win.from + "–" + win.to + "（北京时间）";
}
