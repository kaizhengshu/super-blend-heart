import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {isAbsolute, join, relative, sep} from 'node:path';
import {lstat,realpath,readFile,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';

const root=process.env.BH_LAB_ALLOWED_ROOT;
const topic=process.env.BH_LAB_TOPIC_ROOT;
const fault=process.env.BH_LAB_FAULT;
const port=Number(process.env.BH_LAB_MODEL_PORT||43977);
const model='bh-lab-fixture';
const design=`# 商城优惠券设计

## 需求与范围
结算报价继续使用服务端商品价格。本次把 SAVE10 的最高抵扣从 1,000 分改为 1,500 分；满 5,000 分后按 10% 折扣向下取整，减至封顶。仅做报价，不接支付或真实订单。

## 接口与校验
- POST /api/checkout/quote 接收商品 SKU、数量和一个可选券码；服务端忽略客户端价格。
- 只接受 JSON；SKU 必须是字符串；同一 SKU 累计数量最多 20。
- 空白券码视为无券。未知券、过期券、未达门槛分开返回错误。
- 响应包含币种、原价、优惠额和最终价格，金额均为分。

## 独立验证和发布
- 旧版本应在封顶用例失败；新版本跑通过既有折扣、封顶、过期、输入校验及媒体类型用例。
- 评审和 CI 绑定源版本，安装包从该版构建；用例平台从隔离测试环境发现接口，报告绑定安装包摘要。
- 不扩大到真实付款、仓库和生产发布。
`;
const designDigest=createHash('sha256').update(design).digest('hex');
if(!isAbsolute(root||'')||root===sep||await realpath(root)!==root||!(await lstat(root)).isDirectory())
  throw Error('BH_LAB_ALLOWED_ROOT must be an existing canonical, non-root isolated directory');
if(topic&&(!isAbsolute(topic)||await realpath(topic)!==topic||!within(root,topic)))
  throw Error('BH_LAB_TOPIC_ROOT must be an existing canonical directory under allowed root');
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid BH_LAB_MODEL_PORT');

function within(base,to){const x=relative(base,to);return !!x&&!x.startsWith('..'+sep)&&x!=='..'&&!isAbsolute(x);}
function messageText(m){
  if(typeof m?.content==='string')return m.content;
  if(Array.isArray(m?.content))return m.content.filter(p=>p?.type==='text').map(p=>p.text||'').join('\n');
  return '';
}
function json(res,status,data){
  res.writeHead(status,{'content-type':'application/json'});
  res.end(JSON.stringify(data));
}
function completion(res,body,text){
  const base={id:'chatcmpl-'+randomUUID(),created:Math.floor(Date.now()/1000),model};
  const usage={prompt_tokens:1,completion_tokens:1,total_tokens:2};
  if(!body.stream)return json(res,200,{...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}],usage});
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});
  for(const [delta,finish_reason] of [[{role:'assistant',content:''},null],[{content:text},null],[{},'stop']])
    res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}]})+'\n\n');
  if(body.stream_options?.include_usage)res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[],usage})+'\n\n');
  res.end('data: [DONE]\n\n');
}
async function writeDesign(system){
  // Accept only the BH-injected system field. Never parse a path from the user task.
  const declared=[...system.matchAll(/^topic_output:\s*(\S.*)$/gm)].map(m=>m[1].trim());
  if(declared.length!==1||!isAbsolute(declared[0]))throw Error('Missing exact absolute topic_output in BH system message');
  const path=declared[0];
  if(topic&&topic!==path)throw Error('BH topic directory differs from assigned fixture topic');
  if(!within(root,path)||await realpath(path)!==path||!(await lstat(path)).isDirectory())
    throw Error('BH topic directory must be canonical and within isolated lab');
  const target=join(path,'spec.md');
  try{await writeFile(target,design,{flag:'wx',mode:0o600});}
  catch(err){
    if(err.code!=='EEXIST')throw err;
    if(!(await lstat(target)).isFile()||await readFile(target,'utf8')!==design)
      throw Error('Existing spec.md is not the exact lab file. Refusing overwrite.');
    return 'already-present';
  }
  return 'injected';
}
function addLegacyEnvelope(text,task){
  const match=/^BH_RESULT (\{[^\n]+\})$/m.exec(task);
  if(!match)return text;
  const parsed=JSON.parse(match[1]);
  const question=/^等待确认[：:]/.test(text);
  const envelope={...parsed,outcome:question?'question':text.startsWith('# 初验未通过')?'reject':'pass',completed:!question,summary:text.startsWith('# 初验未通过')?'封顶用例未通过：实际 1000 分，预期 1500 分。':text};
  if(question)envelope.openQuestion=text;
  return text+'\n\nBH_RESULT '+JSON.stringify(envelope);
}
const server=createServer(async(req,res)=>{
  if(req.method==='GET'&&['/v1/models','/healthz'].includes(req.url)){
    return req.url==='/healthz'?json(res,200,{ok:true,model,mode:'deterministic-fixture'}):
      json(res,200,{object:'list',data:[{id:model,object:'model',created:0,owned_by:'bh-local-lab'}]});
  }
  if(req.method!=='POST'||req.url!=='/v1/chat/completions')return json(res,404,{error:{message:'fixture endpoint not found'}});
  try{
    const chunks=[];let bytes=0;
    for await(const part of req){bytes+=part.length;if(bytes>2*1024*1024)return json(res,413,{error:{message:'fixture body too large'}});chunks.push(part);}
    const request=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(request.model!==model||!Array.isArray(request.messages))return json(res,422,{error:{message:'wrong fixture model or invalid messages'}});
    const task=messageText(request.messages.findLast(m=>m.role==='user'));
    const system=request.messages.filter(m=>m.role==='system').map(messageText).join('\n');
    const phase=task.match(/^当前阶段\s+(.+)$/m)?.[1]||'';
    let out,kind;
    if(task.trim()==='请只回复 OK，用于连接检测。'){kind='health';out='OK';}
    else if(task.includes('BH_LOOP_PLAN')){
      kind='plan'; out='# 商城优惠券测试设计\n\n- 满 50 元才可使用。\n- 大额订单最高抵扣 1500 分。\n- 已过期优惠券应拒绝。';
    }else if(task.includes('BH_LOOP_FIX')){
      kind='fix';
      const repo=join(root,'projects','mall'), file=join(repo,'domain.mjs');
      if(await realpath(repo)!==repo||await realpath(file)!==file)throw Error('not isolated source');
      const code=await readFile(file,'utf8');
      const find='percentage: 10, cap: 1000,', replace='percentage: 10, cap: 1500,';
      if(!((code.split(find).length===2&&!code.includes(replace))||(!code.includes(find)&&code.split(replace).length===2)))throw Error('unexpected source');
      if(code.includes(find))await writeFile(file,code.replace(find,replace));
      out='# 隔离演练修复记录\n\n已应用已审核的预置补丁：折扣封顶从 1000 分恢复为 1500 分。请运行同一套测试复测。';
    }else if(task.includes('BH_LOOP_QA')){
      kind='qa';
      const repo=join(root,'projects','mall');
      if(await realpath(repo)!==repo)throw Error('not isolated source');
      const result=spawnSync(process.execPath,['--test','--test-reporter=tap','domain.test.mjs'],{cwd:repo,encoding:'utf8',timeout:6500});
      const stdout=String(result.stdout||'');
      const tally=Number(stdout.match(/^# pass (\d+)$/m)?.[1]);
      const failureCount=Number(stdout.match(/^# fail (\d+)$/m)?.[1]);
      const fails=result.status===1&&failureCount===1&&/^not ok \d+ - discount is capped/m.test(stdout)&&/discountCents: 1000/.test(stdout)&&/discountCents: 1500/.test(stdout);
      if(result.error||!Number.isInteger(tally)||!Number.isInteger(failureCount)||(!fails&&(result.status!==0||tally<1||failureCount!==0)))throw Error('unexpected test error');
      out=fails?'# 初验未通过\n\n- 封顶用例：实际 1000 分，预期 1500 分。\n- 已执行 Node 单测。\n- 修复折扣上限后，必须用同一套用例复测。':'# 第 2 轮复测通过\n\n- 同一组 Node 单测：'+tally+' 项通过。\n- 折扣封顶回归检查通过：1500 分。\n- 等待人工批准归档，不自动发布。';
      console.log(JSON.stringify({kind,status:result.status,tally,failureCount,fails}));
    }
    else if(task.includes('BH_LAB_MALL_DESIGN')&&phase.startsWith('详细设计')){
      kind='design';
      let result;
      try{result=fault==='missing-design'?'intentionally-skipped':await writeDesign(system);}
      catch(err){result='refused';out='等待确认：测试夹具未能在授权目录落盘 spec.md。';}
      console.log(JSON.stringify({kind:'design-file',mode:'scoped fixture injection, not model tool call',result,sha256:designDigest}));
      out||='# 商城优惠券设计记录\n\n- 设计约束：订单门槛、折扣封顶、过期和输入校验。\n- 验证方式：由确定性测试夹具控制本轮输入；以编排采集的文件证据为准。\n- 不涉及真实模型或业务实现。';
    }else if(task.includes('BH_LAB_MALL_DESIGN')&&phase.startsWith('按已确认')){
      kind='implementation';
      out='# 实现阶段交接演练\n\n- 仅验证阶段编排；未由模型实现业务代码。\n- 未覆盖设计阶段的 spec.md。';
    }else if(task.includes('BH_LAB_MALL_DESIGN')&&phase.startsWith('补齐并执行')){
      kind='test';
      out='# 测试阶段交接演练\n\n- 保持设计阶段的 spec.md 不变。\n- 本回复不是商城业务测试报告；商城测试证据来自实际执行器。';
    }else if(task.includes('BH_LAB_DEVELOPMENT')){
      kind='development';
      const handoff=task.split('上游交接与返工依据\n')[1]?.split('\n\n')[0];
      let matched=false;
      try{
        matched=JSON.parse(handoff).some(dep=>dep.role==='upstream'&&dep.artifacts?.some(a=>a.content===design));
      }catch{}
      out=matched?'# 开发交接核验\n\n- 已从上游正式交接读取完整商城优惠券设计。\n- 核对订单门槛、互斥和过期校验。':'等待确认：未收到协议交接的商城优惠券设计正文。';
    }else{
      kind='other';
      out='等待确认：测试夹具只支持已配置的商城演练节点。';
    }
    console.log(JSON.stringify({kind,mode:'deterministic fixture',waiting:out.startsWith('等待确认：')}));
    return completion(res,request,addLegacyEnvelope(out,task));
  }catch(err){return json(res,422,{error:{message:'invalid local fixture request'}});}
});
server.listen(port,'127.0.0.1',()=>console.log(JSON.stringify({listening:'http://127.0.0.1:'+port+'/v1',model,mode:'deterministic fixture; not an AI provider'})));
