import test from 'node:test'
import assert from 'node:assert/strict'
import {titleOf} from '../src/workflows/present.js'
import {matchRun} from '../src/workflows/shared/artifacts.js'

const run={id:'wf-ffffffffffffffffffffffff1234abcd',template:{name:'航旅流程'},inputs:{requirement:'正文前缀不是标题'}}
test('未命名实例不把正文第一行当标题，已有标题与临时编号均可搜索',()=>{
  assert.equal(titleOf(run),'航旅流程 · 1234ABCD')
  assert.equal(matchRun(run,'1234abcd'),true)
  const named={...run,title:'行李券提高限额'}
  assert.equal(titleOf(named),named.title)
  assert.equal(matchRun(named,'提高限额'),true)
  assert.equal(matchRun(named,'正文前缀'),true)
  assert.equal(matchRun(named,'无关关键词'),false)
})
