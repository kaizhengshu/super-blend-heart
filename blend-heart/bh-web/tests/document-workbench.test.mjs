import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {confirmDocumentNavigation,writeDocumentSnapshot} from '../src/components/documents/documentSave.mjs'

test('failed commit never permits a save-and-switch',async()=>{
 for(const status of [409,503]){
  const error=Object.assign(new Error('fixture'),{status})
  const save=()=>writeDocumentSnapshot({content:'local',version:'v1',write:async()=>{throw error}})
  assert.equal((await save()).status,status===409?'conflict':'error')
  assert.equal(await confirmDocumentNavigation({busy:false,dirty:true,confirm:async()=>'save',save,isDirty:()=>true}),false)
 }
})
test('a late keystroke remains dirty and prevents leaving after an earlier snapshot saves',async()=>{
 let buffer='first'
 let committed='original'
 const save=async()=>{
  const result=await writeDocumentSnapshot({content:buffer,version:'v1',write:async(text,version)=>{
   assert.equal(version,'v1')
   assert.equal(text,'first')
   buffer='second'
   return {modifiedAt:'v2'}
  }})
  committed=result.content
  return result
 }
 assert.equal(await confirmDocumentNavigation({busy:false,dirty:true,confirm:async()=>'save',save,isDirty:()=>buffer!==committed}),false)
 assert.equal(committed,'first')
 assert.equal(buffer,'second')
})
test('navigation allows a committed clean result or an explicit discard, not dismissal or ongoing saves',async()=>{
 const opts={busy:false,dirty:true,save:async()=>({status:'saved'}),isDirty:()=>false}
 for(const [action,expected] of [['save',true],['discard',true],['stay',false]]){
  assert.equal(await confirmDocumentNavigation({...opts,confirm:async()=>action}),expected)
 }
 assert.equal(await confirmDocumentNavigation({...opts,busy:true,confirm:()=>assert.fail()}),false)
 assert.equal(await confirmDocumentNavigation({...opts,dirty:false,confirm:()=>assert.fail()}),true)
})
test('topic editor keeps the buffer through 409, compares without overwrite, then conditionally writes the reviewed version',async()=>{
 const component=readFileSync(new URL('../src/views/TopicMarkdownEditor.vue',import.meta.url),'utf8')
 const block=component.slice(component.indexOf('async function saveFile()'),component.indexOf('function handleSaveShortcut'))
 const ref=value=>({value})
 const writes=[]
 const c=vm.createContext({
  dirty:ref(true),canEdit:ref(true),saving:ref(false),fileConflict:ref(false),saveError:ref(''),saveNotice:ref(''),
  latestVersion:ref(null),checkingVersion:ref(false),modifiedAt:ref('old'),source:ref('my local content'),
  sourceMeta:ref({content:'old content'}),topicId:ref('fixture'),filePath:ref('task-topic.md'),fileRoot:ref('topic'),
  writeDocumentSnapshot,
  TextEncoder,
  getTopicFileContent:async()=>({content:'their content',modifiedAt:'new'}),
  saveTopicFileContent:async(id,path,content,root,version)=>{
   writes.push([content,version])
   if(version==='old')throw Object.assign(new Error('stale'),{status:409})
   return {modifiedAt:'next'}
  },
 })
 await vm.runInContext(block+'\nsaveFile()',c)
 assert.equal(c.fileConflict.value,true)
 assert.equal(c.source.value,'my local content')
 await vm.runInContext('compareVersion()',c)
 assert.equal(c.latestVersion.value.content,'their content')
 assert.equal(c.modifiedAt.value,'old')
 await vm.runInContext('useLatestVersion();saveFile()',c)
 assert.deepEqual(writes,[['my local content','old'],['my local content','new']])
 assert.equal(c.sourceMeta.value.content,'my local content')
})
