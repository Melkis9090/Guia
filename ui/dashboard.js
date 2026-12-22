"use strict";

(() => {
  let week = new Date();
  let month = new Date(week.getFullYear(), week.getMonth(), 1);
  const today = () => dayKey(new Date());
  const weekday = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const dateAt = (first, offset) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + offset);
  const startOfWeek = (date) => dateAt(date, -(date.getDay() + 6) % 7);
  const dayText = (date) => date.toLocaleDateString(localStorage.getItem("guia-settings-language") === "en" ? "en-US" : "pt-BR", { day: "numeric", month: "short" });
  const openDay = (area, date) => openCalendarArea(area, date);
  function renderWeek() {
    const first = startOfWeek(week);
    const last = dateAt(first, 6);
    const label = first.getMonth() === last.getMonth()
      ? first.getDate() + " – " + dayText(last)
      : dayText(first) + " – " + dayText(last);
    $("dashboard-week-label").textContent = label + " " + last.getFullYear();
    $("dashboard-week-list").replaceChildren(...Array.from({length: 7}, (_, index) => {
      const day = dateAt(first, index);
      const key = dayKey(day);
      const tasks = tasksFor(day);
      const plans = study.plans.filter((plan) => plan.day === key);
      const lessons = (study.lessons || []).filter((lesson) => lesson.day === key);
      const names = [...tasks.map((task) => task.title), ...plans.map((plan) => folderLabel(plan.folder)), ...(lessons.length ? [lessons.length + (lessons.length === 1 ? " aula" : " aulas")] : [])];
      const item = document.createElement("button");
      const date = document.createElement("strong");
      date.textContent = day.getDate();
      const label = document.createElement("small");
      label.textContent = weekday[day.getDay()];
      const preview = document.createElement("span");
      preview.textContent = names.join(", ") || uiText("Sem planos", "No plans");
      item.title = dateLabel.format(day) + ": " + preview.textContent;
      if (key === today()) item.setAttribute("aria-current", "date");
      if ($("calendar-dialog").open && calendarArea === "chronogram" && key === dayKey(selectedDay)) item.setAttribute("aria-pressed", "true");
      item.append(date, label, preview, icon("chevron"));
      item.addEventListener("click", () => openDay("chronogram", day));
      return item;
    }));
  }
  function renderMonth() {
    $("dashboard-month-label").textContent = monthLabel.format(month);
    const grid = $("dashboard-month-grid");
    grid.replaceChildren();
    for (const name of ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]) {
      const label = document.createElement("small");
      label.textContent = name;
      grid.append(label);
    }
    for (let gap = 0; gap < month.getDay(); gap++) grid.append(document.createElement("span"));
    const total = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    for (let i = 1; i <= total; i++) {
      const date = new Date(month.getFullYear(), month.getMonth(), i);
      const key = dayKey(date);
      const item = document.createElement("button");
      item.textContent = i;
      item.title = dateLabel.format(date);
      if (key === today()) item.setAttribute("aria-current", "date");
      if ($("calendar-dialog").open && calendarArea === "calendar" && key === dayKey(selectedDay)) item.setAttribute("aria-pressed", "true");
      if (localStorage.getItem(activityPrefix + key) || study.history.some((video) => video.day === key)) item.classList.add("recorded");
      item.addEventListener("click", () => openDay("calendar", date));
      grid.append(item);
    }
  }
  function renderLibrary() {
    $("dashboard-library-empty").hidden = folders.length > 0;
    $("dashboard-import").disabled = $("add").disabled;
    $("home-add-folder").disabled = $("add").disabled;
  }
  function renderSummary() {
    const dailySeconds = (date) => Object.values(activityFor(date)).reduce((sum, item) => sum + (item.seconds || 0), 0);
    const first = startOfWeek(new Date());
    const days = Array.from({length: 7}, (_, index) => dailySeconds(dateAt(first, index)));
    $("dash-today").textContent = durationLabel(dailySeconds(new Date()));
    $("dash-week").textContent = durationLabel(days.reduce((sum, seconds) => sum + seconds, 0));
    $("dash-days").textContent = days.filter((seconds) => seconds > 0).length + "/7";
    $("dashboard-video-name").textContent = activeVideo?.name || "";
    $("player-note").disabled = !activeVideo;
    renderLibrary();
    syncReviewControls();
  }
  function renderDashboard() {
    renderWeek();
    renderMonth();
    renderSummary();
  }
  $("week-prev").onclick = () => { week = dateAt(week, -7); renderWeek(); };
  $("week-next").onclick = () => { week = dateAt(week, 7); renderWeek(); };
  $("dash-month-prev").onclick = () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderMonth(); };
  $("dash-month-next").onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderMonth(); };
  $("dashboard-add-task").onclick = () => { openDay("chronogram", week); $("task-title").focus(); };
  $("dashboard-summary-open").onclick = () => openDay("calendar", new Date());
  function toggleStudyTab(tab) {
    if (window.studyDock.active) {
      $("appearance-dialog").hidden = true;
      workspace.classList.add("courses-collapsed");
      return window.studyDock.togglePanel(tab);
    }
    if (!window.studyDock.active && workspace.dataset.tab === tab && !workspace.classList.contains("courses-collapsed")) {
      setDrawerCollapsed(true);
      return false;
    }
    setDrawerCollapsed(false, tab === "notes");
    switchDrawer(tab);
    if (tab === "materials") refreshMaterialPanel(activeVideo, false);
    return true;
  }
  $("nav-library").onclick = () => {
    if (toggleStudyTab("lessons")) showFolderPicker(!activeFolder);
  };
  $("dashboard-import").onclick = () => $("add").click();
  $("home-add-folder").onclick = () => $("add").click();
  $("home").addEventListener("click", () => {
    if (window.studyDock.active) {
      $("appearance-dialog").hidden = true;
      workspace.classList.add("courses-collapsed");
      window.studyDock.reveal("video");
      return;
    }
    setDrawerCollapsed(true);
  });
  $("nav-notes").onclick = () => toggleStudyTab("notes");
  $("nav-materials").onclick = () => toggleStudyTab("materials");
  $("empty-video-play").onclick = () => { if (window.studyDock.active) window.studyDock.reveal("lessons"); else { setDrawerCollapsed(false); switchDrawer("lessons"); } showFolderPicker(true); };
  $("dashboard-focus").onclick = () => {
    const enabled = $("dashboard-focus").getAttribute("aria-pressed") !== "true";
    $("dashboard-focus").setAttribute("aria-pressed", String(enabled));
    if (window.studyDock.active) {
      if (enabled) window.studyDock.focusCard("video"); else window.studyDock.clearFocus();
    } else {
      setDrawerCollapsed(true);
      workspace.classList.toggle("dashboard-focus", enabled);
      syncSideNavigation();
    }
  };
  const playerScreen = $("player-screen");
  const fullscreenNotes = $("fullscreen-notes-host");
  const notePanel = $("notes-panel");
  let noteAnchor = null;
  let noteWasHidden = false;
  function isPlayerFullscreen() {
    return document.fullscreenElement === playerScreen || playerScreen.classList.contains("web-fullscreen");
  }
  function showFullscreenNotes() {
    if (!noteAnchor) {
      noteAnchor = document.createComment("notes-panel-position");
      notePanel.before(noteAnchor);
      noteWasHidden = notePanel.hidden;
      fullscreenNotes.append(notePanel);
      notePanel.hidden = false;
    }
    fullscreenNotes.hidden = false;
    playerScreen.classList.add("with-notes");
  }
  function restoreFullscreenNotes(keepOpen = false) {
    if (!noteAnchor) return;
    noteAnchor.replaceWith(notePanel);
    noteAnchor = null;
    notePanel.hidden = noteWasHidden;
    fullscreenNotes.hidden = true;
    playerScreen.classList.remove("with-notes");
    if (keepOpen) {
      setDrawerCollapsed(false, true);
      switchDrawer("notes");
    }
  }
  function openNotesAtCurrentTime() {
    if (!activeVideo) return;
    if (isPlayerFullscreen()) showFullscreenNotes();
    else {
      setDrawerCollapsed(false, true);
      switchDrawer("notes");
    }
    if (!$("timestamp").disabled) $("timestamp").click();
    else $("notes").focus({ preventScroll: true });
  }
  function onPlayerFullscreenChange() {
    if (isPlayerFullscreen()) {
      if (workspace.dataset.tab === "notes" && !workspace.classList.contains("courses-collapsed")) showFullscreenNotes();
    } else restoreFullscreenNotes(true);
  }
  $("player-note").onclick = openNotesAtCurrentTime;
  $("fullscreen-notes-close").onclick = () => restoreFullscreenNotes(false);
  document.addEventListener("fullscreenchange", onPlayerFullscreenChange);
  window.addEventListener("guia-fullscreen-change", onPlayerFullscreenChange);
  document.addEventListener("keydown", (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "n") {
      event.preventDefault();
      openNotesAtCurrentTime();
    }
    if (event.key === "Escape" && playerScreen.classList.contains("web-fullscreen")) {
      playerScreen.classList.remove("web-fullscreen");
      restoreFullscreenNotes(true);
    }
  });
  window.addEventListener("resize", syncSideNavigation);
  const more = $("lesson-more");
  more.addEventListener("click", (event) => { if (event.target.closest(".lesson-more-menu button")) more.open = false; });
  document.addEventListener("click", (event) => { if (!more.contains(event.target)) more.open = false; });
  const speedMenu = $("dashboard-speed-menu");
  const speedOptions = $("dashboard-speed-options");
  const rates = [.25, .5, .75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
  function syncSpeed() {
    $("dashboard-speed-label").textContent = player.playbackRate + "x";
    for (const control of speedOptions.children) control.setAttribute("aria-pressed", String(Number(control.dataset.rate) === player.playbackRate));
  }
  for (const rate of rates) {
    const control = document.createElement("button");
    control.type = "button"; control.dataset.rate = rate; control.textContent = rate + "x";
    control.addEventListener("click", () => { artPlaybackRate = rate; player.playbackRate = rate; speedMenu.open = false; syncSpeed(); });
    speedOptions.append(control);
  }
  player.addEventListener("ratechange", syncSpeed);
  document.addEventListener("click", event => { if (!speedMenu.contains(event.target)) speedMenu.open = false; });
  speedMenu.addEventListener("keydown", event => { if (event.key === "Escape") { speedMenu.open = false; speedMenu.querySelector("summary").focus(); } });
  syncSpeed();
  const appWindow = tauri?.window?.getCurrentWindow?.();
  if (appWindow) {
    $("window-minimize").onclick = () => appWindow.minimize();
    $("window-maximize").onclick = () => appWindow.toggleMaximize();
    $("window-close").onclick = () => appWindow.close();
  }
  const translations = {pt:{layout:"Layout",theme:"Tema",advanced:"Personalização avançada",language:"Idioma",accent:"Cor de destaque",color:"Cor personalizada",font:"Fonte",installed:"Fonte instalada",size:"Tamanho do texto",density:"Espaçamento",corners:"Cantos",background:"Cor de fundo",playerColor:"Cor do player",resetBackground:"Restaurar padrão"},en:{layout:"Layout",theme:"Theme",advanced:"Advanced customization",language:"Language",accent:"Accent color",color:"Custom color",font:"Font",installed:"Installed font",size:"Text size",density:"Spacing",corners:"Corners",background:"Background color",playerColor:"Player color",resetBackground:"Restore default"}};
  const layoutSelect = $("settings-layout-select");
  const settingsLanguage = $("settings-language");
  function translateSettings() {
    const lang = localStorage.getItem("guia-settings-language") || "pt";
    settingsLanguage.value = lang;
    document.querySelectorAll("[data-i18n]").forEach((element) => { element.textContent = translations[lang][element.dataset.i18n]; });
    layoutSelect.options[0].text = lang === "en" ? "Standard" : "Padrão";
    layoutSelect.options[1].text = lang === "en" ? "Free layout" : "Modo livre";
    $("appearance-theme").options[0].text = lang === "en" ? "Light" : "Claro";
    $("appearance-theme").options[1].text = lang === "en" ? "Dark" : "Escuro";
    $("appearance-accent").options[0].text = lang === "en" ? "Blue" : "Azul";
    $("appearance-accent").options[1].text = lang === "en" ? "Green" : "Verde";
    $("appearance-accent").options[2].text = lang === "en" ? "Purple" : "Roxo";
    $("appearance-accent").options[3].text = lang === "en" ? "Teal" : "Petróleo";
    $("appearance-accent").options[4].text = lang === "en" ? "Amber" : "Âmbar";
    $("appearance-accent").options[5].text = lang === "en" ? "Custom" : "Personalizada";
    $("appearance-size").options[2].text = lang === "en" ? "Extra large" : "Extra grande";
    ["Normal", lang === "en" ? "Compact" : "Compacto", lang === "en" ? "Spacious" : "Amplo"].forEach((text,i) => $("appearance-density").options[i].text = text);
    [lang === "en" ? "Subtle" : "Discretos", lang === "en" ? "Square" : "Retos", lang === "en" ? "Rounded" : "Arredondados"].forEach((text,i) => $("appearance-corners").options[i].text = text);
    $("appearance-size").options[1].text = lang === "en" ? "Large" : "Maior";
    $("appearance-custom-font").placeholder = lang === "en" ? "E.g. Arial" : "Ex.: Arial";
    $("dock-card-menu").querySelector(".layout-menu-label").textContent = lang === "en" ? "Visible panels" : "Painéis visíveis";
    $("dock-clear").lastChild.textContent = lang === "en" ? "Hide all" : "Ocultar todos";
    $("dock-reset").lastChild.textContent = lang === "en" ? "Reset layout" : "Restaurar organização";
    $("context-title").textContent = lang === "en" && workspace.dataset.tab === "settings" ? "Settings" : workspace.dataset.tab === "settings" ? "Configurações" : $("context-title").textContent;
  }
  const drawer = $("side-drawer");
  const drawerAnchor = document.createComment("settings drawer position");
  drawer.before(drawerAnchor);
  function placeSettingsDrawer() {
    if (window.studyDock.active) workspace.append(drawer);
    else drawerAnchor.after(drawer);
  }
  new MutationObserver(placeSettingsDrawer).observe(workspace, {attributes:true, attributeFilter:["class"]});
  placeSettingsDrawer();
  layoutSelect.onchange = () => { $(layoutSelect.value === "free" ? "dock-mode" : "dock-toggle").click(); };
  settingsLanguage.onchange = () => { localStorage.setItem("guia-settings-language", settingsLanguage.value); translateSettings(); renderDashboard(); if ($("calendar-dialog").open) { renderCalendar(); renderAgenda(); } updateStudyHome(); renderMarkers(); renderReviewItems(); if ($("material-category").options.length) $("material-category").options[0].text = uiText("Pasta da aula", "Lesson folder"); };
  const themeChoice = $("appearance-theme");
  const accentChoice = $("appearance-accent");
  const fontChoice = $("appearance-font");
  const sizeChoice = $("appearance-size");
  const customColor = $("appearance-color");
  const customFont = $("appearance-custom-font");
  function applyAppearance() {
    const theme = document.documentElement.dataset.theme;
    themeChoice.value = theme;
    layoutSelect.value = window.studyDock.active ? "free" : "standard";
    translateSettings();
    const accent = localStorage.getItem("guia-accent-" + theme) || "green";
    accentChoice.value = accent;
    document.documentElement.dataset.accent = accent;
    fontChoice.value = localStorage.getItem("guia-font") || "segoe";
    sizeChoice.value = localStorage.getItem("guia-font-size") || "normal";
    document.documentElement.dataset.font = fontChoice.value;
    document.documentElement.dataset.fontSize = sizeChoice.value;
    customColor.value = localStorage.getItem("guia-custom-color") || "#194b9b";
    customFont.value = localStorage.getItem("guia-custom-font") || "";
    const palette = {blue:"#194b9b", green:"#216b4b", purple:"#7042a8", teal:"#137078", orange:"#9b5a12"};
    const background = localStorage.getItem("guia-background-" + theme);
    $("appearance-background").value = background || (theme === "dark" ? "#0c0e12" : "#f1f3f5");
    const root = document.documentElement;
    const bgVariables = ["--bg-canvas", "--canvas", "--bg-surface", "--panel", "--bg-elevated", "--field", "--hover", "--text-primary", "--text-secondary", "--text", "--muted", "--nav-muted", "--nav-ink"];
    bgVariables.forEach(name => root.style.removeProperty(name));
    if (background) {
      const channels = background.match(/[a-f\d]{2}/gi).map(v => parseInt(v,16));
      const light = channels.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum,v,i) => sum + v * [0.2126,0.7152,0.0722][i],0) > .179;
      const ink = light ? "#101820" : "#ffffff";
      const muted = light ? "#3f4b58" : "#d1d7df";
      const mix = light ? "#000000" : "#ffffff";
      for (const name of ["--bg-canvas", "--canvas"]) root.style.setProperty(name, background);
      for (const name of ["--bg-surface", "--panel"]) root.style.setProperty(name, `color-mix(in srgb, ${background} 95%, ${mix})`);
      for (const name of ["--bg-elevated", "--field"]) root.style.setProperty(name, `color-mix(in srgb, ${background} 87%, ${mix})`);
      root.style.setProperty("--hover", `color-mix(in srgb, ${background} 80%, ${mix})`);
      for (const name of ["--text-primary", "--text", "--nav-ink"]) root.style.setProperty(name, ink);
      for (const name of ["--text-secondary", "--muted", "--nav-muted"]) root.style.setProperty(name, muted);
    }
    const color = palette[accent] || customColor.value;
    const rgb = color.match(/[a-f\d]{2}/gi).map(part => parseInt(part,16));
    const luminance = rgb.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum,v,i) => sum + v * [0.2126,0.7152,0.0722][i],0);
    document.documentElement.style.setProperty("--custom-accent", color);
    document.documentElement.style.setProperty("--accent-contrast", luminance > .179 ? "#111827" : "#ffffff");
    $("appearance-density").value = localStorage.getItem("guia-density") || "normal";
    $("appearance-corners").value = localStorage.getItem("guia-corners") || "4";
    document.documentElement.dataset.density = $("appearance-density").value;
    document.documentElement.style.setProperty("--user-radius", $("appearance-corners").value + "px");
    const savedPlayerColor = localStorage.getItem("guia-player-color");
    document.documentElement.dataset.playerCustom = String(!!savedPlayerColor);
    const playerColor = savedPlayerColor || color;
    $("appearance-player-color").value = playerColor;
    document.documentElement.style.setProperty("--player-accent", playerColor);
    art.template.$player.style.setProperty("--art-theme", playerColor);
    document.documentElement.style.fontFamily = customFont.value ? '"' + customFont.value.replace(/["\\]/g, "") + '", sans-serif' : "";
  }
  $("appearance-open").onclick = () => { applyAppearance(); if (workspace.dataset.tab === "settings" && !workspace.classList.contains("courses-collapsed")) { if (window.studyDock.active) workspace.classList.add("courses-collapsed"); else setDrawerCollapsed(true); } else { setDrawerCollapsed(false); switchDrawer("settings"); translateSettings(); } };
  themeChoice.onchange = () => { setTheme(themeChoice.value); applyAppearance(); };
  accentChoice.onchange = () => { localStorage.setItem("guia-accent-" + document.documentElement.dataset.theme, accentChoice.value); applyAppearance(); };
  customColor.oninput = () => { localStorage.setItem("guia-custom-color", customColor.value); localStorage.setItem("guia-accent-" + document.documentElement.dataset.theme, "custom"); applyAppearance(); };
  $("appearance-player-color").oninput = () => { localStorage.setItem("guia-player-color", $("appearance-player-color").value); applyAppearance(); };
  $("appearance-player-reset").onclick = () => { localStorage.removeItem("guia-player-color"); applyAppearance(); };
  $("appearance-background").oninput = () => { localStorage.setItem("guia-background-" + document.documentElement.dataset.theme, $("appearance-background").value); applyAppearance(); };
  $("appearance-background-reset").onclick = () => { localStorage.removeItem("guia-background-" + document.documentElement.dataset.theme); applyAppearance(); };
  $("appearance-density").onchange = () => { localStorage.setItem("guia-density", $("appearance-density").value); applyAppearance(); };
  $("appearance-corners").onchange = () => { localStorage.setItem("guia-corners", $("appearance-corners").value); applyAppearance(); };
  customFont.onchange = () => { localStorage.setItem("guia-custom-font", customFont.value.trim()); applyAppearance(); };
  fontChoice.onchange = () => { localStorage.removeItem("guia-custom-font"); localStorage.setItem("guia-font", fontChoice.value); applyAppearance(); };
  sizeChoice.onchange = () => { localStorage.setItem("guia-font-size", sizeChoice.value); applyAppearance(); };
  applyAppearance();
  const search = $("global-search");
  const results = $("global-results");
  search.addEventListener("input", () => {
    const query = search.value.trim().toLocaleLowerCase("pt-BR");
    results.replaceChildren();
    results.hidden = !query;
    if (!query) return;
    for (const video of videos.filter((item) => (item.name + " " + (item.notes || "")).toLocaleLowerCase("pt-BR").includes(query)).slice(0, 15)) {
      const result = button(video.name, "play");
      result.textContent = video.name;
      result.onclick = () => { jumpToLesson(video, null); search.value = ""; results.hidden = true; setDrawerCollapsed(true); };
      results.append(result);
    }
    if (!results.childElementCount) results.textContent = "Nenhum vídeo ou anotação encontrada.";
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); search.focus(); }
    if (event.key === "Escape") results.hidden = true;
  });
  document.addEventListener("click", (event) => { if (!event.target.closest(".global-search")) results.hidden = true; });
  new MutationObserver(renderDashboard).observe($("calendar-grid"), {childList: true});
  new MutationObserver(renderDashboard).observe($("calendar-dialog"), {attributes: true, attributeFilter: ["open"]});
  new MutationObserver(renderSummary).observe($("file-name"), {childList: true});
  new MutationObserver(renderLibrary).observe($("folders"), {childList: true});
  new MutationObserver(renderLibrary).observe($("add"), {attributes: true, attributeFilter: ["disabled"]});
  player.addEventListener("loadeddata", renderSummary);
  for (const area of Object.keys(dashboardCalendarCards)) {
    setSidePanelVisible(area, localStorage.getItem("guia-show-" + area) !== "false");
  }
  renderDashboard();
  const refresh = () => { if (connected) refreshCalendar().catch(() => {}); };
  setInterval(() => { renderSummary(); renderMonth(); }, 10000);
  setInterval(refresh, 30000);
  const initial = setInterval(() => { if (connected) { clearInterval(initial); refresh(); renderReview().catch(() => {}); } }, 300);
})();
