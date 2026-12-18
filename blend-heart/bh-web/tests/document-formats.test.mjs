import test from 'node:test'
import assert from 'node:assert/strict'
import {documentFormat,documentTarget} from '../src/workflows/shared/documentFormats.js'
test('产物按扩展名显示，无法解析的格式退回文本；二进制明确区分',()=>{
 assert.deepEqual(['notes.MD','readme.txt','site.HTML','query.sql'].map(name=>documentFormat(name).mode),['markdown','text','html','code'])
 assert.equal(documentFormat('raw.custom').mode,'text')
 assert.equal(documentFormat('report.md',true).mode,'binary')
})
test('独立标签精确打开选中的跑次、尝试和文件',()=>{
 const item={run:{id:'wf-run-a'},key:'step:2:phase:hash:0'}
 assert.deepEqual(documentTarget(item),{name:'workflow-document',params:{id:item.run.id},query:{file:item.key}})
 assert.equal(documentTarget(item,true).query.mode,'edit')
})
