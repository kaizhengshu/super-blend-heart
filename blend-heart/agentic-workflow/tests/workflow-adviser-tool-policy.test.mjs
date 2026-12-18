import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {sessionClient} from '../../tools/bh-console-api/workflows/session-client.mjs'

test('独立建议会话拒绝全部工具，有历史不投递，原执行会话不继承通配工具限制',async t=>{
  const root=mkdtempSync(join(tmpdir(),'bh-adviser-tools-'))
  const sent=[]
  const server=createServer(async(req,res)=>{
    if(req.method==='GET'){
      res.setHeader('Content-Type','application/json')
      return res.end(JSON.stringify(req.url.includes('ses_busy')?[{info:{role:'user'}}]:[]))
    }
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    sent.push({url:req.url,body:JSON.parse(Buffer.concat(chunks))})
    res.writeHead(204);res.end()
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  const saved={BH_BATCH_STUB:process.env.BH_BATCH_STUB,OPENCODE_SERVER_URL:process.env.OPENCODE_SERVER_URL}
  process.env.BH_BATCH_STUB='1'
  process.env.OPENCODE_SERVER_URL='http://127.0.0.1:'+server.address().port
  t.after(async()=>{
    for(const [key,value] of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value
    await new Promise(r=>server.close(r))
    rmSync(root,{recursive:true,force:true})
  })
  const client=sessionClient(root), fresh={agentId:'plan',text:'只依据当前文本提供建议',readOnly:true,freshToolFree:true}
  await assert.rejects(client.prompt('ses_busy',fresh),/空白的独立会话/)
  await assert.rejects(client.prompt('ses_empty',{...fresh,agentId:'build'}),/空白的独立会话/)
  assert.equal(sent.length,0)
  await client.prompt('ses_empty',fresh)
  assert.equal(sent[0].url,'/session/ses_empty/prompt_async')
  assert.equal(sent[0].body.tools['*'],false)
  assert.equal(sent[0].body.tools.read,false)
  await client.prompt('ses_running',{agentId:'build',text:'已有执行会话补格式',readOnly:true})
  assert.equal(Object.hasOwn(sent[1].body.tools,'*'),false)
  await client.prompt('ses_running',{agentId:'build',text:'执行节点',workflow:true})
  assert.deepEqual(sent[2].body.tools,{question:false})
})
