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
  }
  if (pendingReviewSeek?.id === playerVideo.id) {
    player.currentTime = Math.min(pendingReviewSeek.seconds, player.duration || pendingReviewSeek.seconds);
    pendingReviewSeek = null;
  }
});

function contentMessage(id, text) {
  const message = document.createElement("p");
  message.textContent = text;
  $(id).replaceChildren(message);
}

let materialsLesson = null;
let materialFolder = "";
let materialFolders = [];
let movingMaterial = null;
let renameSelection = null;

function materialsFeedback(text) {
  $("materials-feedback").textContent = text;
  $("materials-feedback").hidden = !text;
}

async function loadMaterials() {
  const { id } = materialsLesson;
  const catalog = await call("material_catalog", { id, folder: materialFolder });
  const { files, folders: categories } = catalog;
  materialFolders = categories;
  $("material-category").replaceChildren(new Option("Pasta da aula", ""), ...categories.map((name) => new Option(name, name)));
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
    item.append(document.createTextNode(name));
    item.addEventListener("click", () => {
      if (name.toLowerCase().endsWith(".pdf")) {
        $("materials-dialog").close();
        window.dispatchEvent(new CustomEvent("open-course-pdf", { detail: { id, name: path } }));
      } else {
        call("materials", { id, name: path }).catch((error) => materialsFeedback(error));
      }
    });
    const rename = button("Renomear " + name, "edit");
    rename.className = "icon-button";
    rename.addEventListener("click", () => openRename("material", id, path));
    const move = button("Mover " + name, "folder");
    move.className = "icon-button";
    move.disabled = !materialFolders.length;
    move.addEventListener("click", () => openMaterialOrganizer(path));
    row.append(item, move, rename);
    return row;
  }));
}

$("materials").addEventListener("click", async () => {
  if (!activeVideo) return;
  materialsLesson = activeVideo;
  materialFolder = "";
  $("materials-location").textContent = activeVideo.path.split(/[\\/]/).at(-2) || "";
  materialsFeedback("");
  $("materials-list").replaceChildren();
  openPanel("materials-dialog");
  try {
    await loadMaterials();
  } catch (error) {
    contentMessage("materials-list", String(error));
  }
});

$("material-import").addEventListener("click", async () => {
  if (!materialsLesson) return;
  $("material-import").disabled = true;
  try {
    const paths = await tauri.core.invoke("plugin:dialog|open", {
      options: { multiple: true, title: "Adicionar materiais à pasta da aula",
        filters: [{ name: "Materiais de estudo", extensions: ["pdf", "ppt", "pptx", "doc", "docx", "txt", "md",
          "odt", "odp", "xlsx", "csv", "ipynb"] }] },
    });
    if (!paths?.length) return;
    const result = await call("material_import", { id: materialsLesson.id, paths, folder: materialFolder });
    await loadMaterials();
    const ignored = result.skipped.length ? " Ignorados: " + result.skipped.join(", ") + "." : "";
    materialsFeedback(`${result.imported.length} arquivo(s) adicionado(s).${ignored}`);
  } catch (error) {
    materialsFeedback(error);
  } finally {
    $("material-import").disabled = false;
  }
});

$("material-category").addEventListener("change", () => {
  materialFolder = $("material-category").value;
  materialsFeedback("");
  loadMaterials().catch((error) => materialsFeedback(error));
});

function openMaterialOrganizer(path = null) {
  movingMaterial = path;
  $("material-organize-title").textContent = path ? "Mover material" : "Nova pasta de materiais";
  $("new-material-folder-field").hidden = !!path;
  $("new-material-folder").required = !path;
  $("new-material-folder").value = "";
  $("move-material-field").hidden = !path;
  $("move-material-folder").replaceChildren(
    new Option("Pasta da aula", ""), ...materialFolders.map((name) => new Option(name, name))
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
    const position = localStorage.getItem("position:" + old);
    if (position !== null && old !== next) {
      localStorage.setItem("position:" + next, position);
      localStorage.removeItem("position:" + old);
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

async function queueReview(video, seconds = -1) {
  if (!video) return;
  try {
    await call("review", { id: video.id, seconds, enabled: true });
    status(seconds < 0 ? "Aula adicionada à revisão." : "Trecho adicionado à revisão.");
  } catch (error) {
    status(error, true);
  }
}

async function renderReview() {
  const queue = await call("review_list");
  if (!queue.length) {
    contentMessage("review-list", "Nenhuma aula ou trecho na fila.");
    return;
  }
  $("review-list").replaceChildren(...queue.map((entry) => {
    const row = document.createElement("div");
    row.className = "lesson-row";
    const title = entry.seconds < 0 ? entry.name : `${formatPosition(entry.seconds)} · ${entry.name}`;
    const item = button(title, "play");
    item.className = "item";
    item.append(document.createTextNode(title));
    item.addEventListener("click", () => {
      $("review-dialog").close();
      jumpToLesson(videos.find((video) => video.id === entry.video), null, entry.seconds);
    });
    const complete = button("Concluir revisão", "check");
    complete.className = "icon-button";
    complete.addEventListener("click", async () => {
      try {
        await call("review", { id: entry.video, seconds: entry.seconds, enabled: false });
        await renderReview();
      } catch (error) {
        complete.title = String(error);
      }
    });
    row.append(item, complete);
    return row;
  }));
}

$("queue-lesson").addEventListener("click", () => queueReview(activeVideo));
$("reviews").addEventListener("click", async () => {
  try {
    await renderReview();
    openPanel("review-dialog");
  } catch (error) {
    status(error, true);
  }
});

function renderLessonAgenda(day) {
  const lessons = (study.lessons || []).filter((lesson) => lesson.day === day);
  const list = $("lesson-list");
  list.replaceChildren();
  if (!lessons.length) return;
  const label = document.createElement("p");
  const minutes = Math.ceil(lessons.reduce((sum, lesson) => sum + lesson.seconds, 0) / 60);
  label.textContent = `${lessons.length} aula(s) · ${minutes} min`;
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
  $("planner-course").replaceChildren(new Option("Selecione um curso", ""), ...folders.map((folder) => new Option(folderLabel(folder.id), folder.id)));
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
      $("planner-status").textContent = `Aulas analisadas: ${entries.length} / ${todo.length}`;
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
