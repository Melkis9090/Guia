#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use serde_json::Value;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct Worker(Mutex<Option<Child>>);

impl Drop for Worker {
    fn drop(&mut self) {
        if let Ok(Some(child)) = self.0.get_mut() {
            child.stdin.take();
        }
    }
}

#[tauri::command]
fn boot(app: AppHandle, worker: State<Worker>) -> Result<(), String> {
    let mut slot = worker.0.lock().map_err(|e| e.to_string())?;
    if let Some(child) = slot.as_mut() {
        if child.try_wait().map_err(|e| e.to_string())?.is_none() {
            return Ok(());
        }
    }

    let sidecar_name = if cfg!(target_os = "windows") {
        "guia-biblioteca.exe"
    } else {
        "guia-biblioteca"
    };
    let exe = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(sidecar_name);
    let mut command = Command::new(exe);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Não foi possível abrir o serviço da biblioteca. {e}"))?;
    let stdout = child.stdout.take().ok_or("Serviço local sem saída.")?;
    *slot = Some(child);
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(payload) = serde_json::from_str::<Value>(&line) {
                if let Some(videos) = payload.pointer("/data/value/videos").and_then(Value::as_array) {
                    for video in videos {
                        if let Some(path) = video.get("path").and_then(Value::as_str) {
                            let _ = app.asset_protocol_scope().allow_file(path);
                        }
                    }
                }
                if let Some(path) = payload.pointer("/data/value/pdf_path").and_then(Value::as_str) {
                    let _ = app.asset_protocol_scope().allow_file(path);
                }
                let _ = app.emit("worker-message", payload);
            }
        }
        let _ = app.emit("worker-disconnected", ());
    });
    Ok(())
}

#[tauri::command]
fn send(worker: State<Worker>, message: Value) -> Result<(), String> {
    let mut slot = worker.0.lock().map_err(|e| e.to_string())?;
    let stdin = slot
        .as_mut()
        .and_then(|child| child.stdin.as_mut())
        .ok_or("Serviço local indisponível.")?;
    writeln!(stdin, "{message}").map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .manage(Worker::default())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            use tauri::Manager;
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
            let tray_icon = tauri::image::Image::new(include_bytes!("../icons/tray.rgba"), 32, 32);
            let tray = TrayIconBuilder::new().tooltip("Guia Pro").icon(tray_icon);
            tray.on_tray_icon_event(|tray, event| {
                if matches!(event, TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }) {
                    if let Some(window) = tray.app_handle().get_webview_window("main") {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
            }).build(app)?;
            Ok(())
        })

        .invoke_handler(tauri::generate_handler![boot, send])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Guia");
}
