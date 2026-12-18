// Shared by the standalone viewer and the Studio's full-screen diagram.
let releaseViewer = () => {}
function mount(root) {
  releaseViewer()
  const data = ARCHITECTURE_DATA
  root.innerHTML = `<section class="ar-viewer" aria-label="BH 架构图查看器"><header class="ar-toolbar"><div class="ar-heading"><b>BH 工作流平台</b><span>目标架构 · 已有能力与扩展设计</span></div><div class="ar-actions"><button data-ar="fit">适合窗口</button><button data-ar="minus" aria-label="缩小">−</button><span class="ar-scale" aria-live="polite"></span><button data-ar="plus" aria-label="放大">＋</button><button data-ar="svg">下载 SVG</button><button data-ar="png">下载 PNG</button>${globalThis.Recovery ? '<button data-ar="recovery">异常与恢复</button>' : ''}${globalThis.Quality ? '<button data-ar="notes">接入说明</button>' : ''}</div></header><div class="ar-content"><div class="ar-viewport" tabindex="0" aria-label="架构图画布，可滚动和缩放"><div class="ar-bounds"><div class="ar-sheet">${data.svg}</div></div></div><aside class="ar-detail" hidden aria-label="模块职责"></aside><div class="ar-note" role="status" hidden></div></div><footer class="ar-legend"><span>点击模块查看职责与代码依据</span><span>滚动平移 · Ctrl + 滚轮缩放 · Esc 关闭模块详情</span></footer></section>`
  const find = (s) => root.querySelector(s),
    viewport = find('.ar-viewport'),
    sheet = find('.ar-sheet'),
    bounds = find('.ar-bounds'),
    detail = find('.ar-detail'),
    scaleLabel = find('.ar-scale')
  let scale = 1,
    autoFit = true,
    drag = null,
    noteTimer
  function message(value) {
    const el = find('.ar-note')
    el.textContent = value
    el.hidden = false
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => {
      el.hidden = true
    }, 3200)
  }
  function setScale(value, anchor) {
    const old = scale
    scale = Math.min(2, Math.max(0.12, value))
    const center = anchor || { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 }
    const px = (viewport.scrollLeft + center.x) / old,
      py = (viewport.scrollTop + center.y) / old
    bounds.style.width = 2200 * scale + 'px'
    bounds.style.height = 1340 * scale + 'px'
    sheet.style.transform = 'scale(' + scale + ')'
    scaleLabel.textContent = Math.round(scale * 100) + '%'
    viewport.scrollLeft = px * scale - center.x
    viewport.scrollTop = py * scale - center.y
  }
  function fit() {
    autoFit = true
    const padding = innerWidth <= 720 ? 24 : 48
    setScale(Math.min((viewport.clientWidth - padding) / 2200, (viewport.clientHeight - padding) / 1340))
    viewport.scrollLeft = viewport.scrollTop = 0
  }
  function closeDetail() {
    detail.hidden = true
    sheet.querySelectorAll('.is-selected').forEach((n) => n.classList.remove('is-selected'))
    if (autoFit) requestAnimationFrame(fit)
  }
  const escape = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    )
  function inspect(node) {
    const item = data.details[node.dataset.module]
    if (!item) return
    sheet.querySelectorAll('.is-selected').forEach((n) => n.classList.remove('is-selected'))
    node.classList.add('is-selected')
    detail.innerHTML = `<div class="ar-detail-head"><div><span class="ar-module-type">${escape(item.state === '已有' ? 'BH 主线已有' : item.state === '扩展' ? '扩展设计' : '职责与接入')}</span><h2>${escape(item.title)}</h2></div><button type="button" data-ar="close" aria-label="关闭模块详情">×</button></div><p>${escape(item.description)}</p>${item.sources?.length ? '<small>相关代码与设计位置</small>' + item.sources.map((s) => '<code>' + escape(s) + '</code>').join('') : ''}`
    detail.hidden = false
    detail.querySelector('[data-ar=close]').onclick = () => {
      closeDetail()
      node.focus({ preventScroll: true })
    }
    detail.querySelector('button').focus({ preventScroll: true })
    if (autoFit) requestAnimationFrame(fit)
  }
  const download = (blob, name) => {
    const url = URL.createObjectURL(blob),
      a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
  }
  async function exportPNG() {
    const button = find('[data-ar=png]')
    button.disabled = true
    button.textContent = '正在导出…'
    let url
    try {
      await document.fonts.ready
      url = URL.createObjectURL(new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' }))
      const img = new Image()
      img.src = url
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 4400
      canvas.height = 2680
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw Error('当前浏览器未能生成图片')
      download(blob, 'BH-workflow-architecture.png')
      message('已导出 4400 × 2680 高清架构图')
    } catch (e) {
      message('导出失败，请下载 SVG 或重试。' + e.message)
    } finally {
      if (url) URL.revokeObjectURL(url)
      button.disabled = false
      button.textContent = '下载 PNG'
    }
  }
  root.onclick = (e) => {
    const node = e.target.closest('[data-module]')
    if (node) {
      inspect(node)
      return
    }
    const action = e.target.closest('[data-ar]')?.dataset.ar
    if (action === 'fit') fit()
    else if (action === 'plus' || action === 'minus') {
      autoFit = false
      setScale(scale * (action === 'plus' ? 1.25 : 0.8))
    } else if (action === 'svg')
      download(new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' }), 'BH-workflow-architecture.svg')
    else if (action === 'png') exportPNG()
    else if (action === 'notes') Quality.arch()
    else if (action === 'recovery') Recovery.open()
  }
  root.onkeydown = (e) => {
    const node = e.target.closest('[data-module]')
    if (node && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      inspect(node)
    }
    if (e.key === 'Escape' && !detail.hidden) {
      e.preventDefault()
      e.stopPropagation()
      const current = sheet.querySelector('.is-selected')
      closeDetail()
      current?.focus({ preventScroll: true })
    }
  }
  viewport.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      autoFit = false
      const rect = viewport.getBoundingClientRect()
      setScale(scale * Math.exp(-e.deltaY * 0.003), { x: e.clientX - rect.left, y: e.clientY - rect.top })
    },
    { passive: false },
  )
  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.target.closest('[data-module]') || e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, id: e.pointerId }
    viewport.setPointerCapture(e.pointerId)
  })
  viewport.addEventListener('pointermove', (e) => {
    if (!drag) return
    viewport.scrollLeft = drag.left + drag.x - e.clientX
    viewport.scrollTop = drag.top + drag.y - e.clientY
  })
  const end = () => {
    drag = null
  }
  viewport.addEventListener('pointerup', end)
  viewport.addEventListener('pointercancel', end)
  const observer = new ResizeObserver(() => {
    if (autoFit) fit()
  })
  observer.observe(viewport)
  const parentDialog = root.closest('dialog')
  const cancel = (e) => {
    if (!detail.hidden) {
      e.preventDefault()
      closeDetail()
    }
  }
  const release = () => {
    observer.disconnect()
    clearTimeout(noteTimer)
    parentDialog?.removeEventListener('cancel', cancel)
    parentDialog?.removeEventListener('close', release)
  }
  releaseViewer = release
  if (parentDialog) {
    parentDialog.addEventListener('close', release, { once: true })
    parentDialog.addEventListener('cancel', cancel)
  }
  requestAnimationFrame(fit)
}
function open() {
  const dlg = Studio.modal('系统架构', '<div id="architecture-root"></div>', '', true)
  dlg.classList.add('ar-dialog')
  mount(dlg.querySelector('#architecture-root'))
}
globalThis.Architecture = Object.freeze({ mount, open })
if (globalThis.Studio) Studio.register({ arch: open })
