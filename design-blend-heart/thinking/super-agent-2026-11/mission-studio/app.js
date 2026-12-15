/* BH Mission Studio · UI（无依赖） */
(function () {
  "use strict";
  const E = window.BHEngine;
  const $ = (id) => document.getElementById(id);

  const S = {
    plan: null,
    mission: null,
    selected: null, // {kind:'node'|'edge', id}
    scale: 0.9,
    tx: 40,
    ty: 30,
    running: false,
    timer: null,
    speed: 2,
    packFilter: null,
    packQuery: "",
    dragPack: null,
    history: [],
    future: [],
    undoing: false,
    multi: new Set(),
    ctx: null,
    connect: null,
    drag: null,
    pan: null,
    tab: "inspect",
    lastAttentionKey: "",
  };
  window.__MS__ = S;

  const TYPE_LABEL = { task: "任务", gate: "闸门", script: "脚本", join: "汇聚" };  const TYPE_ICON = { task: "◆", gate: "⚑", script: "⚙", join: "⊕" };
  const BH_BASE = "http://127.0.0.1:8787";

  const STATUS_LABEL = {
    scheduled: "等到点",
    pending: "排队",
    running: "进行中",
    awaiting: "等你点头",
    done: "完成",
    failed: "卡住",
    stuck: "卡住了",
  };

  function statusText(n, st) {
    if (!st) return "未开始";
    if (st.stuck) return "卡住了";
    if (st.status === "scheduled") return "等 " + E.clockLabel(n.dispatchAt || 0);
    if (st.status === "pending" && n.dispatchAt && S.mission && S.mission.clockMin >= n.dispatchAt) return "等依赖";
    return STATUS_LABEL[st.status] || st.status;
  }

  function approvalLabel(v) {
    return v === "human" ? "人工审批" : v === "observe" ? "只通知" : "自动";
  }
  const MISSION_LABEL = {
    idle: ["idle", "未开始"],
    running: ["running", "进行中"],
    waiting_human: ["waiting", "等你点头"],
    blocked: ["failed", "卡住了"],
    succeeded: ["done", "完成"],
    paused: ["idle", "已暂停"],
  };

  function packOf(id) {
    return E.PACKS.find((p) => p.id === id) || E.PACKS[E.PACKS.length - 1];
  }

  function makeMission() {
    const auto = $("autoApprove").checked;
    return new E.Mission(S.plan, {
      autoApprove: auto,
      autoStuck: auto ? "force" : "ask",
      maxParallel: S.plan.maxParallel || 2,
    });
  }

  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove("show"), 2200);
  }

  function pushHistory() {
    if (S.undoing || !S.plan) return;
    S.history.push(JSON.stringify(S.plan));
    if (S.history.length > 60) S.history.shift();
    S.future = [];
    updateUndoUI();
  }

  function updateUndoUI() {
    if ($("btnUndo")) $("btnUndo").disabled = !S.history.length;
    if ($("btnRedo")) $("btnRedo").disabled = !S.future.length;
  }

  function restorePlan(snap) {
    S.plan = JSON.parse(snap);
    S.selected = null;
    S.multi.clear();
    S.lastAttentionKey = "";
    S.mission = makeMission();
    renderAll();
    fitView();
  }

  function undo() {
    if (!S.history.length) return;
    S.future.push(JSON.stringify(S.plan));
    const snap = S.history.pop();
    S.undoing = true;
    restorePlan(snap);
    S.undoing = false;
    updateUndoUI();
    toast("已撤销");
  }

  function redo() {
    if (!S.future.length) return;
    S.history.push(JSON.stringify(S.plan));
    const snap = S.future.pop();
    S.undoing = true;
    restorePlan(snap);
    S.undoing = false;
    updateUndoUI();
    toast("已重做");
  }

  function isNodeSelected(id) {
    return !!(S.selected && S.selected.kind === "node" && (S.selected.id === id || S.multi.has(id)));
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    if (window.__MS_INITED__) return;
    window.__MS_INITED__ = true;
    const sel = $("scenario");
    Object.values(E.SCENARIOS).forEach((sc) => {
      const o = document.createElement("option");
      o.value = sc.id;
      o.textContent = sc.title;
      sel.appendChild(o);
    });
    sel.addEventListener("change", () => loadScenario(sel.value));

    renderPackList();
    bindTopbar();
    bindCanvas();
    bindTabs();
    bindLeft();
    bindContextMenu();
    bindImportExport();
    bindTemplates();

    const params = new URLSearchParams(window.location.search);
    const saved = lsGet("bh-mission-studio-scenario");
    const byParam = params.get("scenario");
    loadScenario(byParam && E.SCENARIOS[byParam] ? byParam : saved && E.SCENARIOS[saved] ? saved : "mission");

    // 演示用：?scenario=stuck&node=st-fix&tab=inspect
    if (params.get("tab")) setTab(params.get("tab"));
    const nodeParam = params.get("node");
    if (nodeParam) {
      const hit = S.plan.nodes.find((n) => n.id === nodeParam);
      if (hit) {
        S.selected = { kind: "node", id: hit.id };
        setTab("inspect");
        renderAll();
      }
    }
    if (params.get("autoplay") === "1") {
      setTimeout(() => {
        if (params.get("auto") === "1") {
          $("autoApprove").checked = true;
          if (S.mission) {
            S.mission.opts.autoApprove = true;
            S.mission.opts.autoStuck = "force";
          }
        }
        toggleRun();
      }, 300);
    }
    if (params.get("templates") === "1") {
      setTimeout(() => {
        $("btnTemplates").click();
        const preview = params.get("preview");
        if (preview) setTimeout(() => previewTemplate(preview), 60);
      }, 150);
    }
    if (params.get("left") === "pack") {
      setTimeout(() => document.querySelector('[data-left="pack"]').click(), 80);
    }
  }

  function bindTemplates() {
    const modal = $("tplModal");
    if (!modal) return;
    const open = () => {
      renderTemplates($("tplReq").value.trim());
      modal.classList.remove("hidden");
      $("tplReq").focus();
    };
    $("btnTemplates").addEventListener("click", open);
    $("tplClose").addEventListener("click", () => {
      modal.classList.add("hidden");
      S.pendingTemplate = null;
    });
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        modal.classList.add("hidden");
        S.pendingTemplate = null;
      }
    });
    $("tplMatch").addEventListener("click", () => renderTemplates($("tplReq").value.trim()));
    $("tplReq").addEventListener("keydown", (e) => {
      if (e.key === "Enter") renderTemplates($("tplReq").value.trim());
    });
  }

  function renderTemplates(query) {
    const box = $("tplList");
    if (!box) return;
    const q = String(query || "").toLowerCase();
    const matched = E.TEMPLATES.filter((t) =>
      !q || [t.name, t.desc, t.team, ...(t.tags || [])].join(" ").toLowerCase().includes(q),
    );
    const list = matched.length ? matched : E.TEMPLATES;
    const head = !q
      ? ""
      : matched.length
        ? '<div class="tpl-empty" style="grid-column:1/-1;padding:0 0 8px;text-align:left">匹配到 ' + matched.length + " 个模板</div>"
        : '<div class="tpl-empty" style="grid-column:1/-1;padding:0 0 8px;text-align:left">没有完全匹配，下面是全部模板</div>';
    box.innerHTML = head + list
      .map(
        (t) =>
          '<div class="tpl-card"><h4>' + esc(t.name) + '<span class="ver">v' + esc(t.version) + "</span></h4>" +
          '<div class="meta">' + esc(t.team) + " · BH 模块 · 独立模板 · git 管理</div>" +
          '<div class="meta">' + esc(t.scenario) + " · " + (t.params || []).join(" / ") + "</div>" +
          "<p>" + esc(t.desc) + "</p>" +
          '<div class="meta">' + (t.tags || []).map((x) => '<span class="tag">' + esc(x) + "</span>").join("") + "</div>" +
          '<button class="btn primary apply" data-id="' + escAttr(t.id) + '">预览</button></div>',
      )
      .join("");
    box.querySelectorAll(".apply").forEach((btn) => {
      btn.addEventListener("click", () => previewTemplate(btn.dataset.id));
    });
  }

  function previewTemplate(id) {
    const t = E.TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    const requirement = $("tplReq").value.trim() || t.defaultRequirement;
    const plan = E.applyTemplate(id, { requirement });
    S.pendingTemplate = { id, requirement };
    const box = $("tplList");
    const nodes = plan.nodes.slice().sort((a, b) => (a.dispatchAt || 0) - (b.dispatchAt || 0));
    const slots = new Set(nodes.filter((n) => n.dispatchAt != null).map((n) => n.dispatchAt)).size;
    box.innerHTML =
      '<div class="tpl-preview">' +
      '<h4>预览：' + esc(t.name) + ' <span class="ver">v' + esc(t.version) + "</span></h4>" +
      '<p>' + esc(t.team) + " · BH 模块 · 独立模板 · git 管理 · 应用后仍可改节点</p>" +
      '<div class="tpl-preview-req">需求：' + esc(requirement) + "</div>" +
      '<div class="tpl-preview-stats">' + plan.nodes.length + " 个节点 · " + slots + " 个时间点 · " + nodes.filter((n) => n.approval === "human").length + " 个人工验收 · 预算 " + (plan.budget || 0).toLocaleString() + " tokens</div>" +
      '<div class="tpl-preview-nodes">' +
      nodes.map((n) => '<div class="tpl-row"><b>' + E.clockLabel(n.dispatchAt || 0) + "</b><span>" + esc(n.title) + '</span><i>' + esc(n.kind) + "</i><em>" + approvalLabel(n.approval) + "</em></div>").join("") +
      "</div>" +
      '<div class="btn-line"><button class="btn" id="tplBack">返回</button><button class="btn primary" id="tplConfirm">确认应用</button></div>' +
      "</div>";
    $("tplBack").addEventListener("click", () => renderTemplates($("tplReq").value.trim()));
    $("tplConfirm").addEventListener("click", () => applyTemplateToPlan(id));
  }

  function applyTemplateToPlan(id) {
    const requirement = $("tplReq") ? $("tplReq").value.trim() : "";
    const plan = E.applyTemplate(id, { requirement });
    if (!plan) {
      toast("模板不存在");
      return;
    }
    stopRun();
    pushHistory();
    S.plan = plan;
    E.layoutPlan(S.plan);
    S.selected = null;
    S.mission = makeMission();
    S.lastAttentionKey = null;
    S.pendingTemplate = null;
    renderAll();
    fitView();
    $("tplModal").classList.add("hidden");
    toast("已应用模板：" + plan.template.team + " · " + plan.template.name + " v" + plan.template.version);
  }

  function bindTopbar() {
    $("btnRun").addEventListener("click", toggleRun);
    $("btnUndo").addEventListener("click", undo);
    $("btnRedo").addEventListener("click", redo);
    $("btnDetail").addEventListener("click", () => {
      document.body.classList.toggle("simple");
      $("btnDetail").textContent = document.body.classList.contains("simple") ? "详细" : "简洁";
      setTimeout(fitView, 60);
    });
    $("btnStep").addEventListener("click", () => {
      if (!S.mission) return;
      S.mission.start();
      S.mission.tick(600 * S.speed);
      afterTick();
    });
    $("btnReset").addEventListener("click", resetMission);
    $("btnLayout").addEventListener("click", () => {
      E.layoutPlan(S.plan);
      renderAll();
      fitView();
      toast("已按依赖重新布局");
    });
    $("btnFit").addEventListener("click", fitView);
    $("speed").addEventListener("change", (e) => (S.speed = Number(e.target.value)));
    $("autoApprove").addEventListener("change", (e) => {
      if (!S.mission) return;
      S.mission.opts.autoApprove = e.target.checked;
      S.mission.opts.autoStuck = e.target.checked ? "force" : "ask";
      if (e.target.checked) {
        S.mission.attentions.slice().forEach((a) => {
          if (a.kind === "stuck") S.mission.resolveStuck(a.nodeId, "force");
          else S.mission.approve(a.nodeId, "自动通过");
        });
        S.mission.status = S.mission.status === "waiting_human" ? "running" : S.mission.status;
      }
      renderAll();
    });
    $("mAttn").addEventListener("click", () => {
      const a = S.mission && S.mission.attentions[0];
      if (!a) return;
      S.selected = { kind: "node", id: a.nodeId };
      setTab("inspect");
      renderAll();
    });
  }

  /* ---------------- 场景 ---------------- */
  function loadScenario(key) {
    stopRun();
    const sc = E.SCENARIOS[key];
    S.plan = E.clone(sc);
    E.layoutPlan(S.plan);
    S.mission = makeMission();
    S.selected = null;
    S.multi.clear();
    S.history = [];
    S.future = [];
    updateUndoUI();
    S.packFilter = null;
    S.tab = "inspect";
    $("scenario").value = key;
    lsSet("bh-mission-studio-scenario", key);    renderPackList();
    renderAll();
    fitView();
    setTab("inspect");
    setStatus("场景已载入：" + sc.title + " · " + sc.nodes.length + " 个节点");
  }

  function resetMission() {
    stopRun();
    S.mission = makeMission();
    S.selected = null;
    S.multi.clear();
    S.lastAttentionKey = "";
    renderAll();
    setStatus("已重置，等待运行");
  }

  /* ---------------- Pack 列表 ---------------- */
  function renderPackList() {
    const box = $("packList");
    if (!box) return;
    const q = S.packQuery.trim().toLowerCase();
    const list = E.PACKS.filter((p) => !q || [p.name, p.tagline, ...(p.bestFor || [])].join(" ").toLowerCase().includes(q));
    box.innerHTML = list.length
      ? ""
      : '<div class="empty" style="padding:10px">没有匹配的 Pack</div>';
    list.forEach((p) => {
      const d = document.createElement("div");
      d.className = "pack" + (S.packFilter === p.id ? " on" : "");
      d.style.setProperty("--pack", p.color);
      d.draggable = true;
      d.title = "拖到画布创建任务；点击高亮同类节点";
      d.innerHTML =
        '<div class="pack-top"><span class="pack-name">' + esc(p.name) + "</span>" +
        (p.installed ? '<span class="badge-inst">已装</span>' : "") +
        (p.stars ? '<span class="pack-stars">★ ' + fmtStars(p.stars) + "</span>" : "") +
        '<button class="pack-add" title="添加任务">＋</button>' +
        "</div>" +
        '<div class="pack-tag">' + esc(p.tagline) + "</div>" +
        '<div class="pack-best">' + p.bestFor.slice(0, 3).map((x) => "<span>" + esc(x) + "</span>").join("") + "</div>";
      d.addEventListener("click", () => {
        S.packFilter = S.packFilter === p.id ? null : p.id;
        renderPackList();
        renderNodes();
        setStatus(S.packFilter ? "仅高亮 Pack：" + p.name : "已取消 Pack 高亮");
      });
      d.addEventListener("dragstart", (e) => {
        S.dragPack = p.id;
        d.classList.add("dragging");
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("text/plain", p.id);
      });
      d.addEventListener("dragend", () => {
        d.classList.remove("dragging");
        S.dragPack = null;
        $("canvasWrap").classList.remove("drop-ready");
      });
      d.querySelector(".pack-add").addEventListener("click", (e) => {
        e.stopPropagation();
        const canvas = $("canvas");
        const rect = canvas.getBoundingClientRect();
        addNodeAt("task", p.id, (-S.tx + rect.width / 2) / S.scale, (-S.ty + rect.height / 2) / S.scale);
      });
      box.appendChild(d);
    });
    if (S.plan) renderPackFilteredNodes();
  }

  function renderPackFilteredNodes() {
    // 只更新 dim 状态，不重建
    document.querySelectorAll(".node").forEach((el) => {
      const id = el.dataset.id;
      const n = S.plan.nodes.find((x) => x.id === id);
      el.classList.toggle("dim", !!(S.packFilter && n && n.pack !== S.packFilter));
    });
  }

  /* ---------------- 画布 ---------------- */
  function bindCanvas() {
    const canvas = $("canvas");

    canvas.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".node")) return;
      if (e.target.closest("path")) return;
      S.pan = { x: e.clientX, y: e.clientY, tx: S.tx, ty: S.ty, moved: false };
      canvas.classList.add("panning");
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!S.pan) return;
      if (Math.abs(e.clientX - S.pan.x) > 3 || Math.abs(e.clientY - S.pan.y) > 3) S.pan.moved = true;
      S.tx = S.pan.tx + (e.clientX - S.pan.x);
      S.ty = S.pan.ty + (e.clientY - S.pan.y);
      applyTransform();
    });
    canvas.addEventListener("pointerup", () => {
      if (S.pan && !S.pan.moved) {
        S.selected = null;
        S.multi.clear();
        renderAll();
      }
      S.pan = null;
      canvas.classList.remove("panning");
    });
    canvas.addEventListener("pointercancel", () => {
      S.pan = null;
      canvas.classList.remove("panning");
    });

    const wrap = $("canvasWrap");
    wrap.addEventListener("dragover", (e) => {
      if (!S.dragPack) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      wrap.classList.add("drop-ready");
    });
    wrap.addEventListener("dragleave", (e) => {
      if (!wrap.contains(e.relatedTarget)) wrap.classList.remove("drop-ready");
    });
    wrap.addEventListener("drop", (e) => {
      if (!S.dragPack) return;
      e.preventDefault();
      const packId = S.dragPack;
      S.dragPack = null;
      wrap.classList.remove("drop-ready");
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left - S.tx) / S.scale - 100;
      const y = (e.clientY - rect.top - S.ty) / S.scale - 46;
      addNodeAt("task", packId, x, y);
    });

    const zoomTo = (next) => {
      const rect = canvas.getBoundingClientRect();
      const mx = rect.width / 2;
      const my = rect.height / 2;
      const old = S.scale;
      const sc = Math.min(1.5, Math.max(0.45, next));
      const wx = (mx - S.tx) / old;
      const wy = (my - S.ty) / old;
      S.scale = sc;
      S.tx = mx - wx * sc;
      S.ty = my - wy * sc;
      applyTransform();
    };
    $("zoomIn").addEventListener("click", () => zoomTo(S.scale * 1.12));
    $("zoomOut").addEventListener("click", () => zoomTo(S.scale / 1.12));
    $("zoomFit").addEventListener("click", fitView);

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const old = S.scale;
        const next = Math.min(1.5, Math.max(0.45, old * (e.deltaY < 0 ? 1.1 : 0.9)));
        const wx = (mx - S.tx) / old;
        const wy = (my - S.ty) / old;
        S.scale = next;
        S.tx = mx - wx * next;
        S.ty = my - wy * next;
        applyTransform();
      },
      { passive: false },
    );

    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        const tag = (e.target.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const tag = (e.target.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        if (!S.selected) return;
        e.preventDefault();
        if (S.multi.size > 1) removeNodes([...S.multi]);
        else if (S.selected.kind === "node") removeNode(S.selected.id);
        else removeEdge(S.selected.id);
      }
      if (e.code === "Space") {
        const tag = (e.target.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        e.preventDefault();
        toggleRun();
      }
    });
  }

  function applyTransform() {
    const t = "translate(" + S.tx + "px," + S.ty + "px) scale(" + S.scale + ")";
    $("world").style.transform = t;
    $("edges").style.transform = t;
    const z = $("zoomLabel");
    if (z) z.textContent = Math.round(S.scale * 100) + "%";
    renderMinimap();
  }

  function fitView() {
    const wrap = $("canvasWrap");
    const nodes = S.plan.nodes;
    if (!nodes.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    nodes.forEach((n) => {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + 200);
      maxY = Math.max(maxY, n.y + 92);
    });
    minX -= 24;
    minY -= 50;
    maxX += 24;
    maxY += 22;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    const bw = maxX - minX, bh = maxY - minY;
    const sc = Math.min(1.15, Math.max(0.45, Math.min((w - 90) / bw, (h - 90) / bh)));
    S.scale = sc;
    S.tx = (w - bw * sc) / 2 - minX * sc;
    S.ty = (h - bh * sc) / 2 - minY * sc;
    applyTransform();
  }

  /* ---------------- 渲染 ---------------- */
  function renderAll() {
    renderNodes();
    renderEdges();
    renderHeader();
    renderPlanline();
    renderSimpleTasks();
    renderInspector();
    renderEvents();
    renderReports();
    renderValidation();
    renderPackFilteredNodes();
    renderBuddy();
    renderMinimap();
  }

  function renderSimpleTasks() {
    const box = $("simpleTasks");
    if (!box || !S.plan) return;
    const nodes = S.plan.nodes.slice().sort((a, b) => (a.dispatchAt || 0) - (b.dispatchAt || 0) || (a.x || 0) - (b.x || 0));
    box.innerHTML =
      '<div class="st-head"><b>任务清单</b><span>' + nodes.length + " 项</span></div>" +
      nodes
        .map((n) => {
          const st = S.mission ? S.mission.state[n.id] : null;
          const cls = st && st.stuck ? "stuck" : st ? st.status : "scheduled";
          const txt = st && st.status === "scheduled" ? "未开始" : statusText(n, st);
          return (
            '<div class="st-row ' + cls + (isNodeSelected(n.id) ? " sel" : "") + '" data-id="' + escAttr(n.id) + '">' +
            '<span class="t">' + (n.dispatchAt != null ? E.clockLabel(n.dispatchAt) : "—") + "</span>" +
            '<span class="n">' + esc(n.title || n.id) + '<span class="s">' + txt + "</span></span>" +
            "</div>"
          );
        })
        .join("");
    box.querySelectorAll(".st-row").forEach((row) => {
      row.addEventListener("click", () => {
        S.selected = { kind: "node", id: row.dataset.id };
        S.multi.clear();
        setTab("inspect");
        renderAll();
      });
    });
  }

  function renderPlanline() {
    const el = $("planline");
    if (!el) return;
    const nodes = S.plan ? S.plan.nodes.filter((n) => n.dispatchAt != null) : [];
    if (!nodes.length) {
      el.innerHTML = "";
      el.style.display = "none";
      return;
    }
    el.style.display = "flex";
    const slots = [...new Set(nodes.map((n) => n.dispatchAt || 0))].sort((a, b) => a - b);
    const now = S.mission ? S.mission.clockMin : 0;
    el.innerHTML =
      '<div class="pl-head"><b>' + esc(S.plan.planBy || "融融") + "的计划</b><span>现在 " + E.clockLabel(now) + " · 值守中</span></div>" +
      slots
        .map(
          (t) =>
            '<div class="pl-slot"><b>' + E.clockLabel(t) + "</b>" +
            nodes
              .filter((n) => (n.dispatchAt || 0) === t)
              .map((n) => {
                const st = S.mission ? S.mission.state[n.id] : null;
                let cls = st ? st.status : "scheduled";
                if (st && st.stuck) cls = "stuck";
                return '<span class="p-chip ' + cls + '" data-id="' + escAttr(n.id) + '">' + esc(n.title) + "</span>";
              })
              .join("") +
            "</div>",
        )
        .join("");
    el.querySelectorAll(".p-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        S.selected = { kind: "node", id: chip.dataset.id };
        S.multi.clear();
        setTab("inspect");
        renderNodes();
        renderEdges();
        renderInspector();
      });
    });
  }

  function renderNodes() {
    const world = $("world");
    world.innerHTML = "";
    if (!S.plan) return;
    const empty = $("canvasEmpty");
    if (empty) empty.classList.toggle("hidden", S.plan.nodes.length > 0);

    // 阶段泳道：每个阶段一列，列头 + 浅底色（统一高度，形成干净的栅格）
    const phases =
      S.plan.phases && S.plan.phases.length
        ? S.plan.phases
        : [...new Set(S.plan.nodes.map((n) => n.phase || "阶段"))];
    const PHASE_COLORS = ["#7c83f7", "#8b5cf6", "#14b8c6", "#c2740a", "#19734a", "#59657a"];
    const allYs = S.plan.nodes.map((n) => n.y);
    const bandTop = Math.min.apply(null, allYs) - 42;
    const bandBottom = Math.max.apply(null, allYs) + 92 + 20;
    phases.forEach((name, idx) => {
      const ns = S.plan.nodes.filter((n) => (n.phase || "阶段") === name);
      if (!ns.length) return;
      const xs = ns.map((n) => n.x);
      const left = Math.min.apply(null, xs) - 12;
      const div = document.createElement("div");
      div.className = "phase";
      div.style.left = left + "px";
      div.style.top = bandTop + "px";
      div.style.width = 200 + 24 + "px";
      div.style.height = bandBottom - bandTop + "px";
      div.style.setProperty("--phase", PHASE_COLORS[idx % PHASE_COLORS.length]);
      const label = document.createElement("span");
      label.className = "phase-label";
      label.textContent = name;
      div.appendChild(label);
      world.appendChild(div);
    });

    S.plan.nodes.forEach((n) => {
      const st = S.mission ? S.mission.state[n.id] : { status: "pending", progress: 0, tokens: 0 };
      const p = packOf(n.pack);
      const stuck = !!(st && st.stuck);
      const el = document.createElement("div");
      el.className = "node " + (stuck ? "stuck" : st.status) + (isNodeSelected(n.id) ? " sel" : "");
      el.dataset.id = n.id;
      el.style.left = n.x + "px";
      el.style.top = n.y + "px";
      el.style.setProperty("--pack", p.color);
      el.innerHTML =
        '<div class="n-head">' +
        '<span class="n-type ' + n.type + '">' + TYPE_ICON[n.type] + "</span>" +
        '<span class="n-title">' + esc(n.title || n.id) + "</span>" +
        "</div>" +
        '<div class="n-meta">' +
        '<span class="chip pack">' + esc(n.pack) + "</span>" +
        '<span class="chip">' + esc(n.kind || n.type) + "</span>" +
        (n.dispatchAt != null ? '<span class="chip time">⏱ ' + E.clockLabel(n.dispatchAt) + "</span>" : "") +
        (n.topic ? '<span class="chip">题</span>' : "") +
        (n.writeScope && n.writeScope.length ? '<span class="chip">写 ' + n.writeScope.length + "</span>" : "") +
        "</div>" +
        '<div class="n-foot"><span class="n-status ' + (stuck ? "stuck" : st.status) + '"><i></i>' + statusText(n, st) + "</span>" +
        "<span>" + (st.tokens ? st.tokens + "k" : st.status === "running" ? Math.round(st.progress * 100) + "%" : "") + "</span></div>" +
        '<div class="n-bar"><i style="width:' + Math.round((st.progress || 0) * 100) + '%"></i></div>' +
        '<span class="port in" title="输入"></span><span class="port out" title="拖到目标节点连线"></span>';

      el.addEventListener("pointerdown", (e) => onNodePointerDown(e, n, el));
      el.addEventListener("click", (e) => {
        if (S.drag && S.drag.moved) return;
        if (e.target.classList.contains("port")) return;
        const toggle = e.ctrlKey || e.metaKey || e.shiftKey;
        if (toggle) {
          if (S.multi.size === 0 && S.selected && S.selected.kind === "node") S.multi.add(S.selected.id);
          if (S.multi.has(n.id)) S.multi.delete(n.id);
          else S.multi.add(n.id);
          S.selected = S.multi.size ? { kind: "node", id: n.id } : null;
        } else {
          S.multi.clear();
          S.selected = { kind: "node", id: n.id };
        }
        setTab("inspect");
        renderAll();
      });
      const out = el.querySelector(".port.out");
      out.addEventListener("pointerdown", (e) => startConnect(e, n));
      world.appendChild(el);
    });
  }

  function renderEdges() {
    const svg = $("edges");
    svg.innerHTML = "";
    if (!S.plan) return;
    const byId = E.nodeMap(S.plan);
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    defs.innerHTML =
      '<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
      '<path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(28,36,52,.35)"/></marker>' +
      '<marker id="arrowC" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
      '<path d="M 0 0 L 10 5 L 0 10 z" fill="#14b8c6"/></marker>';
    svg.appendChild(defs);

    S.plan.nodes.forEach((n) => {
      (n.deps || []).forEach((d) => {
        const a = byId[d];
        if (!a) return;
        const id = d + "->" + n.id;
        const sa = S.mission.state[d] ? S.mission.state[d].status : "pending";
        const sb = S.mission.state[n.id] ? S.mission.state[n.id].status : "pending";
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        let cls = "edge";
        if (sa === "done" && sb === "done") cls += " done";
        if (sa === "done" && sb === "running") cls += " active";
        if (S.selected && S.selected.kind === "edge" && S.selected.id === id) cls += " sel";
        path.setAttribute("class", cls);
        path.setAttribute("d", edgePath(a, n));
        path.setAttribute("marker-end", cls.indexOf("active") >= 0 ? "url(#arrowC)" : "url(#arrow)");
        path.addEventListener("click", (e) => {
          e.stopPropagation();
          S.selected = { kind: "edge", id: id };
          setTab("inspect");
          renderNodes();
          renderEdges();
          renderInspector();
        });
        svg.appendChild(path);
      });
    });
  }

  function edgePath(a, b) {
    if (a._phaseIndex === b._phaseIndex) {
      const x = a.x + 100, y1 = a.y + 92, y2 = b.y;
      const cx = x - 34;
      return "M " + x + " " + y1 + " C " + cx + " " + y1 + ", " + cx + " " + y2 + ", " + x + " " + y2;
    }
    const x1 = a.x + 200, y1 = a.y + 46;
    const x2 = b.x, y2 = b.y + 46;
    const gx = x2 - 20;
    if (gx <= x1 + 6) {
      const dx = Math.max(40, (x2 - x1) * 0.55);
      return "M " + x1 + " " + y1 + " C " + (x1 + dx) + " " + y1 + ", " + (x2 - dx) + " " + y2 + ", " + x2 + " " + y2;
    }
    if (Math.abs(y2 - y1) < 14) return "M " + x1 + " " + y1 + " H " + x2;
    const r = 7;
    const dir = y2 > y1 ? 1 : -1;
    return (
      "M " + x1 + " " + y1 +
      " H " + (gx - r) +
      " Q " + gx + " " + y1 + " " + gx + " " + (y1 + dir * r) +
      " V " + (y2 - dir * r) +
      " Q " + gx + " " + y2 + " " + (gx + r) + " " + y2 +
      " H " + x2
    );
  }

  function renderHeader() {
    if (!S.plan) return;
    $("mTitle").textContent = S.plan.title;
    const m = S.mission;
    const [cls, label] = MISSION_LABEL[m.status] || MISSION_LABEL.idle;
    $("mStatus").className = "pill " + cls;
    $("mStatus").innerHTML = "<i></i><span>" + label + "</span>";
    $("mProg").textContent = Math.round(m.progress() * 100) + "%";
    $("mTok").textContent = Math.round(m.tokens) + "k";
    $("mTime").textContent = Math.round(m.elapsed / 1000) + "s";
    $("mPar").textContent = m.opts.maxParallel;
    const n = m.attentions.length;
    const badge = $("mAttn");
    badge.classList.toggle("hidden", !n);
    badge.textContent = n + " 项待你决定";
  }

  /* ---------------- 选中详情 ---------------- */
  function renderInspector() {
    const box = $("tab-inspect");
    if (!S.selected) {
      box.innerHTML = missionOverviewHTML();
      bindSnips(box);
      return;
    }
    if (S.multi.size > 1 && S.selected.kind === "node") {
      const ids = [...S.multi].filter((id) => S.plan.nodes.some((n) => n.id === id));
      const titles = ids.map((id) => {
        const n = S.plan.nodes.find((x) => x.id === id);
        return n ? n.title : id;
      });
      box.innerHTML =
        '<div class="sec"><h4>已选 ' + ids.length + ' 个节点</h4>' +
        '<div class="multi-list">' + titles.map((t) => "<span>" + esc(t) + "</span>").join("") + "</div>" +
        '<div class="field"><label>批量审批</label><div><select class="fieldsel" id="multiApproval">' +
        [["auto", "自动"], ["human", "人工审批"], ["observe", "只通知"]].map(([v, l]) => '<option value="' + v + '">' + l + "</option>").join("") +
        "</select></div></div>" +
        '<div class="btn-line"><button class="btn" id="multiApply">应用审批</button><button class="btn danger" id="multiDelete">删除所选</button><button class="btn ghost" id="multiClear">取消选择</button></div>' +
        '<div class="empty" style="margin-top:8px">Ctrl / ⌘ 点击节点可多选；Delete 删除。</div></div>';
      $("multiApply").addEventListener("click", () => {
        const v = $("multiApproval").value;
        pushHistory();
        ids.forEach((id) => {
          const n = S.plan.nodes.find((x) => x.id === id);
          if (n) n.approval = v;
        });
        S.mission = makeMission();
        renderAll();
        toast("已批量设置 " + ids.length + " 个节点");
      });
      $("multiDelete").addEventListener("click", () => removeNodes(ids));
      $("multiClear").addEventListener("click", () => {
        S.multi.clear();
        S.selected = null;
        renderAll();
      });
      return;
    }
    if (S.selected.kind === "edge") {
      const [from, to] = S.selected.id.split("->");
      box.innerHTML =
        '<div class="sec"><h4>依赖边</h4>' +
        '<div class="field"><label>上游</label><div>' + esc(from) + "</div></div>" +
        '<div class="field"><label>下游</label><div>' + esc(to) + "</div></div>" +
        '<div class="btn-line"><button class="btn danger" id="edgeDel">删除这条依赖</button></div></div>';
      $("edgeDel").addEventListener("click", () => removeEdge(S.selected.id));
      return;
    }
    const n = S.plan.nodes.find((x) => x.id === S.selected.id);
    if (!n) {
      S.selected = null;
      box.innerHTML = missionOverviewHTML();
      return;
    }
    const st = S.mission.state[n.id];
    const att = S.mission.attentions.find((a) => a.nodeId === n.id);
    const p = packOf(n.pack);
    let html = "";

    html += '<div class="sec"><h4>节点</h4>';
    html += '<div class="field"><label>ID</label><div class="mono">' + esc(n.id) + "</div></div>";
    html += '<div class="field"><label>状态</label><div><span class="n-status ' + (st.stuck ? "stuck" : st.status) + '"><i></i>' + statusText(n, st) + "</span>" + (st.attempt > 1 ? " · 第 " + st.attempt + " 次" : "") + "</div></div>";
    if (n.dispatchAt != null) {
      html += '<div class="field"><label>计划</label><div class="mono">' + E.clockLabel(n.dispatchAt) + " 到点" + (S.mission ? " · 现在 " + E.clockLabel(S.mission.clockMin) : "") + "</div></div>";
    }
    if (n.approval) {
      html += '<div class="field"><label>审批</label><div>' + esc(approvalLabel(n.approval)) + "</div></div>";
    }
    html += '<div class="field"><label>Pack</label><div>' + esc(p.name) + " <span class='chip pack'>" + esc(p.id) + "</span></div></div>";
    if (n.topic) {
      html += '<div class="field"><label>题目录</label><div class="mono">' + esc(n.topic.id) + " · 契约 " + esc(n.topic.contract) + "</div></div>";
    }
    const lastReport = [...S.mission.reports].reverse().find((r) => r.nodeId === n.id);
    if (lastReport) {
      html += '<div class="field"><label>报告</label><div><span class="chip">' + esc(lastReport.state) + "</span> " + esc(lastReport.summary) + "</div></div>";
    }
    html += "</div>";

    if (att) {
      const isStuck = att.kind === "stuck";
      html +=
        '<div class="sec"><h4>' + (isStuck ? "卡住了，怎么处理？" : "等你点头") + '</h4><div class="attention">' +
        '<div class="q">' + esc(att.question) + "</div>" +
        (att.impact ? '<div class="imp">' + esc(att.impact) + "</div>" : "") +
        '<div class="opts">' +
        att.options
          .map((o, i) => '<label><input type="radio" name="attnOpt" value="' + esc(o) + '"' + (i === 0 ? " checked" : "") + "> " + esc(o) + "</label>")
          .join("") +
        "</div>" +
        (isStuck ? "" : '<textarea id="attnNote" placeholder="补充意见（会写入事件流）"></textarea>') +
        '<div class="btn-line"><button class="btn primary" id="attnOk">' + (isStuck ? "就这样办" : "通过") + "</button>" +
        (isStuck ? "" : '<button class="btn danger" id="attnNo">驳回</button>') +
        "</div>" +
        "</div></div>";
    }

    if (st.status === "failed") {
      html += '<div class="sec"><h4>失败处理</h4><div class="btn-line"><button class="btn" id="retryBtn">↻ 重跑此节点及下游</button></div></div>';
    }

    html += '<details class="snip adv" style="margin-bottom:12px"><summary>调整节点（Pack / 写范围 / Brief）</summary><div style="padding:10px 12px 12px">';
    html += '<label class="field"><span style="width:70px;flex:none;color:var(--faint);font-size:11px">标题</span><input class="text" id="fTitle" value="' + escAttr(n.title || "") + '"></label>';
    html += '<div class="row2" style="margin-top:6px"><label><span style="font-size:10px;color:var(--faint)">类型</span><select class="fieldsel" id="fType">' +
      Object.keys(TYPE_LABEL).map((t) => '<option value="' + t + '"' + (n.type === t ? " selected" : "") + ">" + TYPE_LABEL[t] + "</option>").join("") +
      "</select></label><label><span style='font-size:10px;color:var(--faint)'>Kind</span><select class='fieldsel' id='fKind'" + (n.type === "gate" ? " disabled" : "") + ">" +
      ["prompt", "workflow", "script"].map((k) => '<option value="' + k + '"' + (n.kind === k ? " selected" : "") + ">" + k + "</option>").join("") +
      "</select></label></div>";
    html += '<div class="row2" style="margin-top:6px"><label><span style="font-size:10px;color:var(--faint)">Pack</span><select class="fieldsel" id="fPack">' +
      E.PACKS.map((x) => '<option value="' + x.id + '"' + (n.pack === x.id ? " selected" : "") + ">" + esc(x.name) + "</option>").join("") +
      '</select></label><label><span style="font-size:10px;color:var(--faint)">审批</span><select class="fieldsel" id="fApproval">' +
      [["auto", "自动"], ["human", "人工审批"], ["observe", "只通知"]].map(([v, l]) => '<option value="' + v + '"' + ((n.approval || "auto") === v ? " selected" : "") + ">" + l + "</option>").join("") +
      "</select></label></div>";
    html += '<label style="display:block;margin-top:6px"><span style="font-size:10px;color:var(--faint)">写范围（逗号分隔）</span><input class="text" id="fScope" value="' + escAttr((n.writeScope || []).join(", ")) + '"></label>';
    html += '<label style="display:block;margin-top:6px"><span style="font-size:10px;color:var(--faint)">Brief</span><textarea id="fBrief">' + esc(n.brief || "") + "</textarea></label>";
    html += '<div class="btn-line"><button class="btn" id="applyBtn">应用配置</button><button class="btn danger" id="nodeDel">删除节点</button></div>';
    html += "</div></details>";

    html += '<details class="snip adv" style="margin-bottom:12px"><summary>依赖（' + (n.deps || []).length + ' 个上游）</summary><div style="padding:8px 12px">';
    if ((n.deps || []).length) {
      html += n.deps.map((d) => '<div class="field"><label>上游</label><div class="mono">' + esc(d) + "</div></div>").join("");
    } else {
      html += '<div class="empty">无上游，可直接开始。</div>';
    }
    html += "</div></details>";

    const docs = E.buildTopicDocs(n, S.mission);
    if (docs) {
      html += '<div class="sec adv"><h4>开题与进度（真实文件）</h4>';
      html += snip("task-topic.md", docs.taskTopic);
      html += snip("topic-progress.md", docs.topicProgress);
      html += snip("开题命令（可直接跑）", docs.initCommand);
      html += "</div>";
    } else if (n.kind) {
      html += '<div class="sec"><h4>开题</h4><div class="empty">' +
        (n.kind === "prompt"
          ? "prompt 任务默认不建题；要落 Pack 产物时，再按需开题。"
          : "script 任务不经过 OpenCode，也不需要题。") +
        "</div></div>";
    }

    const ctx = S.mission ? S.mission.contextRecord(n.id) : null;
    if (ctx) {
      html += '<div class="sec adv"><h4>上下文记录（隔离）</h4>' +
        '<div class="field"><label>contextId</label><div class="mono">' + esc(ctx.contextId) + "</div></div>" +
        '<div class="field"><label>父上下文</label><div class="mono">' + esc(ctx.parent) + "</div></div>" +
        '<div class="field"><label>装载</label><div>' + (ctx.loaded || []).map((x) => '<span class="chip">' + esc(x) + "</span>").join(" ") + "</div></div>" +
        '<div class="field"><label>证据</label><div>' + (ctx.evidence || []).length + " 个 · 收件箱 " + (ctx.inbox || []).length + "</div></div>" +
        '<div class="field"><label>检查点</label><div class="mono">' + esc(ctx.checkpoint) + "</div></div>" +
        snip("context.json", JSON.stringify(ctx, null, 2)) +
        "</div>";
    }

    const links = E.bhLinks(n);
    html += '<div class="sec adv"><h4>BH 兼容</h4>' +
      '<div class="empty" style="margin-bottom:8px">此节点在 BH 里就是一条普通 ' + esc(n.kind || "任务") + ' job；missionId / nodeId 只是附加字段。单跑、手动触发、看执行历史都和现有流程一致；Mission 触发时不走 cron。</div>' +
      '<div class="field"><label>job</label><div class="mono">' + esc(links.jobId) + "</div></div>" +
      (links.topicId ? '<div class="field"><label>题</label><div class="mono">' + esc(links.topicId) + "</div></div>" : '<div class="field"><label>题</label><div>无（prompt / script 不建题）</div></div>') +
      '<div class="btn-line" style="flex-wrap:wrap">' +
      (links.topic ? '<a class="btn ghost" href="' + escAttr(links.topic) + '" target="_blank" rel="noopener">题详情</a>' : "") +
      '<a class="btn ghost" href="' + escAttr(links.job) + '" target="_blank" rel="noopener">任务编辑</a>' +
      '<a class="btn ghost" href="' + escAttr(links.runs) + '" target="_blank" rel="noopener">执行历史</a>' +
      "</div></div>";

    html += '<div class="sec"><h4>触发方式</h4>';
    html += '<div class="empty" style="margin-bottom:8px">由融融在依赖满足、且不早于计划时刻时派工。节点不单独 cron，避免绕过 DAG 重复触发。</div>';
    if (n.dispatchAt != null) {
      html += '<div class="field"><label>计划时刻</label><div class="mono">不早于 ' + E.clockLabel(n.dispatchAt) + "</div></div>";
    }
    html += '<div class="field"><label>依赖</label><div>' + ((n.deps || []).length ? (n.deps || []).map(esc).join("、") : "无（到点即可）") + "</div></div>";
    if (docs) {
      html += snip("BH job 片段（一次性，由 Mission 触发）", docs.jobYaml);
      html += snip("模板片段", docs.templateYaml);
    }
    html += "</div>";

    if (st.status === "done") {
      html += '<div class="sec"><h4>操作</h4><div class="btn-line"><button class="btn" id="retryDone">↻ 重跑此节点及下游</button></div></div>';
    }

    box.innerHTML = html;

    if (att) {
      if (att.kind === "stuck") {
        $("attnOk").addEventListener("click", () => {
          const opt = (box.querySelector('input[name="attnOpt"]:checked') || {}).value || "继续等";
          S.mission.resolveStuck(n.id, opt);
          afterTick();
          if (S.mission.status !== "succeeded" && S.mission.status !== "blocked") {
            S.running = true;
            startTimer();
            $("btnRun").textContent = "⏸ 暂停";
          }
        });
      } else {
        $("attnOk").addEventListener("click", () => {
          const opt = (box.querySelector('input[name="attnOpt"]:checked') || {}).value || "通过";
          const note = $("attnNote").value.trim();
          S.mission.approve(n.id, opt, note);
          afterTick();
          if (S.mission.status !== "succeeded" && S.mission.status !== "blocked") {
            S.running = true;
            startTimer();
            $("btnRun").textContent = "⏸ 暂停";
          }
        });
        $("attnNo").addEventListener("click", () => {
          const note = $("attnNote").value.trim();
          S.mission.reject(n.id, note || "驳回");
          afterTick();
        });
      }
    }
    if (st.status === "failed") $("retryBtn").addEventListener("click", () => retry(n.id));
    if (st.status === "done") $("retryDone").addEventListener("click", () => retry(n.id));
    bindSnips(box);
    $("nodeDel").addEventListener("click", () => removeNode(n.id));
    $("applyBtn").addEventListener("click", () => {
      stopRun();
      pushHistory();
      n.title = $("fTitle").value.trim() || n.id;
      n.type = $("fType").value;
      n.kind = $("fKind").value;
      n.pack = $("fPack").value;
      n.approval = $("fApproval").value;
      n.writeScope = $("fScope").value.split(",").map((s) => s.trim()).filter(Boolean);
      n.brief = $("fBrief").value;
      S.mission = makeMission();
      renderAll();
      toast("节点配置已更新，已重置运行状态");
    });
  }

  function missionOverviewHTML() {
    const m = S.mission;
    const counts = {};
    S.plan.nodes.forEach((n) => {
      const s = m.state[n.id].status;
      counts[s] = (counts[s] || 0) + 1;
    });
    return (
      '<div class="sec"><h4>Mission</h4>' +
      '<div class="field"><label>目标</label><div>' + esc(S.plan.goal) + "</div></div>" +
      (S.plan.template
        ? '<div class="field"><label>模板</label><div>' + esc(S.plan.template.team) + " · " + esc(S.plan.template.name) + " v" + esc(S.plan.template.version) + "</div></div>"
        : "") +
      '<div class="field"><label>节点</label><div>' + S.plan.nodes.length + " 个 · 已完成 " + (counts.done || 0) + " · 在跑 " + (counts.running || 0) + "</div></div>" +
      (S.plan.mandate
        ? '<div class="field adv"><label>授权范围</label><div>' + esc(S.plan.mandate.scope) + "</div></div>" +
          '<div class="field adv"><label>授权依据</label><div class="mono">' + esc(S.plan.mandate.strength) + " · " + esc(S.plan.mandate.policyVersion) + " · 规则 " + esc((S.plan.mandate.rules || []).join("/")) + "</div></div>"
        : '<div class="field adv"><label>授权单</label><div>未设置</div></div>') +
      '<div class="field adv"><label>预算</label><div>' + (S.plan.budget || 0).toLocaleString() + " tokens</div></div>" +
      '<div class="field adv"><label>并发</label><div>' + m.opts.maxParallel + "</div></div>" +
      '<div class="field adv"><label>写者</label><div class="mono">console-api / scheduler / runner</div></div>' +
      "</div>" +
      (m.final
        ? '<div class="sec"><h4>融融的收口</h4><div class="empty" style="margin-bottom:6px">' + esc(m.final.summary) + "</div>" +
          (m.final.evidence || []).map((p) => '<div class="field"><label>产物</label><div class="mono">' + esc(p) + "</div></div>").join("") +
          "</div>"
        : "") +
      (function () {
        const root = m.contextRecord();
        return (
          '<div class="sec adv"><h4>上下文记录（隔离）</h4>' +
          '<div class="field"><label>contextId</label><div class="mono">' + esc(root.contextId) + "</div></div>" +
          '<div class="field"><label>子上下文</label><div>' + Object.keys(root.nodes).length + " 个 · 父只读「报告 + 证据」</div></div>" +
          '<div class="field"><label>检查点</label><div class="mono">' + esc(root.checkpoints.join(" · ")) + "</div></div>" +
          '<div class="field"><label>事件账本</label><div class="mono">' + esc(root.ledger) + "</div></div>" +
          snip("mission-context.json", JSON.stringify(root, null, 2)) +
          "</div>"
        );
      })() +
      (function () {
        const j = m.justification();
        return (
          '<div class="sec adv"><h4>为什么需要这一层</h4>' +
          '<div class="field"><label>任务</label><div>' + j.jobs + " 条 job · " + j.packs.length + " 个 Pack · " + j.kinds.join(" / ") + "</div></div>" +
          '<div class="field"><label>协调</label><div>' + j.scheduled + " 个时间点 · " + j.deps + " 条依赖 · 并发 " + j.parallel + "</div></div>" +
          '<div class="field"><label>人工</label><div>' + j.approvals + " 个节点需要验收</div></div>" +
          '<div class="empty" style="margin-top:6px">如果只有 1 个 Pack 任务，直接用 BH 的 workflow job + topic-progress + 融融监看即可，不需要 Mission。</div>' +
          "</div>"
        );
      })() +
      (function () {
        const ex = S.plan.exceptions || {};
        return (
          '<div class="sec adv"><h4>异常策略</h4>' +
          '<div class="field"><label>迟到</label><div>' + (ex.missedSlot === "skip" ? "跳过并记录" : ex.missedSlot === "ask" ? "问人再定" : "依赖完成后补跑") + "</div></div>" +
          '<div class="field"><label>超时</label><div>' + (ex.nodeTimeoutMin || 30) + " 分钟 · 超时失败可重试</div></div>" +
          '<div class="field"><label>重试</label><div>' + (ex.maxAttempts || 3) + " 次后隔离（毒任务）</div></div>" +
          '<div class="field"><label>审批</label><div>' + (ex.approvalTimeoutMin || 60) + " 分钟未处理 → 催办 → 升级</div></div>" +
          '<div class="field"><label>预算</label><div>用尽暂停，等人追加或关闭</div></div>' +
          '<div class="field"><label>关闭</label><div>停止派工；运行中先跑完；只关自己创建的 job</div></div>' +
          "</div>"
        );
      })() +
      (function () {
        const mon = m.monitorInfo();
        return (
          '<div class="sec adv"><h4>闭环与跳转</h4>' +
          '<div class="field"><label>值守</label><div>' + esc(mon.mode) + " · 每 " + mon.intervalMin + " 分钟检查 · 已检 " + mon.ticks + " 次</div></div>" +
          '<div class="field"><label>单跑</label><div>' + (S.plan.manualRunPolicy === "adopt" ? "记录并采纳" : "只记录，不自动推进") + "</div></div>" +
          '<div class="field"><label>关闭</label><div>' + (S.plan.closePolicy === "on-plan" ? "按计划终态关闭；运行中先跑完" : "手动关闭") + "</div></div>" +
          '<div class="field"><label>在盯</label><div>' + mon.watching + " 个节点 · " + mon.waiting + " 项待办</div></div>" +
          '<div class="field"><label>闭环</label><div>监控 → 到点 → 派工 → 报告 → 审批 → 收口</div></div>' +
          '<div class="btn-line" style="flex-wrap:wrap">' +
          '<a class="btn ghost" href="' + BH_BASE + '/pack/topics" target="_blank" rel="noopener">研发任务</a>' +
          '<a class="btn ghost" href="' + BH_BASE + '/batch/jobs" target="_blank" rel="noopener">我的任务</a>' +
          '<a class="btn ghost" href="' + BH_BASE + '/batch/runs" target="_blank" rel="noopener">执行历史</a>' +
          '<a class="btn ghost" href="' + BH_BASE + '/batch/supervisor" target="_blank" rel="noopener">融融监看</a>' +
          "</div></div>"
        );
      })() +
      (function () {
        const planNodes = S.plan.nodes.filter((n) => n.dispatchAt != null).sort((a, b) => (a.dispatchAt || 0) - (b.dispatchAt || 0));
        if (!planNodes.length) return "";
        return (
          '<div class="sec adv"><h4>' + esc(S.plan.planBy || "融融") + "的计划</h4>" +
          (S.plan.brief ? '<div class="empty" style="margin-bottom:6px">' + esc(S.plan.brief) + "</div>" : "") +
          planNodes
            .map(
              (n) =>
                '<div class="field"><label>' + E.clockLabel(n.dispatchAt) + "</label><div>" +
                esc(n.title) + ' <span class="chip">' + esc(n.kind) + "</span> · " +
                approvalLabel(n.approval) + "</div></div>",
            )
            .join("") +
          "</div>"
        );
      })() +
      '<div class="sec adv"><h4>多任务调度</h4>' +
      '<div class="field"><label>触发</label><div>融融按「依赖 + 不早于计划时刻」派工；节点不单独 cron</div></div>' +
      '<div class="field"><label>计划任务</label><div>' + S.plan.nodes.filter((n) => n.dispatchAt != null).length + " 个节点按点调度</div></div>" +
      '<div class="empty" style="margin-bottom:8px">人怎么加：Mission 可整体定时启动；节点只写「依赖 + 不早于时刻」，不单独填 cron。需要单跑时去 BH 手动触发。</div>' +
      (function () {
        const sample = S.plan.nodes.find((n) => n.kind === "workflow");
        const d = sample ? E.buildTopicDocs(sample, S.mission) : null;
        return d ? snip("任务模板示例", d.templateYaml) : "";
      })() +
      "</div>" +
      '<div class="sec adv"><h4>谁在做决定</h4>' +
      '<div class="field"><label>模型</label><div>拆解 / 选 Pack / 写验收 / 重规划</div></div>' +
      '<div class="field"><label>代码</label><div>派发 / 并发 / 重试 / 预算 / 事件</div></div>' +
      '<div class="field"><label>人</label><div>审批 / 卡壳选择 / 停止</div></div>' +
      "</div>" +
      '<div class="sec adv"><h4>怎么玩</h4><div class="empty">' +
      "① 从右侧圆点拖到目标节点，建立依赖；<br>" +
      "② 选中节点改 Pack / 写范围 / Brief；<br>" +
      "③ 点「运行」看调度；闸门会停下来等你；<br>" +
      "④ 失败节点可只重跑它和下游。</div></div>"
    );
  }

  function retry(id) {
    S.mission.retry(id);
    toast("已重跑 " + id + " 及其下游");
    S.running = true;
    startTimer();
    afterTick();
  }

  /* ---------------- 事件 / 报告 / 校验 ---------------- */
  function renderEvents() {
    const box = $("tab-events");
    if (!S.mission) return;
    const evs = S.mission.events.slice(-120);
    box.innerHTML = evs
      .map(
        (e) =>
          '<div class="event"><span class="t">' + (e.clock != null ? E.clockLabel(e.clock) : (e.at / 1000).toFixed(1) + "s") + "</span>" +
          '<span class="tag ' + e.type + '">' + e.type + "</span>" +
          '<span class="msg">' + (e.nodeId ? "<b>" + esc(e.nodeId) + "</b> · " : "") + esc(e.msg) + "</span></div>",
      )
      .join("") || '<div class="empty">还没有事件，点「运行」。</div>';
    box.scrollTop = box.scrollHeight;
  }

  function renderReports() {
    const box = $("tab-reports");
    if (!S.mission) return;
    const rs = S.mission.reports.slice().reverse();
    box.innerHTML = rs.length
      ? rs
          .map(
            (r) =>
              '<div class="report"><span class="st ' + r.state + '">' + r.state + "</span>" +
              "<b>" + esc(r.nodeId) + "</b><br>" + esc(r.summary) +
              '<span style="float:right;color:var(--faint)">' + (r.clock != null ? E.clockLabel(r.clock) : (r.at / 1000).toFixed(1) + "s") + "</span></div>",
          )
          .join("")
      : '<div class="empty">还没有报告。运行后，每个节点会交一份状态。</div>';
  }

  function renderValidation() {
    const box = $("validation");
    const v = E.validatePlan(S.plan);
    let html = "";
    if (v.ok) html += '<div class="ok">✓ DAG 合法，可以运行</div>';
    v.errors.forEach((e) => (html += '<div class="err">✕ ' + esc(e.msg) + "</div>"));
    v.warnings.slice(0, 6).forEach((w) => (html += '<div class="warn">! ' + esc(w.msg) + "</div>"));
    if (!v.ok) html += '<div class="err">有错误时仍可演示，但结果不可信。</div>';
    box.innerHTML = html;
    $("statRight").textContent =
      S.plan.nodes.length + " 节点 · " + new Set(S.plan.nodes.map((n) => n.pack)).size + " Pack · 并发 " + S.mission.opts.maxParallel;
  }

  /* ---------------- 运行控制 ---------------- */
  function toggleRun() {
    if (!S.mission) return;
    if (S.running) {
      stopRun();
      setStatus("已暂停");
      return;
    }
    if (S.mission.status === "succeeded" || S.mission.status === "blocked") {
      resetMission();
    }
    S.mission.start();
    S.running = true;
    $("btnRun").textContent = "⏸ 暂停";
    startTimer();
    setStatus("调度中 · 每 120ms 一个 tick");
  }

  function startTimer() {
    if (S.timer) return;
    S.timer = setInterval(() => {
      if (!S.mission) return;
      try {
        S.mission.tick(120 * S.speed);
        afterTick();
        if (S.mission.status === "succeeded") {
          stopRun();
          toast("Mission 完成，产物已归档");
          setStatus("Mission 完成");
        }
      } catch (err) {
        stopRun();
        console.error("tick error", err);
        setStatus("运行出错：" + (err && err.message ? err.message : err));
      }
    }, 120);
  }

  function stopRun() {
    S.running = false;
    if (S.timer) {
      clearInterval(S.timer);
      S.timer = null;
    }
    $("btnRun").textContent = "▶ 运行";
  }

  function afterTick() {
    if (S.mission && $("autoApprove").checked) {
      const stuck = S.mission.attentions.find((a) => a.kind === "stuck");
      if (stuck) S.mission.resolveStuck(stuck.nodeId, "force");
    }
    if (S.mission && S.mission.status === "blocked" && $("autoApprove").checked) {
      const failedId = Object.keys(S.mission.nodes).find(
        (id) => S.mission.state[id].status === "failed" && !S.mission.state[id].recovered,
      );
      if (failedId) {
        S.mission.retry(failedId);
        toast("自动重试失败节点：" + failedId);
      }
    }
    renderNodes();
    renderEdges();
    renderHeader();
    renderReports();
    renderEvents();
    if (S.tab === "inspect" && !isEditing()) renderInspector();
    const key = S.mission.attentions.map((a) => a.nodeId).join(",");
    if (key && key !== S.lastAttentionKey) {
      const first = S.mission.attentions[0];
      S.selected = { kind: "node", id: first.nodeId };
      S.multi.clear();
      setTab("inspect");
      renderInspector();
      toast(first.kind === "stuck" ? "卡住了：右侧选一个处理方式" : "需要你决定：" + first.question);
      stopRun();
      setStatus(first.kind === "stuck" ? "任务卡住，等待处理" : "等待人工决定");
    }
    S.lastAttentionKey = key;
    renderPackFilteredNodes();
    renderPlanline();
    renderSimpleTasks();
    renderBuddy();
  }

  function renderBuddy() {
    const m = S.mission;
    let mood = "idle";
    let text = "准备好了就点「运行」，我来拆。";
    if (m) {
      const stuck = m.attentions.find((a) => a.kind === "stuck");
      if (m.status === "succeeded") {
        mood = "happy";
        text = "搞定，产物都归档了。要沉淀成模板吗？";
      } else if (stuck) {
        mood = "worried";
        text = "这里卡住了。你想继续等、催一下，还是我强推？";
      } else if (m.status === "waiting_human") {
        mood = "waiting";
        text = "有个地方需要你点个头，我在旁边等你。";
      } else if (m.status === "blocked") {
        mood = "worried";
        text = "卡住了，别急，右侧可以只重跑这一段。";
      } else if (m.status === "running") {
        mood = "busy";
        const running = m.runningTasks().length;
        text = running ? "我盯着 " + running + " 个节点，卡住会喊你。" : "正在安排下一步，稍等。";
      }
    }
    const el = $("buddy");
    if (!el) return;
    el.dataset.mood = mood;
    $("buddyText").textContent = text;
  }

  // 供自动化/调试调用（不影响正常使用）
  S.api = {
    tick(ms) {
      if (!S.mission) return;
      S.mission.tick(ms || 200);
      afterTick();
    },
    reset: () => resetMission(),
    load: (key) => loadScenario(key),
  };

  /* ---------------- 编辑 ---------------- */
  function onNodePointerDown(e, n, el) {
    if (e.target.classList.contains("port")) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    if (S.running) {
      stopRun();
      toast("已暂停，拖动后点「运行」继续");
    }
    const startX = e.clientX, startY = e.clientY;
    const ox = n.x, oy = n.y;
    S.drag = { id: n.id, moved: false, startX, startY };
    let pushed = false;
    const move = (ev) => {
      const dx = (ev.clientX - startX) / S.scale;
      const dy = (ev.clientY - startY) / S.scale;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        if (!pushed) {
          pushHistory();
          pushed = true;
        }
        S.drag.moved = true;
      }
      n.x = Math.max(0, ox + dx);
      n.y = Math.max(0, oy + dy);
      el.style.left = n.x + "px";
      el.style.top = n.y + "px";
      renderEdges();
    };
    const up = () => {
      if (S.drag && S.drag.moved) {
        n.x = Math.round(n.x / 10) * 10;
        n.y = Math.round(n.y / 10) * 10;
        el.style.left = n.x + "px";
        el.style.top = n.y + "px";
        renderEdges();
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setTimeout(() => (S.drag = null), 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function startConnect(e, n) {
    e.stopPropagation();
    if (S.running) stopRun();
    const canvas = $("canvas");
    const rect = canvas.getBoundingClientRect();
    const svg = $("edges");
    const temp = document.createElementNS("http://www.w3.org/2000/svg", "path");
    temp.setAttribute("class", "temp");
    svg.appendChild(temp);
    S.connect = { from: n.id };

    const toWorld = (ev) => ({
      x: (ev.clientX - rect.left - S.tx) / S.scale,
      y: (ev.clientY - rect.top - S.ty) / S.scale,
    });
    const move = (ev) => {
      const p = toWorld(ev);
      const x1 = n.x + 200, y1 = n.y + 46;
      const dx = Math.max(30, (p.x - x1) * 0.5);
      temp.setAttribute("d", "M " + x1 + " " + y1 + " C " + (x1 + dx) + " " + y1 + ", " + (p.x - dx) + " " + p.y + ", " + p.x + " " + p.y);
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      temp.remove();
      S.connect = null;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const target = el && el.closest ? el.closest(".node") : null;
      if (!target || target.dataset.id === n.id) return;
      const to = target.dataset.id;
      if (n.deps && n.deps.includes(to)) return;
      const targetNode = S.plan.nodes.find((x) => x.id === to);
      if (!targetNode) return;
      targetNode.deps = targetNode.deps || [];
      pushHistory();
      targetNode.deps.push(n.id);
      if (!E.topoOrder(S.plan)) {
        targetNode.deps = targetNode.deps.filter((d) => d !== n.id);
        S.history.pop();
        updateUndoUI();
        toast("这条线会形成环，已拒绝");
        return;
      }
      S.mission = makeMission();
      renderAll();
      toast("已连接 " + n.id + " → " + to);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function removeNodes(ids) {
    const set = new Set(ids.filter(Boolean));
    if (!set.size) return;
    pushHistory();
    stopRun();
    S.plan.nodes = S.plan.nodes.filter((x) => !set.has(x.id));
    S.plan.nodes.forEach((x) => {
      if (x.deps) x.deps = x.deps.filter((d) => !set.has(d));
    });
    S.selected = null;
    S.multi.clear();
    S.lastAttentionKey = "";
    S.mission = makeMission();
    renderAll();
    toast("已删除 " + set.size + " 个节点");
  }

  function removeNode(id) {
    removeNodes([id]);
  }

  function removeEdge(id) {
    pushHistory();
    stopRun();
    const [from, to] = id.split("->");
    const n = S.plan.nodes.find((x) => x.id === to);
    if (!n) return;
    n.deps = (n.deps || []).filter((d) => d !== from);
    S.selected = null;
    S.multi.clear();
    S.lastAttentionKey = "";
    S.mission = makeMission();
    renderAll();
    toast("已删除依赖 " + id);
  }

  function bindContextMenu() {
    const menu = $("ctxMenu");
    if (!menu) return;
    const show = (items, x, y) => {
      menu.innerHTML = items
        .map((it) => (it === "-" ? '<div class="sep"></div>' : '<button data-act="' + it.act + '" class="' + (it.danger ? "danger" : "") + '">' + esc(it.label) + "</button>"))
        .join("");
      menu.classList.remove("hidden");
      const w = 170;
      const h = items.length * 32;
      menu.style.left = Math.min(x, window.innerWidth - w - 10) + "px";
      menu.style.top = Math.min(y, window.innerHeight - h - 10) + "px";
      menu.querySelectorAll("[data-act]").forEach((b) => {
        b.addEventListener("click", () => {
          menu.classList.add("hidden");
          const act = b.dataset.act;
          if (act === "detail") {
            S.selected = { kind: "node", id: S.ctx.id };
            S.multi.clear();
            setTab("inspect");
            renderAll();
          } else if (act === "duplicate") {
            duplicateNode(S.ctx.id);
          } else if (act === "delete") {
            removeNode(S.ctx.id);
          } else if (act === "addTask") {
            const canvas = $("canvas");
            const rect = canvas.getBoundingClientRect();
            addNodeAt("task", "core", (-S.tx + rect.width / 2) / S.scale - 100, (-S.ty + rect.height / 2) / S.scale - 46);
          } else if (act === "layout") {
            E.layoutPlan(S.plan);
            renderAll();
            fitView();
          } else if (act === "fit") {
            fitView();
          }
        });
      });
    };
    document.addEventListener("contextmenu", (e) => {
      if (e.target.closest("input, textarea, select")) return;
      const nodeEl = e.target.closest(".node");
      const canvas = e.target.closest("#canvas");
      if (nodeEl) {
        e.preventDefault();
        S.ctx = { kind: "node", id: nodeEl.dataset.id };
        show(
          [
            { act: "detail", label: "查看详情" },
            { act: "duplicate", label: "复制节点" },
            "-",
            { act: "delete", label: "删除节点", danger: true },
          ],
          e.clientX,
          e.clientY,
        );
      } else if (canvas) {
        e.preventDefault();
        show(
          [
            { act: "addTask", label: "添加任务" },
            { act: "layout", label: "自动布局" },
            { act: "fit", label: "适应窗口" },
          ],
          e.clientX,
          e.clientY,
        );
      }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#ctxMenu")) menu.classList.add("hidden");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") menu.classList.add("hidden");
    });
  }

  function duplicateNode(id) {
    const n = S.plan.nodes.find((x) => x.id === id);
    if (!n) return;
    pushHistory();
    const copy = JSON.parse(JSON.stringify(n));
    copy.id = "n-" + Math.random().toString(36).slice(2, 6);
    copy.title = (n.title || id) + " 副本";
    copy.x = Math.max(0, n.x + 30);
    copy.y = Math.max(0, n.y + 30);
    S.plan.nodes.push(copy);
    S.selected = { kind: "node", id: copy.id };
    S.multi.clear();
    S.mission = makeMission();
    renderAll();
    toast("已复制节点");
  }

  function renderMinimap() {
    const svg = $("miniSvg");
    const wrap = $("canvasWrap");
    if (!svg || !S.plan || !S.plan.nodes.length) {
      if (svg) svg.innerHTML = "";
      return;
    }
    const W = 160;
    const H = 96;
    const pad = 8;
    const xs = S.plan.nodes.map((n) => n.x);
    const ys = S.plan.nodes.map((n) => n.y);
    const minX = Math.min(...xs) - 60;
    const minY = Math.min(...ys) - 60;
    const maxX = Math.max(...xs) + 260;
    const maxY = Math.max(...ys) + 152;
    const k = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY));
    const ox = (W - (maxX - minX) * k) / 2 - minX * k;
    const oy = (H - (maxY - minY) * k) / 2 - minY * k;
    S.mini = { ox, oy, k, W, H };
    const color = (s) => (s === "done" ? "#19734a" : s === "running" ? "#14b8c6" : s === "awaiting" ? "#c2740a" : s === "failed" ? "#b42318" : "#c3c9d4");
    let html = "";
    S.plan.nodes.forEach((n) => {
      const st = S.mission ? S.mission.state[n.id] : null;
      html += '<rect x="' + (ox + n.x * k) + '" y="' + (oy + n.y * k) + '" width="' + 200 * k + '" height="' + 92 * k + '" rx="2" fill="' + color(st && st.status) + '" opacity=".55"/>';
    });
    const vx = -S.tx / S.scale;
    const vy = -S.ty / S.scale;
    html += '<rect x="' + (ox + vx * k) + '" y="' + (oy + vy * k) + '" width="' + (wrap.clientWidth / S.scale) * k + '" height="' + (wrap.clientHeight / S.scale) * k + '" fill="none" stroke="#5b5bd6" stroke-width="1" stroke-dasharray="3 2"/>';
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.innerHTML = html;
    svg.onclick = (e) => {
      const rect = svg.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * W;
      const py = ((e.clientY - rect.top) / rect.height) * H;
      const wx = (px - ox) / k;
      const wy = (py - oy) / k;
      S.tx = wrap.clientWidth / 2 - wx * S.scale;
      S.ty = wrap.clientHeight / 2 - wy * S.scale;
      applyTransform();
    };
  }

  function bindLeft() {
    document.querySelectorAll("[data-left]").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("[data-left]").forEach((x) => x.classList.toggle("on", x === b));
        $("taskPane").classList.toggle("hidden", b.dataset.left !== "task");
        $("packPane").classList.toggle("hidden", b.dataset.left !== "pack");
      });
    });
    const search = $("packSearch");
    if (search) {
      search.addEventListener("input", () => {
        S.packQuery = search.value;
        renderPackList();
      });
    }
    $("addNodeBtn").addEventListener("click", () => $("addMenu").classList.toggle("hidden"));
    document.querySelectorAll("[data-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("addMenu").classList.add("hidden");
        const type = btn.dataset.add;
        const canvas = $("canvas");
        const rect = canvas.getBoundingClientRect();
        addNodeAt(type, "core", (-S.tx + rect.width / 2) / S.scale - 98, (-S.ty + rect.height / 2) / S.scale - 48);
      });
    });
  }

  function nearestPhaseIndex(x) {
    const phases = (S.plan && S.plan.phases) || [];
    let best = 0;
    let dist = Infinity;
    phases.forEach((name, idx) => {
      const xs = S.plan.nodes.filter((n) => (n.phase || "阶段") === name).map((n) => n.x);
      if (!xs.length) return;
      const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
      const d = Math.abs(x - avg);
      if (d < dist) {
        dist = d;
        best = idx;
      }
    });
    return best;
  }

  function addNodeAt(type, packId, x, y) {
    stopRun();
    const pack = packOf(packId);
    const id = "n-" + Math.random().toString(36).slice(2, 6);
    const idx = nearestPhaseIndex(x);
    const n = {
      id,
      title: packId === "core" ? TYPE_LABEL[type] + " " + id.slice(-3) : pack.name + " 任务",
      type,
      pack: packId,
      kind: type === "gate" ? undefined : type === "script" ? "script" : packId === "core" ? "prompt" : "workflow",
      deps: [],
      simMs: 4000,
      tokens: 8,
      brief: packId === "core" ? "" : "从 Pack「" + pack.name + "」拖入，可改 Brief。",
      writeScope: [],
      _phaseIndex: idx,
      phase: (S.plan.phases && S.plan.phases[idx]) || "阶段1",
      x: Math.max(0, Math.round(x / 10) * 10),
      y: Math.max(0, Math.round(y / 10) * 10),
    };
    if (type === "gate") n.gate = { question: "是否继续？", options: ["通过", "驳回"], impact: "影响下游" };
    pushHistory();
    S.plan.nodes.push(n);
    S.selected = { kind: "node", id };
    S.mission = makeMission();
    renderAll();
    toast("已添加：" + n.title);
  }

  function bindTabs() {
    document.querySelectorAll(".tabs button").forEach((b) => {
      b.addEventListener("click", () => setTab(b.dataset.tab));
    });
  }

  function setTab(tab) {
    S.tab = tab;
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    $("tab-inspect").classList.toggle("hidden", tab !== "inspect");
    $("tab-events").classList.toggle("hidden", tab !== "events");
    $("tab-reports").classList.toggle("hidden", tab !== "reports");
    $("tab-coverage").classList.toggle("hidden", tab !== "coverage");
    if (tab === "inspect") renderInspector();
    if (tab === "events") renderEvents();
    if (tab === "reports") renderReports();
    if (tab === "coverage") renderCoverage();
  }

  function renderCoverage() {
    const box = $("tab-coverage");
    const rows = window.BHEngine.bhCoverage();
    const failed = rows.filter((r) => !r.ok);
    const statuses = new Set(rows.map((r) => r.result.status));
    let html =
      '<div class="cov-head"><b>' + rows.length + "</b> 个用例 · <b>" + statuses.size + "</b> 种终态 · " +
      (failed.length ? '<span class="cov-bad">' + failed.length + " 个失败</span>" : '<span class="cov-good">全部通过</span>') +
      "</div>";
    html += '<div class="cov-list">';
    rows.forEach((r) => {
      const c = r.case;
      const res = r.result.status + (r.result.code ? " / " + r.result.code : "");
      html +=
        '<div class="cov-row' + (r.ok ? "" : " bad") + '">' +
        '<div class="cov-top"><span class="mono">' + esc(c.id) + "</span>" +
        '<span class="' + (r.ok ? "cov-good" : "cov-bad") + '">' + (r.ok ? "✓" : "✕") + "</span></div>" +
        '<div class="cov-sub"><span>' + esc(c.kind) + "</span> · <span>" + esc(c.trigger) + "</span> · <b>" + esc(res) + "</b></div>" +
        "</div>";
    });
    html += "</div>";
    html += '<p class="tip">覆盖 prompt / workflow / script；manual / cron / retry；成功、未完成、失败、取消、超时、提问、等人、监看耗尽、孤儿、跳过、预算暂停、驳回重规划。</p>';
    box.innerHTML = html;
  }

  function bindImportExport() {
    $("btnExport").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(S.plan, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "mission-" + S.plan.id + ".json";
      a.click();
      URL.revokeObjectURL(a.href);
      toast("已导出 plan.json");
    });
    $("btnImport").addEventListener("click", () => $("fileInput").click());
    $("fileInput").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          stopRun();
          const plan = JSON.parse(String(r.result));
          if (!plan.nodes || !Array.isArray(plan.nodes)) throw new Error("缺少 nodes");
          S.plan = plan;
          E.layoutPlan(S.plan);
          S.mission = makeMission();
          S.selected = null;
          renderAll();
          fitView();
          toast("已导入 plan.json");
        } catch (err) {
          toast("导入失败：" + err.message);
        }
      };
      r.readAsText(f);
      e.target.value = "";
    });
  }

  function setStatus(msg) {
    $("statLeft").textContent = msg;
  }

  function isEditing() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || "").toLowerCase();
    if (tag !== "input" && tag !== "textarea" && tag !== "select") return false;
    return !!el.closest("#tab-inspect");
  }

  function lsGet(k) {
    try {
      return window.localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }
  function lsSet(k, v) {
    try {
      window.localStorage.setItem(k, v);
    } catch (e) {
      /* file:// 或隐私模式下不可用，忽略 */
    }
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function escAttr(s) {
    return esc(s).replace(/'/g, "&#39;");
  }
  function snip(title, text) {
    return (
      '<details class="snip"><summary>' + esc(title) + "</summary>" +
      '<pre class="snippet">' + esc(text) + "</pre>" +
      '<div class="code-actions"><button>复制</button></div></details>'
    );
  }
  function bindSnips(box) {
    box.querySelectorAll("details.snip .code-actions button").forEach((b) => {
      b.addEventListener("click", () => {
        const text = b.closest("details").querySelector("pre").textContent;
        const done = () => toast("已复制");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(done);
        } else {
          done();
        }
      });
    });
  }
  function fmtStars(n) {
    if (n >= 10000) return (n / 10000).toFixed(1) + "万";
    if (n >= 1000) return (n / 1000).toFixed(1) + "k";
    return String(n);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
