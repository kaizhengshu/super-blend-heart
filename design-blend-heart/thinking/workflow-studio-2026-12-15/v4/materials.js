// Browser input library. File bodies stay in IndexedDB, workflow records contain immutable references.
// Company integration should resolve approved topic/output references using BH's file APIs.
;(() => {
  'use strict'
  const { esc, icon, btn, modal, fail, toast } = Studio
  const roleNames = { requirement: '主需求', reference: '参考资料', instruction: '执行要求' }
  const list = () => (Flow.db.resources ??= [])
  const byId = (id) => list().find((x) => x.id === id)
  const isText = (file) => /\.(md|markdown|txt|json|ya?ml|csv|log)$/i.test(file.name)
  const size = (n) =>
    n < 1024
      ? n + ' B'
      : n < 1024 * 1024
        ? (n / 1024).toFixed(1) + ' KB'
        : (n / 1024 / 1024).toFixed(1) + ' MB'
  let database
  function db() {
    if (!database)
      database = new Promise((resolve, reject) => {
        const req = indexedDB.open('bh-workflow-inputs', 1)
        req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'id' })
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(Error('本浏览器无法保存文件，请检查存储权限'))
      })
    return database
  }
  async function write(file) {
    const store = await db()
    return new Promise((resolve, reject) => {
      const tx = store.transaction('files', 'readwrite')
      tx.objectStore('files').put(file)
      tx.oncomplete = resolve
      tx.onerror = () => reject(Error('资料保存失败，请检查浏览器剩余空间'))
    })
  }
  async function read(id) {
    if (!byId(id)) throw Error('此资料不在当前资料库中')
    const store = await db()
    return new Promise((resolve, reject) => {
      const req = store.transaction('files').objectStore('files').get(id)
      req.onsuccess = () =>
        req.result ? resolve(req.result) : reject(Error('资料正文已不可用，请重新导入原文件'))
      req.onerror = () => reject(Error('无法读取资料正文'))
    })
  }
  const hash = async (value) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', value)))
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  const ref = (id, role = 'reference') => {
    const m = byId(id)
    if (!m) throw Error('资料引用不存在，请重新选择')
    return {
      id: m.id,
      name: m.name,
      path: m.path,
      sha256: m.sha256,
      role,
      bytes: m.bytes,
      readable: m.readable,
    }
  }
  async function importFiles(files) {
    Flow.assertCurrent()
    if (files.length > 200) throw Error('一次最多导入 200 个文件，请选择更具体的资料文件夹')
    const added = [],
      skipped = []
    for (const file of files) {
      const path = (file.webkitRelativePath || file.name).replaceAll('\\', '/')
      if (
        path.split('/').some((p) => p.startsWith('.') || ['node_modules', 'vendor'].includes(p))
      ) {
        skipped.push(path)
        continue
      }
      if (file.size > 12 * 1024 * 1024) {
        skipped.push(path + '（超过 12 MB）')
        continue
      }
      const buffer = await file.arrayBuffer(),
        sha256 = await hash(buffer)
      const pathHash = await hash(new TextEncoder().encode(path))
      const id = 'input-' + sha256.slice(0, 20) + '-' + pathHash.slice(0, 8)
      const readable = isText(file) && file.size <= 1024 * 1024
      const body = readable ? new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '') : ''
      const meta = {
        id,
        name: file.name,
        path,
        bytes: file.size,
        sha256,
        readable: readable && !!body.trim() && !body.includes('\u0000'),
        createdAt: new Date().toISOString(),
      }
      await write({
        id,
        body: meta.readable ? body : '',
        blob: new Blob([buffer], { type: file.type || 'application/octet-stream' }),
      })
      if (!byId(id)) list().unshift(meta)
      added.push(id)
    }
    Flow.save()
    return { ids: [...new Set(added)], skipped }
  }
  async function preview(id) {
    const m = byId(id)
    if (!m) throw Error('资料不存在，请重新导入')
    const file = await read(id)
    await validate([ref(id)])
    const view = document.createElement('dialog')
    view.className = 'mi-preview'
    view.innerHTML = `<header><b>${esc(m.name)}</b><button class="iconbtn" aria-label="关闭文件预览">${icon('x', 17)}</button></header><p>本地演练输入 · ${esc(m.path)} · SHA-256 ${m.sha256.slice(0, 16)}…</p><pre>${m.readable ? esc(file.body) : '此附件尚未接入内容解析。'}</pre>`
    document.body.append(view)
    view.querySelector('button').onclick = () => view.close()
    view.onclose = () => view.remove()
    view.showModal()
  }
  function planFields(p) {
    const refs = p.inputRefs || []
    return `<section class="mi-entry"><div class="between"><b>${icon('folder-open', 16)} 任务资料</b>${btn('planMaterials', refs.length ? '管理资料' : '导入文件或文件夹', 'plus', 'linkbtn')}</div>
      ${
        refs.length
          ? `<p>${refs.length} 份资料 · ${
              refs
                .filter((x) => x.role === 'requirement')
                .map((x) => esc(x.name))
                .join('、') || '主需求使用上方正文'
            }</p><small>启动时锁定文件版本，节点按用途读取。</small>`
          : ''
      }</section>`
  }
  function picker(params, done) {
    let refs = structuredClone(params.inputRefs || []),
      filter = '',
      notice = '',
      busy = false
    const draw = () => {
      const dlg = modal(
        '需求资料包 · 本地演练',
        `<section class="mi-picker"><p class="note">新导入的文件默认仅作参考。已有需求正文时可只附参考资料。指定为「执行要求」后，文件才会补充执行指令。文件仅保存在当前浏览器。</p>
        <div class="mi-toolbar"><label class="mi-import">${icon('folder-open', 15)} 导入文件夹<input data-mi-folder type="file" webkitdirectory multiple></label>
        <label class="mi-import">${icon('file-plus', 15)} 添加文件<input data-mi-files type="file" multiple></label>
        <button class="btn small" data-mi-sample>${icon('sparkles', 15)} 使用示例资料包</button></div>
        ${notice ? '<div class="mi-notice" role="status">' + esc(notice) + '</div>' : ''}
        <label class="inline-search row">${icon('search', 15)}<input data-mi-search type="search" value="${esc(filter)}" placeholder="按文件名或相对路径查找"></label>
        <div class="mi-files"></div><small>Markdown、文本、JSON 等可直接预览。PDF、Office 和图片仅登记附件，尚未接入解析。文件夹的隐藏文件与依赖目录会跳过。</small>
        <div class="mi-selected" aria-live="polite"></div></section>`,
        btn('backPlan', '返回') + '<button class="btn primary" data-mi-apply>应用资料选择</button>',
        true,
      )
      const root = dlg.querySelector('.mi-picker')
      const populate = () => {
        const rows = list().filter((m) => m.path.toLowerCase().includes(filter.toLowerCase()))
        root.querySelector('.mi-files').innerHTML = rows.length
          ? rows
              .map((m) => {
                const selected = refs.find((x) => x.id === m.id)
                return `<article class="mi-row"><input aria-label="选择 ${esc(m.name)}" data-mi-select="${m.id}" type="checkbox" ${selected ? 'checked' : ''}>
            <button class="mi-file" data-mi-preview="${m.id}"><b>${esc(m.name)}</b><small>${esc(m.path)} · ${size(m.bytes)} · ${m.readable ? '可预览' : '附件'}</small></button>
            <select aria-label="${esc(m.name)}用途" data-mi-role="${m.id}" ${selected ? '' : 'disabled'}>${Object.entries(
              roleNames,
            )
              .map(
                ([key, label]) =>
                  `<option value="${key}" ${(selected?.role || 'reference') === key ? 'selected' : ''} ${!m.readable && key !== 'reference' ? 'disabled' : ''}>${label}</option>`,
              )
              .join('')}</select></article>`
              })
              .join('')
          : '<div class="empty">还没有资料。导入文件夹，或先体验示例资料包。</div>'
        root.querySelector('.mi-selected').textContent =
          '已选择 ' +
          refs.length +
          ' 份 · 主需求 ' +
          refs.filter((x) => x.role === 'requirement').length +
          ' 份 · 执行要求 ' +
          refs.filter((x) => x.role === 'instruction').length +
          ' 份'
      }
      root.querySelector('[data-mi-search]').oninput = (e) => {
        filter = e.target.value
        populate()
      }
      root.onchange = (e) => {
        if (e.target.matches('[data-mi-select]')) {
          const id = e.target.dataset.miSelect
          if (e.target.checked) refs.push(ref(id))
          else refs = refs.filter((x) => x.id !== id)
          populate()
        } else if (e.target.matches('[data-mi-role]')) {
          refs.find((x) => x.id === e.target.dataset.miRole).role = e.target.value
          populate()
        }
      }
      const importing = async (files, sampleMode = false) => {
        if (busy) return
        busy = true
        try {
          root.querySelector('.mi-selected').textContent = '正在读取和保存所选文件…'
          const result = await importFiles([...files])
          for (const id of result.ids) {
            if (refs.some((x) => x.id === id)) continue
            const item = ref(id)
            if (sampleMode && item.name === '需求说明.md') item.role = 'requirement'
            if (sampleMode && item.name === '执行要求.md') item.role = 'instruction'
            refs.push(item)
          }
          notice =
            '已读取 ' +
            result.ids.length +
            ' 份文件' +
            (result.skipped.length ? '，跳过 ' + result.skipped.length + ' 项' : '')
          if (dlg.contains(root)) draw()
        } catch (e) {
          fail(e)
        } finally {
          busy = false
        }
      }
      root.querySelector('[data-mi-folder]').onchange = (e) => importing(e.target.files)
      root.querySelector('[data-mi-files]').onchange = (e) => importing(e.target.files)
      root.querySelector('[data-mi-sample]').onclick = () => {
        const files = [
          new File(
            [
              '# 商品库存批量调整\n\n保留单条入口。逐行调整库存，不足时只返回失败行。\n重复请求不能重复扣减。\n\n## 验收\n覆盖并发、幂等和旧接口。',
            ],
            '需求说明.md',
            { type: 'text/markdown' },
          ),
          new File(
            [
              '# 执行约束\n\n先核对已有实现。只改库存相关代码，保持原接口兼容。\n改动后运行本轮测试，并附准确提交与证据。',
            ],
            '执行要求.md',
            { type: 'text/markdown' },
          ),
          new File(
            ['# 后端节点补充\n\n以批次号和行号作为幂等标识。每行独立校验，补齐部分成功场景。'],
            '后端预设.md',
            { type: 'text/markdown' },
          ),
        ]
        importing(files, true)
      }
      root.onclick = (e) => {
        const button = e.target.closest('[data-mi-preview]')
        if (button) preview(button.dataset.miPreview).catch(fail)
      }
      dlg.querySelector('[data-mi-apply]').onclick = () => {
        if (busy) return fail(Error('资料仍在导入，请稍候'))
        if (
          refs.length &&
          !params.goal?.trim() &&
          !refs.some((x) => x.role === 'requirement' && byId(x.id)?.readable)
        )
          return fail(Error('请指定一份非空文本文件为主需求，或返回填写需求正文'))
        params.inputRefs = structuredClone(refs)
        done()
      }
      populate()
    }
    draw()
  }
  function nodeFields(n, kind) {
    const selected = n.materials || [],
      files = list(),
      instruction = n.instructionRef?.id || ''
    return `<details class="fold mi-node" ${selected.length || instruction ? 'open' : ''}><summary>资料与${kind === 'agent' ? '预设提示词' : '办理说明'} · ${selected.length} 份参考</summary>
      <label class="field">附加参考资料<select data-material="resources" multiple size="${Math.min(4, Math.max(2, files.length))}">${files.map((m) => `<option value="${m.id}" ${selected.some((x) => x.id === m.id) ? 'selected' : ''}>${esc(m.path)}</option>`).join('')}</select></label>
      <label class="field">${kind === 'agent' ? '补充执行要求文件' : '补充说明文件'}<select data-material="preset"><option value="">使用当前正文</option>${files
        .filter((m) => m.readable)
        .map(
          (m) =>
            `<option value="${m.id}" ${instruction === m.id ? 'selected' : ''}>${esc(m.path)} · ${m.sha256.slice(0, 8)}</option>`,
        )
        .join('')}</select></label>
      <label class="field">添加参考资料<input data-material="files" type="file" multiple accept=".md,.txt,.json,.yaml,.yml,.csv"></label>
      <small>导入后默认仅作参考。明确选择补充说明文件后，才会补充当前正文并锁定文件版本。</small></details>`
  }
  function collectNode(container, n) {
    const select = container.querySelector('[data-material="resources"]'),
      preset = container.querySelector('[data-material="preset"]')
    if (!select) return { materials: n.materials || [], instructionRef: n.instructionRef || null }
    const materials = [...select.selectedOptions].map((x) => ref(x.value))
    const instructionRef = preset?.value ? ref(preset.value, 'instruction') : null
    return { materials, instructionRef }
  }
  document.addEventListener('change', async (e) => {
    if (e.target.matches('[data-material="resources"]')) {
      const summary = e.target.closest('.mi-node').querySelector('summary')
      summary.textContent = summary.textContent.replace(
        /\d+ 份参考$/,
        e.target.selectedOptions.length + ' 份参考',
      )
    }
    if (!e.target.matches('[data-material="files"]')) return
    const box = e.target.closest('.mi-node'),
      original = box.querySelector('[data-material="resources"]')
    try {
      const result = await importFiles([...e.target.files])
      if (!box.isConnected) return
      const keep = [...original.selectedOptions].map((x) => x.value).concat(result.ids),
        preset = box.querySelector('[data-material="preset"]'),
        current = preset.value
      original.innerHTML = list()
        .map(
          (m) =>
            `<option value="${m.id}" ${keep.includes(m.id) ? 'selected' : ''}>${esc(m.path)}</option>`,
        )
        .join('')
      preset.innerHTML =
        '<option value="">使用当前正文</option>' +
        list()
          .filter((m) => m.readable)
          .map((m) => `<option value="${m.id}">${esc(m.path)} · ${m.sha256.slice(0, 8)}</option>`)
          .join('')
      preset.value = current
      original.dispatchEvent(new Event('input', { bubbles: true }))
      original.dispatchEvent(new Event('change', { bubbles: true }))
      toast(result.ids.length ? '已添加为参考资料，执行要求未改变' : '没有可导入的资料')
    } catch (err) {
      fail(err)
    }
  })
  async function validate(refs) {
    for (const item of refs || []) {
      const meta = byId(item.id)
      if (!meta || meta.sha256 !== item.sha256)
        throw Error('资料版本已变化，请重新选择 ' + item.name)
      const file = await read(item.id)
      if (item.role !== 'reference' && (!meta.readable || !file.body?.trim()))
        throw Error('主需求和执行要求须使用非空文本文件，请核对 ' + item.name)
      const actual = await hash(await file.blob.arrayBuffer())
      if (actual !== item.sha256) throw Error('文件校验未通过，请重新导入 ' + item.name)
    }
  }
  function summary(r, n) {
    const refs = [
      ...(r.inputRefs || []),
      ...(n?.materials || []),
      ...(n?.instructionRef ? [n.instructionRef] : []),
    ]
    return refs.length
      ? `<details class="fold mi-run"><summary>锁定的输入文件 · ${refs.length} 份</summary>${refs.map((m) => `<p>${btn('materialFile:' + m.id, esc(m.name), 'file-text', 'linkbtn')}<small>${esc(roleNames[m.role] || '参考')} · ${esc(m.sha256.slice(0, 12))}</small></p>`).join('')}<small>文件版本绑定于本次运行，库内新增版本不替换本轮输入。</small></details>`
      : ''
  }
  Studio.register({ materialFile: (id) => preview(id).catch(fail) })
  globalThis.Materials = Object.freeze({
    planFields,
    picker,
    nodeFields,
    collectNode,
    importFiles,
    validate,
    summary,
    read,
    ref,
  })
})()
