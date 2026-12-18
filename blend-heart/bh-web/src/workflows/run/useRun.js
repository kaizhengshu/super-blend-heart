import {computed,ref,shallowRef} from 'vue'
import {immediateReceipt} from './immediate.js'
import {sameQuestion} from './nextAction.js'
import {workflowApi,messageOf} from '../client.js'
import {useResource} from '../shared/useResource.js'
import {createConditionalReader} from '../shared/conditionalReader.js'

const completed={
 approve:'已记录本次确认',reject:'退回意见已记录',answer:'答复已提交',verify:'已记录沿用决定',
 recheck:'已重新请求验收',retry:'已提交重试',extend:'已追加一轮',select:'已确认返工范围',resolve:'已记录交接决定',
 tick:'已重新检查流程',reconcile:'已记录执行现场核实结果',
 change:'已更新本次个人副本',rewind:'已确认重跑范围',reschedule:'已保存时段',
 pause:'已暂停新派工',resume:'已恢复派工',stop:'已终止流程'
}

export function useRun(id){
 const modal=shallowRef(null),busy=ref(false),failure=ref(''),stale=ref(false),notice=ref(null)
 const read=createConditionalReader((signal,known)=>workflowApi.runView(id,signal,known),{
   valid:response=>response?.run?.id===id,
   invalid:'未取得对应流程，请刷新后重试。',
   changed:'无法核对流程详情版本，请重新刷新。'
 })
 const {value:run,error,loading,refresh,set}=useResource(
   async signal=>(await read(signal))?.run,
   {interval:5000,enabled:()=>!modal.value&&!busy.value}
 )
 const dirty=computed(()=>!!error.value||stale.value)
 function close(){
   if(busy.value)return
   modal.value=null
   if(stale.value)refresh()
   stale.value=false
   failure.value=''
 }
 function show(type,node){
   if(busy.value)return
   notice.value=null
   failure.value=''
   stale.value=false
   modal.value={type,run:run.value,node}
 }
 async function submit(command){
   if(busy.value)return
   // The operator acts against the revision they saw, including while a newer
   // poll is in flight. The host rejects stale revisions.
   const snapshot=modal.value?.confirmedRun||modal.value?.run||run.value
   busy.value=true
   failure.value=''
   notice.value=null
   const {type,...payload}=command
   try{
    const result=type==='tick'?await workflowApi.tick(id):type==='reschedule'?await workflowApi.reschedule(snapshot,payload):await workflowApi.command(snapshot,command)
    if(result.run?.id===id)set(result.run)
    else await refresh()
    modal.value=null
    notice.value=type==='immediate'
      ? {receipt:immediateReceipt(snapshot,result.run,command)}
      : {message:result.message||(type==='answer'&&result.run?.paused?'答复已保存，流程仍暂停。准备好后再继续派工。':completed[type])||'已处理'}
    return result.run||run.value
   }catch(e){
    const uncertain=!!e.unknown||!e.status||e.status>=500
    const message=messageOf(e)+(uncertain&&!e.unknown?'。操作结果待核实，请先刷新。':'')
    if(modal.value){
      failure.value=message
      stale.value=e.status===409||uncertain
    }else{
      notice.value=type==='immediate'&&uncertain
        ? {receipt:immediateReceipt(snapshot,null,command),message}
        : {message,error:true}
      await refresh()
    }
   }finally{busy.value=false}
 }
 async function refreshAnswer(){
   const dialog=modal.value
   if(dialog?.type!=='answer'||busy.value)return
   busy.value=true
   try{
     const updated=await refresh()
     if(modal.value!==dialog)return
     if(!updated){failure.value='刷新失败，输入的答复仍保留。';return}
     if(!sameQuestion(dialog.run,updated,dialog.node.id)){
       failure.value='这个待答复节点的状态已变化。请先复制你的答复，再关闭弹窗核对最新问题；不会把旧答复发给新跑次。'
       return
     }
     modal.value={...dialog,confirmedRun:updated}
     stale.value=false
     failure.value=''
   }finally{busy.value=false}
 }
 function act(type,node){
   if(type==='tick')return submit({type})
   if(type==='immediate')return submit(node?{type,nodeId:node.id}:{type,selected:[...run.value.controls.advance]})
   show(type,node)
 }
 return {run,modal,busy,failure,stale,notice,error,loading,dirty,show,close,act,submit,refresh,refreshAnswer}
}
