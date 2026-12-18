import { Marked } from "marked";

export const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const safeHref = (href) => /^(https?:\/\/|mailto:|\/[^/]|#[^\s]*)/i.test(String(href || "")) && !/[\u0000-\u001f\u007f]/.test(href);
const markdown = new Marked({ gfm: true, breaks: true });
markdown.use({ renderer: {
  html(token) { return escapeHtml(token.text); },
  image(token) { return escapeHtml(token.text || "图片"); },
  link(token) {
    const label = this.parser.parseInline(token.tokens);
    if (!safeHref(token.href)) return label;
    return `<a href="${escapeHtml(token.href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  },
  code(token) {
    const language = String(token.lang || '').trim().split(/\s+/)[0].slice(0, 40) || '文本';
    return `<div class="rr-code-block"><div class="rr-code-head"><span>${escapeHtml(language)}</span><button type="button" data-copy-code aria-label="复制代码">复制代码</button></div><pre data-scrollable><code>${escapeHtml(token.text)}</code></pre></div>\n`;
  },
} });

/** Raw HTML and remote images never enter the conversation DOM. */
export function renderSafeMarkdown(text) { return markdown.parse(String(text || ""), { async: false }); }

/** Lex the full document for correct lists/references; only changed semantic blocks re-render. */
export function renderSafeMarkdownBlocks(text, previous = []) {
  const tokens = markdown.lexer(String(text || ''), markdown.defaults);
  const references = JSON.stringify(tokens.links || {});
  return tokens.filter(token => token.type !== 'space').map((token, index) => {
    const cached = previous[index];
    if (cached?.raw === token.raw && cached.references === references) return cached;
    return { raw: token.raw, references, html: markdown.parser([token], { ...markdown.defaults, async: false }) };
  });
}

/** Legacy splitter retained for existing callers; semantic rendering uses the lexer above. */
export function splitStreamingMarkdown(text) {
  const source = String(text || "");
  const blocks = [];
  let fence = null, start = 0, offset = 0;
  for (const line of source.split(/(?<=\n)/)) {
    const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (match) {
      if (!fence) fence = { char: match[1][0], length: match[1].length };
      else if (match[1][0] === fence.char && match[1].length >= fence.length && /^ {0,3}(?:`+|~+)\s*$/.test(line.trimEnd())) fence = null;
    }
    offset += line.length;
    if (!fence && /^\s*\n$/.test(line)) {
      blocks.push(source.slice(start, offset));
      start = offset;
    }
  }
  return { blocks, tail: source.slice(start) };
}
