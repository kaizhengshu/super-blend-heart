import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mergeSkillPaths} from '../../.opencode/lib/bh-load-result-lib.js'

test('adding one skill leaves the Pack allowlist intact and cannot shadow another skill',t=>{
  const root=mkdtempSync(join(tmpdir(),'bh-skill-scope-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  for(const dir of ['pack/current/approved','pack/current/blocked','extra/diagram','conflicting/approved']){
    mkdirSync(join(root,dir),{recursive:true})
    writeFileSync(join(root,dir,'SKILL.md'),'---\ndescription: fixture\n---\nFixture only')
  }
  const mount={paths:['pack/current'],paths_abs:[join(root,'pack/current')],
    skills:['approved','blocked'],skill_permission:{'*':'deny','approved':'allow'}}
  const selected=mergeSkillPaths(mount,root,['extra/diagram'])
  assert.deepEqual(selected.skill_permission,{'*':'deny','approved':'allow','diagram':'allow'})
  assert.equal(mount.skill_permission.diagram,undefined)
  assert.throws(()=>mergeSkillPaths(mount,root,['conflicting/approved']),/同名/)
  assert.throws(()=>mergeSkillPaths(mount,root,['extra/absent']),/不可用/)
})
