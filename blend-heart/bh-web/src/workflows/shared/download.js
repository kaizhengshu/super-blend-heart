export function downloadText(name,content){
 const anchor=document.createElement('a')
 const href=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}))
 anchor.href=href
 anchor.download=name.split(/[\\/]/).at(-1)
 document.body.appendChild(anchor)
 anchor.click()
 anchor.remove()
 setTimeout(()=>URL.revokeObjectURL(href),10000)
}
