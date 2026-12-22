# Guia — study with videos, notes, and PDFs

Guia is a local Windows and Linux application for organizing video courses, tracking study progress, and taking notes. Videos stay in their original folders and are not uploaded.

## Requirements

- Windows 10 or 11 with WebView2 Runtime, or Linux with GTK 3 and WebKitGTK 4.1.
- To build: Python 3.13, Rust, and the native Tauri dependencies for your operating system.

## Build

Build on the target operating system. The application and its library service must remain together in the `dist` folder. The scripts support the `CARGO_TARGET_DIR` environment variable.

### Windows

Install Python 3.13, Rust for MSVC, Microsoft C++ Build Tools, and WebView2 Runtime. From PowerShell in the project folder:

```powershell
python -m pip install -r requirements.txt
.\build.ps1
```

Run `dist\Guia.exe` and keep `dist\guia-biblioteca.exe` beside it.

### Linux (Ubuntu/Debian)

```bash
sudo apt update
sudo apt install -y build-essential curl wget file libssl-dev libxdo-dev \
  libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf python3 \
  python3-venv python3-pip
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
chmod +x build.sh
./build.sh
```

Run `dist/guia` and keep `dist/guia-biblioteca` beside it. If needed, run `chmod +x dist/guia dist/guia-biblioteca`. The Linux build produces executables, not a `.deb` package or AppImage. To distribute it, archive the `dist` folder; the destination system needs WebKitGTK 4.1 and the required runtime libraries.

Artplayer and PDF.js are included locally.

## Getting started

1. Select **Add folder** and choose a folder containing videos. Guia scans its subfolders without moving the original files.
2. Select a lesson to use the built-in player. You can navigate lessons, change speed, mark a lesson as watched, or open it in an external player.
3. Use **Continue studying** to resume a recent lesson or find the next pending lesson.
4. Open **Notes** to write while watching; notes are saved as you type.

The standard layout arranges panels around the video. Use **Layout** to switch to free mode and move or resize cards. **Settings** provides language, theme, color, and font options. The video card contains the **Focus** control.

Supported video extensions include MP4, MKV, WebM, MOV, AVI, M4V, WMV, MPEG, MPG, FLV, TS, M2TS, 3GP, and OGV. Playback depends on codecs available to WebView2 on Windows or WebKitGTK on Linux. If a video does not play, open it in an external player; Linux uses `xdg-open`.

### Playback and courses

The player saves its position during playback, on pause, and when closing. It attempts to resume from that position when you reopen the lesson. When the video finishes, its saved position is cleared and the lesson is marked as watched. Optional automatic next-lesson playback is disabled by default and remembers your choice.

You can sort lessons, hide watched lessons, refresh folders, and track course progress. Removing a folder from the library does not delete its original files. Guia updates library paths when files are renamed within the app.

### Notes, reviews, and materials

- Notes belong to lessons and are stored locally. Insert the current video timestamp with the clock button.
- Export notes in Markdown, including an export of all notes. The notes library collects notes across lessons; the editor supports images.
- The review queue stores whole lessons or video clips for later review.
- Add PDFs, slides, and other supported documents as lesson materials. Imported files are copied to the lesson folder; their originals are not removed.
- Read PDFs alongside video. Page positions and annotations, including highlights, drawings, and notes, are saved per document and page.

### Planning and activity

Select a date in the schedule to add tasks or schedule courses. **Distribute lessons** plans lessons based on study days, available time, and estimated lesson duration. The calendar displays recorded activity, and the weekly chart tracks time spent in the built-in video player and PDF reader. External players do not report playback position or time to Guia.

## Local data and backups

Guia works locally without an account or server. Its SQLite database stores library entries, notes, watched status, reviews, study plans, and PDF annotations. Videos are not stored in the database: it records paths to their original locations, so moving files outside Guia can break references.

Playback positions, recent activity, the last lesson, and preferences are stored separately in the application webview's local storage.

The database is named `biblioteca.db` and is stored in the application's local data area. On Windows, look under `%LOCALAPPDATA%`; on Linux, look under `~/.local/share` or your configured data directory.

To back up, close Guia and copy the folder containing `biblioteca.db`, including any accompanying SQLite files. Back up your videos and materials separately. To restore, close Guia and restore that data folder to the same location. Preserve the webview's local storage separately if you also want playback positions and preferences. On another computer, restoring the database alone does not transfer that webview data; paths to videos and materials must remain valid.

## Privacy and limitations

Processing takes place on your computer. Guia does not upload videos or notes. The local `guia-biblioteca` service communicates with the application to access and update the library. There is no synchronization between computers, and playback in external players is not tracked.
