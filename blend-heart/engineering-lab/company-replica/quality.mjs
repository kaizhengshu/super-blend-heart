import {spawnSync} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {basename} from 'node:path'
import {fileURLToPath} from 'node:url'

export function inspectPom(xml){
  const versions=[...xml.matchAll(/<version>\s*([^<]+?)\s*<\/version>/gi)].map(m=>m[1])
  return {versions,pass:versions.length>0&&!versions.some(v=>/snapshot/i.test(v))}
}
export async function verifyLocalQuality({stagingPath}={}){
  const cwd=fileURLToPath(new URL('../projects/mall/',import.meta.url))
  const output=spawnSync(process.execPath,['--test','--test-reporter=tap','--experimental-test-coverage',
    '--test-coverage-include=domain.mjs','--test-coverage-lines=90','--test-coverage-branches=85',
    '--test-coverage-functions=90','domain.test.mjs'],{cwd,encoding:'utf8',timeout:20000})
  const coverage=output.stdout?.match(/#\s+domain\.mjs\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/)?.slice(1).map(Number)
  const passed=Number(output.stdout?.match(/^# pass (\d+)$/m)?.[1])
  if(output.status!==0||!coverage||passed<1)throw Error('独立商城 domain 单测或覆盖率未通过')
  const staging=stagingPath||fileURLToPath(new URL('./staging-app.mjs',import.meta.url))
  const syntax=spawnSync(process.execPath,['--check',staging],{encoding:'utf8',timeout:5000})
  const replica=spawnSync(process.execPath,['--test','--test-reporter=tap','--experimental-test-coverage',
    '--test-coverage-include=**/'+basename(staging),'--test-coverage-lines=90','--test-coverage-branches=80',
    '--test-coverage-functions=95','staging.test.mjs'],{cwd:fileURLToPath(new URL('./',import.meta.url)),env:{...process.env,BH_VERIFIED_STAGING_SOURCE:staging},encoding:'utf8',timeout:20000})
  const stagingCoverage=replica.stdout?.split('\n').find(line=>line.includes(basename(staging)+' ')&&line.includes('|'))
    ?.split('|').slice(1,4).map(x=>Number(x.trim()))
  const stagingPassed=Number(replica.stdout?.match(/^# pass (\d+)$/m)?.[1])
  if(replica.status!==0||stagingCoverage?.length!==3||stagingCoverage.some(x=>!Number.isFinite(x))||!Number.isInteger(stagingPassed)||stagingPassed<1)
    throw Error('部署服务本地测试或覆盖率未通过')
  const source=await readFile(staging,'utf8')
  if(syntax.status!==0)throw Error('测试服务语法检查未通过')
  const versionCheck=inspectPom('<project><version>1.0.0</version><dependencies><dependency><version>2.1.0</version></dependency></dependencies></project>')
  const negative=inspectPom('<project><version>1.0.0</version><dependencies><dependency><version>2.1.0-SNAPSHOT</version></dependency></dependencies></project>')
  if(!versionCheck.pass||negative.pass)throw Error('POM 示例发布规则回归未通过')
  return {passed,coverage,stagingCoverage,stagingPassed,syntax:true,pomExamples:{release:versionCheck.pass,snapshotRejected:!negative.pass},lines:source.split('\n').length}
}
