import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkDocument} from '../workflow/program-check.mjs'
import {executeScript} from '../../tools/bh-console-api/workflows/scripts.mjs'

test('tool execution and deterministic acceptance have distinct outcomes',()=>{
  const report=executeScript({node:{scriptId:'input-index'},run:{inputs:{requirement:'test',systemIds:[]}},binding:{key:'k',inputDigest:'d'},materials:[{name:'spec.md',size:10,role:'input',digest:'abc'}]})
  assert.equal(report.outcome,'pass')
  assert.equal(checkDocument(report.documents[0].content,'markdown').status,'passed')
  assert.equal(checkDocument(report.documents[0].content,'json').status,'rejected')
  for(const value of ['{}','{"differences":[1]}','invalid'])assert.equal(checkDocument(value,'noDifferences').status,'rejected')
  assert.equal(checkDocument('{"differences":[]}','noDifferences').status,'passed')
})

test('empty sections and fenced examples do not prove delivery',()=>{
 const source='# 范围\n正文\n## 依据\n~~~\n# 依据\n示例\n~~~'
 assert.equal(checkDocument(source,'sections',['范围','依据']).status,'rejected')
 assert.equal(checkDocument(source+'\n实测结果','sections',['范围','依据']).status,'passed')
})
