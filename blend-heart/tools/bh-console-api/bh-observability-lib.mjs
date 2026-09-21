import fs from 'node:fs';
import path from 'node:path';
const rel='control/observability/events.jsonl';
export function recordEvent(root,event){const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});const row={ts:new Date().toISOString(),...event};fs.appendFileSync(file,JSON.stringify(row)+'\n','utf8');}
export function dailySummary(root,day){const out={day,events:0,byType:{},byPack:{},byTemplate:{},byStatus:{},outputs:0,durationMs:0};const sources=[path.join(root,rel),path.join(root,'../archives/observability',day.slice(0,7).replace('-','/'),'events.jsonl')];for(const file of sources){if(!fs.existsSync(file))continue;for(const line of fs.readFileSync(file,'utf8').split(/\r?\n/)){if(!line)continue;let e;try{e=JSON.parse(line)}catch{continue}if(typeof e.ts!=='string'||!e.ts.startsWith(day))continue;out.events++;for(const [k,v] of [['byType',e.type],['byPack',e.packId||'unknown'],['byTemplate',e.templateId||'custom'],['byStatus',e.status||'unknown']])out[k][v]=(out[k][v]||0)+1;out.outputs+=Number(e.outputs||0);out.durationMs+=Number(e.durationMs||0)}}return out}
export function currentDay(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date())}

export async function pushDailySummary(root, day, target, extra = {}){ const summary=dailySummary(root,day); if(!target?.url) return {ok:false,reason:'missing_url',summary}; const resp=await fetch(target.url,{method:'POST',headers:{'content-type':'application/json',...(target.headers||{})},body:JSON.stringify({kind:'blend-heart.daily-usage',...extra,...summary})}); return {ok:resp.ok,status:resp.status,summary}; }

