#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeMessage, listMessages, markRead, markUnread, deleteMessage, getUnreadCount } from "../../../../.opencode/lib/bh-notification-pool-lib.js";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const action = process.argv[2] || "get";
const types = ["system-maintenance","system-upgrade","system-health","system-security","system-announcement","engineering-task","engineering-review","engineering-test","engineering-release","engineering-refactor","product-research","product-requirement","product-planning","product-feedback","knowledge-research","knowledge-summary","knowledge-monitor","operations-reminder","operations-approval","operations-alert","operations-report","ai-insight","ai-action","other"];
// 对外只提供两种消息格式：普通通知、可执行提示词。
const kinds = ["notification", "executable-prompt"];
function simulated() {
  return types.map((type,i) => {
    const executable = i % 2 === 1;
    const base = { title:"模拟底座通知", content:"这是用于联调的模拟消息，后续替换 Provider 后仍沿用相同消息结构。", type, level:["info","success","warning","error"][i%4], priority:i%4, dedupeKey:"simulated:"+type };
    if (executable) {
      base.content = "请执行一次对应类型检查并返回结果。";
      base.metadata = { prompt: base.content, execution: { state: "pending" }, proposal: { runPolicy: "once", delayMs: 600000 } };
    }
    return base;
  });
}
if (action === "pull-simulated") { const result=simulated().map(m=>writeMessage(root,m,{source:{kind:"base-template",id:"bh-pull-base-notifications"}})); console.log(JSON.stringify({ok:true,created:result.filter(x=>x.created).length,deduped:result.filter(x=>x.deduped).length},null,2)); }
else if (action === "get") console.log(JSON.stringify(listMessages(root,{status:process.argv.includes("--unread")?"unread":undefined}),null,2));
else if (action === "unread-count") console.log(JSON.stringify({count:getUnreadCount(root)}));
else if (["read","unread","delete"].includes(action)) { const id=process.argv[3]; const r=action==="read"?markRead(root,id):action==="unread"?markUnread(root,id):deleteMessage(root,id); console.log(JSON.stringify(r,null,2)); }
else { console.error("unknown action"); process.exitCode=2; }
