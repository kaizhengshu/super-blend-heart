export const validSessionId=id=>typeof id==='string'&&/^ses_[A-Za-z0-9_-]{1,120}$/.test(id)

export function sessionLocator(execution,live){
 const id=execution?.sessionId
 if(!validSessionId(id))return null
 function exact(meta){
   if(meta?.id!==id||typeof meta.verifiedAt!=='string'||!Number.isFinite(Date.parse(meta.verifiedAt)))return null
   return {id,verifiedAt:meta.verifiedAt,title:typeof meta.title==='string'&&meta.title.trim()&&meta.title.length<=350?
     meta.title:null}
 }
 const current=exact(live)
 const saved=exact(execution.sessionIdentity)
 const item=current||saved
 return {id,title:item?.title||null,verifiedAt:item?.verifiedAt||null,live:!!current}
}

export function sessionIdentityQuery(attempt){
 return {identity:'1',...(Number.isSafeInteger(attempt)&&attempt>0&&{attempt})}
}
