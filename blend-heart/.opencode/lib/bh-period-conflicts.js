// A pending review owns its inputs, but no longer consumes a worker.
export function resourcesFor(job) {
  return [...new Set([
    ...(job.sessionId ? ['session:'+job.sessionId] : []),
    ...(Array.isArray(job.systemIds) ? job.systemIds.filter(Boolean).map(id=>'system:'+id) : []),
  ])]
}

export function periodConflict(job, topic, runs) {
  const resources = new Set(resourcesFor(job))
  let active = 0
  for (const run of runs) {
    const running = run.status === 'running'
    if (!running && !['pending_supervisor','needs_user'].includes(run.status)) continue
    const same = String(run.jobId) === String(job.id)
    if (running && same && ++active >= Number(job.maxConcurrent || 1)) return 'skipped_overlap'
    if (topic && topic === run.topicId) return 'skipped_topic_busy'
    if (same && (job.continue === true || job.dependsOnPrevious === true)) return 'skipped_dependency'
    if (run.resources?.some(key=>resources.has(key))) return 'skipped_resource_busy'
    // Legacy runs have no resource snapshot. Avoid reusing a potentially occupied workspace.
    if (same && !run.resources && resources.size) return 'skipped_resource_busy'
  }
  return null
}
