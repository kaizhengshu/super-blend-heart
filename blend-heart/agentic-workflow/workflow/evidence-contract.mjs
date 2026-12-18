import { ensure } from './data.mjs'

// A label is descriptive unless the author asked for a literal file.
// Workflows store text snapshots, never interpret an output name as a path.
export function expectedFile(node){
  const label=node.expected?.trim()
  return label&&label.length<=240&&/^[^\\/\r\n，；：:]+[.](?:md|txt|markdown|csv|jsonl?|html?|ya?ml|xml|sql)$/i.test(label)?label:null
}

export function documentName(node,phase){
  const slot=node.artifactOutputs?.find(o=>o.kind==='report'&&o.phase===phase)
  if(slot)return slot.relativePath
  const value=node.expected?.trim()
  return expectedFile(node)||(value&&value.length<=240?value:'工作记录.md')
}

// This is a structural test only. Business assertions need the declared
// acceptance checks and, where applicable, an independent reviewer.
export function assertEvidenceText(content){
  const text=String(content||'').normalize('NFKC')
    .replace(/^#{1,6} .+$/gm,'')
    .replace(/[\s\p{P}\p{S}]+/gu,'').toLowerCase()
    .replace(/(?:任务|工作|本次|执行|测试|验收|结果|报告|结论|全部|所有|均已|已经|已|完成|通过|成功|没?有?问题|无异常|正常|完毕|finished|done|complete[d]?|alltests|passed|pass|success(?:ful)?|ok)/g,'')
  ensure(text.length>0,'产物正文缺少实际依据，请写明工作结果、验证数据或具体限制')
}
