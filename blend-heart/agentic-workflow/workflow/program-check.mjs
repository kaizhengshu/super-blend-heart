// Pure, deterministic validation of the submitted document. Does not dispatch work.
export function checkCases(source, minimum) {
  if (!Number.isSafeInteger(minimum) || minimum < 1 || minimum > 10000)
    throw new RangeError('用例数须为 1 到 10000 的整数')
  let rows
  try { rows = JSON.parse(source) } catch {}
  const fail = reason => ({status:'rejected', minimum, reason})
  if (!Array.isArray(rows)) return fail('请提交 JSON 数组，每项包含唯一的 id')
  const ids = new Set()
  for (const row of rows) {
    const id = row?.id
    if (!(typeof id === 'string' && id.trim() || Number.isSafeInteger(id)))
      return fail('每条用例都需要有效的 id')
    ids.add(String(id).trim())
  }
  const count = ids.size
  return {minimum, count, status:count >= minimum ? 'passed' : 'rejected',
    reason:'不同用例编号 '+count+' / '+minimum+(count < minimum ? '，还需补齐 '+(minimum-count)+' 条' : '')}
}

export function checkDocument(source,rule,sections=[]) {
  const reject=reason=>({status:'rejected',rule,reason})
  if(rule==='sections'){
    if(!sections.length)return reject('未设置必备章节')
    const filled=new Set()
    let heading='',fence=''
    for(const line of source.split(/\r?\n/)){
      const marker=line.match(/^ {0,3}([~]{3,}|[\x60]{3,})/)?.[1]
      if(fence){if(line.trim()===fence)fence='';continue}
      if(marker){fence=marker;continue}
      const match=line.match(/^ {0,3}#{1,6}[ \t]+(.+)$/)
      if(match)heading=match[1].trim()
      else if(heading&&line.trim())filled.add(heading)
    }
    const missing=sections.filter(name=>!filled.has(name))
    if(missing.length)return reject('缺少章节或章节为空：'+missing.join('、'))
  }else if(rule==='markdown'){
    if(!/^#{1,6}\s+\S/m.test(source)||!/^[-*] +\S/m.test(source))return reject('缺少标题或清单条目')
  }else{
    let value
    try {value=JSON.parse(source)}catch{return reject('正文必须是有效 JSON')}
    if(rule==='noDifferences'){
      if(!Array.isArray(value?.differences))return reject('缺少 differences 差异数组')
      if(value.differences.length)return reject('存在 '+value.differences.length+' 项差异')
    }else if(rule!=='json')return reject('无法识别程序规则')
  }
  return {status:'passed',rule,reason:'交付格式检查通过'}
}
