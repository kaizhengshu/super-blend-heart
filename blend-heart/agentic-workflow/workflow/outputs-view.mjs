import {pick} from './definition.mjs'

const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
const optionalArray=(value,check)=>value==null||Array.isArray(value)&&value.every(check)
const optionalTrace=(value,receipt)=>value==null||record(value)&&
  optionalArray(value.git,record)&&(!receipt||optionalArray(value.artifacts,record))
const canSummarize=state=>record(state)&&optionalTrace(state.execution,false)&&optionalTrace(state.receipt,true)

// Validate only the shape used by this projection. Missing legacy metadata is
// allowed, but a damaged history must not hide the other runs or be shown as fresh.
export function canOutputRun(run){
  return optionalArray(run.inputs.systemIds,value=>typeof value==='string')&&
    Object.values(run.nodes).every(state=>canSummarize(state)&&
      optionalArray(state.phaseSources,Number.isSafeInteger)&&optionalArray(state.history,canSummarize))
}

const git=rows=>rows.map(row=>pick(row,['systemId','branch','commit']))
const trace=(row,keys)=>({...pick(row,keys),...(Array.isArray(row.git)&&{git:git(row.git)})})
function attempt(state){
  return {
    ...pick(state,['attempt','phase','status','at']),
    ...(state.execution&&{execution:trace(state.execution,['branch','topicId'])}),
    ...(state.receipt&&{receipt:{
      ...trace(state.receipt,['outcome','branch']),
      ...(Array.isArray(state.receipt.artifacts)&&{artifacts:state.receipt.artifacts.map(file=>
        pick(file,['name','digest','size','origin','relativePath','byteDigest','byteSize']))})
    }})
  }
}

// Retain document identity + search labels, not reviews, task controls,
// session details, or any body. Detail, reader and reveal keep their own APIs.
export function outputsView(run,issue){
  return {
    ...pick(run,['id','title','status','createdAt','updatedAt','evidenceIssue']),
    ...(issue&&{status:'blocked',evidenceIssue:issue}),
    inputs:{...pick(run.inputs,['requestId','systemIds']),requirement:run.inputs.requirement.slice(0,360)},
    template:{
      ...pick(run.template,['name','version']),
      steps:run.template.steps.map(step=>({nodes:step.nodes.map(node=>
        pick(node,['id','name','kind','expected','systemId','packId']))}))
    },
    nodes:Object.fromEntries(Object.values(run.nodes).map(state=>[state.id,{
      ...attempt(state),
      ...pick(state,['phaseSources']),
      ...(issue?.nodeId===state.id&&{status:'unverified'}),
      ...(state.reuse&&{reuse:pick(state.reuse,['by'])}),
      ...(state.history?.length&&{history:state.history.filter(row=>row.receipt?.artifacts?.length).map(attempt)})
    }]))
  }
}
