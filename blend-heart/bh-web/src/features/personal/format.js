export function formatTime(value, timeZone = "Asia/Shanghai") {
  if (!value) return "尚无";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
}

export function toLocalInput(value) {
  const date = value ? new Date(value) : new Date(Date.now() + 60 * 60 * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export const kindLabels = { reminder: "提醒", research: "委托回报", morning: "晨间简报", evening: "晚间回顾", system: "运行消息" };
export const statusLabels = { active: "进行中", paused: "已暂停", done: "已完成" };
