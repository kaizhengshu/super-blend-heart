import { clone, detached, draftOf, referenced } from './editing.js'

// Reapply a release to references only. Changes to execution content made
// against the old version must stay local, even when a release happens mid-edit.
function refresh(template, before, after) {
  const draft = draftOf(template)
  let updated = 0,
    independent = 0
  for (const step of draft.steps) {
    for (const node of step.nodes) {
      if (!node.ref) continue
      const previous = before.get(node.ref)
      const latest = after.get(node.ref)
      if (!previous || !latest || previous.version !== node.version) return null
      if (latest.version === node.version) continue
      if (detached(node, previous)) {
        delete node.ref
        delete node.version
        independent++
      } else {
        for (const field of referenced) {
          if (latest[field] === undefined) delete node[field]
          else node[field] = clone(latest[field])
        }
        node.version = latest.version
        updated++
      }
    }
  }
  return { template: draft, updated, independent }
}

// Compare the complete definition except its computed digest. An unrelated
// edit in another window must never become the base of our pending update.
function identity({ digest, ...definition }) {
  return JSON.stringify(definition, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  )
}

export function referenceUpdate(draft, source, previous, catalog) {
  const index = (nodes) => new Map(nodes.map((n) => [n.id, n]))
  const before = index(previous.publicNodes),
    after = index(catalog.publicNodes)
  const candidate = refresh(draft, before, after)
  if (!candidate) return null
  const result = { ...candidate, catalog, source, changes: [], copyOnly: false }
  if (source) {
    const latest = catalog.templates.find((t) => t.source === source.source && t.id === source.id)
    if (!latest) return null
    if (source.digest !== latest.digest) {
      const refreshed = refresh(source, before, after)
      if (refreshed?.updated && identity({ ...source, ...refreshed.template }) === identity(latest)) {
        result.source = latest
      } else if (source.source === 'personal') result.copyOnly = true
      else return null
    }
  }
  return candidate.updated || candidate.independent || source !== result.source ? result : null
}
