"use strict";

(() => {
  const root = document.querySelector(".workspace");
  const dock = $("dock-workspace");
  const freeCanvas = $("free-canvas");
  const columns = Object.fromEntries([...dock.querySelectorAll("[data-dock-column]")].map((element) => [element.dataset.dockColumn, element]));
  const columnNames = { left: "Esquerda", center: "Centro", right: "Direita" };
  const definitions = {
    lessons: { title: "Aulas", glyph: "library", nodes: ["course-browser"] },
    video: { title: "Vídeo", glyph: "play", nodes: ["study-home", "detail"] },
    pdf: { title: "Leitor PDF", glyph: "file-pdf", nodes: ["pdf-panel"] },
    notes: { title: "Anotações", glyph: "note", nodes: ["notes-panel"] },
    materials: { title: "Materiais", glyph: "folder", nodes: ["materials-dialog"] },
    review: { title: "Revisões", glyph: "review", nodes: ["review-panel"] },
    chronogram: { title: "Cronograma", glyph: "calendar-checklist", nodes: ["dashboard-chronogram-card"] },
    calendar: { title: "Calendário", glyph: "calendar", nodes: ["dashboard-calendar-card"] },
    summary: { title: "Resumo de estudo", glyph: "bars", nodes: ["dashboard-summary-card"] },
  };
  const key = "guia-dock-layout-v1";
  const defaultLayout = () => ({
    columns: { left: ["chronogram", "lessons"], center: ["video", "pdf", "notes"], right: ["calendar", "summary", "materials", "review"] },
    pinned: [], hidden: ["lessons", "pdf", "notes", "materials", "review", "chronogram", "calendar", "summary"], collapsed: [], widths: { left: 33, right: 22 },
    mode: "free",
    free: {
      lessons: { x: 0, y: 0, w: .31, h: 1, z: 1 },
      video: { x: .32, y: 0, w: .46, h: .56, z: 2 },
      pdf: { x: .32, y: 0, w: .46, h: .56, z: 3 },
      notes: { x: .32, y: .57, w: .46, h: .43, z: 4 },
      materials: { x: .79, y: 0, w: .21, h: 1, z: 5 },
      review: { x: .67, y: .18, w: .33, h: .64, z: 6 },
      chronogram: { x: 0, y: 0, w: .23, h: .65, z: 7 },
      calendar: { x: .75, y: 0, w: .25, h: .48, z: 8 },
      summary: { x: .75, y: .50, w: .25, h: .22, z: 9 },
    },
  });

  function readLayout() {
    const result = defaultLayout();
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (!saved) return result;
      result.mode = "free";
      const used = new Set();
      for (const name of Object.keys(columns)) {
        result.columns[name] = (Array.isArray(saved.columns?.[name]) ? saved.columns[name] : [])
          .filter((id) => Object.hasOwn(definitions, id) && !used.has(id) && (used.add(id), true));
      }
      for (const [name, ids] of Object.entries(defaultLayout().columns)) {
        for (const id of ids) if (!used.has(id)) result.columns[name].push(id);
      }
      for (const name of ["pinned", "collapsed", "hidden"]) {
        result[name] = [...new Set(Array.isArray(saved[name]) ? saved[name].filter((id) => Object.hasOwn(definitions, id)) : [])];
      }
      if (saved.free && typeof saved.free === "object") {
        for (const id of Object.keys(definitions)) {
          const rect = saved.free[id];
          if (!rect || !["x", "y", "w", "h", "z"].every((property) => Number.isFinite(rect[property]))) continue;
          const w = Math.min(1, Math.max(.12, rect.w));
          const h = Math.min(1, Math.max(.10, rect.h));
          result.free[id] = { x: Math.min(1 - w, Math.max(0, rect.x)), y: Math.min(1 - h, Math.max(0, rect.y)), w, h, z: Math.min(1000, Math.max(1, rect.z)) };
        }
      } else {
        // Existing column layouts get an editable, open starting arrangement in the new free area.
        result.pinned = [];
        result.collapsed = [];
      }
      if (!Array.isArray(saved.hidden)) {
        result.hidden = Object.keys(definitions).filter((id) => !used.has(id) || result.collapsed.includes(id));
        result.collapsed = [];
      }
      if (Number.isFinite(saved.widths?.left) && Number.isFinite(saved.widths?.right)) {
        result.widths.left = Math.min(46, Math.max(17, saved.widths.left));
        result.widths.right = Math.min(63 - result.widths.left, Math.max(17, saved.widths.right));
        result.widths.right = Math.max(17, result.widths.right);
      }
    } catch { /* A malformed preference falls back to the default layout. */ }
    return result;
  }

  let layout = readLayout();
  let active = false;
  let standardDrawerCollapsed = true;
  let standardTab = "lessons";
  let initialized = false;
  let dragged = null;
  let dragSession = null;
  let dragGhost = null;
  let resizeSession = null;
  let focused = null;
  let autoCollapsedVideo = false;
  let pdfWasOpen = false;
  const panels = new Map();
  const panelChoices = new Map();

  function save() {
    localStorage.setItem(key, JSON.stringify(layout));
  }

  function isFree() {
    return layout.mode === "free";
  }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function freeGeometry(id) {
    const rect = layout.free[id];
    const bounds = freeCanvas.getBoundingClientRect();
    const minWidth = bounds.width ? Math.min(1, 155 / bounds.width) : .12;
    const minHeight = bounds.height ? Math.min(1, 85 / bounds.height) : .10;
    const w = clamp(rect.w, minWidth, 1);
    const h = clamp(rect.h, minHeight, 1);
    const headerHeight = bounds.height ? Math.min(1, 38 / bounds.height) : .06;
    const collapsed = panels.get(id)?.element.classList.contains("is-collapsed");
    const visibleHeight = collapsed ? headerHeight : h;
    return { x: clamp(rect.x, 0, 1 - w), y: clamp(rect.y, 0, 1 - visibleHeight), w, h, z: rect.z };
  }

  function applyFreeRect(id) {
    const panel = panels.get(id);
    if (!panel || !isFree()) return;
    const rect = freeGeometry(id);
    const style = panel.element.style;
    style.left = (rect.x * 100) + "%";
    style.top = (rect.y * 100) + "%";
    style.width = (rect.w * 100) + "%";
    style.height = panel.element.classList.contains("is-collapsed") ? "38px" : (rect.h * 100) + "%";
    style.zIndex = String(rect.z);
  }

  function raisePanel(id) {
    if (!isFree() || !panels.has(id)) return;
    const ordered = Object.keys(layout.free).sort((a, b) => layout.free[a].z - layout.free[b].z).filter((name) => name !== id);
    ordered.push(id);
    ordered.forEach((name, index) => { layout.free[name].z = index + 1; applyFreeRect(name); });
  }

  function fitVideo() {
    if (!isFree() || !active || layout.pinned.includes("video")) return;
    setCollapsed("video", false, false);
    const rect = freeGeometry("video");
    const bounds = freeCanvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const aspect = player.videoWidth && player.videoHeight ? player.videoWidth / player.videoHeight : 16 / 9;
    const actions = $("detail").querySelector(".player-actions");
    const chrome = panels.get("video").header.offsetHeight + (actions?.offsetHeight || 39) + 2;
    const h = clamp((rect.w * bounds.width / aspect + chrome) / bounds.height, 120 / bounds.height, 1);
    layout.free.video = { ...rect, h, y: Math.min(rect.y, 1 - h) };
    applyFreeRect("video");
    raisePanel("video");
    save();
  }

  function columnOf(id) {
    return Object.keys(columns).find((name) => layout.columns[name].includes(id));
  }

  function makeControl(label, glyph) {
    const control = button(label, glyph);
    control.className = "icon-button dock-control";
    return control;
  }

  function setControl(control, label, glyph, pressed) {
    control.title = label;
    control.setAttribute("aria-label", label);
    control.replaceChildren(icon(glyph));
    if (pressed !== undefined) control.setAttribute("aria-pressed", String(pressed));
  }

  function move(id, to, before = null) {
    if (!columns[to] || layout.pinned.includes(id) || before === id) return;
    if (isFree()) {
      const rect = freeGeometry(id);
      const x = { left: 0, center: (1 - rect.w) / 2, right: 1 - rect.w }[to];
      layout.free[id] = { ...rect, x };
      applyFreeRect(id);
      raisePanel(id);
      save();
      return;
    }
    const from = columnOf(id);
    if (!from) return;
    layout.columns[from] = layout.columns[from].filter((entry) => entry !== id);
    const destination = layout.columns[to];
    const target = before ? destination.indexOf(before) : -1;
    destination.splice(target < 0 ? destination.length : target, 0, id);
    renderOrder();
    save();
  }

  function reorder(id, step) {
    if (isFree()) {
      if (layout.pinned.includes(id)) return;
      const rect = freeGeometry(id);
      layout.free[id] = { ...rect, y: clamp(rect.y + step * .06, 0, 1 - rect.h) };
      applyFreeRect(id);
      save();
      return;
    }
    const name = columnOf(id);
    const ids = layout.columns[name];
    const index = ids.indexOf(id);
    const following = ids[index + step];
    if (!following) return;
    if (step < 0) move(id, name, following);
    else move(id, name, ids[index + 2] || null);
  }

  function setCollapsed(id, collapsed, persist = true) {
    if (id === "video" && persist) autoCollapsedVideo = false;
    const wasCollapsed = layout.collapsed.includes(id);
    if (collapsed !== wasCollapsed) {
      if (collapsed) layout.collapsed.push(id);
      else layout.collapsed = layout.collapsed.filter((entry) => entry !== id);
    }
    syncPanel(id);
    if (persist) save();
  }

  function syncPanel(id) {
    const panel = panels.get(id);
    const pinned = layout.pinned.includes(id);
    panel.element.hidden = !isVisible(id);
    const choice = panelChoices.get(id);
    if (choice) choice.setAttribute("aria-pressed", String(isVisible(id)));
    const collapsed = (layout.collapsed.includes(id) || (id === "video" && autoCollapsedVideo)) && !focused;
    panel.element.classList.toggle("is-pinned", pinned);
    panel.element.classList.toggle("is-collapsed", collapsed);
    panel.grip.disabled = pinned;
    panel.header.title = pinned ? "Painel fixado" : "Arraste para mover";
    panel.menu.hidden = pinned;
    panel.body.hidden = collapsed;
    setControl(panel.pin, pinned ? "Desfixar painel" : "Fixar painel nesta posição", "pin", pinned);
    setControl(panel.collapse, collapsed ? "Expandir painel" : "Recolher painel", collapsed ? "plus" : "minus");
    panel.collapse.setAttribute("aria-expanded", String(!collapsed));
    panel.collapse.hidden = isFree();
    for (const handle of panel.handles || []) handle.hidden = pinned || collapsed || !isFree() || !!focused;
    if (isFree()) applyFreeRect(id);
  }

  function isVisible(id) {
    return !layout.hidden.includes(id) && (id !== "pdf" || !$("pdf-panel").hidden);
  }

  function setHidden(id, hidden) {
    if (!panels.has(id)) return;
    if (hidden && focused === id) clearFocus();
    layout.hidden = layout.hidden.filter((entry) => entry !== id);
    if (hidden) layout.hidden.push(id);
    if (hidden && ["chronogram", "calendar"].includes(id) && $("calendar-dialog").open && calendarArea === id) $("calendar-dialog").close();
    syncPanel(id);
    save();
    if (active) { syncDrawerNavigation(); syncSideNavigation(); }
  }

  function togglePanel(id) {
    if (isVisible(id)) { setHidden(id, true); return false; }
    reveal(id);
    return isVisible(id);
  }

  function createPanel(id, definition) {
    const element = document.createElement("section");
    element.className = "dock-panel";
    element.dataset.dockId = id;
    element.setAttribute("aria-label", definition.title);
    const header = document.createElement("header");
    header.className = "dock-panel-header";
    const grip = makeControl("Arrastar painel de " + definition.title, "grip");
    grip.classList.add("dock-grip");
    const title = document.createElement("strong");
    title.textContent = definition.title;
    title.prepend(icon(definition.glyph));
    const controls = document.createElement("div");
    controls.className = "dock-panel-controls";
    const pin = makeControl("Fixar painel nesta posição", "pin");
    pin.addEventListener("click", () => {
      if (layout.pinned.includes(id)) layout.pinned = layout.pinned.filter((entry) => entry !== id);
      else layout.pinned.push(id);
      syncPanel(id);
      save();
    });
    const collapse = makeControl("Recolher painel", "minus");
    collapse.addEventListener("click", () => setCollapsed(id, !(layout.collapsed.includes(id) || (id === "video" && autoCollapsedVideo))));
    const menu = document.createElement("details");
    menu.className = "dock-menu";
    const summary = document.createElement("summary");
    summary.className = "icon-button dock-control";
    summary.title = "Posição do painel";
    summary.setAttribute("aria-label", "Posição do painel");
    summary.append(icon("more"));
    const options = document.createElement("div");
    options.className = "dock-menu-options";
    for (const [name, label] of Object.entries(columnNames)) {
      const choice = button("Mover para " + label.toLowerCase());
      choice.textContent = label;
      choice.addEventListener("click", () => { move(id, name); menu.open = false; });
      options.append(choice);
    }
    for (const [label, step] of [["Subir", -1], ["Descer", 1]]) {
      const choice = button(label);
      choice.textContent = label;
      choice.addEventListener("click", () => { reorder(id, step); menu.open = false; });
      options.append(choice);
    }
    if (id === "video") {
      const fit = button("Ajustar ao vídeo");
      fit.textContent = "Ajustar ao vídeo";
      fit.className = "free-only";
      fit.addEventListener("click", () => { fitVideo(); menu.open = false; });
      options.append(fit);
    }
    menu.append(summary, options);
    const hide = makeControl("Ocultar painel", "close");
    hide.addEventListener("click", () => setHidden(id, true));
    if (id === "chronogram" || id === "summary") {
      const action = makeControl(id === "chronogram" ? "Adicionar tarefa" : "Ver progresso", id === "chronogram" ? "plus" : "chevron");
      action.addEventListener("click", () => $(id === "chronogram" ? "dashboard-add-task" : "dashboard-summary-open").click());
      controls.append(action);
    }
    let videoFocus = null;
    if (id === "video") {
      videoFocus = makeControl("Modo foco", "fullscreen");
      videoFocus.id = "dock-video-focus";
      videoFocus.hidden = $("detail").hidden;
      videoFocus.setAttribute("aria-pressed", "false");
      videoFocus.addEventListener("click", () => focused === "video" ? clearFocus() : focusCard("video"));
      new MutationObserver(() => {
        videoFocus.hidden = $("detail").hidden;
        if (videoFocus.hidden && focused === "video") clearFocus();
      }).observe($("detail"), {attributes:true, attributeFilter:["hidden"]});
      controls.append(videoFocus);
    }
    controls.append(pin, collapse, menu, hide);
    header.append(grip, title, controls);
    const body = document.createElement("div");
    body.className = "dock-panel-body";
    element.append(header, body);
    const handles = [];
    for (const edge of ["top", "right", "bottom", "left", "top-left", "top-right", "bottom-left", "bottom-right"]) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "free-resize free-resize-" + edge;
      handle.title = "Redimensionar " + definition.title;
      handle.setAttribute("aria-label", handle.title);
      handle.addEventListener("pointerdown", (event) => beginResize(event, id, handle, edge));
      handle.addEventListener("pointermove", trackResize);
      handle.addEventListener("pointerup", finishResize);
      handle.addEventListener("pointercancel", cancelResize);
      handle.addEventListener("lostpointercapture", cancelResize);
      handle.addEventListener("keydown", (event) => keyboardResize(event, id, edge));
      element.append(handle);
      handles.push(handle);
    }
    element.addEventListener("pointerdown", () => { if (isFree() && !focused && !layout.pinned.includes(id)) raisePanel(id); });
    const nodes = definition.nodes.map((name) => {
      const node = $(name);
      const anchor = document.createComment("dock: " + name);
      node.before(anchor);
      return { node, anchor };
    });
    header.addEventListener("pointerdown", (event) => beginDrag(event, id, header));
    header.addEventListener("pointermove", trackDrag);
    header.addEventListener("pointerup", finishDrag);
    header.addEventListener("pointercancel", cancelDrag);
    header.addEventListener("lostpointercapture", cancelDrag);
    panels.set(id, { element, header, body, grip, pin, collapse, menu, handles, nodes });
  }

  function clearDrag() {
    dragged = null;
    dragGhost?.remove();
    dragGhost = null;
    dock.classList.remove("is-dragging");
    for (const column of Object.values(columns)) column.classList.remove("drop-column");
    for (const panel of panels.values()) panel.element.classList.remove("drag-source", "drop-before", "drop-after", "free-moving");
  }

  function columnAt(x, y) {
    const bounds = dock.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
    const pointed = document.elementFromPoint(x, y)?.closest(".dock-column");
    if (pointed && dock.contains(pointed)) return pointed;
    const candidates = Object.values(columns).filter((column) => column.getBoundingClientRect().width > 0);
    return candidates.sort((a, b) => {
      const distance = (column) => {
        const rect = column.getBoundingClientRect();
        return Math.abs(x - (rect.left + rect.right) / 2);
      };
      return distance(a) - distance(b);
    })[0] || null;
  }

  function targetPosition(x, y, column) {
    const target = document.elementFromPoint(x, y)?.closest(".dock-panel");
    if (!target || target.parentElement !== column) return { target: null, before: null };
    if (target.dataset.dockId === dragged) return { target: null, before: dragged };
    const rect = target.getBoundingClientRect();
    const before = y < rect.top + rect.height / 2;
    const ids = layout.columns[column.dataset.dockColumn];
    const at = ids.indexOf(target.dataset.dockId);
    const next = ids.slice(at + 1).find((id) => id !== dragged && !panels.get(id).element.hidden);
    return { target, before: before ? target.dataset.dockId : next || null, edge: before ? "before" : "after" };
  }

  function beginDrag(event, id, header) {
    if (event.button !== 0 || event.target.closest(".dock-panel-controls") || layout.pinned.includes(id)) return;
    if (dragSession) return;
    event.preventDefault();
    header.setPointerCapture(event.pointerId);
    dragSession = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, header, moved: false,
      start: isFree() ? freeGeometry(id) : null, bounds: isFree() ? freeCanvas.getBoundingClientRect() : null };
  }

  function trackDrag(event) {
    const session = dragSession;
    if (!session || session.pointer !== event.pointerId) return;
    if (!session.moved && Math.hypot(event.clientX - session.x, event.clientY - session.y) < 5) return;
    session.moved = true;
    if (layout.pinned.includes(session.id) || focused) return;
    if (isFree()) {
      const bounds = session.bounds;
      const rect = session.start;
      if (!bounds?.width || !bounds?.height) return;
      const visibleHeight = panels.get(session.id).element.classList.contains("is-collapsed") ? 38 / bounds.height : rect.h;
      layout.free[session.id] = { ...rect, z: layout.free[session.id].z,
        x: clamp(rect.x + (event.clientX - session.x) / bounds.width, 0, 1 - rect.w),
        y: clamp(rect.y + (event.clientY - session.y) / bounds.height, 0, 1 - visibleHeight),
      };
      dragged = session.id;
      panels.get(dragged).element.classList.add("free-moving");
      applyFreeRect(dragged);
      return;
    }
    if (!dragged) {
      dragged = session.id;
      dock.classList.add("is-dragging");
      panels.get(dragged).element.classList.add("drag-source");
      dragGhost = document.createElement("div");
      dragGhost.className = "dock-drag-ghost";
      dragGhost.append(icon(definitions[dragged].glyph), document.createTextNode(definitions[dragged].title));
      document.body.append(dragGhost);
    }
    dragGhost.style.left = (event.clientX + 14) + "px";
    dragGhost.style.top = (event.clientY + 13) + "px";
    const column = columnAt(event.clientX, event.clientY);
    for (const item of Object.values(columns)) item.classList.toggle("drop-column", item === column);
    for (const panel of panels.values()) panel.element.classList.remove("drop-before", "drop-after");
    if (!column) return;
    const position = targetPosition(event.clientX, event.clientY, column);
    if (position.target) position.target.classList.add("drop-" + position.edge);
  }

  function finishDrag(event) {
    const session = dragSession;
    if (!session || session.pointer !== event.pointerId) return;
    dragSession = null;
    if (dragged && isFree()) {
      save();
    } else if (dragged) {
      const column = columnAt(event.clientX, event.clientY);
      if (column) {
        const position = targetPosition(event.clientX, event.clientY, column);
        move(dragged, column.dataset.dockColumn, position.before);
      }
    } else if (!session.moved && !isFree()) {
      const collapsed = layout.collapsed.includes(session.id) || (session.id === "video" && autoCollapsedVideo);
      setCollapsed(session.id, !collapsed);
    }
    clearDrag();
    if (session.header.hasPointerCapture(event.pointerId)) session.header.releasePointerCapture(event.pointerId);
  }

  function cancelDrag(event) {
    if (!dragSession || dragSession.pointer !== event.pointerId) return;
    dragSession = null;
    if (isFree()) save();
    clearDrag();
  }

  function beginResize(event, id, handle, edge) {
    if (!isFree() || layout.pinned.includes(id) || focused || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    raisePanel(id);
    resizeSession = { id, handle, edge, pointer: event.pointerId, x: event.clientX, y: event.clientY,
      start: freeGeometry(id), bounds: freeCanvas.getBoundingClientRect() };
    panels.get(id).element.classList.add("free-resizing");
  }

  function resizeGeometry(start, edge, dx, dy, bounds) {
    const minimumWidth = Math.min(1, 155 / bounds.width);
    const minimumHeight = Math.min(1, 85 / bounds.height);
    let {x, y, w, h} = start;
    if (edge.includes("left")) {
      const right = x + w;
      x = clamp(x + dx, 0, right - minimumWidth);
      w = right - x;
    } else if (edge.includes("right")) {
      w = clamp(w + dx, Math.min(minimumWidth, 1 - x), 1 - x);
    }
    if (edge.includes("top")) {
      const bottom = y + h;
      y = clamp(y + dy, 0, bottom - minimumHeight);
      h = bottom - y;
    } else if (edge.includes("bottom")) {
      h = clamp(h + dy, Math.min(minimumHeight, 1 - y), 1 - y);
    }
    return {...start, x, y, w, h};
  }

  function trackResize(event) {
    const session = resizeSession;
    if (!session || session.pointer !== event.pointerId) return;
    const { start, bounds, edge, id } = session;
    if (!bounds.width || !bounds.height) return;
    layout.free[id] = resizeGeometry(start, edge, (event.clientX - session.x) / bounds.width, (event.clientY - session.y) / bounds.height, bounds);
    applyFreeRect(id);
  }

  function finishResize(event) {
    const session = resizeSession;
    if (!session || session.pointer !== event.pointerId) return;
    resizeSession = null;
    panels.get(session.id).element.classList.remove("free-resizing");
    save();
    if (session.handle.hasPointerCapture(event.pointerId)) session.handle.releasePointerCapture(event.pointerId);
  }

  function cancelResize(event) {
    const session = resizeSession;
    if (!session || session.pointer !== event.pointerId) return;
    resizeSession = null;
    panels.get(session.id).element.classList.remove("free-resizing");
    save();
  }

  function keyboardResize(event, id, edge) {
    if (!isFree() || layout.pinned.includes(id) || focused) return;
    const offsets = {ArrowLeft: [-.025, 0], ArrowRight: [.025, 0], ArrowUp: [0, -.025], ArrowDown: [0, .025]};
    if (!offsets[event.key]) return;
    event.preventDefault();
    const bounds = freeCanvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const [dx, dy] = offsets[event.key];
    layout.free[id] = resizeGeometry(freeGeometry(id), edge, dx, dy, bounds);
    applyFreeRect(id);
    save();
  }

  function renderWidths() {
    dock.style.setProperty("--dock-left", layout.widths.left + "%");
    dock.style.setProperty("--dock-right", layout.widths.right + "%");
  }

  function resizeColumn(name, percentage) {
    const other = name === "left" ? "right" : "left";
    layout.widths[name] = Math.max(17, Math.min(63 - layout.widths[other], percentage));
    renderWidths();
  }

  function renderOrder() {
    dock.classList.toggle("free-layout", isFree());
    freeCanvas.hidden = !isFree();
    syncLayoutControls();
    if (isFree()) {
      for (const panel of panels.values()) if (panel.element.parentElement !== freeCanvas) freeCanvas.append(panel.element);
      for (const id of panels.keys()) syncPanel(id);
      return;
    }
    for (const panel of panels.values()) {
      for (const property of ["left", "top", "width", "height", "z-index"]) panel.element.style.removeProperty(property);
    }
    for (const [name, ids] of Object.entries(layout.columns)) {
      const column = columns[name];
      ids.forEach((id, index) => {
        const element = panels.get(id).element;
        if (column.children[index] !== element) column.insertBefore(element, column.children[index] || null);
      });
    }
    for (const id of panels.keys()) syncPanel(id);
    renderWidths();
  }

  function updatePdf() {
    const open = !$("pdf-panel").hidden;
    if (active && open && !pdfWasOpen) {
      layout.hidden = layout.hidden.filter((id) => id !== "pdf");
      if (isFree()) raisePanel("pdf");
    }
    syncPanel("pdf");
    if (active && open && !pdfWasOpen && !isFree() && columnOf("video") === columnOf("pdf") && !layout.pinned.includes("video") && !layout.collapsed.includes("video")) {
      autoCollapsedVideo = true;
      syncPanel("video");
    }
    if (!open && autoCollapsedVideo) {
      autoCollapsedVideo = false;
      syncPanel("video");
    }
    pdfWasOpen = open;
  }

  function clearFocus() {
    if (!focused) return;
    focused = null;
    $("dock-video-focus")?.setAttribute("aria-pressed", "false");
    dock.classList.remove("dock-focus");
    for (const column of Object.values(columns)) column.classList.remove("focused-column");
    for (const panel of panels.values()) panel.element.classList.remove("focused-panel");
    root.classList.remove("notes-expanded");
    setControl($("notes-expand"), "Ampliar anotações", "fullscreen", false);
    for (const id of panels.keys()) syncPanel(id);
  }

  function reveal(id) {
    if (!panels.has(id)) return;
    if (id === "pdf" && $("pdf-panel").hidden) { status("Abra um PDF nos materiais da aula."); return; }
    if (focused && focused !== id) clearFocus();
    setHidden(id, false);
    if (id === "lessons") setLessonListExpanded(true);
    if (id === "review") renderReview().catch((error) => reviewFeedback(String(error), true));
    setCollapsed(id, false);
    raisePanel(id);
    save();
  }

  function focusCard(id) {
    if (!panels.has(id)) return;
    clearFocus();
    reveal(id);
    focused = id;
    if (id === "video") $("dock-video-focus")?.setAttribute("aria-pressed", "true");
    dock.classList.add("dock-focus");
    columns[columnOf(id)].classList.add("focused-column");
    panels.get(id).element.classList.add("focused-panel");
    root.classList.toggle("notes-expanded", id === "notes");
    setControl($("notes-expand"), "Restaurar painéis", "restore", true);
    if (id === "notes") $("notes").focus({ preventScroll: true });
  }

  function syncLayoutControls() {
    $("dock-toggle").setAttribute("aria-pressed", String(!active));
    $("dock-mode").setAttribute("aria-pressed", String(active && isFree()));
    $("dock-card-menu").hidden = !active;
  }

  function setActive(enabled) {
    if (enabled === active) { syncLayoutControls(); return; }
    if ($("calendar-dialog").open) $("calendar-dialog").close();
    clearFocus();
    if (enabled && initialized) {
      standardDrawerCollapsed = root.classList.contains("courses-collapsed");
      standardTab = root.dataset.tab || "lessons";
    }
    active = enabled;
    root.classList.toggle("dock-active", enabled);
    dock.hidden = !enabled;
    syncLayoutControls();
    localStorage.setItem("guia-dock-enabled", String(enabled));
    if (enabled) {
      root.classList.remove("notes-expanded");
      setDrawerCollapsed(false);
      renderOrder();
      for (const panel of panels.values()) {
        for (const { node } of panel.nodes) panel.body.append(node);
      }
      for (const id of ["course-browser", "notes-panel", "materials-dialog", "review-panel", "dashboard-chronogram-card", "dashboard-calendar-card", "dashboard-summary-card"]) $(id).hidden = false;
      setLessonListExpanded(true);
      pdfWasOpen = false;
      updatePdf();
      save();
      refreshMaterialPanel(activeVideo, false);
    } else {
      for (const panel of panels.values()) {
        for (const { node, anchor } of panel.nodes) anchor.after(node);
      }
      switchDrawer(standardTab);
      setDrawerCollapsed(standardDrawerCollapsed);
      for (const area of ["chronogram", "calendar"]) setSidePanelVisible(area, sidePanelVisible(area));
    }
    syncDrawerNavigation();
    syncSideNavigation();
  }

  document.addEventListener("click", (event) => {
    for (const panel of panels.values()) if (!panel.menu.contains(event.target)) panel.menu.open = false;
    if (!$("layout-menu").contains(event.target)) $("layout-menu").open = false;
  });

  for (const [id, definition] of Object.entries(definitions)) {
    createPanel(id, definition);
    const choice = button("Mostrar ou ocultar " + definition.title, definition.glyph);
    choice.className = "layout-choice";
    choice.append(document.createTextNode(definition.title));
    choice.setAttribute("aria-pressed", String(isVisible(id)));
    choice.addEventListener("click", () => togglePanel(id));
    panelChoices.set(id, choice);
    $("dock-card-options").append(choice);
  }
  new ResizeObserver(() => {
    if (active && isFree()) for (const id of panels.keys()) applyFreeRect(id);
  }).observe(freeCanvas);
  for (const divider of dock.querySelectorAll("[data-dock-resize]")) {
    const name = divider.dataset.dockResize;
    divider.addEventListener("pointerdown", (event) => {
      divider.setPointerCapture(event.pointerId);
      divider.classList.add("is-resizing");
    });
    divider.addEventListener("pointermove", (event) => {
      if (!divider.hasPointerCapture(event.pointerId)) return;
      const rect = dock.getBoundingClientRect();
      const offset = name === "left" ? event.clientX - rect.left : rect.right - event.clientX;
      resizeColumn(name, offset / rect.width * 100);
    });
    divider.addEventListener("lostpointercapture", () => { divider.classList.remove("is-resizing"); save(); });
    divider.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const direction = (event.key === "ArrowRight" ? 1 : -1) * (name === "left" ? 1 : -1);
      resizeColumn(name, layout.widths[name] + direction * 2);
      save();
    });
  }

  function chooseLayout(mode) {
    $("layout-menu").open = false;
    if (mode === "standard") {
      setActive(false);
      return;
    }
    clearFocus();
    if (layout.mode !== mode) {
      layout.mode = mode;
      autoCollapsedVideo = false;
      pdfWasOpen = false;
    }
    if (!active) {
      setActive(true);
      return;
    }
    renderOrder();
    updatePdf();
    save();
  }
  $("dock-toggle").addEventListener("click", () => chooseLayout("standard"));
  $("dock-mode").addEventListener("click", () => chooseLayout("free"));
  $("dock-clear").addEventListener("click", () => {
    clearFocus();
    for (const id of panels.keys()) setHidden(id, true);
  });
  $("dock-reset").addEventListener("click", () => {
    $("layout-menu").open = false;
    clearFocus();
    const mode = layout.mode;
    layout = defaultLayout();
    layout.mode = mode;
    autoCollapsedVideo = false;
    pdfWasOpen = false;
    renderOrder();
    updatePdf();
    save();
  });
  new MutationObserver(updatePdf).observe($("pdf-panel"), { attributes: true, attributeFilter: ["hidden"] });

  window.studyDock = { get active() { return active; }, setActive, reveal, togglePanel, isVisible, focusCard, clearFocus };
  if (!localStorage.getItem("guia-dashboard-version")) {
    localStorage.setItem("guia-dashboard-version", "1");
    localStorage.setItem("guia-dock-enabled", "false");
  }
  setActive(localStorage.getItem("guia-dock-enabled") === "true");
  if (!active) { switchDrawer("lessons"); setDrawerCollapsed(true); }
  initialized = true;
})();
