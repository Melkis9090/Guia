"use strict";

let pendingReviewSeek = null;
let plannerRun = 0;
const collapsedModules = new Set();

function moduleName(video, folder) {
  const relative = video.id.slice(folder.endsWith("\\") ? folder.length : folder.length + 1);
  if (!/[\\/]/.test(relative)) return "Aulas gerais";
  const root = folders.find((item) => item.id === folder)?.path || folder;
  const display = video.path.slice(root.length).replace(/^[\\/]+/, "");
  return display.split(/[\\/]/)[0];
}

function courseVideos(folder) {
  const collection = videos.filter((video) => !folder || video.folders.includes(folder));
  return collection.sort((a, b) => {
    if (folder) {
      const first = moduleName(a, folder);
      const second = moduleName(b, folder);
      if (first !== second) {
        if (first === "Aulas gerais") return -1;
        if (second === "Aulas gerais") return 1;
        return collator.compare(first, second);
      }
    }
    return compareVideos(a, b);
  });
}

function renderCourseRows(collection, visible) {
  const counts = new Map();
  if (activeFolder) for (const video of collection) {
    const module = moduleName(video, activeFolder);
    const count = counts.get(module) || { seen: 0, total: 0 };
    count.total++;
    count.seen += Number(!!video.watched);
    counts.set(module, count);
  }
  let previous = null;
  let section = null;
  const rows = [];
  for (const { video, index } of visible) {
    if (!activeFolder) {
      rows.push(videoRow(video, index));
      continue;
    }
    const module = moduleName(video, activeFolder);
    if (module !== previous) {
      const token = JSON.stringify([activeFolder, module]);
      section = document.createElement("details");
      section.className = "module-section";
      section.dataset.module = module;
      section.open = module === (activeVideo && moduleName(activeVideo, activeFolder))
        || !collapsedModules.has(token);
      const moduleSection = section;
      section.addEventListener("toggle", () => {
        if (moduleSection.open) collapsedModules.delete(token);
        else collapsedModules.add(token);
      });
      const heading = document.createElement("summary");
      heading.className = "module-heading";
      const title = document.createElement("strong");
      title.textContent = module;
      const count = document.createElement("span");
      const { seen, total } = counts.get(module);
      count.textContent = `${seen} / ${total}`;
      count.title = `${Math.round(seen * 100 / total)}% concluído`;
      heading.append(title, count);
      section.append(heading);
      rows.push(section);
      previous = module;
    }
    section.append(videoRow(video, index));
  }
  $("videos").replaceChildren(...rows);

}

function jumpToLesson(video, folder, seconds = -1) {
  if (!video) return;
  showFolderPicker(false);
  onStudyHome = false;
  if (folder && video.folders.includes(folder)) activeFolder = folder;
  else if (!video.folders.includes(activeFolder)) activeFolder = video.folders[0];
  render();
  selectVideo(video);
  if (seconds < 0) return;
  if (playerVideo?.id === video.id && player.readyState) player.currentTime = seconds;
  else pendingReviewSeek = { id: video.id, seconds };
}

player.addEventListener("loadedmetadata", () => {
  if (!playerVideo) return;
  if (Number.isFinite(player.duration) && player.duration > 0) {
    localStorage.setItem(durationKey(playerVideo), String(Math.ceil(player.duration)));
    refreshLessonProgress(playerVideo);
  }
  if (pendingReviewSeek?.id === playerVideo.id) {
    player.currentTime = Math.min(pendingReviewSeek.seconds, player.duration || pendingReviewSeek.seconds);
    pendingReviewSeek = null;
  }
});

function contentMessage(id, text) {
  const isEmpty = text === "Ainda não há materiais. Use Adicionar arquivos para incluir um PDF, slides ou exercícios.";
  const needsLesson = text === "Escolha uma aula para visualizar seus materiais.";
  if (id === "materials-list" && (isEmpty || needsLesson)) {
    const message = document.createElement("div"); message.className = "material-empty";
    const heading = document.createElement("strong"); heading.textContent = isEmpty ? "Nenhum arquivo nesta pasta" : "Selecione uma aula";
    const help = document.createElement("p"); help.textContent = isEmpty ? "Adicione PDFs, slides ou outros arquivos de estudo." : "Escolha uma aula para ver e organizar seus materiais.";
    message.append(icon(isEmpty ? "folder" : "library"), heading, help); $(id).replaceChildren(message); return;
  }
  const message = document.createElement("p"); message.className = "material-message";
  message.textContent = text; $(id).replaceChildren(message);
}

let materialsLesson = null;
let materialFolder = "";
let materialImportBusy = false;
let materialFolders = [];
let movingMaterial = null;
let renameSelection = null;
let removalSelection = null;
let lastRemoval = null;

function materialsFeedback(text) {
  $("materials-feedback").textContent = text;
  $("materials-feedback").hidden = !text;
}

function openLessonMaterial(id, path) {
  if (path.toLowerCase().endsWith(".pdf")) {
    window.dispatchEvent(new CustomEvent("open-course-pdf", { detail: { id, name: path } }));
  } else {
    call("materials", { id, name: path }).catch((error) => status(error, true));
  }
}

function showMaterialPreview(id, catalog) {
  if (activeVideo?.id !== id) return;
  const files = catalog.files || [];
  $("material-tab-count").textContent = files.length ? `(${files.length})` : "";
  $("lesson-material-preview").hidden = !files.length;
  const rows = files.map((path) => {
    const name = path.split("/").at(-1);
    const row = document.createElement("div");
    row.className = "material-preview-row";
    const item = button(name, name.toLowerCase().endsWith(".pdf") ? "file-pdf" : "note");
    item.className = "item";
    item.append(document.createTextNode(name));
    item.addEventListener("click", () => openLessonMaterial(id, path));
    const tag = document.createElement("span");
    tag.className = "material-location";
    tag.textContent = "Pasta da aula";
    row.append(item, tag);
    return row;
  });
  $("material-preview-list").replaceChildren(...rows);
}

async function refreshMaterialPreview(video) {
  $("lesson-material-preview").hidden = true;
  $("material-preview-list").replaceChildren();
  $("material-tab-count").textContent = "";
  if (!video) return;
  try {
    const catalog = await call("material_catalog", { id: video.id, folder: "" });
    showMaterialPreview(video.id, catalog);
  } catch (error) {
    if (activeVideo?.id === video.id) $("lesson-material-preview").hidden = true;
  }
}

$("material-preview-manage").addEventListener("click", () => $("materials").click());

async function loadMaterials() {
  const { id } = materialsLesson;
  const folder = materialFolder;
  const catalog = await call("material_catalog", { id, folder });
  if (materialsLesson?.id !== id || materialFolder !== folder) return;
  if (!folder) showMaterialPreview(id, catalog);
  const { files, folders: categories } = catalog;
  materialFolders = categories;
  $("material-category").replaceChildren(new Option(uiText("Pasta da aula", "Lesson folder"), ""), ...categories.map((name) => new Option(name, name)));
  $("material-category").value = materialFolder;
  if (!files.length) {
    contentMessage("materials-list", "Ainda não há materiais. Use Adicionar arquivos para incluir um PDF, slides ou exercícios.");
    return;
  }
  $("materials-list").replaceChildren(...files.map((path) => {
    const name = path.split("/").at(-1);
    const row = document.createElement("div");
    row.className = "material-row";
    const item = button(name, "note");
    item.className = "item";
    const fileName = document.createElement("span"); fileName.className = "material-file-name"; fileName.textContent = name; item.append(fileName);
    item.addEventListener("click", () => {
      openLessonMaterial(id, path);
    });
    const rename = button(uiText("Renomear ", "Rename ") + name, "edit");
    rename.className = "icon-button";
    rename.addEventListener("click", () => openRename("material", id, path));
    const move = button(uiText("Mover ", "Move ") + name, "folder");
    move.className = "icon-button";
    move.disabled = !materialFolders.length;
    move.addEventListener("click", () => openMaterialOrganizer(path));
    const remove = button(uiText("Remover ", "Remove ") + name, "remove");
    remove.className = "icon-button material-remove";
    remove.addEventListener("click", () => {
      removalSelection = {id, name: path};
      $("material-remove-name").textContent = name;
      $("material-remove-error").hidden = true;
      openPanel("material-remove-dialog");
    });
    row.append(item, move, rename, remove);
    return row;
  }));
}

async function refreshMaterialPanel(video, reveal = true) {
  materialsLesson = video || null;
  materialFolder = "";
  $("materials-location").textContent = video?.name || "Nenhuma aula selecionada";
  $("materials-location").title = video?.path || "";
  $("material-undo").hidden = !lastRemoval || lastRemoval.id !== video?.id;
  materialsFeedback("");
  $("materials-list").replaceChildren();
  $("material-import").disabled = !video || materialImportBusy;
  $("material-new-folder").disabled = $("material-category").disabled = !video;
  if (!video) {
    contentMessage("materials-list", "Escolha uma aula para visualizar seus materiais.");
    return;
  }
  if (reveal) {
    setDrawerCollapsed(false);
    switchDrawer("materials");
  }
  try {
    await loadMaterials();
  } catch (error) {
    if (materialsLesson?.id === video.id) contentMessage("materials-list", String(error));
  }
}

$("materials").addEventListener("click", () => refreshMaterialPanel(activeVideo));

$("material-import").addEventListener("click", async () => {
  if (!materialsLesson || materialImportBusy) return;
  const lessonId = materialsLesson.id, targetFolder = materialFolder;
  materialImportBusy = true;
  $("material-import").disabled = true;
  try {
    const paths = await tauri.core.invoke("plugin:dialog|open", {
      options: { multiple: true, title: uiText("Adicionar materiais à pasta da aula", "Add materials to lesson folder"),
        filters: [{ name: "Materiais de estudo", extensions: ["pdf", "ppt", "pptx", "doc", "docx", "txt", "md",
          "odt", "odp", "xlsx", "csv", "ipynb"] }] },
    });
    if (!paths?.length) return;
    const result = await call("material_import", { id: lessonId, paths, folder: targetFolder });
    if (materialsLesson?.id === lessonId && materialFolder === targetFolder) {
      await loadMaterials();
      const ignored = result.skipped.length ? uiText(" Ignorados: ", " Skipped: ") + result.skipped.join(", ") + "." : "";
      materialsFeedback(`${result.imported.length} ${uiText("arquivo(s) adicionado(s).", "file(s) added.")}${ignored}`);
    }
  } catch (error) {
    if (materialsLesson?.id === lessonId) materialsFeedback(error);
    else status(error, true);
  } finally {
    materialImportBusy = false;
    $("material-import").disabled = !materialsLesson;
  }
});

$("material-category").addEventListener("change", () => {
  materialFolder = $("material-category").value;
  materialsFeedback("");
  loadMaterials().catch((error) => materialsFeedback(error));
});

$("material-remove-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!removalSelection) return;
  const selection = removalSelection;
  $("material-remove-confirm").disabled = true;
  try {
    const recent = JSON.parse(localStorage.getItem("last-pdf") || "null");
    if (recent?.id === selection.id && recent.name === selection.name) {
      window.dispatchEvent(new Event("close-course-pdf"));
      localStorage.removeItem("last-pdf");
    }
    const removed = await call("material_remove", selection);
    lastRemoval = { id: selection.id, ...removed, recent: recent?.id === selection.id && recent.name === selection.name ? recent : null };
    $("material-remove-dialog").close();
    if (materialsLesson?.id === selection.id) await loadMaterials();
    if (activeVideo?.id === selection.id) await refreshMaterialPreview(activeVideo);
    materialsFeedback("Material removido.");
    $("material-undo").hidden = false;
  } catch (error) {
    $("material-remove-error").textContent = String(error);
    $("material-remove-error").hidden = false;
  } finally {
    $("material-remove-confirm").disabled = false;
  }
});
$("material-undo").addEventListener("click", async () => {
  if (!lastRemoval) return;
  const removal = lastRemoval;
  $("material-undo").disabled = true;
  try {
    await call("material_restore", {id: removal.id, name: removal.name, token: removal.token});
    if (removal.recent && !localStorage.getItem("last-pdf")) localStorage.setItem("last-pdf", JSON.stringify(removal.recent));
    lastRemoval = null;
    $("material-undo").hidden = true;
    if (materialsLesson?.id === removal.id) await loadMaterials();
    if (activeVideo?.id === removal.id) await refreshMaterialPreview(activeVideo);
    materialsFeedback("Material restaurado.");
  } catch (error) {
    materialsFeedback(String(error));
  } finally {
    $("material-undo").disabled = false;
  }
});

function openMaterialOrganizer(path = null) {
  movingMaterial = path;
  $("material-organize-title").textContent = path ? "Mover material" : "Nova pasta de materiais";
  $("new-material-folder-field").hidden = !!path;
  $("new-material-folder").required = !path;
  $("new-material-folder").value = "";
  $("move-material-field").hidden = !path;
  $("move-material-folder").replaceChildren(
    new Option(uiText("Pasta da aula", "Lesson folder"), ""), ...materialFolders.map((name) => new Option(name, name))
  );
  $("move-material-folder").value = materialFolder;
  $("material-organize-error").hidden = true;
  openPanel("material-organize-dialog");
}

$("material-new-folder").addEventListener("click", () => openMaterialOrganizer());
$("material-organize-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!materialsLesson) return;
  const id = materialsLesson.id;
  $("material-organize-save").disabled = true;
  try {
    if (movingMaterial) {
      const folder = $("move-material-folder").value;
      const path = await call("material_move", { id, name: movingMaterial, folder });
      migrateRecent({ videos: {}, folders: {}, material: path },
        { kind: "material", id, filename: movingMaterial });
      materialsFeedback("Material movido.");
    } else {
      materialFolder = await call("material_folder", { id, name: $("new-material-folder").value });
      materialsFeedback("Pasta criada. Os próximos arquivos serão salvos nela.");
    }
    await loadMaterials();
    $("material-organize-dialog").close();
  } catch (error) {
    $("material-organize-error").textContent = error;
    $("material-organize-error").hidden = false;
  } finally {
    $("material-organize-save").disabled = false;
  }
});

function openRename(kind, id, filename) {
  const display = filename.split("/").at(-1);
  const dot = kind === "folder" ? -1 : display.lastIndexOf(".");
  renameSelection = { kind, id, filename };
  $("rename-title").textContent = {
    folder: "Renomear pasta do curso", video: "Renomear vídeo", material: "Renomear material",
  }[kind];
  $("rename-value").value = dot > 0 ? display.slice(0, dot) : display;
  $("rename-extension").textContent = dot > 0 ? display.slice(dot) : "";
  $("rename-error").hidden = true;
  openPanel("rename-dialog");
  $("rename-value").select();
}

$("rename-folder").addEventListener("click", () => {
  if (activeFolder) openRename("folder", activeFolder, folderLabel(activeFolder));
});
$("rename-video").addEventListener("click", () => {
  if (activeVideo) openRename("video", activeVideo.id, activeVideo.name);
});

function migrateRecent(result, selection) {
  for (const [old, next] of Object.entries(result.videos)) {
    if (old === next) continue;
    for (const prefix of ["position:", "watch-progress:"]) {
      const value = localStorage.getItem(prefix + old);
      if (value === null) continue;
      localStorage.setItem(prefix + next, value);
      localStorage.removeItem(prefix + old);
    }
  }
  for (const key of ["last-study", "last-pdf"]) {
    const current = JSON.parse(localStorage.getItem(key) || "null");
    if (!current) continue;
    if (selection.kind === "material" && key === "last-pdf" &&
        current.id === selection.id && current.name === selection.filename) current.name = result.material || result.name;
    current.id = result.videos[current.id] || current.id;
    if (current.folder) current.folder = result.folders[current.folder] || current.folder;
    localStorage.setItem(key, JSON.stringify(current));
  }
}

$("rename-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const selection = renameSelection;
  if (!selection) return;
  const currentId = activeVideo?.id;
  const folder = activeFolder;
  $("rename-save").disabled = true;
  try {
    window.dispatchEvent(new Event("close-course-pdf"));
    if (selection.kind !== "material") showVideo(null);
    const result = await call("rename", {
      kind: selection.kind, id: selection.id, name: $("rename-value").value,
      material: selection.kind === "material" ? selection.filename : undefined,
    });
    migrateRecent(result, selection);
    $("rename-dialog").close();
    if (selection.kind === "material") await loadMaterials();
    else {
      await reload(result.folders[folder] || folder);
      const video = videos.find((entry) => entry.id === (result.videos[currentId] || currentId));
      if (video) selectVideo(video);
    }
    status("Nome atualizado.");
  } catch (error) {
    $("rename-error").textContent = error;
    $("rename-error").hidden = false;
    if (selection.kind !== "material") {
      const video = videos.find((entry) => entry.id === currentId);
      if (video) selectVideo(video);
    }
  } finally {
    $("rename-save").disabled = false;
  }
});

let reviewItems = [];
let reviewRequest = 0;
function reviewFeedback(message = "", error = false) {
  $("review-feedback").textContent = message;
  $("review-feedback").hidden = !message;
  $("review-feedback").classList.toggle("error", error);
}
function syncReviewControls() {
  $("review-add-lesson").disabled = !activeVideo || !connected;
  $("queue-lesson").disabled = !activeVideo || !connected || player.readyState < 1;
  $("review-current").textContent = activeVideo ? activeVideo.name : "Selecione uma aula para adicioná-la à revisão.";
}
function showReviewPanel() {
  setDrawerCollapsed(false);
  switchDrawer("review");
  syncReviewControls();
}
async function queueReview(video, seconds = -1, reveal = false) {
  if (!video || !connected) return;
  if (reveal) showReviewPanel();
  try {
    await call("review", { id: video.id, seconds, enabled: true });
    await renderReview();
    const message = seconds < 0 ? uiText("Aula adicionada à revisão.", "Lesson added to review.") : uiText(`Trecho ${formatPosition(seconds)} salvo para revisão.`, `Clip ${formatPosition(seconds)} saved for review.`);
    reviewFeedback(message);
    if (workspace.dataset.tab !== "review") status(message);
  } catch (error) {
    reviewFeedback(String(error), true);
    if (workspace.dataset.tab !== "review") status(error, true);
  }
}
function renderReviewItems() {
  $("review-count").textContent = reviewItems.length ? `(${reviewItems.length})` : "";
  if (!reviewItems.length) {
    const empty = document.createElement("div");
    empty.className = "review-empty";
    const title = document.createElement("strong");
    title.textContent = uiText("Nenhuma revisão pendente", "No reviews pending");
    const text = document.createElement("p");
    text.textContent = uiText("Adicione uma aula inteira aqui ou marque um trecho no vídeo durante o estudo.", "Add a whole lesson here or mark a clip while studying.");
    empty.append(icon("review"), title, text);
    $("review-list").replaceChildren(empty);
    return;
  }
  $("review-list").replaceChildren(...reviewItems.map((entry) => {
    const row = document.createElement("article");
    row.className = "review-item";
    const item = button(uiText("Reproduzir ", "Play ") + entry.name, "play");
    item.className = "review-play";
    const detail = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = entry.name;
    const kind = document.createElement("small");
    kind.textContent = entry.seconds < 0 ? uiText("Aula inteira", "Whole lesson") : `${uiText("Trecho", "Clip")} • ${formatPosition(entry.seconds)}`;
    detail.append(name, kind);
    item.append(detail);
    item.addEventListener("click", () => {
      const video = videos.find((video) => video.id === entry.video);
      if (!video) { reviewFeedback("A aula não está disponível na biblioteca.", true); return; }
      jumpToLesson(video, null, Math.max(0, entry.seconds));
      player.play().catch(() => {});
      reviewFeedback(entry.seconds < 0 ? "Revisando aula inteira." : `Revisando trecho de ${formatPosition(entry.seconds)}.`);
    });
    const actions = document.createElement("div"); actions.className = "review-item-actions";
    const complete = button(uiText("Concluir revisão de ", "Complete review of ") + entry.name, "check");
    complete.className = "review-complete";
    const completeLabel = document.createElement("span"); completeLabel.textContent = uiText("Concluir", "Complete"); complete.append(completeLabel);
    const remove = button(uiText("Remover da revisão: ", "Remove from review: ") + entry.name, "remove");
    remove.className = "icon-button review-remove";
    async function removeFromQueue(completed) {
      complete.disabled = true; remove.disabled = true;
      try {
        await call("review", { id: entry.video, seconds: entry.seconds, enabled: false });
        await renderReview();
        reviewFeedback(completed ? uiText("Revisão concluída.", "Review completed.") : uiText("Removido da revisão.", "Removed from review."));
      } catch (error) {
        complete.disabled = false; remove.disabled = false;
        reviewFeedback(String(error), true);
      }
    }
    complete.addEventListener("click", () => removeFromQueue(true));
    remove.addEventListener("click", () => removeFromQueue(false));
    actions.append(complete, remove); row.append(item, actions);
    return row;
  }));
}
async function renderReview() {
  syncReviewControls();
  if (!connected) { renderReviewItems(); return; }
  const request = ++reviewRequest;
  const queue = await call("review_list");
  if (request !== reviewRequest) return;
  reviewItems = queue;
  renderReviewItems();
}
$("review-add-lesson").addEventListener("click", () => queueReview(activeVideo));
$("queue-lesson").addEventListener("click", () => queueReview(activeVideo, Math.floor(player.currentTime || 0), true));
$("reviews").addEventListener("click", async () => {
  if (window.studyDock.active) {
    window.studyDock.togglePanel("review");
    return;
  }
  if (!window.studyDock.active && workspace.dataset.tab === "review" && !workspace.classList.contains("courses-collapsed")) {
    setDrawerCollapsed(true);
    return;
  }
  showReviewPanel();
  reviewFeedback();
  try { await renderReview(); }
  catch (error) { reviewFeedback(String(error), true); }
});
function renderLessonAgenda(day) {
  const lessons = (study.lessons || []).filter((lesson) => lesson.day === day);
  const list = $("lesson-list");
  list.replaceChildren();
  if (!lessons.length) return;
  const label = document.createElement("p");
  const minutes = Math.ceil(lessons.reduce((sum, lesson) => sum + lesson.seconds, 0) / 60);
  label.textContent = `${lessons.length} ${uiText("aula(s)", "lesson(s)")} · ${minutes} min`;
  list.append(label);
  for (const lesson of lessons) {
    const row = document.createElement("div");
    row.className = "lesson-row";
    const video = videos.find((item) => item.id === lesson.video);
    const module = video ? moduleName(video, lesson.folder) : "";
    const item = button(lesson.name, lesson.watched ? "completed-square" : "play");
    item.className = "item";
    item.title = [folderLabel(lesson.folder), module, lesson.name].filter(Boolean).join(" / ");
    const name = document.createElement("span");
    name.textContent = module ? `${module} · ${lesson.name}` : lesson.name;
    item.append(name);
    item.addEventListener("click", () => {
      $("calendar-dialog").close();
      jumpToLesson(video, lesson.folder);
    });
    const duration = document.createElement("small");
    duration.textContent = `${lesson.estimated ? "≈ " : ""}${formatPosition(lesson.seconds)}`;
    row.append(item, duration);
    list.append(row);
  }
}

function durationKey(video) {
  return `duration:${video.id}:${video.modified}`;
}

function detectDuration(video) {
  const cached = Number(localStorage.getItem(durationKey(video)));
  if (cached > 0) return Promise.resolve(cached);
  return new Promise((resolve) => {
    const sample = document.createElement("video");
    sample.preload = "metadata";
    function finish(seconds) {
      clearTimeout(timeout);
      sample.onloadedmetadata = null;
      sample.onerror = null;
      sample.removeAttribute("src");
      sample.load();
      if (seconds) localStorage.setItem(durationKey(video), String(seconds));
      resolve(seconds);
    }
    const timeout = setTimeout(() => finish(0), 3000);
    sample.onerror = () => finish(0);
    sample.onloadedmetadata = () => finish(Number.isFinite(sample.duration) ? Math.ceil(sample.duration) : 0);
    sample.src = tauri.core.convertFileSrc(video.path);
  });
}

const weekdays = ["D", "S", "T", "Q", "Q", "S", "S"];
const weekdayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
weekdays.forEach((label, index) => {
  const field = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = index;
  input.checked = index > 0 && index < 6;
  input.setAttribute("aria-label", weekdayNames[index]);
  field.append(input, label);
  $("planner-weekdays").append(field);
});

function closePlanner() {
  plannerRun++;
  $("planner-dialog").hidden = true;
  $("planner-open").setAttribute("aria-expanded", "false");
}

$("planner-dialog-close").addEventListener("click", () => {
  closePlanner();
  $("planner-open").focus();
});

$("planner-open").addEventListener("click", () => {
  if (!$("planner-dialog").hidden) {
    closePlanner();
    return;
  }
  $("planner-course").replaceChildren(new Option(uiText("Selecione um curso", "Select a course"), ""), ...folders.map((folder) => new Option(folderLabel(folder.id), folder.id)));
  $("planner-course").value = $("plan-folder").value || activeFolder;
  const today = dayKey(new Date());
  $("planner-date").min = today;
  $("planner-date").value = selectedDay < new Date(today + "T00:00:00") ? today : dayKey(selectedDay);
  $("planner-status").textContent = "";
  $("planner-dialog").hidden = false;
  $("planner-open").setAttribute("aria-expanded", "true");
  $("planner-course").focus();
});

function scheduleLessons(entries, start, weekdays, budget, occupied) {
  const day = new Date(start + "T12:00:00");
  function nextDay() {
    day.setDate(day.getDate() + 1);
  }
  function eligible() {
    while (!weekdays.has(day.getDay())) nextDay();
  }
  return entries.map((entry) => {
    eligible();
    while (occupied.get(dayKey(day)) && occupied.get(dayKey(day)) + entry.seconds > budget) {
      nextDay();
      eligible();
    }
    const key = dayKey(day);
    occupied.set(key, (occupied.get(key) || 0) + entry.seconds);
    return { ...entry, day: key };
  });
}

$("planner-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const folder = $("planner-course").value;
  const days = new Set([...document.querySelectorAll("#planner-weekdays input:checked")].map((input) => Number(input.value)));
  if (!days.size) {
    $("planner-status").textContent = "Selecione pelo menos um dia de estudo.";
    return;
  }
  const budget = Number($("planner-minutes").value) * 60;
  const fallback = Number($("planner-estimate").value) * 60;
  const start = $("planner-date").value;
  const today = dayKey(new Date());
  const moveOverdue = $("planner-overdue").checked;
  const id = ++plannerRun;
  $("planner-save").disabled = true;
  try {
    $("planner-status").textContent = "Preparando cronograma…";
    const latest = await call("agenda");
    const existing = (latest.lessons || []).filter((lesson) => lesson.folder === folder);
    const reserved = existing.filter((lesson) => !(moveOverdue && !lesson.watched && lesson.day < today));
    const occupied = new Map();
    for (const lesson of reserved) occupied.set(lesson.day, (occupied.get(lesson.day) || 0) + lesson.seconds);
    const reservedIds = new Set(reserved.map((lesson) => lesson.video));
    const todo = courseVideos(folder).filter((video) => !video.watched && !reservedIds.has(video.id));
    if (!todo.length) {
      $("planner-status").textContent = "As aulas pendentes já estão agendadas ou o curso está concluído.";
      return;
    }
    const entries = [];
    for (let startIndex = 0; startIndex < todo.length; startIndex += 6) {
      if (id !== plannerRun) return;
      const batch = todo.slice(startIndex, startIndex + 6);
      const lengths = await Promise.all(batch.map(detectDuration));
      batch.forEach((video, index) => entries.push({ video: video.id, seconds: lengths[index] || fallback, estimated: !lengths[index] }));
      $("planner-status").textContent = `${uiText("Aulas analisadas", "Lessons analyzed")}: ${entries.length} / ${todo.length}`;
    }
    if (id !== plannerRun) return;
    const items = scheduleLessons(entries, start, days, budget, occupied);
    await call("lesson_plan", { folder, items });
    selectedDay = new Date(items[0].day + "T12:00:00");
    calendarMonth = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), 1);
    closePlanner();
    await refreshCalendar();
  } catch (error) {
    $("planner-status").textContent = error;
  } finally {
    $("planner-save").disabled = false;
  }
});
