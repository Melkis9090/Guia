"use strict";

const $ = (id) => document.getElementById(id);
const tauri = window.__TAURI__;
const collator = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
const requests = new Map();
const saving = new Set();
let sequence = 0;
let folders = [];
let videos = [];
let activeFolder = "";
let onStudyHome = true;
let activeVideo = null;
let visibleVideos = [];
let hideWatched = false;
let playerVideo = null;
let lastSavedSecond = -1;
let autoPlayNext = null;
const player = $("player");
const workspace = document.querySelector(".workspace");
const drawerTabs = { lessons: "course-browser", notes: "notes-panel", materials: "materials-dialog", review: "review-panel", settings: "appearance-dialog" };
function syncDrawerNavigation() {
  const visible = !workspace.classList.contains("courses-collapsed") && !window.studyDock?.active;
  for (const [id, tab] of [["nav-library", "lessons"], ["nav-notes", "notes"], ["nav-materials", "materials"], ["reviews", "review"]]) {
    $(id).setAttribute("aria-pressed", String(window.studyDock?.active ? window.studyDock.isVisible(tab) : visible && workspace.dataset.tab === tab));
  }
}
function switchDrawer(tab) {
  workspace.dataset.tab = tab;
  syncDrawerNavigation();
  if (window.studyDock?.active) {
    $("appearance-dialog").hidden = tab !== "settings";
    if (tab === "settings") {
      $("context-title").textContent = "Configurações";
      $("context-icon").replaceChildren(icon("settings-gear"));
    } else {
      window.studyDock.reveal(tab);
    }
    return;
  }
  for (const [key, panel] of Object.entries(drawerTabs)) {
    $(panel).hidden = key !== tab;
  }
  $("context-title").textContent = { lessons: "Aulas", notes: "Anotações", materials: "Materiais", review: "Revisões", settings: "Configurações" }[tab];
  $("context-icon").replaceChildren(icon({ lessons: "library", notes: "edit", materials: "folder", review: "review", settings: "settings-gear" }[tab]));
  if (tab !== "notes") expandNotes(false);
  setLessonListExpanded(tab === "lessons");
}
function setLessonListExpanded(expanded) {
  $("course-browser").classList.toggle("list-collapsed", !expanded);
  const control = $("lesson-list-toggle");
  control.setAttribute("aria-expanded", String(expanded));
  const label = expanded ? "Recolher lista de aulas" : "Mostrar lista de aulas";
  control.title = label;
  control.setAttribute("aria-label", label);
  if (expanded) requestAnimationFrame(() => {
    $("videos").querySelector('.item[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}
function setDrawerCollapsed(collapsed, keepFocus = false) {
  if (!collapsed && !keepFocus && workspace.classList.contains("dashboard-focus")) {
    workspace.classList.remove("dashboard-focus");
    $("dashboard-focus").setAttribute("aria-pressed", "false");
  }
  if (collapsed && window.studyDock?.active && workspace.dataset.tab !== "settings") window.studyDock.setActive(false);
  workspace.classList.toggle("courses-collapsed", collapsed);
  if (collapsed) { showFolderPicker(false); expandNotes(false); }
  syncDrawerNavigation();
  if (typeof syncSideNavigation === "function") syncSideNavigation();
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("guia-theme", theme);

}

const autoNextControl = $("auto-next");
autoNextControl.checked = localStorage.getItem("auto-next") === "true";
autoNextControl.addEventListener("change", () => {
  localStorage.setItem("auto-next", String(autoNextControl.checked));
});
let order = localStorage.getItem("video-order") || "name";
let connected = false;
let busy = false;

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "./icons.svg#" + name);
  svg.append(use);
  return svg;
}

for (const element of document.querySelectorAll("[data-icon]")) element.prepend(icon(element.dataset.icon));
setTheme(localStorage.getItem("guia-theme") === "dark" ? "dark" : "light");
$("materials-back").addEventListener("click", () => { if (window.studyDock?.active) switchDrawer("notes"); else setDrawerCollapsed(true); });
$("lesson-list-toggle").addEventListener("click", () => {
  const expanded = $("lesson-list-toggle").getAttribute("aria-expanded") !== "true";
  setLessonListExpanded(expanded);
});
setLessonListExpanded(false);
$("lesson-search").addEventListener("input", () => render());
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
    event.preventDefault();
    setDrawerCollapsed(!workspace.classList.contains("courses-collapsed"));
  }
});

function call(command, data = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      requests.delete(id);
      reject("A biblioteca demorou para responder. Feche e abra o aplicativo.");
    }, command === "scan" ? 120000 : 15000);
    requests.set(id, { resolve, reject, timer });
    tauri.core.invoke("send", { message: { id, command, data } }).catch((error) => {
      requests.delete(id);
      clearTimeout(timer);
      reject(error);
    });
  });
}

function status(text = "", error = false) {
  $("feedback").textContent = text;
  $("feedback").classList.toggle("error", error);
}

function button(label, glyph) {
  const element = document.createElement("button");
  element.type = "button";
  element.title = label;
  element.setAttribute("aria-label", label);
  if (glyph) element.append(icon(glyph));
  return element;
}

function updateControls() {
  $("add").disabled = !connected || busy;
  $("refresh").disabled = $("remove").disabled = !activeFolder || !connected || busy;
  $("rename-folder").disabled = !activeFolder || !connected || busy;
}

const expandedFolders = new Set();

const panelStack = [];

function openPanel(id) {
  const panel = $(id);
  if (panel.open) return;
  if (id === "materials-dialog") player.pause();
  panelStack.push(panel);
  if (["rename-dialog", "material-organize-dialog", "material-remove-dialog", "appearance-dialog"].includes(id)) panel.showModal();
  else panel.show();
}
for (const panel of document.querySelectorAll("dialog")) {
  panel.addEventListener("close", () => {
    const index = panelStack.indexOf(panel);
    if (index >= 0) panelStack.splice(index, 1);
  });
}
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || [...document.querySelectorAll("details[open]")].some(
    (item) => ["sort-menu", "library-menu"].includes(item.id)
  )) return;
  const panel = panelStack.findLast((item) => item.open);
  if (!panel) return;
  event.preventDefault();
  panel.close();
});

function showFolderPicker(show) {
  if (show) { setDrawerCollapsed(false); switchDrawer("lessons"); }
  $("course-panel").hidden = !show;
  $("active-course-name").setAttribute("aria-expanded", String(show));
}

$("active-course-name").addEventListener("click", () => {
  showFolderPicker($("course-panel").hidden);
});
$("course-panel").addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  showFolderPicker(false);
  $("active-course-name").focus();
});

function renderFolders() {
  const groups = new Map(folders.map((folder) => [folder.id, new Map()]));
  for (const video of videos) {
    for (const folder of video.folders) {
      const modules = groups.get(folder);
      if (!modules) continue;
      const name = moduleName(video, folder);
      const count = modules.get(name) || { seen: 0, total: 0 };
      count.total++;
      count.seen += Number(!!video.watched);
      modules.set(name, count);
    }
  }

  const sorted = [...folders].sort((a, b) =>
    collator.compare(folderLabel(a.id), folderLabel(b.id)) || collator.compare(a.path, b.path)
  );
  $("folders-empty").hidden = !!sorted.length;
  $("folders").replaceChildren(...sorted.map((folder) => {
    const name = folderLabel(folder.id);
    const item = button(name, "folder");
    const text = document.createElement("span");
    text.className = "folder-name";
    text.textContent = name;
    item.append(text);
    item.className = "item folder-row";
    item.title = folder.path || name;
    item.setAttribute("aria-current", String(activeFolder === folder.id));
    item.addEventListener("click", () => {
      activeFolder = folder.id;
      onStudyHome = false;
      render();
      showFolderPicker(false);
      $("active-course-name").focus();
    });
    const group = document.createElement("div");
    group.className = "course-folder";
    const modules = groups.get(folder.id);
    const counts = [...modules.values()];
    const seen = counts.reduce((sum, count) => sum + count.seen, 0);
    const total = counts.reduce((sum, count) => sum + count.total, 0);
    item.append(folderCount(seen, total));
    const row = document.createElement("div");
    row.className = "course-folder-bar";
    const expanded = expandedFolders.has(folder.id);
    const expand = button((expanded ? "Recolher módulos de " : "Expandir módulos de ") + name, "chevron");
    expand.className = "icon-button module-expand";
    expand.setAttribute("aria-expanded", String(expanded));
    expand.addEventListener("click", () => {
      if (expanded) expandedFolders.delete(folder.id);
      else expandedFolders.add(folder.id);
      renderFolders();
      [...$("folders").querySelectorAll(".module-expand")].find((control) => control.dataset.folder === folder.id)?.focus();
    });
    expand.dataset.folder = folder.id;
    if ([...modules.keys()].some((moduleName) => moduleName !== "Aulas gerais")) row.append(expand);
    row.append(item);
    const actions = document.createElement("details");
    actions.className = "folder-actions";
    const trigger = document.createElement("summary");
    trigger.className = "icon-button";
    trigger.title = "Opções de " + name;
    trigger.setAttribute("aria-label", trigger.title);
    trigger.append(icon("more"));
    const menu = document.createElement("div");
    menu.className = "menu folder-actions-menu";
    const rename = button("Renomear " + name, "edit");
    rename.append("Renomear");
    rename.addEventListener("click", () => { actions.open = false; openRename("folder", folder.id, name); });
    const remove = button("Remover " + name + " da biblioteca", "remove");
    remove.append("Remover da biblioteca");
    remove.addEventListener("click", async () => {
      actions.open = false;
      try {
        await call("remove_folder", { folder: folder.id });
        await reload(activeFolder === folder.id ? "" : activeFolder);
        status("Pasta removida da biblioteca.");
      } catch (error) { status(error, true); }
    });
    rename.disabled = remove.disabled = !connected || busy;
    const refresh = button("Atualizar " + name, "refresh");
    refresh.append("Atualizar pasta");
    refresh.disabled = !connected || busy;
    refresh.addEventListener("click", () => { actions.open = false; scan(folder.path); });
    menu.append(refresh, rename, remove);
    actions.append(trigger, menu);
    row.append(actions);
    group.append(row);
    if (!expanded) return group;
    const ordered = [...modules.entries()].sort(([first], [second]) => {
      if (first === "Aulas gerais") return -1;
      if (second === "Aulas gerais") return 1;
      return collator.compare(first, second);
    });
    for (const [module, count] of ordered) {
      const child = button(module, "folder");
      child.className = "item module-link";
      const label = document.createElement("span");
      label.className = "folder-name";
      label.textContent = module;
      child.append(label, folderCount(count.seen, count.total));
      child.addEventListener("click", () => {
        activeFolder = folder.id;
        onStudyHome = false;
        render();
        const destination = [...$("videos").querySelectorAll(".module-section")].find(
          (section) => section.dataset.module === module
        );
        if (!destination) return;
        showFolderPicker(false);
        destination.open = true;
        destination.scrollIntoView({ block: "nearest" });
        destination.querySelector("summary").focus({ preventScroll: true });
      });
      group.append(child);
    }
    return group;
  }));
}

function folderCount(seen, total) {
  const count = document.createElement("span");
  count.className = "folder-count";
  count.textContent = `${seen}/${total}`;
  count.title = `${seen} de ${total} aulas concluídas`;
  return count;
}

function compareVideos(a, b) {
  const byName = collator.compare(a.name, b.name) || collator.compare(a.path, b.path);
  if (order === "newest") return b.modified - a.modified || byName;
  if (order === "oldest") return a.modified - b.modified || byName;
  return order === "name-desc" ? -byName : byName;
}

function updateStudyHome() {
  const last = JSON.parse(localStorage.getItem("last-study") || "null");
  const recentPdf = JSON.parse(localStorage.getItem("last-pdf") || "null");
  const lesson = videos.find((item) => item.id === last?.id);
  const pdfLesson = videos.find((item) => item.id === recentPdf?.id);
  $("resume-lesson").hidden = !lesson;
  $("resume-pdf").hidden = !pdfLesson;
  if (lesson) $("resume-lesson").querySelector("span").textContent = (localStorage.getItem("guia-settings-language") === "en" ? "Continue lesson · " : "Continuar aula · ") + lesson.name;
  if (pdfLesson) $("resume-pdf").querySelector("span").textContent = (localStorage.getItem("guia-settings-language") === "en" ? "Resume PDF · " : "Retomar PDF · ") + recentPdf.name.split("/").at(-1);
  $("empty-video-play").hidden = !folders.length;
  $("study-home-hint").textContent = folders.length
    ? "Escolha uma aula da sua biblioteca ou continue de onde parou."
    : "Adicione uma pasta com suas aulas para começar.";
}

$("home").addEventListener("click", () => {
  $("calendar-dialog").close();
  window.dispatchEvent(new Event("close-course-pdf"));
  showFolderPicker(false);
  activeFolder = "";
  onStudyHome = true;
  render();
  showFolderPicker(false);
});
$("resume-lesson").addEventListener("click", () => $("continue").click());
$("resume-pdf").addEventListener("click", () => {
  const recent = JSON.parse(localStorage.getItem("last-pdf") || "null");
  const video = videos.find((item) => item.id === recent?.id);
  if (!video) return;
  jumpToLesson(video, null);
  window.dispatchEvent(new CustomEvent("open-course-pdf", { detail: recent }));
});

function render() {
  renderFolders();
  updateControls();
  if (activeFolder) localStorage.setItem("last-course-folder", activeFolder);
  $("active-course-label").textContent = activeFolder ? folderLabel(activeFolder) : "Escolher pasta";
  $("breadcrumb-course").textContent = activeFolder ? folderLabel(activeFolder) : "Guia";
  const collection = courseVideos(activeFolder);
  const watched = collection.filter((video) => video.watched).length;
  const total = collection.length;
  $("count").textContent = `${watched} / ${total}`;
  $("lesson-tab-count").textContent = total ? `(${total})` : "";
  $("meter").max = total || 1;
  $("meter").value = watched;
  $("percent").hidden = !activeFolder;
  $("percent").textContent = `${total ? Math.round(watched * 100 / total) : 0}%`;

  const filter = $("hide-watched");
  filter.disabled = onStudyHome || !total;
  filter.setAttribute("aria-pressed", String(hideWatched));
  filter.title = hideWatched ? "Mostrar aulas vistas" : "Ocultar aulas vistas";
  $("all-watched").hidden = !(hideWatched && total && watched === total);
  $("study-home").hidden = !onStudyHome;
  document.querySelector(".dashboard-video > header h2").textContent = onStudyHome ? "Início" : "Vídeo";
  $("home").setAttribute("aria-pressed", String(onStudyHome));
  $("continue").setAttribute("aria-current", String(!onStudyHome && !!total));
  if (onStudyHome) {
    showVideo(null);
    $("videos").hidden = $("empty").hidden = true;
    updateStudyHome();
    return;
  }
  const visible = collection.map((video, index) => ({ video, index }));
  visibleVideos = visible.map(({ video }) => video);
  showVideo(visible.find(({ video }) => video.id === activeVideo?.id)?.video || visible[0]?.video);
  const query = "";
  const rows = visible.filter(({ video }) => (!hideWatched || !video.watched) &&
    (!query || (video.name + " " + video.path).toLocaleLowerCase("pt-BR").includes(query)));
  $("videos").hidden = !rows.length;
  $("empty").hidden = !!rows.length;
  renderCourseRows(collection, rows);
}

$("hide-watched").addEventListener("click", () => {
  hideWatched = !hideWatched;
  localStorage.setItem("hide-watched", String(hideWatched));
  render();
});

function paintWatch(control, watched) {
  const label = watched ? "Desmarcar visto" : "Marcar como visto";
  const pressed = String(!!watched);
  if (control.getAttribute("aria-pressed") !== pressed || !control.firstChild) {
    const glyph = control.classList.contains("lesson-watch") ? (watched ? "lesson-check" : "lesson-pending") : (watched ? "completed-square" : "pending-square");
    control.replaceChildren(icon(glyph));
  }
  control.setAttribute("aria-pressed", pressed);
  control.setAttribute("aria-label", label);
  control.title = label;
}

function watchProgressKey(id) {
  return "watch-progress:" + id;
}

function mergeWatchedRanges(ranges, duration = Infinity) {
  const sorted = ranges.filter((range) => Array.isArray(range) && range.length === 2 &&
    range.every(Number.isFinite) && range[1] > range[0])
    .map(([start, end]) => [Math.max(0, start), Math.min(duration, end)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const range of sorted) {
    const previous = merged.at(-1);
    if (previous && range[0] <= previous[1] + .05) previous[1] = Math.max(previous[1], range[1]);
    else merged.push(range);
  }
  return merged;
}

function readWatchProgress(video) {
  try {
    const saved = JSON.parse(localStorage.getItem(watchProgressKey(video.id)) || "null");
    if (saved && Array.isArray(saved.ranges)) {
      const duration = Number(saved.duration);
      return { duration: Number.isFinite(duration) && duration > 0 ? duration : 0, ranges: mergeWatchedRanges(saved.ranges) };
    }
  } catch { /* Fall back to the existing resume position. */ }
  const position = Number(localStorage.getItem("position:" + video.id));
  const duration = Number(localStorage.getItem(durationKey(video)));
  return {
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    ranges: Number.isFinite(position) && position > 0 ? [[0, position]] : [],
  };
}

function watchedPercent(video) {
  if (video.watched) return 100;
  const progress = readWatchProgress(video);
  const duration = progress.duration || Number(localStorage.getItem(durationKey(video)));
  if (!Number.isFinite(duration) || duration <= 0) return progress.ranges.length ? null : 0;
  const seconds = mergeWatchedRanges(progress.ranges, duration).reduce((total, [start, end]) => total + end - start, 0);
  return Math.min(100, Math.max(0, Math.floor(seconds / duration * 100)));
}

function paintLessonProgress(item, video) {
  const percentage = watchedPercent(video);
  const completion = item.querySelector(".lesson-completion");
  if (!completion) return;
  const label = percentage === null ? "—" : percentage + "%";
  completion.querySelector(".lesson-percent").textContent = label;
  completion.dataset.watched = String(percentage === 100);
  completion.dataset.progress = percentage === null ? "unknown" : String(percentage);
  const row = item.closest(".video-line");
  if (row) {
    row.style.setProperty("--lesson-progress", (percentage ?? 0) + "%");
  }
  completion.title = percentage === null ? "Duração indisponível" : percentage + "% assistido";
  item.setAttribute("aria-label", video.name + ", " + completion.title);
}

function refreshLessonProgress(video) {
  const item = [...$("videos").querySelectorAll(".item[data-video]")].find((candidate) => candidate.dataset.video === video.id);
  if (item) paintLessonProgress(item, video);
}

function rememberWatchedPlayback(video) {
  const duration = player.duration;
  if (!video || !Number.isFinite(duration) || duration <= 0) return;
  const previous = readWatchProgress(video);
  const ranges = [...previous.ranges];
  for (let index = 0; index < player.played.length; index++) {
    ranges.push([player.played.start(index), player.played.end(index)]);
  }
  const data = JSON.stringify({ duration, ranges: mergeWatchedRanges(ranges, duration) });
  const key = watchProgressKey(video.id);
  if (localStorage.getItem(key) !== data) localStorage.setItem(key, data);
  refreshLessonProgress(video);
}

function videoRow(video, index) {
  const row = document.createElement("div");
  row.className = "video-line";
  const item = button(video.name);
  item.className = "item";
  item.dataset.video = video.id;
  item.setAttribute("aria-current", String(video.id === activeVideo?.id));
  const number = document.createElement("span");
  number.className = "item-index";
  number.textContent = index + 1;
  const text = document.createElement("span");
  text.className = "lesson-name";
  text.textContent = video.name;
  const completion = document.createElement("span");
  completion.className = "lesson-completion";
  const percent = document.createElement("span");
  percent.className = "lesson-percent";
  completion.append(percent);
  item.prepend(number);
  const videoIcon = icon("lesson-video");
  videoIcon.classList.add("lesson-video-icon");
  item.append(videoIcon, text, completion);
  item.addEventListener("click", () => selectVideo(video));
  item.addEventListener("dblclick", () => { if (playerVideo?.id === video.id) player.play().catch(() => {}); });
  const check = button("Marcar como visto");
  check.className = "icon-button watch-toggle lesson-watch";
  paintWatch(check, video.watched);
  check.addEventListener("click", () => toggle(video));
  row.append(item, check);
  paintLessonProgress(item, video);
  return row;
}

function selectVideo(video) {
  showVideo(video);
  for (const item of $("videos").querySelectorAll(".item")) {
    const current = item.dataset.video === video.id;
    item.setAttribute("aria-current", String(current));
    if (current) {
      const module = item.closest("details");
      if (module) module.open = true;
    }
  }
  const currentItem = $("videos").querySelector('.item[aria-current="true"]');
  if (!$("course-browser").classList.contains("list-collapsed")) {
    currentItem?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function showVideo(video) {
  const changed = video?.id !== activeVideo?.id;
  activeVideo = video || null;
  $("detail").hidden = !video;
  if (!video && !window.studyDock?.active && $("dashboard-focus").getAttribute("aria-pressed") === "true") $("dashboard-focus").click();
  $("dashboard-focus").hidden = !video;
  $("notes").disabled = !video;
  $("notes-add-image").disabled = !video;
  window.dispatchEvent(new Event("guia-notes-video-change"));
  for (const control of document.querySelectorAll("[data-markdown]")) control.disabled = !video;
  if (!video) {
    $("file-name").textContent = "";
    $("notes").value = "";
    $("timestamp").disabled = true;
    $("markers").hidden = true;
    $("markers-panel").hidden = true;
  }
  $("rename-video").disabled = !video || !connected || busy;
  if (changed) {
    if (autoPlayNext !== video?.id) autoPlayNext = null;
    loadPlayer(video);
    refreshMaterialPreview(video);
    if (window.studyDock?.active) refreshMaterialPanel(video, false);
    else if (workspace.dataset.tab === "materials" && video) $("materials").click();
    else if (workspace.dataset.tab === "materials" && !video) $("materials-list").replaceChildren();
  }
  const index = visibleVideos.findIndex((item) => item.id === video?.id);
  $("lesson-list-position").textContent = index >= 0 ? `${index + 1}/${visibleVideos.length} ${localStorage.getItem("guia-settings-language") === "en" ? "lessons" : "aulas"}` : "";
  $("previous").disabled = index < 1;
  $("next").disabled = index < 0 || index + 1 >= visibleVideos.length;
  if (!video) return;
  $("file-name").textContent = video.name;
  $("file-name").title = video.path;
  paintWatch($("watch"), video.watched);
  if (changed) {
    $("notes").value = window.prepareNoteEditor ? window.prepareNoteEditor(video.notes || "") : (video.notes || "");
    renderMarkers();
  }
}

function rememberPosition(force = false) {
  if (!playerVideo || player.readyState < 1 || player.ended) return;
  const seconds = Math.floor(player.currentTime);
  if (!force && lastSavedSecond >= 0 && Math.abs(seconds - lastSavedSecond) < 3) return;
  lastSavedSecond = seconds;
  rememberWatchedPlayback(playerVideo);
  localStorage.setItem("position:" + playerVideo.id, String(seconds));
}

function loadPlayer(video) {
  rememberPosition(true);
  playerVideo = video || null;
  lastSavedSecond = -1;
  $("player-error").hidden = true;
  if (video && tauri) player.src = tauri.core.convertFileSrc(video.path);
  else player.removeAttribute("src");
  player.load();
}

player.addEventListener("loadedmetadata", () => {
  if (!playerVideo) return;
  rememberWatchedPlayback(playerVideo);
  const saved = Number(localStorage.getItem("position:" + playerVideo.id));
  if (saved > 0 && saved < player.duration - 1) player.currentTime = saved;
  player.playbackRate = artPlaybackRate;
  if (autoPlayNext === playerVideo.id) {
    autoPlayNext = null;
    player.play().catch(() => status("O próximo vídeo está pronto. Pressione reproduzir.", true));
  }
});
player.addEventListener("timeupdate", () => rememberPosition());
player.addEventListener("pause", () => rememberPosition(true));
player.addEventListener("seeked", () => rememberPosition(true));
window.addEventListener("pagehide", () => rememberPosition(true));
player.addEventListener("error", () => {
  $("player-error").hidden = !playerVideo;
});
function playNextVideo() {
  const index = visibleVideos.findIndex((video) => video.id === playerVideo?.id);
  if (!autoNextControl.checked || index < 0 || index >= visibleVideos.length - 1) return;
  const nextVideo = visibleVideos[index + 1];
  autoPlayNext = nextVideo.id;
  selectVideo(nextVideo);
}

function handleVideoEnded() {
  if (!playerVideo) return;
  rememberWatchedPlayback(playerVideo);
  localStorage.removeItem("position:" + playerVideo.id);
  if (!playerVideo.watched) toggle(playerVideo);
  playNextVideo();
}
player.addEventListener("ended", handleVideoEnded);


for (const [id, step] of [["previous", -1], ["next", 1]]) {
  $(id).addEventListener("click", () => {
    const index = visibleVideos.findIndex((video) => video.id === activeVideo?.id);
    const target = visibleVideos[index + step];
    if (index >= 0 && target) selectVideo(target);
  });
}

async function reload(folder, restoreCourse = false) {
  const db = await call("list");
  folders = db.folders;
  videos = db.videos;
  if (folder !== undefined) {
    activeFolder = folder;
    onStudyHome = !folder;
    showFolderPicker(onStudyHome);
  } else if (restoreCourse) {
    const previous = localStorage.getItem("last-course-folder");
    activeFolder = folders.find((item) => item.id === previous)?.id ||
      (folders.length === 1 ? folders[0].id : "");
    onStudyHome = !activeFolder;
    showFolderPicker(onStudyHome);
  }
  if (activeFolder && !folders.some((item) => item.id === activeFolder)) {
    activeFolder = "";
    onStudyHome = true;
  }
  if (restoreCourse && activeFolder) {
    const last = JSON.parse(localStorage.getItem("last-study") || "null");
    const recent = videos.find((video) => video.id === last?.id && video.folders.includes(activeFolder));
    if (recent) {
      const collection = courseVideos(activeFolder);
      const index = collection.indexOf(recent);
      const target = recent.watched ? collection.slice(index + 1).find((video) => !video.watched) || recent : recent;
      render();
      selectVideo(target);
      return;
    }
  }
  render();
}

async function scan(path) {
  busy = true;
  updateControls();
  status("Lendo a pasta…");
  try {
    const result = await call("scan", { path });
    await reload(result.folder);
    status(result.count ? "" : "Nenhum vídeo encontrado nesta pasta.");
  } catch (error) {
    status(error, true);
  } finally {
    busy = false;
    updateControls();
  }
}

async function addFolder() {
  try {
    const path = await tauri.core.invoke("plugin:dialog|open", { options: { directory: true, multiple: false, title: uiText("Importar pasta de vídeos", "Import video folder") } });
    if (path) await scan(path);
  } catch (error) {
    status(error, true);
  }
}

async function toggle(video) {
  if (!video || saving.has(video.id)) return;
  saving.add(video.id);
  try {
    await call("save", { id: video.id, watched: !video.watched });
    video.watched = !video.watched;
    render();
  } catch (error) {
    status(error, true);
  } finally {
    saving.delete(video.id);
  }
}

function openVideo(video, folder = false) {
  if (!video) return;
  const index = visibleVideos.findIndex((item) => item.id === video.id);
  const queue = folder || index < 0 ? [] : visibleVideos.slice(index).map((item) => item.id);
  call("open", { id: video.id, folder, queue })
    .then(() => { if (!folder) player.pause(); })
    .catch((error) => status(error, true));
}

$("drawer-close").addEventListener("click", () => setDrawerCollapsed(true));

$("add").addEventListener("click", addFolder);
$("refresh").addEventListener("click", () => {
  const folder = folders.find((item) => item.id === activeFolder);
  if (folder) scan(folder.path);
});
$("remove").addEventListener("click", async () => {
  if (!activeFolder) return;
  try {
    await call("remove_folder", { folder: activeFolder });
    await reload("");
  } catch (error) {
    status(error, true);
  }
});
$("play").addEventListener("click", () => openVideo(activeVideo));
$("reveal").addEventListener("click", () => openVideo(activeVideo, true));
$("watch").addEventListener("click", () => toggle(activeVideo));
$("notes").addEventListener("input", () => {
  if (!activeVideo) return;
  activeVideo.notes = window.serializeNoteContent ? window.serializeNoteContent($("notes").value) : $("notes").value;
  call("save", { id: activeVideo.id, notes: activeVideo.notes }).catch((error) => status(error, true));
});

for (const item of document.querySelectorAll('[name="sort"]')) {
  item.checked = item.value === order;
  item.addEventListener("change", () => {
    order = item.value;
    localStorage.setItem("video-order", order);
    $("sort-menu").open = false;
    render();
    $("sort-menu").querySelector("summary").focus();
  });
}
for (const id of ["sort-menu", "library-menu"]) {
  const menu = $(id);
  document.addEventListener("click", (event) => {
    if (!event.composedPath().includes(menu) || event.target.closest(".menu button")) menu.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menu.open) return;
    menu.open = false;
    menu.querySelector("summary").focus();
  });
}


async function boot() {
  if (!tauri) return;
  let failure = "";
  await tauri.event.listen("worker-message", ({ payload: { event, data } }) => {
    if (event === "fatal") {
      failure = data;
      status(data, true);
    }
    if (event === "ready") {
      connected = true;
      reload(undefined, true).catch((error) => status(error, true));
    }
    if (event !== "response") return;
    const request = requests.get(data.id);
    if (!request) return;
    requests.delete(data.id);
    clearTimeout(request.timer);
    if (data.error) request.reject(data.error);
    else request.resolve(data.value);
  });
  await tauri.event.listen("worker-disconnected", () => {
    connected = false;
    updateControls();
    for (const request of requests.values()) {
      clearTimeout(request.timer);
      request.reject("A biblioteca foi desconectada.");
    }
    requests.clear();
    status(failure || "A biblioteca foi desconectada. Reabra o Guia.", true);
  });
  await tauri.core.invoke("boot");
}
boot().catch((error) => status(error, true));

function expandNotes(expanded) {
  if (window.studyDock?.active) {
    if (expanded) window.studyDock.focusCard("notes");
    else window.studyDock.clearFocus();
    return;
  }
  workspace.classList.toggle("notes-expanded", expanded);
  const control = $("notes-expand");
  const label = expanded ? "Mostrar vídeo" : "Ampliar anotações";
  control.setAttribute("aria-pressed", String(expanded));
  control.setAttribute("aria-label", label);
  control.title = label;
  control.replaceChildren(icon(expanded ? "restore" : "fullscreen"));
  if (expanded) $("notes").focus({ preventScroll: true });
}
$("notes-expand").addEventListener("click", () => expandNotes(!workspace.classList.contains("notes-expanded")));
