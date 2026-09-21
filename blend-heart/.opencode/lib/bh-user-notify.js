/**
 * 用户可见提示：TUI toast + 可选会话短通知（聊天时间线）
 * 无 client / 无头环境静默，不抛错。
 */

/**
 * @param {any} client
 * @param {{
 *   title: string,
 *   message: string,
 *   variant?: string,
 *   duration?: number,
 *   sessionID?: string,
 *   chatNotice?: boolean,
 *   agent?: string,
 *   model?: { providerID: string, modelID: string },
 * }} opts
 */
export async function notifyUserVisible(client, opts) {
  const title = String(opts.title || "blend-heart");
  const message = String(opts.message || "");
  const variant = opts.variant || "info";
  const duration = opts.duration ?? 6000;

  if (client?.tui?.showToast) {
    try {
      await client.tui.showToast({
        body: { title, message, variant, duration },
      });
    } catch {
      // ignore
    }
  }

  // 聊天时间线短通知（synthetic + noReply，不触发模型回复）
  if (
    opts.chatNotice &&
    opts.sessionID &&
    typeof client?.session?.prompt === "function"
  ) {
    try {
      await client.session.prompt({
        path: { id: opts.sessionID },
        body: {
          noReply: true,
          parts: [
            {
              type: "text",
              text: `【blend-heart】${title}\n${message}`,
              synthetic: true,
            },
          ],
          // 不带 agent 的消息会被 createUserMessage 绑定到 default agent 并改写会话 agent；
          // 调用方可传当前会话 agent/model，保持「不换 Agent」。
          ...(opts.agent ? { agent: opts.agent } : {}),
          ...(opts.model ? { model: opts.model } : {}),
        },
      });
    } catch {
      // ignore — 部分宿主会抢焦点或拒 noReply
    }
  }
}
