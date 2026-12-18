import {cases} from './cases.mjs'

const ref=(nodeId,key,kind='report')=>({nodeId,key,type:'artifact',kind})
const report=(key,relativePath)=>({key,kind:'report',relativePath})
const step=(...nodes)=>({nodes})
const gate=(id,name,key,requires,extra={})=>({id,name,kind:'script',scriptId:'lab-pilot-'+id,
  systemId:'mall',expected:id+'.md',artifactOutputs:[report(key,id+'.md')],
  ...(requires.length?{inputRefs:requires}:{}),...extra})
const humans={
  discovery:['范围和非目标已确认','明确责任团队、数据限制与上线风险'],
  designReview:['打开 A 的《详细设计评审稿》，产品、研发、测试共同走读','确认失败回滚、兼容和验收条件；议题有结论和负责人'],
  stageSign:['模拟版本台已打包并部署本轮候选','本次签字不是生产批准'],
  qaSign:['核对本轮接口、日志和单测证据','确认缺陷已关闭或有明确阻断'],
  releaseSign:['检查 CI、审查、合规与回退方案','只发布到隔离模拟环境'],
}
const human=(id,name)=>({id,name,kind:'human',checklist:humans[id]})
export function makeTemplate(id,{dynamic=false}={}){
  const c=cases[id];if(!c)throw Error('未知演练需求：'+id)
  const marker='BH_PILOT_CASE='+id
  const tech=ref('design','design.technical','topic')
  const extras=dynamic?[ref('design','design.bundle','manifest')]:[]
  const steps={name:'公司研发试点 · '+c.title,category:'研发',description:'公开能力参考、合成数据、隔离模拟上线。'+c.rule,steps:[
    step({id:'prd',name:'产品需求文档 PRD',kind:'script',scriptId:'input-index',expected:'产品需求文档.md',artifactOutputs:[report('product.prd','产品需求文档.md')]}),
    step(human('discovery','产品范围与验收讨论')),
    step({id:'design',name:'A 详细设计与技术交接',kind:'pack',packId:'mattpocock',systemId:'mall',expected:'阶段设计工作记录.md',
      skillPaths:['skills/pilot/bh-dual-design'],
      inputRefs:[ref('prd','product.prd')],
      prompt:`BH_PILOT_A_DESIGN ${marker}
详细设计阶段，依据已确认的 PRD、范围和验收原则，写 technical-handoff.md（机器技术契约）及 review-draft.md（会议评审稿，仅人工打开，不交给下游模型）。
技术契约列出服务边界、数据与状态、失败重试、接口与不变量、可验证用例和回退条件；不附整段会话。
评审稿按产品决策、研发影响、测试范围、上线回退、待拍板议题编写。不能把猜测写成决定。
${dynamic?'根据真实影响在授权目录生成技术附件及交接清单。只选便于下游工作的技术材料，不放入评审稿、过程草稿或任何凭据。':'本版只交固定技术契约，不传其他题目文件。'}
实现/单测阶段不覆盖已设计文件：本节点只核查协议与验收依据，不宣称已修改生产代码。验收原则：${c.rule}`,
      artifactOutputs:[{key:'design.technical',kind:'topic',phase:'design',relativePath:'technical-handoff.md'},
        ...(dynamic?[{key:'design.bundle',kind:'manifest',phase:'design',relativePath:'handoff/design-list.json',scope:'handoff/share',maxFiles:12}]:[])]}),
    step(human('designReview','详细设计评审 · 产品 / 研发 / 测试')),
    step({id:'accept',name:'B 开发签收与影响核对',kind:'prompt',systemId:'mall',inputRefs:[tech,...extras],
      prompt:`BH_PILOT_B_RECEIVE ${marker}${dynamic?' BH_PILOT_EXPECT_BUNDLE':''}
逐项检查实际绑定的机器资料及来源；转写验收标号和上下游不变量，不把会议稿作为输入。若缺少正式契约或绑定不一致，明确暂停。响应报告里列出实际文件和各自一项业务要求，不猜测未收到正文。`,
      expected:'开发签收与影响核对.md',skillPaths:['skills/pilot/bh-handoff-verify','skills/pack/superpowers/verification-before-completion'],artifactOutputs:[report('development.intake','开发签收与影响核对.md')]}),
    step(gate('candidate','开发与候选版本登记','build.candidate',[tech,ref('accept','development.intake')])),
    step(gate('quality','独立 CR / CI / 规范及覆盖率','build.quality',[ref('candidate','build.candidate')])),
    step(human('stageSign','人工部署测试环境并确认制品')),
    step(gate('deploy','核验本轮部署回执','deploy.receipt',[ref('candidate','build.candidate'),ref('quality','build.quality')])),
    step(gate('qa','用例平台 E2E + 同 Trace 证据','qa.verdict',[ref('candidate','build.candidate'),ref('deploy','deploy.receipt')],{loop:{target:'candidate',mode:'all',limit:2}})),
    step(human('qaSign','测试同事验收与缺陷关闭')),
    step(human('releaseSign','模拟上线人工放行')),
    step(gate('release','模拟上线、健康检查和回退记录','release.observed',[ref('candidate','build.candidate'),ref('quality','build.quality'),ref('qa','qa.verdict')])),
    step({id:'archive',name:'交付代码、产物与证据索引',kind:'script',scriptId:'delivery',expected:'交付证据总目录.md',
      inputRefs:[ref('release','release.observed')]}),
  ]}
  for(const {nodes} of steps.steps)for(const n of nodes)if(n.systemId)n.systemId=['design','accept'].includes(n.id)?'catalog':c.systems[0]
  return steps
}
