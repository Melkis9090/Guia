import { getDocument, GlobalWorkerOptions } from "./vendor/pdfjs/pdf.min.mjs";

const vendor = new URL("./vendor/pdfjs/", import.meta.url);
GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", vendor).href;

const panel = $("pdf-panel");
const scroll = $("pdf-scroll");
const pageCanvas = $("pdf-page-canvas");
const ink = $("pdf-ink");
let reading = null;
let lastReadingInput = 0;
function noteReadingInput() { lastReadingInput = performance.now(); }
for (const event of ["pointerdown", "wheel", "keydown"]) panel.addEventListener(event, noteReadingInput);

function recordPdf(seconds = 0) {
  if (panel.hidden || !reading?.pdf || paintedPage !== page) return;
  recordStudyActivity({ kind: "pdf", id: reading.id, name: $("pdf-title").textContent,
    position: page, total: reading.pdf.numPages }, seconds);
}

let readingTick = performance.now();
setInterval(() => {
  const now = performance.now();
  const elapsed = (now - readingTick) / 1000;
  readingTick = now;
  if (document.hasFocus() && !document.hidden && now - lastReadingInput < 120000 &&
      elapsed <= 7 && (player.paused || player.ended)) recordPdf(elapsed);
}, 5000);
let generation = 0;
let renderVersion = 0;
let drawing = null;
let editing = null;
let pending = Promise.resolve();
let tool = "read";
let zoom = 1;
let page = 1;
let paintedPage = 0;

function message(text = "", error = false) {
  const bar = $("pdf-status");
  bar.textContent = text;
  bar.hidden = !text;
  bar.classList.toggle("error", error);
}

function controls() {
  const total = reading?.pdf?.numPages || 0;
  const ready = total > 0;
  $("pdf-page").value = page;
  $("pdf-page").max = total || 1;
  $("pdf-page").disabled = !ready;
  $("pdf-prev").disabled = !ready || page <= 1;
  $("pdf-next").disabled = !ready || page >= total;
  $("pdf-zoom-out").disabled = !ready || zoom <= .75;
  $("pdf-zoom-in").disabled = !ready || zoom >= 2;
  $("pdf-undo").disabled = !ready || !marks().length;
  $("pdf-total").textContent = "/ " + total;
  $("pdf-zoom").textContent = Math.round(zoom * 100) + "%";
  for (const item of document.querySelectorAll("[data-pdf-tool]")) item.disabled = !ready;
}

function marks() {
  return reading?.pages?.[page] || [];
}

function persist(data) {
  const request = { document: reading.id, page, ...data };
  const id = reading.id;
  pending = pending.catch(() => {}).then(() => call("pdf_save", request)).catch((error) => {
    if (reading?.id === id) message((localStorage.getItem("guia-settings-language") === "en" ? "Could not save: " : "Não foi possível salvar: ") + error, true);
    else status(error, true);
  });
  return pending;
}

function saveMarks(next) {
  reading.pages[page] = next;
  persist({ marks: next });
  paintMarks();
  renderNotes();
  controls();
}

function chooseTool(value) {
  tool = value;
  panel.dataset.tool = value;
  for (const item of document.querySelectorAll("[data-pdf-tool]")) {
    item.setAttribute("aria-pressed", String(item.dataset.pdfTool === value));
  }
}

async function closeReader() {
  closeNote();
  generation++;
  renderVersion++;
  paintedPage = 0;
  drawing = null;
  editing = null;
  panel.hidden = true;
  const task = reading?.task;
  reading = null;
  await task?.destroy().catch(() => {});
}

async function openReader(selection) {
  await closeReader();
  const current = ++generation;
  panel.hidden = false;
  $("pdf-title").textContent = selection.name.split("/").at(-1);
  $("pdf-notes").replaceChildren();
  pageCanvas.width = ink.width = 0;
  pageCanvas.height = ink.height = 0;
  page = 1;
  zoom = 1;
  chooseTool("read");
  controls();
  message("Abrindo PDF…");
  try {
    await pending;
    const data = await call("pdf_open", selection);
    if (current !== generation) return;
    reading = data;
    const task = getDocument({
      url: tauri.core.convertFileSrc(data.pdf_path),
      cMapUrl: new URL("cmaps/", vendor).href,
      cMapPacked: true,
      standardFontDataUrl: new URL("standard_fonts/", vendor).href,
      useWasm: false,
      isEvalSupported: false,
    });
    reading.task = task;
    reading.pdf = await task.promise;
    if (current !== generation) return;
    localStorage.setItem("last-pdf", JSON.stringify(selection));
    page = Math.min(Math.max(1, data.page), reading.pdf.numPages);
    controls();
    noteReadingInput();
    await renderPage(true);
  } catch (error) {
    if (current === generation) message((localStorage.getItem("guia-settings-language") === "en" ? "Could not open this PDF: " : "Não foi possível abrir este PDF: ") + (error.message || error), true);
  }
}

async function renderPage(resetScroll = false) {
  if (editing && page !== editing.page) closeNote();
  if (!reading?.pdf) return;
  const current = ++renderVersion;
  drawing = null;
  try {
    const documentPage = await reading.pdf.getPage(page);
    if (current !== renderVersion) return;
    const natural = documentPage.getViewport({ scale: 1 });
    const width = Math.max(200, scroll.clientWidth - 12);
    const scale = width / natural.width * zoom;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const view = documentPage.getViewport({ scale: scale * pixelRatio });
    const frame = document.createElement("canvas");
    frame.width = Math.ceil(view.width);
    frame.height = Math.ceil(view.height);
    await documentPage.render({ canvas: frame, viewport: view }).promise;
    if (current !== renderVersion) return;
    for (const canvas of [pageCanvas, ink]) {
      canvas.width = frame.width;
      canvas.height = frame.height;
      canvas.style.width = Math.ceil(view.width / pixelRatio) + "px";
      canvas.style.height = Math.ceil(view.height / pixelRatio) + "px";
    }
    pageCanvas.getContext("2d").drawImage(frame, 0, 0);
    paintedPage = page;
    recordPdf();
    pageCanvas.setAttribute("aria-label", (localStorage.getItem("guia-settings-language") === "en" ? "Document page " : "Página ") + page + (localStorage.getItem("guia-settings-language") === "en" ? "" : " do documento"));
    if (resetScroll) scroll.scrollTo(0, 0);
    message();
    paintMarks();
    renderNotes();
    controls();
  } catch (error) {
    if (current === renderVersion) message((localStorage.getItem("guia-settings-language") === "en" ? "Could not render page: " : "Não foi possível renderizar a página: ") + (error.message || error), true);
  }
}

function goToPage(value) {
  const next = Math.min(reading?.pdf?.numPages || 1, Math.max(1, Math.trunc(Number(value) || page)));
  if (!reading?.pdf || next === page) {
    controls();
    return;
  }
  page = next;
  controls();
  persist({});
  renderPage(true);
}

function point(event) {
  const box = ink.getBoundingClientRect();
  const clamp = (n) => Math.min(1, Math.max(0, n));
  return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
}

function paintMarks() {
  const ctx = ink.getContext("2d");
  const { width, height } = ink;
  ctx.clearRect(0, 0, width, height);
  if (!width || !height) return;
  let noteNumber = 0;
  for (const mark of [...marks(), ...(drawing ? [drawing] : [])]) {
    if (mark.kind === "highlight") {
      const [x, y] = mark.start;
      ctx.fillStyle = "#ffcc3977";
      ctx.fillRect(x * width, y * height, (mark.end[0] - x) * width, (mark.end[1] - y) * height);
    } else if (mark.kind === "pen") {
      ctx.beginPath();
      ctx.strokeStyle = "#285fa8";
      ctx.lineWidth = Math.max(2, width / 210);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const [index, [x, y]] of mark.points.entries()) {
        if (index) ctx.lineTo(x * width, y * height);
        else ctx.moveTo(x * width, y * height);
      }
      ctx.stroke();
    } else if (mark.kind === "note") {
      noteNumber++;
      const x = mark.point[0] * width;
      const y = mark.point[1] * height;
      const size = Math.max(8, width / 34);
      ctx.fillStyle = "#254a87";
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = Math.round(size * 1.25) + "px Segoe UI";
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(noteNumber), x, y);
    }
  }
}

function renderNotes() {
  let number = 0;
  $("pdf-notes").replaceChildren(...marks().flatMap((mark, index) => {
    if (mark.kind !== "note") return [];
    number++;
    const row = document.createElement("li");
    const item = button(`Nota ${number}: ${mark.text}`, "note");
    item.className = "item";
    item.append(document.createTextNode(`${number}. ${mark.text}`));
    item.addEventListener("click", () => editNote(mark.point, index));
    row.append(item);
    return [row];
  }));
}

function editNote(position, index = -1) {
  editing = { position, index, page };
  $("pdf-note-text").value = marks()[index]?.text || "";
  $("pdf-note-delete").hidden = index < 0;
  $("pdf-note-dialog").hidden = false;
  $("pdf-note-text").focus();
}

$("pdf-note-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!editing || page !== editing.page) return;
  const text = $("pdf-note-text").value.trim();
  if (!text) return;
  const next = marks().slice();
  const note = { kind: "note", point: editing.position, text };
  if (editing.index < 0) next.push(note);
  else next[editing.index] = note;
  saveMarks(next);
  closeNote();
});
$("pdf-note-delete").addEventListener("click", () => {
  if (editing?.index >= 0 && page === editing.page) {
    saveMarks(marks().filter((_, index) => index !== editing.index));
    closeNote();
  }
});
function closeNote() {
  editing = null;
  $("pdf-note-dialog").hidden = true;
}

$("pdf-note-dialog-close").addEventListener("click", closeNote);
$("pdf-note-text").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.stopPropagation();
    closeNote();
  }
});

ink.addEventListener("pointerdown", (event) => {
  if (!reading?.pdf || paintedPage !== page || event.button !== 0) return;
  const position = point(event);
  const existing = marks().findIndex((mark) => mark.kind === "note" &&
    Math.hypot(mark.point[0] - position[0], mark.point[1] - position[1]) < .035);
  if (tool === "note" || (tool === "read" && existing >= 0)) {
    editNote(existing >= 0 ? marks()[existing].point : position, existing);
  } else if (tool === "pen" || tool === "highlight") {
    ink.setPointerCapture(event.pointerId);
    drawing = tool === "pen" ? { kind: "pen", points: [position] } :
      { kind: "highlight", start: position, end: position };
  }
});
ink.addEventListener("pointermove", (event) => {
  if (!drawing) return;
  const position = point(event);
  if (drawing.kind === "pen") {
    if (drawing.points.length < 3000) drawing.points.push(position);
  } else drawing.end = position;
  paintMarks();
});
ink.addEventListener("pointerup", () => {
  if (!drawing) return;
  const mark = drawing;
  drawing = null;
  const valid = mark.kind === "pen" ? mark.points.length > 1 :
    Math.abs(mark.start[0] - mark.end[0]) > .003 && Math.abs(mark.start[1] - mark.end[1]) > .003;
  if (valid) saveMarks([...marks(), mark]);
  else paintMarks();
});
ink.addEventListener("pointercancel", () => { drawing = null; paintMarks(); });

for (const item of document.querySelectorAll("[data-pdf-tool]")) {
  item.addEventListener("click", () => chooseTool(item.dataset.pdfTool));
}
$("pdf-close").addEventListener("click", () => closeReader());
$("pdf-prev").addEventListener("click", () => goToPage(page - 1));
$("pdf-next").addEventListener("click", () => goToPage(page + 1));
$("pdf-page").addEventListener("change", () => goToPage($("pdf-page").value));
$("pdf-undo").addEventListener("click", () => saveMarks(marks().slice(0, -1)));
for (const [id, delta] of [["pdf-zoom-out", -.25], ["pdf-zoom-in", .25]]) {
  $(id).addEventListener("click", () => {
    zoom = Math.max(.75, Math.min(2, zoom + delta));
    controls();
    renderPage();
  });
}
let resizeTimer;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (!panel.hidden) renderPage(); }, 100);
}).observe(scroll);
window.addEventListener("open-course-pdf", (event) => openReader(event.detail));

window.addEventListener("close-course-pdf", closeReader);
