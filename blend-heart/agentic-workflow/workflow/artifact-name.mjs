// Older receipts used the entire delivery instruction or an opaque id as the title.
export function readableName(node,raw){
 const name=String(raw||'').trim()
 const subject=name.replace(/^(?:请)?(?:输出|生成|提交|提供|撰写|编写|形成)(?:一份)?/,'').split(/[，。；：、\n]/)[0].trim()
 if(name && !/^[\w.-]+$/.test(name) && name.length<=36 && /\.[a-z0-9]{1,8}$/i.test(name))return name
 if(name && /^[\w.-]+$/.test(name)){
   const ext=name.match(/\.(md|mdx|txt|csv|markdown|jsonl?|html?|ya?ml|xml|sql|log|pdf|png|jpe?g|docx|xlsx|pptx|webp|bin)$/i)?.[0]||'.md'
   if(!/[\u4e00-\u9fff]/.test(node.name))return name
   const stem=name.replace(/\.[^.]+$/,'')
   return node.name+(/^[a-f0-9-]{16,}$/i.test(stem)||stem===node.id?'':' · '+stem)+ext
 }
 return (subject && subject.length<=24 && !/^[a-f0-9]{24,}$/i.test(subject)?subject:node.name)+'.md'
}
