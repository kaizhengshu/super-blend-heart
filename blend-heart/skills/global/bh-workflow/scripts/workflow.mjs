#!/usr/bin/env node
import { consoleClient, digest, parse, runPath } from './client.mjs'
import { applyTemplate, propose, trial } from './designer.mjs'
import { runAction } from './actions.mjs'
import { preview, launch } from './launch.mjs'

async function execute(options){
  const client=consoleClient(options)
  const {request}=client
  switch(options.action){
    case 'catalog':return request('/catalog')
    case 'preview':return preview(client,options)
    case 'launch':return launch(client,options)
    case 'proposal':return propose(client,options)
    case 'trial':return trial(client,options)
    case 'apply':return applyTemplate(client,options)
    case 'impact':
    case 'command':return runAction(client,options)
    case 'runs':return request('/runs')
    case 'get':return request(runPath(options.run))
    case 'report':return request(runPath(options.run)+'/report')
    case 'artifact':return request(runPath(options.run)+'/artifacts/'+digest(options.digest))
    case 'material':return request('/materials/'+digest(options.digest))
    default:throw new Error('未知操作，请运行 --help')
  }
}

try{
  const options=parse(process.argv.slice(2))
  if(options.help){
    console.log(`BH 工作流 · node workflow.mjs <操作> [--url http://127.0.0.1:8787]
  catalog                                  模板、来源、版本、可用系统
  preview --file request.json --out plan.json
  launch --file plan.json --confirm TOKEN
  runs                                     查询运行记录
  get | report --run INSTANCE              实例详情或交付报告
  artifact --run INSTANCE --digest SHA256  查阅产物
  material --digest SHA256                 查阅资料
  impact --file action.json                预览修改影响
  command --file action.json --confirm TYPE
  proposal --file instruction.json --out proposal.json
  trial --file proposal.json --out checked.json
  apply --file checked.json --confirm TRIAL_TOKEN
参数文件使用 UTF-8 JSON，字段示例见技能说明。确认值不得由脚本自动串联。`)
  }else console.log(JSON.stringify(await execute(options),null,2))
}catch(error){
  console.error(JSON.stringify({ok:false,error:error.message,status:error.status,code:error.code}))
  process.exitCode=1
}
