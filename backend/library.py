from contextlib import contextmanager
from datetime import date
import json
import os
import subprocess
import sys
import tempfile
import sqlite3
from pathlib import Path

if sys.platform == "win32":
    DATA = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "VideoCaderno"
else:
    DATA = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share")) / "VideoCaderno"
DATABASE = DATA / "biblioteca.db"
VIDEO_EXTS = {".mp4", ".mkv", ".webm", ".mov", ".avi", ".m4v", ".wmv", ".mpeg", ".mpg", ".flv", ".ts", ".m2ts", ".3gp", ".ogv"}


def open_with_default_app(path):
    path = str(path)
    if sys.platform == "win32":
        os.startfile(path)
    elif sys.platform.startswith("linux"):
        subprocess.Popen(["xdg-open", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        raise OSError("A abertura externa está disponível no Windows e no Linux.")


@contextmanager
def open_db():
    db = sqlite3.connect(DATABASE)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


def setup():
    DATA.mkdir(parents=True, exist_ok=True)
    with open_db() as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS local_folder (id TEXT PRIMARY KEY, path TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS local_video (
                id TEXT PRIMARY KEY, path TEXT NOT NULL, name TEXT NOT NULL, modified REAL NOT NULL,
                notes TEXT NOT NULL DEFAULT '', watched INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS local_entry (
                folder TEXT NOT NULL, video TEXT NOT NULL, PRIMARY KEY (folder, video)
            );
            CREATE TABLE IF NOT EXISTS study_plan (
                day TEXT NOT NULL, folder TEXT NOT NULL, finished INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (day, folder)
            );
            CREATE TABLE IF NOT EXISTS study_history (
                day TEXT NOT NULL, video TEXT NOT NULL, PRIMARY KEY (day, video)
            );
            CREATE TABLE IF NOT EXISTS study_review (
                video TEXT NOT NULL, seconds INTEGER NOT NULL, PRIMARY KEY (video,seconds)
            );
            CREATE TABLE IF NOT EXISTS lesson_plan (
                folder TEXT NOT NULL, video TEXT NOT NULL, day TEXT NOT NULL,
                seconds INTEGER NOT NULL, estimated INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (folder,video)
            );
            CREATE TABLE IF NOT EXISTS pdf_document (
                id TEXT PRIMARY KEY, path TEXT NOT NULL, page INTEGER NOT NULL DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS pdf_page (
                document TEXT NOT NULL, page INTEGER NOT NULL, marks TEXT NOT NULL,
                PRIMARY KEY (document, page)
            );
            CREATE INDEX IF NOT EXISTS local_entry_video_idx ON local_entry(video);
            CREATE INDEX IF NOT EXISTS lesson_plan_day_idx ON lesson_plan(day);
        """)


def library():
    with open_db() as db:
        folders = [dict(row) for row in db.execute("SELECT * FROM local_folder ORDER BY path")]
        entries = db.execute("""
            SELECT local_video.*, local_entry.folder FROM local_video
            JOIN local_entry ON local_video.id=local_entry.video
        """)
        videos = {}
        for row in entries:
            video = videos.setdefault(row["id"], {key: row[key] for key in row.keys() if key != "folder"})
            video.setdefault("folders", []).append(row["folder"])
        return {"folders": folders, "videos": list(videos.values())}


def scan_folder(path):
    root = Path(path).resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Selecione uma pasta de vídeos.")
    folder = os.path.normcase(str(root))

    def failed(error):
        raise error

    files = []
    for directory, _, names in os.walk(root, onerror=failed):
        for name in names:
            file = Path(directory) / name
            if file.suffix.lower() not in VIDEO_EXTS:
                continue
            try:
                modified = file.stat().st_mtime
            except FileNotFoundError:
                continue
            files.append((os.path.normcase(str(file)), str(file), file.name, modified))
    with open_db() as db:
        db.execute("INSERT OR IGNORE INTO local_folder VALUES (?,?)", (folder, str(root)))
        db.execute("DELETE FROM local_entry WHERE folder=?", (folder,))
        prior_exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='video'").fetchone()
        prior = {}
        if prior_exists:
            for row in db.execute("SELECT path, notes, watched FROM video"):
                prior[os.path.normcase(os.path.normpath(row["path"]))] = (row["notes"], row["watched"])
        db.executemany("""
            INSERT INTO local_video VALUES (?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET path=excluded.path, name=excluded.name, modified=excluded.modified
        """, [(*item, *prior.get(item[0], ("", 0))) for item in files])
        db.executemany("INSERT INTO local_entry VALUES (?,?)", [(folder, item[0]) for item in files])
    return {"folder": folder, "count": len(files)}


def remove_folder(folder):
    with open_db() as db:
        db.execute("DELETE FROM local_entry WHERE folder=?", (folder,))
        db.execute("DELETE FROM local_folder WHERE id=?", (folder,))


def update_video(video_id, changes):
    with open_db() as db:
        if "notes" in changes:
            db.execute("UPDATE local_video SET notes=? WHERE id=?", (changes["notes"], video_id))
        if "watched" in changes:
            watched = bool(changes["watched"])
            row = db.execute("SELECT watched FROM local_video WHERE id=?", (video_id,)).fetchone()
            if row is not None and bool(row["watched"]) != watched:
                db.execute("UPDATE local_video SET watched=? WHERE id=?", (watched, video_id))
                if watched:
                    db.execute("INSERT OR IGNORE INTO study_history VALUES (?,?)", (date.today().isoformat(), video_id))
                else:
                    db.execute("DELETE FROM study_history WHERE day=? AND video=?", (date.today().isoformat(), video_id))


def open_video(video_id, folder=False, queue=()):
    with open_db() as db:
        row = db.execute("SELECT path FROM local_video WHERE id=?", (video_id,)).fetchone()
    if not row:
        raise ValueError("Vídeo fora da biblioteca.")
    path = Path(row["path"])
    if folder or len(queue) < 2:
        open_with_default_app(path.parent if folder else path)
        return
    if queue[0] != video_id:
        raise ValueError("A sequência deve começar no vídeo selecionado.")
    with open_db() as db:
        paths = {item["id"]: Path(item["path"]) for item in db.execute("SELECT id, path FROM local_video")}
    files = [paths[item] for item in queue if item in paths and paths[item].is_file()]
    if not files or files[0] != path:
        raise ValueError("O vídeo selecionado não está disponível.")
    if len(files) == 1:
        open_with_default_app(path)
        return

    # Keep each launch independent so a running player retains its original queue.
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", suffix=".m3u8", prefix="Guia-", delete=False,
    ) as playlist:
        playlist.write("#EXTM3U\n")
        playlist.writelines(f"{item}\n" for item in files)
    try:
        open_with_default_app(playlist.name)
    except OSError as error:
        raise ValueError("Não foi possível abrir a sequência. Associe arquivos .m3u8 a um player de vídeo.") from error


def agenda():
    with open_db() as db:
        plans = [dict(row) for row in db.execute("SELECT * FROM study_plan ORDER BY day, folder")]
        history = [dict(row) for row in db.execute("""
            SELECT study_history.day, local_video.name, local_video.path
            FROM study_history JOIN local_video ON study_history.video=local_video.id
            ORDER BY local_video.name
        """)]
        lessons = [dict(row) for row in db.execute("""
            SELECT lesson_plan.*,local_video.name,local_video.watched FROM lesson_plan
            JOIN local_video ON local_video.id=lesson_plan.video
            JOIN local_entry ON local_entry.video=lesson_plan.video AND local_entry.folder=lesson_plan.folder
            ORDER BY lesson_plan.rowid
        """)]
        return {"plans": plans, "history": history, "lessons": lessons}


def change_plan(day, folder, action):
    day = date.fromisoformat(day).isoformat()
    with open_db() as db:
        if action == "add":
            if not db.execute("SELECT 1 FROM local_folder WHERE id=?", (folder,)).fetchone():
                raise ValueError("Selecione uma pasta da biblioteca.")
            db.execute("INSERT OR IGNORE INTO study_plan(day,folder) VALUES (?,?)", (day, folder))
        elif action == "toggle":
            db.execute("UPDATE study_plan SET finished=1-finished WHERE day=? AND folder=?", (day, folder))
        elif action == "remove":
            db.execute("DELETE FROM study_plan WHERE day=? AND folder=?", (day, folder))
        else:
            raise ValueError("Ação inválida no calendário.")


def export_notes(ids, target):
    if not ids:
        raise ValueError("Selecione pelo menos uma anotação.")
    target = Path(target)
    if target.suffix.lower() != ".md":
        target = target.with_suffix(".md")
    with open_db() as db:
        rows = {row["id"]: row for row in db.execute("SELECT id,name,notes FROM local_video WHERE trim(notes)<>''")}
    parts = ["# Anotações de estudo"]
    for video_id in dict.fromkeys(ids):
        row = rows.get(video_id)
        if row:
            title = row["name"].replace(chr(10), " ").replace(chr(13), " ")
            parts.append(f"## {title}\n\n{row['notes'].strip()}")
    if len(parts) == 1:
        raise ValueError("Os vídeos selecionados ainda não têm anotações.")
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent, delete=False) as output:
            temporary = Path(output.name)
            output.write("\n\n".join(parts) + "\n")
        temporary.replace(target)
    finally:
        if temporary:
            temporary.unlink(missing_ok=True)
    return len(parts) - 1

MATERIAL_EXTS = {".pdf", ".ppt", ".pptx", ".doc", ".docx", ".txt", ".md", ".odt", ".odp", ".xlsx", ".csv", ".ipynb"}


def lesson_folder(video_id):
    with open_db() as db:
        row = db.execute("SELECT path FROM local_video WHERE id=?", (video_id,)).fetchone()
    if not row:
        raise ValueError("Aula fora da biblioteca.")
    return Path(row["path"]).parent.resolve(strict=True)


def material_destination(root, category=""):
    if not category:
        return root
    folder = root / "Materiais" / category
    if Path(category).name != category or folder.parent != root / "Materiais":
        raise ValueError("Pasta de materiais inválida.")
    folder = folder.resolve(strict=True)
    if not folder.is_dir() or not folder.is_relative_to(root / "Materiais"):
        raise ValueError("Pasta de materiais inválida.")
    return folder


def material_file(video_id, name):
    root = lesson_folder(video_id)
    file = (root / name).resolve(strict=True)
    if (not file.is_file() or file.suffix.lower() not in MATERIAL_EXTS
            or not (file.parent == root or file.parent.is_relative_to(root / "Materiais"))):
        raise ValueError("Material não encontrado na pasta da aula.")
    return file


def material_catalog(video_id, category=""):
    root = lesson_folder(video_id)
    parent = root / "Materiais"
    categories = sorted((item.name for item in parent.iterdir() if item.is_dir()
                         and item.resolve().is_relative_to(parent)), key=str.casefold) if parent.is_dir() else []
    folder = material_destination(root, category)
    files = [item.relative_to(root).as_posix() for item in folder.iterdir()
             if item.suffix.lower() in MATERIAL_EXTS and item.is_file()]
    return {"folders": categories, "files": sorted(files, key=str.casefold)}


def create_material_folder(video_id, name):
    root = lesson_folder(video_id)
    parent = root / "Materiais"
    parent.mkdir(exist_ok=True)
    if parent.resolve() != parent:
        raise ValueError("Pasta de materiais inválida.")
    folder = renamed_path(parent / "nova", name, False)
    folder.mkdir()
    return folder.name


def materials(video_id, name=None):
    if name is None:
        return material_catalog(video_id)["files"]
    open_with_default_app(material_file(video_id, name))


def review_queue():
    with open_db() as db:
        return [dict(row) for row in db.execute("""
            SELECT study_review.video, study_review.seconds, local_video.name
            FROM study_review JOIN local_video ON local_video.id=study_review.video
            WHERE EXISTS (SELECT 1 FROM local_entry WHERE video=study_review.video)
            ORDER BY study_review.rowid
        """)]


def change_review(video, seconds, enabled):
    seconds = int(seconds)
    if seconds < -1:
        raise ValueError("Trecho inválido.")
    with open_db() as db:
        if enabled:
            if not db.execute("SELECT 1 FROM local_entry WHERE video=?", (video,)).fetchone():
                raise ValueError("Aula fora da biblioteca.")
            db.execute("INSERT OR IGNORE INTO study_review VALUES (?,?)", (video, seconds))
        else:
            db.execute("DELETE FROM study_review WHERE video=? AND seconds=?", (video, seconds))


def save_lesson_plan(folder, items):
    with open_db() as db:
        allowed = {row["video"] for row in db.execute("""
            SELECT local_entry.video FROM local_entry JOIN local_video ON local_video.id=local_entry.video
            WHERE local_entry.folder=? AND local_video.watched=0
        """, (folder,))}
        for item in items:
            if item["video"] not in allowed:
                raise ValueError("Uma das aulas do plano está fora do curso ou já foi concluída.")
            day = date.fromisoformat(item["day"]).isoformat()
            seconds = int(item["seconds"])
            if seconds <= 0:
                raise ValueError("A duração da aula precisa ser positiva.")
            db.execute("""
                INSERT INTO lesson_plan VALUES (?,?,?,?,?)
                ON CONFLICT(folder,video) DO UPDATE SET day=excluded.day, seconds=excluded.seconds,
                estimated=excluded.estimated
            """, (folder, item["video"], day, seconds, bool(item.get("estimated"))))


def export_course(folder, destination, ids):
    from shutil import rmtree
    from urllib.parse import quote

    with open_db() as db:
        root = db.execute("SELECT path FROM local_folder WHERE id=?", (folder,)).fetchone()
        rows = {row["id"]: row for row in db.execute("""
            SELECT local_video.id,local_video.name,local_video.path,local_video.notes,local_video.watched
            FROM local_video JOIN local_entry ON local_entry.video=local_video.id WHERE local_entry.folder=?
        """, (folder,))}
        pdf_pages = list(db.execute("""
            SELECT pdf_document.path, pdf_page.page, pdf_page.marks FROM pdf_page
            JOIN pdf_document ON pdf_document.id=pdf_page.document
            ORDER BY pdf_document.path, pdf_page.page
        """))
    if not root or not rows:
        raise ValueError("Selecione um curso com pelo menos uma aula.")
    root = Path(root["path"])
    destination = Path(destination)
    temporary = Path(tempfile.mkdtemp(prefix=".guia-", dir=destination))
    try:
        modules = {}
        lesson_folders = {}
        for index, video_id in enumerate(dict.fromkeys(ids), 1):
            row = rows.get(video_id)
            if not row:
                continue
            relative = Path(row["path"]).relative_to(root)
            module = relative.parts[0] if len(relative.parts) > 1 else "Aulas gerais"
            if module not in modules:
                modules[module] = (f"{len(modules) + 1:02d} {module}", [])
            dirname, entries = modules[module]
            lesson_folders[Path(row["path"]).parent] = module
            (temporary / dirname).mkdir(exist_ok=True)
            name = f"{index:03d} {Path(row['name']).stem[:90]}.md"
            title = row["name"]
            watched = "Concluída" if row["watched"] else "Pendente"
            (temporary / dirname / name).write_text(
                f"# {title}\n\n{watched}\n\n{row['notes'].strip()}\n", encoding="utf-8"
            )
            entries.append(f"- [{title.replace('[', '(').replace(']', ')')}]({quote(dirname + '/' + name)})")
        if not modules:
            raise ValueError("Nenhuma aula disponível para exportar.")
        documents = {}
        for item in pdf_pages:
            path = Path(item["path"])
            module = lesson_folders.get(path.parent)
            if module is None and path.parent.parent.name == "Materiais":
                module = lesson_folders.get(path.parent.parent.parent)
            marks = json.loads(item["marks"])
            if module is not None and marks:
                documents.setdefault((module, path), []).append((item["page"], marks))
        for index, ((module, pdf), annotated) in enumerate(documents.items(), 1):
            dirname, entries = modules[module]
            directory = temporary / dirname / "PDFs"
            directory.mkdir(exist_ok=True)
            name = f"{index:03d} {pdf.stem[:90]}.md"
            content = [f"# {pdf.name}"]
            for page, marks in annotated:
                notes = [mark["text"] for mark in marks if mark.get("kind") == "note" and mark.get("text")]
                highlights = sum(mark.get("kind") == "highlight" for mark in marks)
                drawings = sum(mark.get("kind") == "pen" for mark in marks)
                blocks = [f"## Página {page}", *notes]
                if highlights or drawings:
                    blocks.append(f"Marcações no Guia: {highlights} destaque(s), {drawings} desenho(s).")
                content.append("\n\n".join(blocks))
            (directory / name).write_text("\n\n".join(content) + "\n", encoding="utf-8")
            title = pdf.name.replace("[", "(").replace("]", ")")
            entries.append(f"- [Notas de {title}]({quote(dirname + '/PDFs/' + name)})")
        content = [f"# {root.name or 'Curso'}"]
        for module, (_, entries) in modules.items():
            content.append("## " + module + "\n\n" + "\n".join(entries))
        (temporary / "Índice.md").write_text("\n\n".join(content) + "\n", encoding="utf-8")
        base = (root.name or "Curso")[:60].rstrip(" .") or "Curso"
        suffix = 1
        while True:
            label = f"{base} — Guia" + (f" ({suffix})" if suffix > 1 else "")
            target = destination / label
            try:
                temporary.rename(target)
                return str(target)
            except FileExistsError:
                suffix += 1
    finally:
        if (temporary.exists() and temporary.name.startswith(".guia-")
                and temporary.resolve().parent == destination.resolve()):
            rmtree(temporary)


def open_pdf(video_id, name):
    file = material_file(video_id, name)
    if file.suffix.lower() != ".pdf":
        raise ValueError("O arquivo selecionado não é um PDF.")
    path = file.resolve(strict=True)
    document = os.path.normcase(str(path))
    with open_db() as db:
        db.execute("INSERT OR IGNORE INTO pdf_document(id,path) VALUES (?,?)", (document, str(path)))
        row = db.execute("SELECT page FROM pdf_document WHERE id=?", (document,)).fetchone()
        pages = {item["page"]: json.loads(item["marks"]) for item in db.execute(
            "SELECT page, marks FROM pdf_page WHERE document=?", (document,)
        )}
    return {"id": document, "pdf_path": str(path), "page": row["page"], "pages": pages}


def save_pdf(document, page, marks=None):
    if not isinstance(page, int) or isinstance(page, bool) or page < 1:
        raise ValueError("Página inválida.")
    with open_db() as db:
        if not db.execute("SELECT 1 FROM pdf_document WHERE id=?", (document,)).fetchone():
            raise ValueError("PDF fora da biblioteca.")
        if marks is None:
            db.execute("UPDATE pdf_document SET page=? WHERE id=?", (page, document))
        else:
            db.execute("""
                INSERT INTO pdf_page(document,page,marks) VALUES (?,?,?)
                ON CONFLICT(document,page) DO UPDATE SET marks=excluded.marks
            """, (document, page, json.dumps(marks, ensure_ascii=False)))

def import_materials(video_id, sources, category=""):
    from shutil import copyfile

    with open_db() as db:
        row = db.execute("""
            SELECT path FROM local_video WHERE id=? AND EXISTS (
                SELECT 1 FROM local_entry WHERE video=local_video.id
            )
        """, (video_id,)).fetchone()
    if not row:
        raise ValueError("Selecione uma aula para adicionar materiais.")
    folder = material_destination(Path(row["path"]).parent.resolve(strict=True), category)
    imported, skipped = [], []
    for source in dict.fromkeys(sources):
        file = Path(source)
        if not file.is_file() or file.suffix.lower() not in MATERIAL_EXTS:
            skipped.append(file.name)
            continue
        destination = folder / file.name
        if destination.exists():
            skipped.append(file.name)
            continue
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=folder, delete=False) as staged:
                temporary = Path(staged.name)
            copyfile(file, temporary)
            temporary.rename(destination)
            imported.append(file.name)
        except OSError:
            skipped.append(file.name)
        finally:
            if temporary:
                temporary.unlink(missing_ok=True)
    return {"imported": imported, "skipped": skipped}


def renamed_path(path, new_name, keep_extension):
    import re

    new_name = new_name.strip()
    if not new_name or new_name.endswith(".") or re.search(r'[<>:"/\\|?*\x00-\x1f]', new_name):
        raise ValueError("Digite um nome de arquivo válido.")
    name = new_name + path.suffix if keep_extension else new_name
    if Path(name).is_reserved() or len(name) > 240:
        raise ValueError("Esse nome não é aceito pelo Windows.")
    return path.with_name(name)


def update_paths(db, table, references, original, renamed):
    changes = {}
    for row in db.execute(f"SELECT id,path FROM {table}").fetchall():
        previous = Path(row["path"])
        if previous == original:
            current = renamed
        elif previous.is_relative_to(original):
            current = renamed / previous.relative_to(original)
        else:
            continue
        previous_id = row["id"]
        current_id = os.path.normcase(str(current))
        if previous_id != current_id and db.execute(f"SELECT 1 FROM {table} WHERE id=?", (current_id,)).fetchone():
            raise ValueError("Já há um registro com esse nome na biblioteca.")
        db.execute(f"UPDATE {table} SET id=?,path=? WHERE id=?", (current_id, str(current), previous_id))
        if table == "local_video":
            db.execute("UPDATE local_video SET name=? WHERE id=?", (current.name, current_id))
        for ref, column in references:
            db.execute(f"UPDATE {ref} SET {column}=? WHERE {column}=?", (current_id, previous_id))
        changes[previous_id] = current_id
    return changes


def rename_library_item(kind, identifier, new_name, material_name=None):
    if kind == "material":
        original = material_file(identifier, material_name)
    elif kind in {"folder", "video"}:
        table = "local_folder" if kind == "folder" else "local_video"
        with open_db() as db:
            row = db.execute(f"SELECT path FROM {table} WHERE id=?", (identifier,)).fetchone()
        original = Path(row["path"]) if row else None
    else:
        raise ValueError("Tipo de arquivo inválido.")
    if original is None or not original.exists():
        raise ValueError("O item já não está disponível na pasta.")
    renamed = renamed_path(original, new_name, kind != "folder")
    result = {"folders": {}, "videos": {}, "name": renamed.name}
    if kind == "material":
        result["material"] = renamed.relative_to(lesson_folder(identifier)).as_posix()
    if original.name == renamed.name:
        return result
    if renamed.exists() and os.path.normcase(str(original)) != os.path.normcase(str(renamed)):
        raise ValueError("Já existe um item com esse nome nesta pasta.")
    changed = False
    try:
        with open_db() as db:
            db.execute("BEGIN IMMEDIATE")
            if kind == "folder":
                result["folders"] = update_paths(db, "local_folder", [
                    ("local_entry", "folder"), ("study_plan", "folder"), ("lesson_plan", "folder")
                ], original, renamed)
            if kind in {"folder", "video"}:
                result["videos"] = update_paths(db, "local_video", [
                    ("local_entry", "video"), ("study_history", "video"),
                    ("study_review", "video"), ("lesson_plan", "video")
                ], original, renamed)
            if kind in {"folder", "material"}:
                update_paths(db, "pdf_document", [("pdf_page", "document")], original, renamed)
            original.rename(renamed)
            changed = True
    except Exception:
        if changed:
            renamed.rename(original)
        raise
    return result


def move_material(video_id, name, category):
    original = material_file(video_id, name)
    root = lesson_folder(video_id)
    destination = material_destination(root, category) / original.name
    if destination == original:
        return name
    if destination.exists():
        raise ValueError("Já existe um arquivo com esse nome na pasta de destino.")
    changed = False
    try:
        with open_db() as db:
            db.execute("BEGIN IMMEDIATE")
            update_paths(db, "pdf_document", [("pdf_page", "document")], original, destination)
            original.rename(destination)
            changed = True
    except Exception:
        if changed:
            destination.rename(original)
        raise
    return destination.relative_to(root).as_posix()


def remove_material(video_id, name):
    """Move a material out of the lesson, retaining the file and PDF annotations."""
    from uuid import uuid4

    original = material_file(video_id, name)
    root = lesson_folder(video_id)
    trash = root / ".guia-removidos"
    trash.mkdir(exist_ok=True)
    if trash.resolve() != trash or not trash.is_dir():
        raise ValueError("Pasta de materiais removidos inválida.")
    token = uuid4().hex
    slot = trash / token
    slot.mkdir()
    destination = slot / original.name
    changed = False
    try:
        with open_db() as db:
            db.execute("BEGIN IMMEDIATE")
            update_paths(db, "pdf_document", [("pdf_page", "document")], original, destination)
            original.rename(destination)
            changed = True
    except Exception:
        if changed:
            destination.rename(original)
        slot.rmdir()
        raise
    return {"token": token, "name": original.relative_to(root).as_posix()}


def restore_material(video_id, token, name):
    from uuid import UUID

    if UUID(token).hex != token:
        raise ValueError("Material removido inválido.")
    root = lesson_folder(video_id)
    trash = root / ".guia-removidos"
    slot = trash / token
    relative = Path(name)
    if relative.is_absolute() or ".." in relative.parts or relative.suffix.lower() not in MATERIAL_EXTS:
        raise ValueError("Material removido inválido.")
    original = slot / relative.name
    if trash.resolve() != trash or slot.resolve() != slot or original.resolve(strict=True) != original or not original.is_file():
        raise ValueError("Material removido inválido.")
    parent = (root / relative.parent).resolve(strict=True)
    if not parent.is_dir() or not (parent == root or parent.is_relative_to(root / "Materiais")):
        raise ValueError("Pasta de materiais inválida.")
    destination = parent / relative.name
    if destination.exists():
        raise ValueError("Já existe um arquivo com esse nome na pasta de destino.")
    changed = False
    try:
        with open_db() as db:
            db.execute("BEGIN IMMEDIATE")
            update_paths(db, "pdf_document", [("pdf_page", "document")], original, destination)
            original.rename(destination)
            changed = True
    except Exception:
        if changed:
            destination.rename(original)
        raise
    slot.rmdir()
    return destination.relative_to(root).as_posix()
