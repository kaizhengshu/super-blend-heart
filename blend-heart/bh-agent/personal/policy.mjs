/** All personal scheduling uses wall-clock Asia/Shanghai, never the machine's timezone. */
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function localClock(now = new Date()) {
  const p = Object.fromEntries(formatter.formatToParts(now).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
export function timeMinute(value) { const [h, m] = value.split(':').map(Number); return h * 60 + m; }
export function inTimeWindow(minute, start, end) { const a = timeMinute(start), b = timeMinute(end); return a === b ? false : a < b ? minute >= a && minute < b : minute >= a || minute < b; }
export function personalPolicy(settings, now = new Date()) {
  const clock = localClock(now);
  const inNightWindow = inTimeWindow(clock.minute, settings.nightStart, settings.nightEnd);
  const quiet = inTimeWindow(clock.minute, settings.quietStart, settings.quietEnd);
  let next = new Date(`${clock.date}T${settings.nightStart}:00+08:00`);
  if (next <= now) next = new Date(next.getTime() + 86400000);
  return { inNightWindow, quiet, localTime: `${clock.date} ${clock.time}`, nextWindowAt: next.toISOString(), mode: !settings.enabled ? 'paused' : inNightWindow ? 'night' : 'day', timeZone: 'Asia/Shanghai' };
}
export function nextDue(dueAt, repeat, now) {
  if (repeat === 'none') return null;
  const step = (repeat === 'weekly' ? 7 : 1) * 86400000;
  const due = Date.parse(dueAt);
  return new Date(due + Math.max(1, Math.floor((now.getTime() - due) / step) + 1) * step).toISOString();
}
export function retryAt(attempts, now) { return new Date(now.getTime() + Math.min(3600000, 60000 * 2 ** Math.min(attempts, 6))).toISOString(); }
export function briefDue(state, now) {
  if (!state.settings.proactive || (!state.memories.length && !state.commitments.length && !state.profile.bio)) return null;
  const clock = localClock(now);
  for (const kind of ['morning', 'evening']) {
    const minute = timeMinute(state.settings[`${kind}Time`]);
    // Never replay an old brief after downtime; only today's scheduled two-hour slot.
    if (clock.minute >= minute && clock.minute < minute + 120) {
      const key = `${kind}:${clock.date}`;
      if (state.jobs[key]?.status !== 'done' && (!state.jobs[key]?.nextRetryAt || Date.parse(state.jobs[key].nextRetryAt) <= now)) return { kind, key };
    }
  }
  return null;
}
