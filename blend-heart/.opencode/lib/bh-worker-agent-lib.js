/** Shared worker identities; recursive task dispatch is prohibited for these agents. */
export const WORKER_AGENTS = new Set([
  'bh-worker-researcher',
  'bh-worker-analysis',
  'bh-worker-backend',
  'bh-worker-frontend',
  'bh-worker-gateway',
  'bh-worker-unittest',
  'bh-worker-validation',
]);

export function isWorkerAgent(agentName) {
  return WORKER_AGENTS.has(String(agentName || ''));
}
