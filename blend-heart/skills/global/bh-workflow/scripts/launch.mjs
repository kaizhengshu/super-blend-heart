import { collect, recheck, upload } from './materials.mjs'
import { randomUUID } from 'node:crypto'
import { checkedFile, confirm, digest, expect, outputFile, readInput } from './client.mjs'

export async function preview(client,options){
  const save=outputFile(options)
  const sourceFile=readInput(options)
  const {source,templateId,inputs={},files=[]}=sourceFile
  expect(Object.keys(sourceFile).every(key=>['source','templateId','digest','inputs','files'].includes(key)),
    '预览只接受模板定位、inputs 和 files，编辑模板请先创建个人副本')
  expect(['team','personal'].includes(source)&&templateId,'请按目录指定准确的模板来源 source 和 templateId')
  const hash=digest(sourceFile.digest)
  const local=collect(files,options.file,options.out)
  if(local.items.length){
    inputs.materials=[...(inputs.materials||[]),...local.materials]
    await upload(client,local.items)
  }
  const result=await client.request('/preview',{source,templateId,digest:hash,inputs})
  expect(result.template?.digest===hash&&result.template?.source===source&&result.template?.id===templateId&&result.token,
    '控制台返回的模板与选择不一致，请重新核对')
  const request={source,templateId,digest:hash,inputs:result.inputs,token:result.token,requestKey:randomUUID()}
  recheck(files,options.file,local.materials)
  save({kind:'launch',origin:client.origin,request,files:local.sources,localMaterials:local.materials})
  return result
}

export async function launch(client,options){
  const plan=checkedFile(client,readInput(options),'launch')
  confirm(options,plan.request.token)
  recheck(plan.files,options.file,plan.localMaterials)
  const result=await client.request('/runs',plan.request)
  expect(result.run?.id,'未收到实例编号，请先查询运行记录')
  return result
}
