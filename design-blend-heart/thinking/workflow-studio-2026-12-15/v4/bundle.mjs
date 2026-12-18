// node v4/bundle.mjs builds the portable demo from the normal entry page.
// node v4/bundle.mjs --check verifies it without modifying files.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Script } from 'node:vm'

const base = new URL('../', import.meta.url)
const read = (file) => readFileSync(new URL(file, base), 'utf8')
const target = new URL('studio-v4-offline.html', base)
const files = []

// HTML recognizes closing tags even inside JS strings and CSS comments.
// Also prevent a nested script opener in an HTML-like comment in script text.
function inline(file) {
  const js = file.endsWith('.js')
  const tag = js ? 'script' : 'style'
  const license =
    file === 'v4/icons.js' ? '/*!\n' + read('v4/lucide-LICENSE.txt').replaceAll('*/', '* /') + '\n*/\n' : ''
  const content = license + read(file)
  const safe = js
    ? content.replace(/<(?=\/script|script|!--)/gi, '\\x3c')
    : content.replace(/<(?=\/style)/gi, '\\3c ')
  if (js) new Script(safe, { filename: file })
  files.push(file)
  return '<' + tag + ' data-source="' + file + '">\n' + safe + '\n</' + tag + '>'
}

// Use a callback so dollar signs in JS templates survive String.replace.
const entries =
  /<link\s+rel=["']stylesheet["']\s+href=["'](?:\.\/)?(v4\/[\w-]+\.css)["']\s*\/?>|<script\s+src=["'](?:\.\/)?(v4\/[\w-]+\.js)["']\s*>\s*<\/script>/gi
const html = read('studio-v4.html').replace(entries, (_, css, js) => inline(css || js))
if (
  !files.includes('v4/icons.js') ||
  !files.some((f) => f.endsWith('.css')) ||
  /<script\b[^>]*\bsrc\s*=|<link\b[^>]*\brel=["']stylesheet/i.test(html)
) {
  throw Error('未能完整内联脚本或样式，请核对 studio-v4.html 的资源标签')
}
const expected = Buffer.from(html, 'utf8')
const check = process.argv.includes('--check')
if (!check) writeFileSync(target, expected)
const saved = readFileSync(target)
if (!saved.equals(expected)) throw Error('离线页面与当前源码不一致，请重新执行 node v4/bundle.mjs')
const sum = createHash('sha256').update(saved).digest('hex')
console.log('studio-v4-offline.html · ' + files.length + ' 项资源 · ' + saved.length + ' 字节 · 已核对源码')
console.log('SHA-256 ' + sum)
