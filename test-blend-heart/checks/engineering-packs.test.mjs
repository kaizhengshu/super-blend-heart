import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolveMountForPack} from '../../blend-heart/.opencode/lib/bh-pack-mount-lib.js'

const root = fileURLToPath(new URL('../../blend-heart/', import.meta.url))
const ids = ['pstack', 'frontend-design']
for (const id of ids) {
  const mount = resolveMountForPack(root, id)
  assert.equal(mount.error, null)
  assert.deepEqual(mount.missing_paths, [])
  assert.equal(mount.agent, 'bh-' + id)
  assert.equal(mount.entry, id + '-run')
  for (const other of ids) {
    assert.equal(mount.skills.includes(other + '-run'), id === other, id + ' / ' + other)
  }
  const agent = readFileSync(root + '.opencode/agents/' + mount.agent + '.md', 'utf8')
  assert.ok(agent.includes(mount.entry))
}
