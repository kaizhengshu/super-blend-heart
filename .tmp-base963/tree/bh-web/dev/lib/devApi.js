const KEY = "bh-dev-recent-runs";

export function devRecentRuns() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

export function saveRecentRun(runId) {
  const list = [runId, ...devRecentRuns().filter((x) => x !== runId)].slice(0, 20);
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function devLiveStreamUrl(runId) {
  return `/api/v1/dev/runs/${encodeURIComponent(runId)}/live/stream`;
}

export function devLogStreamUrl(runId) {
  return `/api/v1/dev/runs/${encodeURIComponent(runId)}/log/stream`;
}

export async function fetchSchedulerSnapshot() {
  const res = await fetch("/api/v1/dev/scheduler/snapshot");
  if (!res.ok) throw new Error(`scheduler snapshot ${res.status}`);
  return res.json();
}

export async function fetchOpencodeSnapshot() {
  const res = await fetch("/api/v1/dev/opencode/snapshot");
  if (!res.ok) throw new Error(`opencode snapshot ${res.status}`);
  return res.json();
}
