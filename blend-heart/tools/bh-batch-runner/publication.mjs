// Preserve legacy success rules until a run explicitly supplies a new decision.
// Delivery errors never turn a completed execution into a technical retry.
export function publicationState(result, delivery, job) {
  if (result.status !== 'success') return {ready:false, reason:'execution'}
  if (!delivery?.ok || delivery.deliveryError || result.deliveryError)
    return {ready:false, reason:'delivery'}
  if (job.supervisor?.enabled && result.supervisorVerified !== true)
    return {ready:false, reason:'supervisor'}
  if (result.handoff && !['ready','unneeded'].includes(result.handoff.status))
    return {ready:false, reason:'handoff'}
  if (result.acceptance && !['passed','disabled'].includes(result.acceptance.status))
    return {ready:false, reason:'acceptance'}
  return {ready:true}
}
