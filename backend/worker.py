import json
import os
import sys

if sys.platform == "win32":
    import msvcrt
else:
    import fcntl

from library import DATA, agenda, change_plan, export_notes, export_course, library, materials, import_materials, material_catalog, create_material_folder, move_material, remove_material, restore_material, rename_library_item, open_pdf, save_pdf, review_queue, change_review, save_lesson_plan, open_video, remove_folder, scan_folder, setup, update_video


def emit(event, data=None):
    print(json.dumps({"event": event, "data": data}, ensure_ascii=True), flush=True)


def dispatch(command, data):
    if command == "list":
        return library()
    if command == "agenda":
        return agenda()
    if command == "plan":
        return change_plan(data["day"], data["folder"], data["action"])
    if command == "export":
        return export_notes(data["ids"], data["path"])
    if command == "pdf_open":
        return open_pdf(data["id"], data["name"])
    if command == "pdf_save":
        return save_pdf(data["document"], data["page"], data.get("marks"))
    if command == "material_import":
        return import_materials(data["id"], data["paths"], data.get("folder", ""))
    if command == "material_catalog":
        return material_catalog(data["id"], data.get("folder", ""))
    if command == "material_folder":
        return create_material_folder(data["id"], data["name"])
    if command == "material_move":
        return move_material(data["id"], data["name"], data["folder"])
    if command == "material_remove":
        return remove_material(data["id"], data["name"])
    if command == "material_restore":
        return restore_material(data["id"], data["token"], data["name"])
    if command == "rename":
        return rename_library_item(data["kind"], data["id"], data["name"], data.get("material"))
    if command == "materials":
        return materials(data["id"], data.get("name"))
    if command == "review_list":
        return review_queue()
    if command == "review":
        return change_review(data["id"], data["seconds"], data["enabled"])
    if command == "lesson_plan":
        return save_lesson_plan(data["folder"], data["items"])
    if command == "export_course":
        return export_course(data["folder"], data["path"], data["ids"])
    if command == "scan":
        return scan_folder(data["path"])
    if command == "remove_folder":
        remove_folder(data["folder"])
    elif command == "save":
        update_video(data["id"], data)
    elif command == "open":
        open_video(data["id"], data.get("folder", False), data.get("queue", ()))
    else:
        raise ValueError("Ação inválida.")


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    DATA.mkdir(parents=True, exist_ok=True)
    with (DATA / "app.lock").open("a+b") as lock:
        try:
            if sys.platform == "win32":
                lock.seek(0)
                if os.fstat(lock.fileno()).st_size == 0:
                    lock.write(b"\0")
                    lock.flush()
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            emit("fatal", "Feche a outra janela do Guia e abra esta versão novamente.")
            return
        setup()
        emit("ready")
        for line in sys.stdin:
            request = {}
            try:
                request = json.loads(line)
                value = dispatch(request["command"], request.get("data") or {})
                emit("response", {"id": request["id"], "value": value})
            except Exception as exc:
                emit("response", {"id": request.get("id"), "error": str(exc)})


if __name__ == "__main__":
    main()
