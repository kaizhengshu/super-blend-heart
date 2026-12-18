import {readFileSync} from 'node:fs'
import {pick} from '../definition.mjs'
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8').trim()
export function designerPrompt(data,catalog){
  const {template,instruction,library,personal=[],repair}=data
  const examples=JSON.parse(read('examples/workflows.json'))
  const mode=template?.steps?.length?'modify':'create'
  const example=/循环|返工|复验/.test(instruction)?'loop':/并行|同时/.test(instruction)?'parallel':mode
  const payload={
    request:instruction,referenceDocuments:data.documents,draft:template,
    publicNodes:library.map(n=>({...pick(n,['id','name','kind','version','expected','packId']),
      purpose:(n.prompt||'').slice(0,160),acceptance:(n.acceptance||'').slice(0,120)})),
    personalNodes:personal.map(n=>pick(n,['id','name','kind'])),
    taskTemplates:(catalog.taskTemplates||[]).filter(t=>t.compatible).map(t=>pick(t,['id','name'])),
    packs:catalog.packs,scripts:catalog.scripts,checks:catalog.checks,
    protocol:JSON.parse(read('schemas/workflow.json')),example:examples[example],repair
  }
  const parts=[mode,'review',...(repair?['repair']:[])]
  return {system:read('prompts/system.md'),text:[...parts.map(k=>read('prompts/'+k+'.md')),JSON.stringify(payload)].join('\n')}
}
