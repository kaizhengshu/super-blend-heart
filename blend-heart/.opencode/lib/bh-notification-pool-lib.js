import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { loadWorkTypes, getWorkType, normalizeType } from "./bh-work-types-lib.js";

export const NOTIFICATIONS_REL = "control/notifications/messages.json";
export const NOTIFICATION_DEDUPE_MS = 3 * 24 * 60 * 60 * 1000;
// 接收凭据与消息正文分离，archiveReadMessages 移走正文后仍保留 72 小时保护。
export function retainDedupeReceipts(doc) {
  const now = Date.now();
  const receipts = new Map();
  for (const row of [...(Array.isArray(doc.dedupeReceipts) ? doc.dedupeReceipts : []), ...(doc.messages || [])]) {
    if (row.dedupeKey && Number.isFinite(Date.parse(row.createdAt)) && now - Date.parse(row.createdAt) < NOTIFICATION_DEDUPE_MS) {
      const previous = receipts.get(row.dedupeKey);
      if (!previous || row.createdAt > previous.createdAt) receipts.set(row.dedupeKey, { dedupeKey: row.dedupeKey, id: row.id, createdAt: row.createdAt });
    }
  }
  doc.dedupeReceipts = [...receipts.values()];
  return doc.dedupeReceipts;
}
// 消息池只保留两种对用户有意义的消息格式：普通消息和可执行提示词。
// 旧版本的 digest / insight / approval 读取时统一兼容为普通消息，不破坏历史数据。
export const MESSAGE_KINDS = Object.freeze(["notification", "executable-prompt"]);
const legacyKinds = new Set(["notification", "executable-prompt", "digest", "insight", "approval"]);
const levels = new Set(["info","success","warning","error"]);
export function normalizeMessageKind(value) {
  return String(value || "notification") === "executable-prompt" ? "executable-prompt" : "notification";
}
function file(root){ return path.join(root,NOTIFICATIONS_REL); }
function save(root,doc){ const f=file(root); fs.mkdirSync(path.dirname(f),{recursive:true}); const t=f+".tmp"; fs.writeFileSync(t,JSON.stringify(doc,null,2)+"\n","utf8"); fs.renameSync(t,f); }
export function ensureNotificationStore(root){
  const f=file(root); let doc={version:1,messages:[]};
  try { if(fs.existsSync(f)) doc=JSON.parse(fs.readFileSync(f,"utf8")); } catch {}
  if(!Array.isArray(doc.messages)) doc.messages=[];
  const welcome = doc.messages.find(m=>m.seedId==="welcome-ronghe");
  if(welcome && welcome.deletedAt){
    // 欢迎消息是消息池的可见探针，清理已读或历史删除不会让它永久消失。
    welcome.deletedAt = null;
    save(root,doc);
  } else if(!welcome){
    doc.messages.unshift({id:"msg-welcome-ronghe",seedId:"welcome-ronghe",schemaVersion:1,title:"欢迎使用融核",content:"消息池已启用，这是一条测试消息。",contentFormat:"markdown",messageKind:"notification",type:"system-maintenance",level:"info",priority:1,source:{kind:"seed",id:"notification-seeds"},dedupeKey:"seed:welcome-ronghe",createdAt:new Date().toISOString(),readAt:null,deletedAt:null,actions:[],metadata:{}});
    save(root,doc);
  }
  return doc;
}
export function writeMessage(root,input={},context={}){
  const doc=ensureNotificationStore(root); const type=normalizeType(input); const kind=input.metadata?.prompt ? "executable-prompt" : "notification"; const level=String(input.level||"info");
  if(!String(input.title||"").trim()||!String(input.content||"").trim()) return {ok:false,error:"title_and_content_required"};
  if(!levels.has(level)) return {ok:false,error:"invalid_message_fields"};
  if(type!=="other"&&!getWorkType(root,type)) return {ok:false,error:"invalid_type"};
  const source = input.source || context.source || { kind: "unknown" };
  const key = input.dedupeKey ? String(input.dedupeKey)
    : input.id != null ? JSON.stringify([source.kind || "unknown", source.id || "", String(input.id)]) : "";
  if (key) {
    // 软删除记录也是已接收凭据。以本地接收时间计算，重复拉取不延长窗口。
    // 未删除消息沿用原有持续去重，避免反复通知或重建可执行任务。
    const now = Date.now();
    const old = doc.messages.find((m) => m.dedupeKey === key
      && (!m.deletedAt || now - Date.parse(m.createdAt) < NOTIFICATION_DEDUPE_MS));
    if (old) return { ok: true, id: old.id, created: false, deduped: true, message: old };
    const receipt = retainDedupeReceipts(doc).find((row) => row.dedupeKey === key);
    if (receipt) return { ok: true, id: receipt.id, created: false, deduped: true, message: null };
  }
  const message={id:`msg-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,schemaVersion:1,title:String(input.title).trim(),content:String(input.content),contentFormat:String(input.contentFormat||"markdown"),type,level,priority:Number.isFinite(Number(input.priority))?Number(input.priority):1,source:input.source||context.source||{kind:"unknown"},dedupeKey:key||null,createdAt:new Date().toISOString(),readAt:null,deletedAt:null,expiresAt:input.expiresAt||null,actions:Array.isArray(input.actions)?input.actions:[],metadata:input.metadata||{}};
  doc.messages.unshift(message); retainDedupeReceipts(doc); save(root,doc); return {ok:true,id:message.id,created:true,deduped:false,message};
}
export function listMessages(root,query={}){
  const doc=ensureNotificationStore(root); let rows=doc.messages.filter(m=>!m.deletedAt&&(!m.expiresAt||new Date(m.expiresAt)>new Date()));
  if(query.id!==undefined) rows=rows.filter(m=>m.id===query.id);
  if(query.status==="unread") rows=rows.filter(m=>!m.readAt); if(query.type) rows=rows.filter(m=>m.type===query.type);
  if(query.status==="read") rows=rows.filter(m=>Boolean(m.readAt));
  if(query.source==="workflow")rows=rows.filter(m=>m.source?.kind==="workflow");
  if(query.source==="ordinary")rows=rows.filter(m=>m.source?.kind!=="workflow");
  if(query.messageKind && query.messageKind!=="all") rows=rows.filter(m=>(m.metadata?.prompt ? "executable-prompt" : "notification")===query.messageKind);
  // 列表以收到时间倒序为主：最新消息永远在最前，priority 只在同一时刻用于兜底排序。
  // 之前的 priority 优先排序会让默认 priority=1 的用户消息被高优先级噪声永久压在列表尾部甚至截断之外。
  rows.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))||Number(b.priority||0)-Number(a.priority||0));
  const offset=Math.max(0,Math.trunc(Number(query.offset)||0));
  const limit=Math.min(100,Math.max(1,Math.trunc(Number(query.limit)||50))); return {messages:rows.slice(offset,offset+limit).map(m=>({...m,messageKind:m.metadata?.prompt ? "executable-prompt" : "notification"})),total:rows.length};
}
export function getUnreadCount(root){return listMessages(root,{status:"unread",limit:100}).total;}
function mutate(root,id,fn){
  const doc=ensureNotificationStore(root);
  const index=doc.messages.findIndex(x=>x.id===id&&!x.deletedAt);
  if(index<0)return {ok:false,error:"not_found"};
  const current=doc.messages[index];
  const result=fn(current);
  // 支持两种调用方式：原地修改（markRead）或返回新对象（API 原子更新）。
  if(result && typeof result === "object" && result !== current) doc.messages[index]=result;
  save(root,doc);
  return {ok:true,message:doc.messages[index]};
}
export function updateMessage(root,id,fn){return mutate(root,id,fn);}
export function markRead(root,id){return mutate(root,id,m=>m.readAt=new Date().toISOString());}
export function markUnread(root,id){return mutate(root,id,m=>m.readAt=null);}
export function markAllRead(root){const doc=ensureNotificationStore(root);const now=new Date().toISOString();doc.messages.filter(m=>!m.deletedAt&&!m.readAt).forEach(m=>m.readAt=now);save(root,doc);return {ok:true};}
export function deleteMessage(root,id){return mutate(root,id,m=>m.seedId==="welcome-ronghe"?m:{...m,deletedAt:new Date().toISOString()});}
export function clearReadMessages(root){const doc=ensureNotificationStore(root);const now=new Date().toISOString();doc.messages.filter(m=>!m.deletedAt&&m.readAt&&m.seedId!=="welcome-ronghe").forEach(m=>m.deletedAt=now);save(root,doc);return {ok:true};}
