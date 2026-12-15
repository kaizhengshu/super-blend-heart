const base = "http://127.0.0.1:4112";
const sid = "ses_029d81f03ffeLZ5qVDgMTz67yd";
await fetch(`${base}/tui/select-session`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ sessionID: sid }),
});
await fetch(`${base}/tui/show-toast`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    title: "融核 · 基座待命",
    message: "自测：介绍已写入本会话，请看时间线或输入框",
    variant: "info",
    duration: 8000,
  }),
});
const m = await (await fetch(`${base}/api/session/${sid}/message`)).json();
const list = m.data || m;
const u = list.find(
  (x) => x.type === "user" && String(x.text || "").includes("融核智能助手"),
);
if (u?.text) {
  await fetch(`${base}/tui/append-prompt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: u.text }),
  });
}
console.log("focused", sid, "guideLen", u?.text?.length || 0);
