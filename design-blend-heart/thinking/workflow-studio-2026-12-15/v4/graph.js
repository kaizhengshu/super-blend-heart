;(() => {
  'use strict'
  const { btn, tool, icon, esc, statuses, $ } = Studio
  const { all, settled } = Flow
  const isCompact = () => innerWidth <= 560 || (innerWidth > 780 && innerWidth <= 890)
  let W, H, dx, compact, short
  let zoom = 1,
    observer
  const tone = (n) =>
    settled(n)
      ? 'good'
      : n.status === 'running'
        ? 'flowing'
        : ['failed', 'blocked'].includes(n.status)
          ? 'broken'
          : ''
  function layout(r, overview) {
    compact = isCompact()
    short = compact || innerHeight <= 820
    W = compact ? 104 : 174
    H = short ? 56 : 66
    dx = compact
      ? 124
      : overview
        ? Math.min(304, Math.max(212, Math.floor((innerWidth - 280) / 4)))
        : 212
    const rows = []
    for (const step of r.template.steps) {
      const last = rows.at(-1)
      if (step.type === 'single' && last?.type === 'single' && last.nodes.length < 3)
        last.nodes.push(step.nodes[0])
      else rows.push({ step, type: step.type, nodes: [...step.nodes] })
    }
    const width = Math.max(3, ...rows.map((row) => row.nodes.length)) * dx + 6,
      cx = width / 2
    let y = rows[0].type !== 'single' ? 38 : short ? 13 : 20,
      previous = null
    for (const row of rows) {
      const { type, nodes } = row
      if (previous)
        y +=
          previous.type === 'parallel' || type === 'parallel' ? (short ? 53 : 68) : short ? 43 : 53
      row.y = y
      row.xs = nodes.map(
        (_, i) =>
          cx + (i - (nodes.length - 1) / 2) * (type === 'loop' ? (compact ? 214 : 328) : dx),
      )
      row.input = type === 'parallel' ? cx : row.xs[0]
      row.output = type === 'parallel' ? cx : type === 'loop' ? row.xs[0] : row.xs.at(-1)
      previous = row
      y += H
    }
    return { rows, width, height: y + (rows.at(-1).type !== 'single' ? 26 : short ? 12 : 20) }
  }
  function graph(r, focus, prefix = '') {
    const { width, height, rows } = layout(r, !focus && !prefix)
    let paths = '',
      items = '',
      frames = ''
    const wire = (d, color = '', arrow = true) => {
      paths += `<path d="${d}" class="${color}" ${arrow ? 'marker-end="url(#arr-' + prefix + (color || 'plain') + ')"' : ''}/>`
      if (color === 'flowing' && !r.paused) paths += `<path d="${d}" class="stream"/>`
    }
    function elbow(a, top, b, bottom, mid, color, arrow = true) {
      const dir = Math.sign(b - a),
        c = Math.min(11, Math.abs(a - b) / 2, mid - top, bottom - mid)
      const d =
        a === b
          ? `M${a} ${top} V${bottom}`
          : `M${a} ${top} V${mid - c} q0 ${c} ${dir * c} ${c} H${b - dir * c} q${dir * c} 0 ${dir * c} ${c} V${bottom}`
      wire(d, color, arrow)
    }
    const label = (y, x, t, css) =>
      `<span class="graph-caption ${css}" style="top:${y}px;left:${x}px">${t}</span>`
    rows.forEach(({ xs, y, nodes, step, type, input }, k) => {
      const prev = rows[k - 1]
      if (prev) {
        const top = prev.y + H,
          mid = (y + top) / 2
        if (type === 'parallel') {
          const split = prev.output
          if (prev.type === 'parallel') {
            prev.xs.forEach((x, i) =>
              elbow(x, top, input, mid, mid - 16, tone(prev.nodes[i]), false),
            )
          }
          xs.forEach((x, i) =>
            elbow(
              prev.type === 'parallel' ? input : split,
              prev.type === 'parallel' ? mid : top,
              x,
              y - 4,
              prev.type === 'parallel' ? mid + 16 : mid,
              tone(nodes[i]),
            ),
          )
        } else if (prev.type === 'parallel') {
          prev.xs.forEach((x, i) =>
            elbow(
              x,
              top,
              input,
              y - 4,
              mid,
              settled(prev.nodes[i]) ? 'good' : prev.nodes[i].status === 'failed' ? 'broken' : '',
            ),
          )
        } else elbow(prev.output, top, input, y - 4, mid, tone(nodes[0]))
      }
      if (type === 'single') {
        xs.slice(1).forEach((x, i) =>
          wire(`M${xs[i] + W / 2} ${y + H / 2} H${x - W / 2 - 4}`, tone(nodes[i + 1])),
        )
      } else {
        const isLoop = type === 'loop'
        const title = isLoop ? '验收循环' : '并行执行'
        const stat = compact
          ? isLoop
            ? step.round + '/' + step.limit
            : nodes.filter(settled).length + '/' + nodes.length
          : isLoop
            ? `第 ${step.round} / ${step.limit} 轮`
            : `${nodes.filter(settled).length} / ${nodes.length} 已完成`
        frames += `<div class="zone ${type}" style="top:${y - 19}px;height:${H + 38}px"></div>`
        const lx = isLoop ? width - 207 : xs[0] + (compact ? 20 : 31)
        items += label(
          y - 19,
          lx,
          icon(isLoop ? 'repeat-2' : 'git-fork', 13) + title + ' <em>' + stat + '</em>',
          type,
        )
        if (isLoop) {
          const a = xs[0] + W / 2,
            b = xs[1] - W / 2,
            c = width / 2
          wire(`M${a} ${y + 18} H${b - 4}`, tone(nodes[1]))
          wire(`M${b} ${y + H - 18} H${a + 4}`, step.round > 1 ? tone(nodes[0]) : '')
          items += label(y + 18, c, '未通过', 'turn') + label(y + H - 18, c, '修复后复验', 'turn')
          if (k < rows.length - 1)
            if (rows[k + 1].input > xs[0] + 70)
              items += label(y + H + (short ? 21 : 26), xs[0] + (compact ? 30 : 55), '通过', 'pass')
        }
      }
      nodes.forEach((n, i) => {
        const live = n.status === 'running',
          session = n.session
        const msg =
          n.status === 'waiting'
            ? n.window
            : live && n.matt && !compact
              ? ['详细设计', '实现', '单元测试'][n.phaseIndex || 0]
              : n.designWaiting
                ? '设计待确认'
                : n.peerPending
                  ? '待 AI 复核'
                  : n.status === 'pending' && n.manual
                    ? '待上游完成'
                    : statuses[n.status]
        const statusIcon = {
          done: 'check',
          review: 'user-round',
          blocked: 'circle-alert',
          failed: 'circle-alert',
          waiting: 'clock',
          skipped: 'skip-forward',
        }[n.status]
        items += `<div class="block ${n.status} ${focus === n.id ? 'picked' : ''}" style="left:${xs[i] - W / 2}px;top:${y}px;width:${W}px;height:${H}px">
          <button class="node-hit" data-act="node:${n.id}" title="${esc(n.name)} · ${msg}" aria-pressed="${focus === n.id}">
            <span class="badge-ic ${n.color || 'blue'}">${icon(n.ic || 'bot', 19)}</span>
            <span class="grow"><b class="cut">${esc(n.name)}</b><span class="node-meta">${statusIcon ? icon(statusIcon, 12) : live ? '<i class="pulse"></i>' : ''}${msg}</span></span>
          </button>
          ${session ? tool('chat:' + n.id, 'message-circle', '进入' + n.name + '会话') : ''}
        </div>`
      })
    })
    const arrows = ['plain', 'flowing', 'good', 'broken']
      .map(
        (c) =>
          `<marker id="arr-${prefix}${c}" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path class="${c}" d="M1 1L6 4L1 7" fill="none"/></marker>`,
      )
      .join('')
    return `<div class="plane"><div id="${prefix}view"><div id="${prefix}bounds"><div id="${prefix}diagram" style="width:${width}px;height:${height}px">
      ${frames}<svg class="wires" width="${width}" height="${height}" aria-hidden="true"><defs>${arrows}</defs>${paths}</svg>${items}
      </div></div></div>
      <div class="floating row">${tool('zoom:out', 'minus', '缩小')}${btn('zoom:normal', '100%', '', 'scale', '重置缩放')}${tool('zoom:in', 'plus', '放大')}<i></i>${tool('zoom:fit', 'scan', '适应画布')}</div>
      <div class="corner">${tool('expand', 'maximize-2', '展开或收起画布')}</div></div>`
  }
  function fitScale(area, d) {
    return Math.min(
      1.16,
      (area.clientWidth - 6) / d.offsetWidth,
      (area.clientHeight - 48) / d.offsetHeight,
    )
  }
  function resize() {
    const area = $('view'),
      d = $('diagram')
    if (!area || !d) return
    // Keep very long workflows legible by default. Explicit "fit" still shows every node.
    const scale = zoom * Math.max(compact ? 0.7 : 0.79, fitScale(area, d))
    d.style.transform = `scale(${scale})`
    $('bounds').style.cssText =
      `width:${d.offsetWidth * scale}px;height:${d.offsetHeight * scale}px`
    area.parentElement.querySelector('.scale').textContent = Math.round(100 * scale) + '%'
  }
  function bind(prev, reveal, anchor) {
    observer?.disconnect()
    const view = $('view')
    if (!view) return
    observer = new ResizeObserver(() => {
      if (compact !== isCompact() || short !== (isCompact() || innerHeight <= 820)) {
        observer.disconnect()
        const at = view.querySelector('.picked .node-hit')?.dataset.act?.split(':')[1]
        view.parentElement.outerHTML = graph(Flow.selected(), at)
        bind(null, true, anchor)
      } else resize()
    })
    observer.observe(view)
    resize()
    if (prev) {
      view.scrollLeft = prev.x
      view.scrollTop = prev.y
    } else view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2
    if (reveal) {
      const v = view.getBoundingClientRect(),
        target =
          view.querySelector('.picked') ||
          Array.from(view.querySelectorAll('.node-hit')).find(
            (b) => b.dataset.act === 'node:' + anchor,
          ),
        d = target?.getBoundingClientRect()
      if (d) {
        if (d.bottom > v.bottom - 40 || d.top < v.top)
          view.scrollTop += d.top - v.top - v.height * 0.42
        if (d.left < v.left || d.right > v.right)
          view.scrollLeft += d.left - v.left - v.width * 0.36
      }
    }
    let cursor = null
    view.onpointerdown = (e) => {
      if (e.target.closest('button') || e.pointerType === 'touch') return
      cursor = [e.pageX, e.pageY, view.scrollLeft, view.scrollTop]
      view.setPointerCapture(e.pointerId)
    }
    view.onpointermove = (e) => {
      if (cursor) {
        view.scrollLeft = cursor[2] + cursor[0] - e.pageX
        view.scrollTop = cursor[3] + cursor[1] - e.pageY
      }
    }
    view.onlostpointercapture = () => {
      cursor = null
    }
  }
  function change(which) {
    const v = $('view'),
      d = $('diagram'),
      old = $('bounds').offsetWidth
    const center = [v.scrollLeft + v.clientWidth / 2, v.scrollTop + v.clientHeight / 2]
    const fit = fitScale(v, d)
    const base = Math.max(compact ? 0.7 : 0.79, fit)
    if (which === 'normal') zoom = 1 / base
    else if (which === 'fit') zoom = fit / base
    else
      zoom = Math.max(
        Math.min(0.57, fit / base),
        Math.min(2, zoom * (which === 'in' ? 1.15 : 1 / 1.15)),
      )
    resize()
    const ratio = $('bounds').offsetWidth / old
    v.scrollTo(center[0] * ratio - v.clientWidth / 2, center[1] * ratio - v.clientHeight / 2)
    if (which === 'fit') bind(null, true)
  }
  globalThis.Graph = {
    graph,
    bind,
    change,
    reset: () => {
      zoom = 1
      observer?.disconnect()
    },
  }
})()
