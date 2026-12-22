"use strict";
(() => {
  const editor = document.getElementById("notes");
  const panel = document.getElementById("notes-library");
  const toggle = document.getElementById("notes-library-toggle");
  const query = document.getElementById("notes-library-query");
  const list = document.getElementById("notes-library-list");
  const empty = document.getElementById("notes-library-empty");
  const preview = document.getElementById("notes-image-preview");
  const imageInput = document.getElementById("notes-image-file");
  const lang = (pt,en) => localStorage.getItem("guia-settings-language") === "en" ? en : pt;
  const attachments = new Map();
  const imagePattern = () => /!\[([^\]\n]*)\]\((data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)\)/g;
  const editorImagePattern = () => /!\[([^\]\n]*)\]\(guia-image:([a-zA-Z0-9-]+)\)/g;
  window.prepareNoteEditor = value => {
    attachments.clear();
    return String(value || "").replace(imagePattern(), (full,label,data) => {
      const id=crypto.randomUUID(); attachments.set(id,data); return `![${label}](guia-image:${id})`;
    });
  };
  window.serializeNoteContent = value => String(value).replace(editorImagePattern(), (full,label,id) => {
    const data=attachments.get(id); return data ? `![${label}](${data})` : full;
  });
  const plainText = value => String(value || "").replace(imagePattern(), () => lang("[imagem]", "[image]")).replace(/\s+/g, " ").trim();
  function updateLanguage() {
    toggle.querySelector('[data-note-ui="allNotes"]').textContent = lang("Todas as anotações", "All notes");
    toggle.setAttribute("aria-label", lang("Todas as anotações", "All notes"));
    document.querySelector('[data-note-ui="back"]').textContent = lang("Voltar", "Back");
    document.querySelector('[data-note-ui="exportAll"]').textContent = lang("Exportar todas", "Export all");
    document.getElementById("notes-library-back").setAttribute("aria-label",lang("Voltar às anotações", "Back to notes"));
    query.placeholder = lang("Buscar por aula ou anotação...", "Search lessons or notes...");
    query.setAttribute("aria-label", lang("Buscar anotações", "Search notes"));
    const add = document.getElementById("notes-add-image"); add.title = lang("Inserir imagem", "Insert image"); add.setAttribute("aria-label", lang("Inserir imagem", "Insert image"));
    panel.setAttribute("aria-label", lang("Todas as anotações", "All notes"));
    renderList(); renderImages();
  }
  let exportingAll = false;
  function renderList() {
    const annotated = videos.filter(v => typeof v.notes === "string" && v.notes.trim());
    document.getElementById("notes-library-count").textContent = annotated.length ? String(annotated.length) : "";
    document.getElementById("notes-export-all").disabled = !annotated.length || exportingAll;
    if (panel.hidden) return;
    const term = query.value.trim().toLocaleLowerCase();
    const matching = annotated.filter(v => (v.name + " " + plainText(v.notes)).toLocaleLowerCase().includes(term)).sort(compareVideos);
    list.replaceChildren(...matching.map(v => {
      const row=document.createElement("button"); row.type="button"; row.className="notes-library-item";
      const name=document.createElement("strong"); name.textContent=v.name;
      const location=document.createElement("small"); location.textContent=(v.folders || []).map(folderLabel).join(" · ");
      const excerpt=document.createElement("span"); excerpt.textContent=plainText(v.notes).slice(0,160);
      row.append(name, location, excerpt);
      row.addEventListener("click", () => { jumpToLesson(v, null); setOpen(false); editor.focus(); });
      return row;
    }));
    empty.hidden=matching.length>0;
    empty.textContent=annotated.length ? lang("Nenhuma anotação encontrada.", "No notes found.") : lang("Você ainda não tem anotações.", "You have no notes yet.");
  }
  function setOpen(open) {
    panel.hidden=!open; document.getElementById("notes-editor").hidden=open; toggle.setAttribute("aria-expanded", String(open));
    if(open) { renderList(); query.focus(); } else { toggle.focus(); }
  }
  toggle.addEventListener("click", () => setOpen(panel.hidden));
  document.getElementById("notes-library-back").addEventListener("click", () => setOpen(false));
  document.getElementById("notes-export-all").addEventListener("click", async () => {
    if (exportingAll) return;
    const ids=videos.filter(v => typeof v.notes === "string" && v.notes.trim()).map(v => v.id);
    if (!ids.length) return;
    const feedback=document.getElementById("notes-library-feedback"); feedback.hidden=true;
    if (!tauri?.core?.invoke) { feedback.textContent=lang("A exportação está disponível no aplicativo.","Export is available in the app."); feedback.hidden=false; return; }
    exportingAll=true; renderList();
    try {
      const path=await tauri.core.invoke("plugin:dialog|save", {options:{defaultPath:lang("Anotações de estudo.md", "Study notes.md"),filters:[{name:"Markdown",extensions:["md"]}]}});
      if(!path) return;
      const count=await call("export",{ids,path});
      feedback.textContent=lang(`${count} anotação(ões) exportada(s).`, `${count} note(s) exported.`); feedback.hidden=false;
    } catch(error) { feedback.textContent=lang("Não foi possível exportar: ","Could not export: ")+String(error); feedback.hidden=false; }
    finally { exportingAll=false; renderList(); }
  });
  query.addEventListener("input", renderList);
  function renderImages() {
    const matches=[...editor.value.matchAll(editorImagePattern())].filter(match => attachments.has(match[2]));
    preview.hidden=!matches.length;
    preview.replaceChildren(...matches.map(match => {
      const figure=document.createElement("figure");
      const img=document.createElement("img"); img.src=attachments.get(match[2]); img.alt=match[1] || lang("Imagem da anotação", "Note image"); img.loading="lazy";
      const open=document.createElement("button"); open.type="button"; open.className="note-image-open"; open.setAttribute("aria-label",lang("Ampliar imagem", "Enlarge image")); open.setAttribute("aria-pressed","false"); open.append(img);
      open.addEventListener("click", () => { const expanded=figure.classList.toggle("is-expanded"); open.setAttribute("aria-pressed",String(expanded)); open.setAttribute("aria-label",expanded ? lang("Reduzir imagem", "Shrink image") : lang("Ampliar imagem", "Enlarge image")); });
      const remove=document.createElement("button"); remove.type="button"; remove.className="icon-button note-image-remove"; remove.setAttribute("aria-label",lang("Remover imagem", "Remove image")); remove.title=remove.getAttribute("aria-label"); remove.append(icon("close"));
      remove.addEventListener("click", () => { const at=editor.value.indexOf(match[0]); if(at<0)return; editor.setRangeText("",at,at+match[0].length,"end"); editor.dispatchEvent(new Event("input",{bubbles:true})); editor.focus(); });
      figure.append(open,remove); return figure;
    }));
  }
  function insertImage(file) {
    if(!file || !activeVideo || editor.disabled) return;
    if(!["image/png","image/jpeg","image/webp","image/gif"].includes(file.type)) { status(lang("Use uma imagem PNG, JPEG, WebP ou GIF.","Use a PNG, JPEG, WebP or GIF image."),true); return; }
    if(file.size>2*1024*1024) { status(lang("A imagem deve ter no máximo 2 MB.","The image must be 2 MB or smaller."),true); return; }
    const owner=activeVideo.id, start=editor.selectionStart, end=editor.selectionEnd, original=editor.value;
    const reader=new FileReader(); reader.onerror=()=>status(lang("Não foi possível ler a imagem.","Could not read the image."),true);
    reader.onload=()=>{
      if(activeVideo?.id!==owner) { status(lang("Abra novamente a aula antes de inserir a imagem.","Reopen the lesson before inserting the image."),true); return; }
      const label=(file.name || "").replace(/[\[\]\r\n]/g, " ").trim() || lang("Imagem", "Image");
      const id=crypto.randomUUID(); attachments.set(id,reader.result);
      const changed = editor.value !== original;
      const position = changed ? editor.selectionStart : start;
      editor.setRangeText(`![${label}](guia-image:${id})`, position, changed ? position : end, "end"); editor.dispatchEvent(new Event("input",{bubbles:true})); editor.focus();
    }; reader.readAsDataURL(file);
  }
  document.getElementById("notes-add-image").addEventListener("click",()=>imageInput.click());
  imageInput.addEventListener("change",()=>{ insertImage(imageInput.files[0]); imageInput.value=""; });
  editor.addEventListener("paste", event=>{ const item=[...(event.clipboardData?.items || [])].find(i=>i.kind==="file" && i.type.startsWith("image/")); if(item) {event.preventDefault(); insertImage(item.getAsFile());} });
  editor.addEventListener("input",()=>{renderImages();renderList();});
  window.addEventListener("guia-notes-video-change",()=>queueMicrotask(()=>{renderImages();renderList();}));
  document.getElementById("nav-notes").addEventListener("click",()=>queueMicrotask(renderList));
  document.getElementById("settings-language").addEventListener("change",updateLanguage);
  if (activeVideo && editor.value) editor.value = window.prepareNoteEditor(activeVideo.notes || editor.value);
  updateLanguage();
})();
