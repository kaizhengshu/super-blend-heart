const kinds={md:['MD','markdown'],markdown:['MD','markdown'],mdx:['MDX','markdown'],html:['HTML','html'],htm:['HTML','html'],
  txt:['TXT','text'],log:['LOG','text'],sql:['SQL','code'],json:['JSON','code'],jsonl:['JSONL','code'],
  yaml:['YAML','code'],yml:['YAML','code'],xml:['XML','code'],js:['JS','code'],mjs:['JS','code'],ts:['TS','code'],
  py:['PY','code'],java:['JAVA','code'],sh:['SH','code'],ps1:['PS1','code'],css:['CSS','code'],csv:['CSV','text']}
export function documentFormat(name,binary=false){
  const ext=/\.([\da-z]+)$/i.exec(name)?.[1]?.toLowerCase()
  if(binary)return {label:ext?.toUpperCase()||'原件',mode:'binary'}
  const [label,mode]=kinds[ext]||[ext?.toUpperCase()||'文本','text']
  return {label,mode}
}
export function documentTarget(item,edit=false){
  return {name:'workflow-document',params:{id:item.run.id},query:{file:item.key,...(edit&&{mode:'edit'})}}
}
