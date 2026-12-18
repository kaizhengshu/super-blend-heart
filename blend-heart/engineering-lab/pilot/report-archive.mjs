// Trusted local pilot archives only. Read and verify; never run archive code.
import {pathToFileURL} from 'node:url'
import {verifyArchive} from './verify-archive.mjs'

const labels=Object.freeze({
  'coupon-quote':'优惠报价','cross-border':'跨境','flash-stock':'秒杀库存',
  'merchant-settlement':'商家结算','multi-warehouse':'多仓履约','return-refund':'退货退款',
})
const percent=value=>Number(value).toFixed(2)+'%'

export function reportArchive(root,mode){
  if(!['fixed','dynamic'].includes(mode))throw new Error('交接模式必须明确选择 fixed 或 dynamic')
  // No Markdown is built, written, or streamed until the whole archive verifies.
  const proof=verifyArchive(root,{dynamic:mode==='dynamic',includeQuality:true})
  const version=proof.openCode.match(/^1\.\d+\.\d+/)[0]
  return [
    '# 融核研发流程演练汇报',
    '',
    '## 本轮结论',
    '',
    `离线核验通过：${proof.cases.length} 个隔离业务场景、${proof.frozenPackages} 个冻结源码包。`,
    `交接方式：${mode==='dynamic'?'固定必交件＋按场景动态附件':'仅固定必交件'}。执行器：OpenCode ${version}，模型响应来自本地确定性夹具。`,
    '已校验源码包、接收文件、部署与 QA 回执、放行关联及 CI 原始输出；未将节点内部评审稿交给下游。',
    '',
    '## 交接与复验',
    '',
    '| 场景 | 下游签收文件 | QA 轮次 | 模拟人工门禁 |',
    '| --- | ---: | ---: | ---: |',
    ...proof.cases.map(({id,filesAtB,qaRounds,simulatedGates})=>`| ${labels[id]} | ${filesAtB} | ${qaRounds} | ${simulatedGates} |`),
    '',
    '## CI 覆盖与复用',
    '',
    `按冻结源码内容去重，共 ${proof.qualitySources.length} 组。共享同一份源码的制品合并计，不将测试通过数相加。`,
    '',
    '| 源码组 | 关联源码包 | 测试通过数 | 行覆盖率 | 分支覆盖率 | 函数覆盖率 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...proof.qualitySources.map(({testsPassed,coverage,packages},i)=>`| ${i+1} | ${packages} | ${testsPassed} | ${percent(coverage.lines)} | ${percent(coverage.branches)} | ${percent(coverage.functions)} |`),
    '',
    '## 适用范围',
    '',
    '仅验证本次隔离试点中留存的制品与流程证据。模型响应、审批均为替身，候选发布只在隔离环境；不代表真实员工签字、真实公司研发成果、生产放行、安全认证或公司提效数据。此核验不是防篡改签名。',
    '',
  ].join('\n')
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [root,mode,...rest]=process.argv.slice(2)
  if(!root||!['fixed','dynamic'].includes(mode)||rest.length){
    console.error('用法：node report-archive.mjs <已结束的试点运行目录> fixed|dynamic')
    process.exitCode=1
  }else try{
    process.stdout.write(reportArchive(root,mode))
  }catch{
    // Verifier errors can include local paths or run IDs; keep them off reports.
    console.error('未生成汇报：归档缺失、损坏或与所选模式不符。请在授权环境用 verify-archive.mjs 进一步诊断。')
    process.exitCode=1
  }
}
