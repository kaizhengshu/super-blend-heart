import { addMemory, addCommitment } from "./store.mjs";

const SHANGHAI_OFFSET = 8 * 60 * 60 * 1000;
const localDate = (now) => new Date(now + SHANGHAI_OFFSET);

/** Only explicit, unambiguous requests are written. Ordinary conversation stays conversation. */
export function parsePersonalIntent(message, now = Date.now()) {
  const text = String(message || "").trim();
  const memory = text.match(/^(?:请)?(?:帮我)?记住[：:，,\s]*(.+)$/s);
  if (memory && !/[？?]$/.test(text)) {
    return { type: "memory", text: memory[1].trim() };
  }
  const delegation = text.match(/^委托[：:]\s*(.+)$/s);
  if (delegation) return { type: "research", text: delegation[1].trim(), dueAt: new Date(now).toISOString() };
  // Both “明天9点提醒我…” and “提醒我明天9点…” are accepted.
  let reminder = text.match(/^(?:请)?(.{1,70}?)提醒我[：:，,\s]*(.+)$/s);
  if (!reminder) {
    const leading = text.match(/^(?:请)?提醒我[：:，,\s]*(.+)$/s);
    if (!leading) return null;
    reminder = leading[1].match(/^((?:\d+\s*(?:分钟|小时)后|(?:今天|明天|后天)(?:早上|上午|中午|下午|晚上)?\s*\d{1,2}(?:[:：]\d{2}|点(?:半|\d{1,2}分?)?)))\s*[，,:：]?\s*(.+)$/s);
    if (!reminder) return { type: "clarify", reply: "想在什么时候提醒你？可以说“明天早上9点提醒我交材料”，也可以在「委托」里选具体时间。" };
  }
  const when = reminder[1].replace(/\s/g, "");
  const title = reminder[2].trim();
  const relative = when.match(/^(\d+)(分钟|小时)后$/);
  let due;
  if (relative && Number(relative[1]) > 0 && Number(relative[1]) <= 10080) {
    due = now + Number(relative[1]) * (relative[2] === "小时" ? 3600000 : 60000);
  } else {
    const match = when.match(/^(今天|明天|后天)(早上|上午|中午|下午|晚上)?(\d{1,2})(?:[:：](\d{2})|点(?:(半)|(\d{1,2})分?)?)$/);
    if (match) {
      let hour = Number(match[3]);
      const minute = match[5] ? 30 : Number(match[4] || match[6] || 0);
      const part = match[2];
      // Bare “9点” is 09:00, explicit 下午/晚上 uses 12-hour conversion.
      if (["下午", "晚上"].includes(part) && hour >= 1 && hour < 12) hour += 12;
      if (part === "中午" && hour >= 1 && hour < 11) hour += 12;
      if (hour <= 23 && minute <= 59) {
        const d = localDate(now);
        due = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ["今天", "明天", "后天"].indexOf(match[1]), hour, minute) - SHANGHAI_OFFSET;
      }
    }
  }
  if (!due || due <= now || !title) return { type: "clarify", reply: "这个提醒时间还不够明确，或已经过去了。请给一个未来时间，例如“明天下午3点提醒我交材料”。时间按北京时间。" };
  return { type: "reminder", text: title, dueAt: new Date(due).toISOString() };
}

export function handlePersonalIntent(root, message, now = Date.now()) {
  const intent = parsePersonalIntent(message, now);
  if (!intent) return null;
  if (intent.type === "clarify") return { reply: intent.reply };
  if (intent.type === "memory") {
    addMemory(root, { text: intent.text, category: "preference" });
    return { reply: `记住了：${intent.text}\n\n你可以在「记忆」里随时修改或删除。` };
  }
  addCommitment(root, { title: intent.text.slice(0, 120), kind: intent.type, instruction: intent.text, dueAt: intent.dueAt, repeat: "none" });
  if (intent.type === "research") return { reply: "已放进委托。我会在充裕时段处理，把结果放到「主动消息」。你可以在「委托」中调整时间或暂停。" };
  const display = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(intent.dueAt));
  return { reply: `已安排：${display}（北京时间）提醒你${intent.text}。\n\n控制台运行时会到点处理；免打扰时段内的提醒会延后送达。` };
}
