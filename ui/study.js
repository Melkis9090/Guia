"use strict";

const uiText = (pt, en) => localStorage.getItem("guia-settings-language") === "en" ? en : pt;
const localeFormatter = options => ({format: date => new Intl.DateTimeFormat(localStorage.getItem("guia-settings-language") === "en" ? "en-US" : "pt-BR", options).format(date)});
const dateLabel = localeFormatter({ dateStyle: "long" });
const monthLabel = localeFormatter({ month: "long", year: "numeric" });
let selectedDay = new Date();
let calendarMonth = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), 1);
let study = { plans: [], history: [] };

function dayKey(value) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

const taskKey = "study-tasks-v1";
const activityPrefix = "study-activity:";
const weekdayLabel = localeFormatter({ weekday: "long" });
const weekdayShort = localeFormatter({ weekday: "short" });

function tasksFor(date) {
  const day = dayKey(date);
  return JSON.parse(localStorage.getItem(taskKey) || "[]").filter((task) =>
    task.weekly
      ? task.start <= day && (task.weekdays ?? [task.weekday]).includes(date.getDay())
      : task.start === day);
}

function editTasks(update) {
  const tasks = JSON.parse(localStorage.getItem(taskKey) || "[]");
  localStorage.setItem(taskKey, JSON.stringify(update(tasks)));
  renderCalendar();
}

for (const weekday of [1, 2, 3, 4, 5, 6, 0]) {
  const date = new Date(2024, 0, weekday || 7);
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = weekday;
  input.setAttribute("aria-label", weekdayLabel.format(date));
  label.append(input, weekdayShort.format(date).replace(".", ""));
  $("task-weekdays").append(label);
}

$("task-repeat").addEventListener("change", () => {
  $("task-weekdays").hidden = $("task-repeat").value !== "weekly";
  $("task-error").hidden = true;
  if (!$("task-weekdays").hidden && !$("task-weekdays").querySelector(":checked")) {
    $("task-weekdays").querySelector(`[value="${selectedDay.getDay()}"]`).checked = true;
  }
});

$("task-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const title = $("task-title").value.trim();
  if (!title) return;
  const weekly = $("task-repeat").value === "weekly";
  const weekdays = Array.from($("task-weekdays").querySelectorAll("input:checked"), (item) => Number(item.value));
  $("task-error").hidden = !weekly || weekdays.length > 0;
  if (!$("task-error").hidden) {
    $("task-error").textContent = "Selecione pelo menos um dia da semana.";
    return;
  }
  const start = dayKey(selectedDay);
  editTasks((tasks) => [...tasks, { id: crypto.randomUUID(), title, start, weekly, weekdays, done: [] }]);
  if (weekly && !weekdays.includes(selectedDay.getDay())) {
    const first = new Date(selectedDay);
    const offset = Math.min(...weekdays.map((weekday) => (weekday + 7 - first.getDay()) % 7));
    first.setDate(first.getDate() + offset);
    selectCalendarDay(first);
  }
  $("task-title").value = "";
  $("task-title").focus();
});

function renderTasks(day) {
  $("task-list").replaceChildren(...tasksFor(selectedDay).map((task) => {
    const row = document.createElement("div");
    row.className = "task-row";
    const label = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = task.done.includes(day);
    check.addEventListener("change", () => editTasks((tasks) => tasks.map((item) => item.id !== task.id ? item : {
      ...item, done: check.checked ? [...item.done, day] : item.done.filter((value) => value !== day),
    })));
    label.append(check, task.title);
    const removeLabel = task.weekly ? "Remover tarefa semanal" : "Remover tarefa";
    const remove = button(removeLabel, "remove");
    remove.className = "icon-button";
    remove.addEventListener("click", () => editTasks((tasks) => tasks.filter((item) => item.id !== task.id)));
    row.append(label, remove);
    return row;
  }));
}

function activityFor(date) {
  return JSON.parse(localStorage.getItem(activityPrefix + dayKey(date)) || "{}");
}

function recordStudyActivity(item, seconds = 0) {
  const now = new Date();
  const key = activityPrefix + dayKey(now);
  const activity = activityFor(now);
  const id = item.kind + ":" + item.id;
  const previous = activity[id];
  if (previous && !seconds && previous.position === item.position && previous.total === item.total) return;
  activity[id] = {
    ...item,
    firstPosition: previous?.firstPosition ?? previous?.position ?? item.position,
    seconds: (previous?.seconds || 0) + seconds,
  };
  localStorage.setItem(key, JSON.stringify(activity));
}

function durationLabel(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return Math.floor(seconds) + " s";
  if (minutes < 60) return minutes + " min";
  return Math.floor(minutes / 60) + " h " + minutes % 60 + " min";
}

function renderStudyChart() {
  const first = new Date(selectedDay);
  first.setDate(first.getDate() - first.getDay());
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(first);
    date.setDate(first.getDate() + index);
    const totals = { video: 0, pdf: 0 };
    for (const item of Object.values(activityFor(date))) totals[item.kind] += item.seconds;
    return { date, totals, seconds: totals.video + totals.pdf };
  });
  const max = Math.max(1, ...days.map((item) => item.seconds));
  const daily = days.find(({ date }) => dayKey(date) === dayKey(selectedDay)).seconds;
  const weekly = days.reduce((sum, item) => sum + item.seconds, 0);
  $("study-day-total").textContent = durationLabel(daily);
  $("study-week-total").textContent = durationLabel(weekly);
  $("study-active-days").textContent = days.filter(({ seconds }) => seconds > 0).length + "/7";
  $("study-week-bars").replaceChildren(...days.map(({ date, totals, seconds }) => {
    const label = `${weekdayLabel.format(date)} · ${durationLabel(seconds)} · Vídeos ${durationLabel(totals.video)} · PDFs ${durationLabel(totals.pdf)}`;
    const item = button(label);
    item.className = "study-bar";
    item.setAttribute("aria-pressed", String(dayKey(date) === dayKey(selectedDay)));
    const value = document.createElement("small");
    value.className = "study-bar-value";
    value.textContent = seconds ? durationLabel(seconds) : "–";
    const stack = document.createElement("span");
    stack.className = "study-bar-stack";
    for (const kind of ["video", "pdf"]) {
      if (!totals[kind]) continue;
      const part = document.createElement("span");
      part.className = "study-bar-" + kind;
      part.style.height = (totals[kind] / max * 100) + "%";
      stack.append(part);
    }
    const weekday = document.createElement("small");
    weekday.textContent = weekdayShort.format(date).replace(".", "");
    item.append(value, stack, weekday);
    item.addEventListener("click", () => selectCalendarDay(date, true));
    return item;
  }));
}

let lastVideoTick = 0;
player.addEventListener("playing", () => { lastVideoTick = performance.now(); });
player.addEventListener("seeking", () => { lastVideoTick = performance.now(); });
player.addEventListener("pause", () => { lastVideoTick = 0; });
function recordVideo(complete = false) {
  if (!playerVideo || !Number.isFinite(player.duration) || player.duration <= 0) return;
  const now = performance.now();
  const seconds = lastVideoTick ? (now - lastVideoTick) / 1000 : 0;
  if (!complete && (player.paused || player.seeking || !lastVideoTick || seconds < 1)) return;
  lastVideoTick = complete ? 0 : now;
  recordStudyActivity({ kind: "video", id: playerVideo.id, name: playerVideo.name, path: playerVideo.path,
    position: complete ? player.duration : player.currentTime, total: player.duration },
    seconds <= 3 ? seconds : 0);
}
player.addEventListener("timeupdate", () => recordVideo());
player.addEventListener("ended", () => recordVideo(true));

function folderLabel(id) {
  const path = folders.find((folder) => folder.id === id)?.path || id;
  return path.split(/[\\/]/).filter(Boolean).at(-1) || path;
}

for (const close of document.querySelectorAll("[data-close]")) {
  close.addEventListener("click", () => $(close.dataset.close).close());
}

player.addEventListener("play", () => {
  if (!playerVideo) return;
  const folder = activeFolder || playerVideo.folders[0];
  localStorage.setItem("last-study", JSON.stringify({ id: playerVideo.id, folder }));
});

$("continue").addEventListener("click", () => {
  const last = JSON.parse(localStorage.getItem("last-study") || "null");
  const recent = videos.find((video) => video.id === last?.id);
  if (recent) activeFolder = recent.folders.includes(last.folder) ? last.folder : recent.folders[0];
  const collection = courseVideos(activeFolder);
  const index = collection.findIndex((video) => video.id === recent?.id);
  const next = index >= 0 && !recent.watched ? recent :
    collection.slice(index + 1).find((video) => !video.watched);
  if (!next) {
    status("Nenhum vídeo pendente nesta pasta.");
    return;
  }
  $("calendar-dialog").close();
  window.dispatchEvent(new Event("close-course-pdf"));
  showFolderPicker(false);
  onStudyHome = false;
  render();
  if (playerVideo?.id === next.id && player.ended) player.currentTime = 0;
  selectVideo(next);
  player.play().catch(() => {});
});

function formatPosition(seconds) {
  const mins = Math.floor(seconds / 60);
  return String(mins).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

function renderMarkers() {
  const markers = $("markers");
  markers.replaceChildren();
  for (const line of $("notes").value.split("\n")) {
    const match = line.match(/^- \[(\d{2,}):([0-5]\d)\]\s*(.*)$/);
    if (!match) continue;
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "marker";
    marker.textContent = `${match[1]}:${match[2]} ${match[3]}`.trim();
    marker.addEventListener("click", () => {
      if (player.readyState) player.currentTime = 60 * Number(match[1]) + Number(match[2]);
    });
    const review = button("Adicionar trecho à revisão", "review");
    review.className = "icon-button marker-review";
    const seconds = 60 * Number(match[1]) + Number(match[2]);
    review.addEventListener("click", () => queueReview(activeVideo, seconds));
    const row = document.createElement("span");
    row.className = "marker-row";
    row.append(marker, review);
    markers.append(row);
  }
  markers.hidden = !markers.childElementCount;
  $("markers-panel").hidden = !markers.childElementCount;
  $("markers-count").textContent = markers.childElementCount ? `${uiText("Trechos anotados", "Saved clips")} (${markers.childElementCount})` : uiText("Trechos anotados", "Saved clips");
}

function updateTimestampLabel() {
  $("timestamp-label").textContent = formatPosition(Math.floor(player.currentTime || 0));
}
player.addEventListener("timeupdate", updateTimestampLabel);
player.addEventListener("loadedmetadata", () => { $("timestamp").disabled = false; updateTimestampLabel(); });
player.addEventListener("emptied", () => { $("timestamp").disabled = true; $("timestamp-label").textContent = "00:00"; });
$("notes").addEventListener("input", renderMarkers);
$("timestamp").addEventListener("click", () => {
  if (!activeVideo || !player.readyState) return;
  const notes = $("notes");
  const time = formatPosition(Math.floor(player.currentTime));
  notes.value = (notes.value.trimEnd() ? notes.value.trimEnd() + "\n" : "") + `- [${time}] `;
  notes.dispatchEvent(new Event("input"));
  notes.focus();
  notes.setSelectionRange(notes.value.length, notes.value.length);
});

function formatMarkdown(action) {
  const notes = $("notes");
  if (notes.disabled || !activeVideo) return;
  const start = notes.selectionStart;
  const end = notes.selectionEnd;
  const value = notes.value;
  const selected = value.slice(start, end);
  const delimiters = { bold: ["**", "**"], italic: ["*", "*"], underline: ["<u>", "</u>"], code: ["`", "`"] };
  if (action in delimiters) {
    const [left, right] = delimiters[action];
    notes.setRangeText(left + selected + right, start, end, "select");
    notes.setSelectionRange(start + left.length, end + left.length);
  } else {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const followingBreak = value.indexOf("\n", end);
    const lineEnd = followingBreak < 0 ? value.length : followingBreak;
    const lines = value.slice(lineStart, lineEnd).split("\n");
    const formatted = lines.map((line, index) => {
      const prefix = action === "heading" ? "## " : action === "ordered" ? `${index + 1}. ` : "- ";
      return prefix + line;
    }).join("\n");
    notes.setRangeText(formatted, lineStart, lineEnd, "select");
  }
  notes.dispatchEvent(new Event("input"));
  notes.focus();
}

for (const control of document.querySelectorAll("[data-markdown]")) {
  control.addEventListener("mousedown", (event) => event.preventDefault());
  control.addEventListener("click", () => formatMarkdown(control.dataset.markdown));
}

function exportControls() {
  const inputs = [...$("export-list").querySelectorAll("input")];
  const selected = inputs.filter((input) => input.checked).length;
  $("export-all").checked = selected > 0 && selected === inputs.length;
  $("export-all").indeterminate = selected > 0 && selected < inputs.length;
  $("export-all").disabled = !inputs.length;
  $("export-save").disabled = !selected || exportingNotes;
  $("export-count").textContent = `${selected} / ${inputs.length}`;
}

$("export").addEventListener("click", () => {
  const annotated = videos.filter((video) => video.notes.trim()).sort(compareVideos);
  $("export-list").replaceChildren(...annotated.map((video) => {
    const label = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.value = video.id;
    check.checked = video.id === activeVideo?.id;
    check.addEventListener("change", exportControls);
    const detail = document.createElement("span");
    const title = document.createElement("strong");
    const location = document.createElement("small");
    title.textContent = video.name;
    location.textContent = folderLabel(video.path.replace(/[\\/][^\\/]+$/, ""));
    detail.append(title, location);
    label.append(check, detail);
    return label;
  }));
  $("export-error").hidden = true;
  $("export-empty").hidden = !!annotated.length;
  exportControls();
  openPanel("export-dialog");
});

$("export-all").addEventListener("change", () => {
  for (const input of $("export-list").querySelectorAll("input")) input.checked = $("export-all").checked;
  exportControls();
});

let exportingNotes = false;
$("export-save").addEventListener("click", async () => {
  if (exportingNotes) return;
  const ids = [...$("export-list").querySelectorAll("input:checked")].map((item) => item.value);
  if (!ids.length) return;
  exportingNotes = true;
  $("export-error").hidden = true;
  exportControls();
  try {
    const path = await tauri.core.invoke("plugin:dialog|save", {
      options: { defaultPath: "Anotações de estudo.md", filters: [{ name: "Markdown", extensions: ["md"] }] },
    });
    if (!path) return;
    const count = await call("export", { ids, path });
    $("export-dialog").close();
    status(`Anotações exportadas de ${count} vídeo(s).`);
  } catch (error) {
    $("export-error").textContent = String(error);
    $("export-error").hidden = false;
  } finally {
    exportingNotes = false;
    exportControls();
  }
});

function calendarError(error = "") {
  $("calendar-error").textContent = error;
  $("calendar-error").hidden = !error;
}

async function refreshCalendar() {
  study = await call("agenda");
  renderCalendar();
}

let calendarView = "week";
let calendarArea = "chronogram";
const shortDay = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });

function renderCalendar() {
  const weekly = calendarView === "week";
  const planning = calendarArea === "chronogram";
  const overview = planning && weekly;
  const first = weekly ? new Date(selectedDay) : new Date(calendarMonth);
  if (weekly) first.setDate(first.getDate() - (overview ? (first.getDay() + 6) % 7 : first.getDay()));
  const last = new Date(first);
  last.setDate(first.getDate() + 6);
  $("month-name").textContent = weekly
    ? shortDay.format(first) + " – " + shortDay.format(last)
    : monthLabel.format(calendarMonth);
  $("calendar-week").setAttribute("aria-pressed", String(weekly));
  $("calendar-month").setAttribute("aria-pressed", String(!weekly));
  for (const [id, label] of [["month-back", weekly ? "Semana anterior" : "Mês anterior"],
    ["month-forward", weekly ? "Próxima semana" : "Próximo mês"]]) {
    $(id).title = label;
    $(id).setAttribute("aria-label", label);
  }
  const grid = $("calendar-grid");
  grid.replaceChildren();
  grid.classList.toggle("week-overview", overview);
  $("calendar-dialog").classList.toggle("chronogram-overview", overview);
  for (const weekday of overview ? [] : ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]) {
    const label = document.createElement("span");
    label.className = "weekday";
    label.textContent = weekday;
    grid.append(label);
  }
  for (let gap = 0; !weekly && gap < first.getDay(); gap++) grid.append(document.createElement("span"));
  const planned = new Set([
    ...study.plans.filter((item) => !item.finished), ...(study.lessons || []).filter((item) => !item.watched),
  ].map((item) => item.day));
  const recorded = new Set([
    ...study.history,
    ...(study.lessons || []).filter((item) => item.watched),
  ].map((item) => item.day));
  const today = dayKey(new Date());
  const [year, month] = [calendarMonth.getFullYear(), calendarMonth.getMonth()];
  const days = weekly ? 7 : new Date(year, month + 1, 0).getDate();
  for (let index = 0; index < days; index++) {
    const day = new Date(first);
    day.setDate(first.getDate() + index);
    const key = dayKey(day);
    const item = document.createElement("button");
    item.type = "button";
    item.className = "day";
    const descriptions = [dateLabel.format(day)];
    if (calendarArea === "chronogram" && (planned.has(key) || tasksFor(day).some((task) => !task.done.includes(key)))) {
      item.classList.add("has-plan");
      descriptions.push("Agendado");
    }
    if (calendarArea === "calendar" && (recorded.has(key) || localStorage.getItem(activityPrefix + key))) {
      item.classList.add("has-record");
      descriptions.push("Estudo registrado");
    }
    if (key === today) {
      item.setAttribute("aria-current", "date");
    }
    if (overview) {
      const tasks = tasksFor(day);
      const plans = study.plans.filter((plan) => plan.day === key);
      const lessons = (study.lessons || []).filter((lesson) => lesson.day === key);
      const names = [
        ...tasks.map((task) => task.title),
        ...plans.map((plan) => folderLabel(plan.folder)),
        ...(lessons.length ? [lessons.length === 1 ? "1 aula" : `${lessons.length} aulas`] : []),
      ];
      const date = document.createElement("span");
      date.className = "week-date";
      const number = document.createElement("strong");
      number.textContent = day.getDate();
      const weekday = document.createElement("small");
      weekday.textContent = weekdayShort.format(day).replace(".", "");
      date.append(number, weekday);
      const preview = document.createElement("span");
      preview.className = "week-preview";
      preview.textContent = names.join(" · ") || uiText("Sem planos", "No plans");
      const count = document.createElement("span");
      count.className = "week-count";
      const total = tasks.length + plans.length + lessons.length;
      const done = tasks.filter((task) => task.done.includes(key)).length +
        plans.filter((plan) => plan.finished).length + lessons.filter((lesson) => lesson.watched).length;
      count.textContent = total ? `${done}/${total}` : "";
      if (total) descriptions.push(`${done} de ${total} concluídos`);
      if (names.length) descriptions.push(names.join(", "));
      item.append(date, preview, count, icon("chevron"));
    } else {
      item.textContent = day.getDate();
    }
    item.setAttribute("aria-label", descriptions.join(", "));
    const selected = key === dayKey(selectedDay);
    item.setAttribute("aria-pressed", String(selected));
    item.tabIndex = selected ? 0 : -1;
    item.addEventListener("click", () => selectCalendarDay(day, true));
    item.addEventListener("keydown", (event) => {
      const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: overview ? -1 : -7, ArrowDown: overview ? 1 : 7 }[event.key];
      if (offset === undefined) return;
      event.preventDefault();
      const next = new Date(day);
      next.setDate(next.getDate() + offset);
      selectCalendarDay(next, true);
    });
    grid.append(item);
  }
  renderAgenda();
}

function selectCalendarDay(day, focus = false) {
  if (dayKey(day) !== dayKey(selectedDay)) {
    for (const item of $("study-history").querySelectorAll("details[open]")) item.open = false;
  }
  selectedDay = day;
  calendarMonth = new Date(day.getFullYear(), day.getMonth(), 1);
  renderCalendar();
  if (focus) $("calendar-grid").querySelector('[aria-pressed="true"]')?.focus();
}

$("calendar-today").addEventListener("click", () => selectCalendarDay(new Date(), true));

function renderAgenda() {
  const day = dayKey(selectedDay);
  const label = dateLabel.format(selectedDay);
  const date = label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
  $("agenda-date").textContent = day === dayKey(new Date()) ? `${uiText("Hoje", "Today")}, ${label}` : date;
  const options = folders.map((folder) => new Option(folderLabel(folder.id), folder.id));
  $("plan-folder").replaceChildren(new Option(uiText("Selecione uma pasta", "Select a folder"), ""), ...options);
  if (activeFolder) $("plan-folder").value = activeFolder;
  $("plan-add").disabled = $("planner-open").disabled = !folders.length;
  $("plan-list").replaceChildren(...study.plans.filter((plan) => plan.day === day).map((plan) => {
    const row = document.createElement("div");
    row.className = "plan-row";
    const folder = button(folderLabel(plan.folder), "folder");
    folder.className = "item";
    folder.append(document.createTextNode(folderLabel(plan.folder)));
    folder.disabled = !folders.some((item) => item.id === plan.folder);
    folder.addEventListener("click", () => {
      activeFolder = plan.folder;
      showFolderPicker(false);
      onStudyHome = false;
      $("calendar-dialog").close();
      render();
    });
    const check = button(plan.finished ? "Reabrir estudo" : "Concluir estudo", plan.finished ? "completed-square" : "pending-square");
    check.className = "icon-button watch-toggle";
    check.setAttribute("aria-pressed", String(!!plan.finished));
    check.addEventListener("click", () => changePlan(plan.folder, "toggle"));
    const remove = button("Remover do calendário", "remove");
    remove.className = "icon-button";
    remove.addEventListener("click", () => changePlan(plan.folder, "remove"));
    row.append(folder, check, remove);
    return row;
  }));
  renderLessonAgenda(day);
  renderTasks(day);
  if (calendarArea === "calendar") renderStudyChart();
  const activity = Object.values(activityFor(selectedDay));
  const watched = study.history.filter((video) => video.day === day);
  const videosForDay = new Map(activity.filter((item) => item.kind === "video").map((item) => [item.path, item]));
  for (const video of watched) {
    const item = videosForDay.get(video.path);
    videosForDay.set(video.path, { ...video, ...item, completed: true });
  }
  const groups = [["Vídeos", [...videosForDay.values()]], ["PDFs", activity.filter((item) => item.kind === "pdf")]];
  const expanded = new Set(Array.from($("study-history").querySelectorAll("details[open]"), (item) => item.dataset.group));
  $("study-history").replaceChildren(...groups.flatMap(([title, entries]) => {
    if (!entries.length) return [];
    const isPdf = title === "PDFs";
    const completed = entries.filter((entry) => entry.completed || entry.position >= entry.total).length;
    const advanced = entries.reduce((sum, entry) =>
      sum + Math.max(0, entry.position - (entry.firstPosition ?? entry.position)), 0);
    const details = document.createElement("details");
    details.className = "study-summary";
    details.dataset.group = title;
    details.open = expanded.has(title);
    const summary = document.createElement("summary");
    const heading = document.createElement("strong");
    heading.textContent = isPdf ? `${entries.length} ${uiText("PDF(s) aberto(s)", "PDF(s) opened")}` : `${entries.length} ${uiText("vídeo(s) estudado(s)", "video(s) studied")}`;
    const detail = document.createElement("small");
    detail.textContent = isPdf
      ? (advanced ? `+${advanced} ${uiText("pág. no dia", "pages today")}` : "Ver progresso")
      : `${completed} ${uiText("concluído(s)", "completed")}`;
    summary.append(icon(isPdf ? "library" : "play"), heading, detail, icon("chevron"));
    const list = document.createElement("ul");
    for (const entry of entries) {
      const item = document.createElement("li");
      const percent = entry.completed ? 100 : Math.min(100, Math.round(entry.position / entry.total * 100));
      const first = entry.firstPosition ?? entry.position;
      const pages = first === entry.position
        ? `${uiText("Página", "Page")} ${entry.position} ${uiText("de", "of")} ${entry.total}`
        : `${uiText("Pág.", "Pages")} ${first} → ${entry.position} ${uiText("de", "of")} ${entry.total}`;
      const name = document.createElement("span");
      name.textContent = entry.name;
      const progress = document.createElement("small");
      progress.textContent = isPdf ? `${pages} · ${percent}%` : `${percent}%`;
      item.append(name, progress);
      list.append(item);
    }
    details.append(summary, list);
    return [details];
  }));
  if (!$("study-history").childElementCount) {
    const empty = document.createElement("p");
    empty.textContent = "Nenhum estudo registrado neste dia.";
    $("study-history").append(empty);
  }
}

async function changePlan(folder, action) {
  try {
    calendarError();
    await call("plan", { day: dayKey(selectedDay), folder, action });
    await refreshCalendar();
  } catch (error) {
    calendarError(error);
  }
}

function showCalendarArea(area) {
  calendarArea = area;
  const planning = area === "chronogram";
  if (planning) calendarView = "week";
  $("calendar-title").textContent = planning ? "Cronograma" : "Calendário";
  for (const id of ["study-tasks", "plan-form", "lesson-list", "plan-list", "planned-label"]) $(id).hidden = !planning;
  for (const id of ["study-history", "study-chart", "studied-label"]) $(id).hidden = planning;
  document.querySelector(".legend-planned").hidden = !planning;
  document.querySelector(".legend-completed").hidden = planning;
  if (!planning) closePlanner();
  renderCalendar();
}

const dashboardCalendarCards = {
  chronogram: "dashboard-chronogram-card",
  calendar: "dashboard-calendar-card",
};
function sidePanelVisible(area) {
  return !workspace.classList.contains("hide-" + area);
}
function syncSideNavigation() {
  const dockMode = window.studyDock?.active;
  const focusMode = workspace.classList.contains("dashboard-focus");
  const contextVisible = !workspace.classList.contains("courses-collapsed");
  const compactContext = contextVisible && window.innerWidth <= 1100;
  for (const area of Object.keys(dashboardCalendarCards)) {
    const visible = dockMode ? window.studyDock.isVisible(area) : sidePanelVisible(area) && !focusMode && (area !== "calendar" || !contextVisible) && (area !== "chronogram" || !compactContext);
    $(area).setAttribute("aria-pressed", String(visible));
  }
}
function setSidePanelVisible(area, visible) {
  const panel = $("calendar-dialog");
  if (!visible && panel.open && calendarArea === area) panel.close();
  workspace.classList.toggle("hide-" + area, !visible);
  $(area === "calendar" ? "dashboard-right-panels" : dashboardCalendarCards[area]).hidden = !visible;
  localStorage.setItem("guia-show-" + area, String(visible));
  syncSideNavigation();
}
async function openCalendarArea(area, date = null, toggle = false) {
  const panel = $("calendar-dialog");
  const docked = window.studyDock?.active;
  const inline = true;
  if (toggle && panel.open && calendarArea === area) {
    panel.close();
    return;
  }
  if (date) {
    selectedDay = date;
    calendarMonth = new Date(date.getFullYear(), date.getMonth(), 1);
  }
  if (area === "calendar") calendarView = "month";
  const parent = $(dashboardCalendarCards[area]);
  if (docked) window.studyDock.reveal(area);
  else {
    if (workspace.classList.contains("dashboard-focus")) $("dashboard-focus").click();
    if (area === "calendar") setDrawerCollapsed(true);
    setSidePanelVisible(area, true);
  }
  if (panel.parentElement !== parent) {
    if (panel.open) panel.close();
    parent.append(panel);
  }
  panel.classList.toggle("calendar-inline", inline);
  showCalendarArea(area);
  openPanel("calendar-dialog");
  syncSideNavigation();
  try {
    calendarError();
    if (connected) await refreshCalendar();
  } catch (error) {
    calendarError(error);
  }
}
for (const area of Object.keys(dashboardCalendarCards)) {
  $(area).addEventListener("click", () => {
    if (window.studyDock?.active) {
      window.studyDock.togglePanel(area);
      return;
    }
    if (workspace.classList.contains("dashboard-focus")) {
      $("dashboard-focus").click();
      setSidePanelVisible(area, true);
      return;
    }
    if (!workspace.classList.contains("courses-collapsed") && (area === "calendar" || (area === "chronogram" && window.innerWidth <= 1100))) {
      setDrawerCollapsed(true);
      setSidePanelVisible(area, true);
      return;
    }
    setSidePanelVisible(area, !sidePanelVisible(area));
  });
}
$("calendar-dialog").addEventListener("close", () => {
  if ($("calendar-dialog").open) return;
  closePlanner();
  syncSideNavigation();
});
for (const [id, offset] of [["month-back", -1], ["month-forward", 1]]) {
  $(id).addEventListener("click", () => {
    if (calendarView === "week") {
      const day = new Date(selectedDay);
      day.setDate(day.getDate() + offset * 7);
      selectCalendarDay(day);
    } else {
      selectCalendarDay(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + offset, 1));
    }
  });
}
for (const [id, view] of [["calendar-week", "week"], ["calendar-month", "month"]]) {
  $(id).addEventListener("click", () => {
    calendarView = view;
    renderCalendar();
  });
}
$("plan-form").addEventListener("submit", (event) => {
  event.preventDefault();
  changePlan($("plan-folder").value, "add");
});
