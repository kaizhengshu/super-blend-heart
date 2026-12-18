// Recover only local list controls from the immediately preceding router entry.
// Never use history as a redirect target or copy its query onto a run URL.
export function instanceListReturn(back, outputStates=[]){
 const path='/flows/instances'
 const fallback={path}
 if(typeof back!=='string'||!/^\/flows\/instances(?:\?|$)/.test(back))return fallback
 const source=new URL(back,'http://localhost')
 if(source.pathname!==path)return fallback
 const one=key=>{
   const values=source.searchParams.getAll(key)
   return values.length===1?values[0]:undefined
 }
 const tab=one('tab')
 const query={}
 if(['outputs','jobs','topics'].includes(tab))query.tab=tab
 const q=one('q')
 if(q&&tab!=='legacy')query.q=q
 const filter=one('filter')
 if(!query.tab&&['todo','running','finished'].includes(filter))query.filter=filter
 const page=one('page')
 if(!query.tab&&tab!=='legacy'&&/^[1-9][0-9]{0,6}$/.test(page||''))query.page=page
 const state=one('state')
 if(tab==='outputs'){
   if(outputStates.includes(state))query.state=state
   const outputPage=one('outputPage')
   if(/^[1-9][0-9]{0,6}$/.test(outputPage||''))query.outputPage=outputPage
 }
 return Object.keys(query).length?{path,query}:fallback
}
