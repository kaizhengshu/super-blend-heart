import {readFileSync,realpathSync,lstatSync} from 'node:fs'
import {resolve,relative,isAbsolute,sep} from 'node:path'
import {buildTopicFileTrees} from '../../../.opencode/lib/bh-topic-artifacts-lib.js'
import {sha,ensure} from '../../../agentic-workflow/workflow/data.mjs'

// Only capture authorized text artifacts. A topic hint may point outside the topic.
export function collectText(index, baseline, retain, observePaths=[]) {
  ensure(index.ok, '题目目录不可读取')
  const root=realpathSync(index.topicRoot.abs)
  const entries=[], omitted=[]
  const observed=Object.fromEntries(observePaths.map(path=>[path,null]))
  let total=0,bytesArchived=0
  function visit(nodes) {
    for (const n of nodes) {
      if(n.misplaced || n.path.startsWith('@artifact') || n.path.split('/').some(p=>p.startsWith('.')))continue
      if(n.isDir){visit(n.children);continue}
      if(n.path.length>230||/(^|[/. _-])(secrets?|credentials?|passwords?|tokens?|private[_-]?key|id_rsa)([/. _-]|$)/i.test(n.path))continue
      const textFile=/\.(md|markdown|txt|csv|json|jsonl|sql|html?|yaml|yml|xml)$/i.test(n.path)
      if(!textFile&&!/\.(pdf|png|jpe?g|webp|docx|xlsx|pptx|bin)$/i.test(n.path)){omitted.push(n.path);continue}
      const file=resolve(n.absolutePath), rel=relative(root,realpathSync(file))
      ensure(!isAbsolute(rel)&&!rel.startsWith('..'+sep)&&rel.split(sep).join('/')===n.path,'文件超出题目范围')
      const before=lstatSync(file)
      ensure(before.isFile()&&before.nlink===1,'产物必须是独立普通文件')
      if(before.size>33554432||bytesArchived+before.size>134217728){omitted.push(n.path);continue}
      bytesArchived+=before.size
      const bytes=readFileSync(file)
      const after=lstatSync(file)
      ensure(before.mtimeMs===after.mtimeMs&&before.ino===after.ino&&before.size===bytes.length,'文件仍在变动')
      const digest=sha(bytes)
      if(Object.hasOwn(observed,n.path))observed[n.path]=digest
      if(!baseline){entries.push({name:n.path,digest});continue}
      if(baseline[n.path]===digest||baseline[n.path]===null)continue
      const preview=textFile&&before.size<=1048576&&total+before.size<=8388608
      const content=preview?bytes.toString('utf8'):''
      if(preview&&Buffer.from(content).equals(bytes)&&!content.includes('\0')&&content.trim()){
        total+=before.size
        entries.push({name:n.path,digest,content})
      }else if(retain&&bytes.length){
        entries.push(retain(n.path,bytes))
      }else omitted.push(n.path)
    }
  }
  visit(index.outputTree)
  return {entries,omitted,observed}
}
export function topicBaseline(root,id) {
  const {entries,omitted}=collectText(buildTopicFileTrees(root,id))
  return Object.fromEntries([...entries.map(f=>[f.name,f.digest]),...omitted.map(name=>[name,null])])
}
export function topicChanges(root,id,baseline,retain,observePaths) {
  const result=collectText(buildTopicFileTrees(root,id),baseline,retain,observePaths)
  result.entries=result.entries.filter(f=>baseline[f.name]!==null)
  return result
}
