export function chatMood({ thinking = false, connection = "idle", phase = "idle" } = {}) {
  if (connection === "offline" || connection === "reconnecting") return "waiting";
  if (!thinking) return "idle";
  if (phase === "connecting") return "connecting";
  if (phase === "working") return "working";
  if (phase === "responding") return "answering";
  return "thinking";
}
