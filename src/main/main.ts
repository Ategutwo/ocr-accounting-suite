import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'path';
import { spawn, spawnSync, ChildProcess } from 'child_process';
import fs from 'fs';
import { autoUpdater } from 'electron-updater';

// Handle Squirrel.Windows install/uninstall events (must be very first)
if (require('electron-squirrel-startup')) app.quit();

// ── Auto-updater ──────────────────────────────────────────────────────────────
function setupAutoUpdater() {
  if (!app.isPackaged) return; // skip in dev

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info: { version: string }) => {
    mainWindow?.webContents.send('updater:status', { status: 'available', version: info.version });
  });
  autoUpdater.on('update-not-available', () => {
    mainWindow?.webContents.send('updater:status', { status: 'up-to-date' });
  });
  autoUpdater.on('download-progress', (p: { percent: number }) => {
    mainWindow?.webContents.send('updater:status', { status: 'downloading', percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', () => {
    mainWindow?.webContents.send('updater:status', { status: 'ready' });
  });
  autoUpdater.on('error', (err: Error) => {
    console.error('[updater]', err.message);
  });

  autoUpdater.checkForUpdates().catch((e: Error) => console.error('[updater]', e.message));
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000);
}

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string;
declare const MAIN_WINDOW_VITE_NAME: string;

let mainWindow: BrowserWindow | null = null;
let batchServer: ChildProcess | null = null;
let ocrServer:   ChildProcess | null = null;

const BATCH_PORT = 9877;
const OCR_PORT   = 9876;

// ── Python executable resolution ─────────────────────────────────────────────
/**
 * Try a list of candidate executables and return the first one that actually
 * runs `--version` successfully.  Handles:
 *   - Windows Store python stub (exits 9009)
 *   - Conda / venv / pyenv shims
 *   - System python3 / python / py launcher
 */
function findPython(): string {
  const isWin = process.platform === 'win32';

  // Build candidate list — most-specific first
  const candidates: string[] = [];

  // 1. Explicit env override (user can set PYTHON_BIN=C:\...\python.exe)
  if (process.env.PYTHON_BIN) candidates.push(process.env.PYTHON_BIN);

  // 2. Whatever is already on PATH as python3 / python / py
  if (isWin) {
    candidates.push('python',  'python3', 'py');
  } else {
    candidates.push('python3', 'python');
  }

  // 3. Common Windows install locations
  if (isWin) {
    const localApp = process.env.LOCALAPPDATA ?? '';
    const appData  = process.env.APPDATA      ?? '';
    const home     = process.env.USERPROFILE  ?? '';

    // Python Launcher registry installs
    for (const ver of ['313', '312', '311', '310', '39']) {
      candidates.push(
        `C:\\Python${ver}\\python.exe`,
        `${home}\\AppData\\Local\\Programs\\Python\\Python${ver}\\python.exe`,
        `${localApp}\\Programs\\Python\\Python${ver}\\python.exe`,
      );
    }

    // WinGet / Microsoft Store managed Python
    const wingetBase = path.join(localApp, 'Microsoft', 'WindowsApps');
    for (const name of ['python3.13.exe','python3.12.exe','python3.11.exe','python3.10.exe','python3.exe','python.exe']) {
      candidates.push(path.join(wingetBase, name));
    }

    // Conda default locations
    for (const base of [
      `${home}\\miniconda3`, `${home}\\anaconda3`,
      `C:\\ProgramData\\miniconda3`, `C:\\ProgramData\\anaconda3`,
    ]) {
      candidates.push(path.join(base, 'python.exe'));
      candidates.push(path.join(base, 'envs', 'base', 'python.exe'));
    }
  } else {
    // macOS / Linux extras
    candidates.push(
      '/usr/local/bin/python3', '/usr/bin/python3',
      '/opt/homebrew/bin/python3',
      `${process.env.HOME}/.pyenv/shims/python3`,
    );
  }

  // Deduplicate while preserving order
  const seen = new Set<string>();
  const unique = candidates.filter(c => { if (seen.has(c)) return false; seen.add(c); return true; });

  for (const exe of unique) {
    try {
      const result = spawnSync(exe, ['--version'], { timeout: 3000, encoding: 'utf8' });
      if (result.status === 0 && /python/i.test(result.stdout + result.stderr)) {
        console.log(`[python] Using: ${exe} (${(result.stdout + result.stderr).trim()})`);
        return exe;
      }
    } catch {
      // not found / permission error — try next
    }
  }

  // Last resort: return 'python' and let the OS sort it out; the error
  // will be captured by stderr and surfaced in the renderer.
  console.error('[python] WARNING: could not auto-detect Python. Falling back to "python".');
  return isWin ? 'python' : 'python3';
}

let _pythonExe: string | null = null;
function getPythonExe(): string {
  if (!_pythonExe) _pythonExe = findPython();
  return _pythonExe;
}

function getPythonDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'python');
  }
  return path.join(__dirname, '..', '..', 'python');
}

function getPopplerDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'poppler', 'bin');
  }
  // Dev: check build/poppler/bin
  return path.join(__dirname, '..', '..', 'build', 'poppler', 'bin');
}

/**
 * In packaged builds, look for a PyInstaller-bundled .exe next to the .py script.
 * e.g. resources/python/batch_server.exe
 * Falls back to system Python if not found (dev mode).
 */
function spawnPython(script: string, port: number): ChildProcess {
  const pythonDir  = getPythonDir();
  const popplerDir = getPopplerDir();

  // Check for bundled PyInstaller exe (packaged build)
  const exeName    = script.replace('.py', '') + (process.platform === 'win32' ? '.exe' : '');
  const bundledExe = path.join(pythonDir, exeName);
  const useBundled = app.isPackaged && fs.existsSync(bundledExe);

  const spawnCmd  = useBundled ? bundledExe         : getPythonExe();
  const spawnArgs = useBundled ? [String(port)]     : [path.join(pythonDir, script), String(port)];

  // Ensure bundled Poppler is on PATH
  const existingPath = process.env.PATH || '';
  const newPath = fs.existsSync(popplerDir)
    ? popplerDir + (process.platform === 'win32' ? ';' : ':') + existingPath
    : existingPath;

  const env = {
    ...process.env,
    PATH: newPath,
    PYTHONUNBUFFERED: '1',
     PYTHONIOENCODING: "utf-8",  // Force UTF-8 encoding for stdout/stderr
    PYTHONUTF8: "1",
    BATCH_PORT: String(port),
    OCR_PORT:   String(port),
  };

  console.log(`[spawn] ${useBundled ? 'bundled' : 'python'}: ${spawnCmd} ${spawnArgs.join(' ')}`);

  const proc = spawn(spawnCmd, spawnArgs, {
    env,
    cwd: pythonDir,
    windowsHide: true,
  });

  proc.stdout?.on('data', d => console.log(`[${script}]`, d.toString().trimEnd()));
  proc.stderr?.on('data', d => console.error(`[${script}]`, d.toString().trimEnd()));
  proc.on('error', err => {
    console.error(`[${script}] spawn error:`, err.message);
    mainWindow?.webContents.send('server:error', { script, message: err.message });
  });
  proc.on('exit', (code, signal) => {
    console.log(`[${script}] exited — code=${code} signal=${signal}`);
    // Auto-restart crashed server (unless app is quitting)
    if (code !== 0 && code !== null && !isQuitting) {
      console.log(`[${script}] restarting in 2s…`);
      setTimeout(() => {
        if (script === 'batch_server.py')      batchServer = spawnPython(script, port);
        else if (script === 'paddle_ocr_server.py') ocrServer = spawnPython(script, port);
      }, 2000);
    }
  });

  return proc;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#06080c',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }
}

// Track quit state so auto-restart doesn't fire during shutdown
let isQuitting = false;

app.whenReady().then(() => {
  batchServer = spawnPython('batch_server.py',      BATCH_PORT);
  ocrServer   = spawnPython('paddle_ocr_server.py', OCR_PORT);

  createWindow();
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  isQuitting = true;
  batchServer?.kill();
  ocrServer?.kill();
  if (process.platform !== 'darwin') app.quit();
});

// ── IPC handlers ─────────────────────────────────────────────────────────────

ipcMain.handle('dialog:openFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openDirectory'],
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('dialog:openFile', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
    filters: [
      { name: 'Documents', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'tiff', 'tif', 'bmp', 'webp'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('dialog:saveFile', async (_, defaultName: string) => {
  const result = await dialog.showSaveDialog(mainWindow!, {
    defaultPath: defaultName,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  });
  return result.canceled ? null : result.filePath;
});

ipcMain.handle('shell:openPath', async (_, p: string) => {
  await shell.openPath(p);
});

ipcMain.handle('fs:readDir', async (_, dirPath: string) => {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    const EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.tiff', '.tif', '.bmp', '.webp']);
    return entries
      .filter(e => e.isDirectory() || EXTS.has(path.extname(e.name).toLowerCase()))
      .map(e => ({
        name: e.name,
        path: path.join(dirPath, e.name),
        type: e.isDirectory() ? 'dir' : 'file',
        ext: path.extname(e.name).toLowerCase(),
        kb: e.isFile() ? Math.round(fs.statSync(path.join(dirPath, e.name)).size / 1024) : 0,
      }));
  } catch {
    return [];
  }
});

ipcMain.handle('servers:status', () => ({
  batch: !batchServer?.killed,
  ocr:   !ocrServer?.killed,
  batchPort: BATCH_PORT,
  ocrPort:   OCR_PORT,
}));

ipcMain.handle('updater:install', () => {
  autoUpdater.quitAndInstall(false, true);
});
