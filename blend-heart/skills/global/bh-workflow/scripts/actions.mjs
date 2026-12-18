import { confirm, expect, readInput, runPath } from './client.mjs'
import { collect, upload } from './materials.mjs'

const fields=['type','revision','nodeId','note','checked','selected','review','newSession','patch','minutes']

export async function runAction(client,options){
  const {runId,minutesFile,...cmd}=readInput(options)
  const path=runPath(runId)
  expect(Number.isInteger(cmd.revision)&&cmd.revision>0,'请先读取当前实例版本 revision')
  if(options.action==='impact'){
    return client.request(path+'/impact',{revision:cmd.revision,nodeId:cmd.nodeId,patch:cmd.patch})
  }
  expect(Object.keys(cmd).every(key=>fields.includes(key)),'动作中存在未支持的字段')
  confirm(options,cmd.type)
  const {run}=await client.request(path)
  expect(run.revision===cmd.revision,'实例已变化，请重新核对节点和版本')
  const permitted=cmd.nodeId==null?run.controls.actions:run.controls.nodes[cmd.nodeId]
  expect(Array.isArray(permitted)&&permitted.includes(cmd.type),'此动作当前不可用')
  if(cmd.type==='immediate'&&!cmd.nodeId){
    expect(Array.isArray(cmd.selected)&&cmd.selected.length&&cmd.selected.every(id=>run.controls.advance.includes(id)),
      '请按当前可提前的节点清单确认 selected，范围变化时需重新核对')
  }
  if(minutesFile){
    expect(['approve','reject'].includes(cmd.type)&&!cmd.minutes,'会议纪要仅可随审批上传一次')
    const {items}=collect([{path:minutesFile,role:'reference'}],options.file)
    expect(items.length===1,'每次审批仅支持一份纪要')
    await upload(client,items)
    cmd.minutes=items[0].material
  }
  return client.request(path+'/commands',cmd)
}
