import {computed,watch} from 'vue'
import {workflowApi} from '../client.js'
import {recordBodyCheck} from './artifacts.js'
import {useResource} from './useResource.js'

// Callers key the reader by run and immutable artifact identity. Only the
// artifact endpoint may restore an invalidated local body after a failed read.
export function useArtifactBody(current) {
 const {run,file}=current()
 const md=computed(()=>/\.(md|mdx|markdown)$/i.test(current().name||file?.name||''))
 const {value,loading,error,refresh}=useResource(async signal=>{
  if(!file)return null
  try{
   const data=await workflowApi.artifact(run.id,file.digest,signal)
   if(typeof data?.content!=='string')throw new Error('没有收到可阅读的内容，请重新读取。')
   if(!signal.aborted)recordBodyCheck(run.id,file.digest,true)
   return data
  }catch(e){
   if(!signal.aborted&&[404,409].includes(e.status))recordBodyCheck(run.id,file.digest,false)
   throw e
  }
 })
 // Polling the run is cheap. Re-read long files only on a change to their
 // reported availability, an explicit refresh or a requested download.
 watch(()=>current().run.evidenceIssue?.nodeId===current().node.id,()=>{
  if(file)refresh()
 })
 const document=computed(()=>error.value||current().missing?null:value.value)
 return {document,md,loading,error,refresh}
}
