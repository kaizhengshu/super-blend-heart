import {randomBytes} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'

// Acknowledgement and verified delivery are different. Never retry an ambiguous POST.
export async function deliver({url,sid},text,request=fetch,pause=wait){
  const base=url+'/session/'+encodeURIComponent(sid)
  const messageID='msg_'+Date.now().toString(16)+randomBytes(12).toString('hex')
  let accepted=false
  try{
    const res=await request(base+'/prompt_async',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({messageID,parts:[{type:'text',text}]})
    })
    if(res.status>=400&&res.status<500&&res.status!==408)return {error:'发送失败，服务拒绝请求（'+res.status+'）。请检查会话后重试。'}
    accepted=res.ok
  }catch{}
  for(let i=0;i<4;i++){
    await pause(500)
    try{
      const res=await request(base+'/message/'+messageID,{redirect:'error',signal:AbortSignal.timeout(2000)})
      if(!res.ok)continue
      const {info,parts}=await res.json()
      if(info?.id===messageID&&info.sessionID===sid&&info.role==='user'&&parts?.some(p=>p.type==='text'&&p.text===text))
        return {status:'已送达当前会话，尚未核对执行结果。'}
    }catch{}
  }
  return {status:(accepted?'已受理，尚未确认送达。':'发送结果未知。')+'请打开 Git Bash 核对，不要重复发送。'}
}
