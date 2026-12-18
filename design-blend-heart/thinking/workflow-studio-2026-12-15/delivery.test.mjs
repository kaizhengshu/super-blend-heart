import {test} from 'node:test'
import assert from 'node:assert/strict'
import {deliver} from './delivery.mjs'

const target={url:'http://localhost',sid:'demo'}
for(const [caseName,expected] of [
  ['receipt','已送达'],['wrong session','已受理'],['wrong message','已受理'],
  ['rejected','发送失败'],['missing receipt','已受理'],['offline','发送结果未知'],
  ['timeout with receipt','已送达']
]){
  test(caseName,async()=>{
    let count=0,id=''
    const request=async(url,options)=>{
      if(options.method==='POST'){
        count++
        id=JSON.parse(options.body).messageID
        if(caseName==='timeout with receipt'||caseName==='offline')throw Error('timeout')
        return new Response(null,{status:caseName==='rejected'?403:204})
      }
      assert.equal(url,target.url+'/session/demo/message/'+id)
      if(['missing receipt','offline'].includes(caseName))throw Error('no response')
      return Response.json({info:{id,sessionID:caseName==='wrong session'?'other':'demo',role:'user'},
        parts:[{type:'text',text:caseName==='wrong message'?'other':'hello'}]})
    }
    const result=await deliver(target,'hello',request,async()=>{})
    assert.ok((result.error||result.status).startsWith(expected))
    assert.equal(count,1)
  })
}
