const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, Notification, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');

app.setAppUserModelId('com.softcalendar.desktop');

function resolveDataFile() {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    try {
      fs.accessSync(portableDir, fs.constants.W_OK);
      return path.join(portableDir, 'soft-calendar-data.json');
    } catch {
      // 目录只读时回退到系统 userData
    }
  }
  return path.join(app.getPath('userData'), 'calendar-data.json');
}

function getLaunchExePath() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

const DATA_FILE = resolveDataFile();
const isDev = !app.isPackaged && process.env.NODE_ENV !== 'production';

let mainWindow = null;
let tray = null;
let isQuitting = false;
let reminderTimer = null;
const notifiedKeys = new Set();

// Windows 11 透明无边框窗口底层样式清理：彻底剥离 WS_CAPTION / WS_THICKFRAME / WS_SYSMENU，
// 从 Win32 内核层杜绝窗口失焦（点击桌面）时重绘白色经典标题栏
let win32Api = null;
function getWin32Api() {
  if (process.platform !== 'win32') return null;
  if (win32Api !== null) return win32Api;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    win32Api = {
      GetWindowLongPtrW: user32.func('intptr __stdcall GetWindowLongPtrW(uintptr hWnd, int nIndex)'),
      SetWindowLongPtrW: user32.func('intptr __stdcall SetWindowLongPtrW(uintptr hWnd, int nIndex, intptr dwNewLong)'),
      SetWindowPos: user32.func('bool __stdcall SetWindowPos(uintptr hWnd, uintptr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags)'),
    };
  } catch (err) {
    console.error('Failed to initialize Win32 koffi API:', err);
    win32Api = false;
  }
  return win32Api || null;
}

function stripNativeCaption(win) {
  if (!win || win.isDestroyed() || process.platform !== 'win32') return;
  const api = getWin32Api();
  if (!api) return;
  try {
    const handleBuf = win.getNativeWindowHandle();
    const hwnd = handleBuf.length >= 8 ? handleBuf.readBigUInt64LE(0) : BigInt(handleBuf.readUInt32LE(0));
    const GWL_STYLE = -16;
    const STRIP_MASK = 0x00cf0000n; // WS_CAPTION | WS_SYSMENU | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX
    const WS_POPUP = 0x80000000n;

    const curStyle = BigInt(api.GetWindowLongPtrW(hwnd, GWL_STYLE));
    if ((curStyle & STRIP_MASK) === 0n && (curStyle & WS_POPUP) !== 0n) {
      return;
    }
    const nextStyle = (curStyle & ~STRIP_MASK) | WS_POPUP;
    api.SetWindowLongPtrW(hwnd, GWL_STYLE, nextStyle);
    // SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED
    api.SetWindowPos(hwnd, 0n, 0, 0, 0, 0, 0x0037);
  } catch (err) {
    console.error('stripNativeCaption failed:', err);
  }
}

function loadStoredData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('Failed to read calendar-data.json:', err);
  }
  return null;
}

function saveStoredData(partial) {
  try {
    const existing = loadStoredData() || {};
    const merged = { ...existing, ...partial };
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(merged, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Failed to write calendar-data.json:', err);
    return false;
  }
}

// 生成一个 32x32 的精致圆角新拟态日历托盘图标 (纯 PNG, 零外部资源依赖)
function createTrayIcon() {
  const size = 32;
  const rgba = Buffer.alloc(size * size * 4);

  function setPixel(x, y, r, g, b, a) {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = (y * size + x) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  }

  function inRoundedRect(x, y, x0, y0, x1, y1, radius) {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const cx = x < x0 + radius ? x0 + radius : x > x1 - radius ? x1 - radius : x;
    const cy = y < y0 + radius ? y0 + radius : y > y1 - radius ? y1 - radius : y;
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= radius * radius;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (inRoundedRect(x, y, 2, 3, 29, 29, 6)) {
        // 卡片主底色
        if (y <= 10) {
          // 珊瑚橙顶栏
          setPixel(x, y, 234, 88, 60, 255);
        } else {
          // 柔和陶瓷白底
          setPixel(x, y, 242, 245, 249, 255);
        }
      }
    }
  }

  // 画 3x2 极简日期小方块 + 1 个珊瑚橙选中点
  const dots = [
    [8, 15, false], [15, 15, false], [22, 15, false],
    [8, 22, false], [15, 22, true],  [22, 22, false],
  ];
  for (const [cx, cy, accent] of dots) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (accent) {
          setPixel(cx + dx, cy + dy, 234, 88, 60, 255);
        } else {
          setPixel(cx + dx, cy + dy, 74, 82, 96, 255);
        }
      }
    }
  }

  const pngBuffer = encodePNG(size, size, rgba);
  return nativeImage.createFromBuffer(pngBuffer);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows = [];
  for (let y = 0; y < height; y++) {
    rawRows.push(Buffer.from([0])); // filter none
    rawRows.push(rgba.subarray(y * width * 4, (y + 1) * width * 4));
  }
  const compressed = zlib.deflateSync(Buffer.concat(rawRows));

  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function isPositionVisible(x, y, width, height) {
  const displays = screen.getAllDisplays();
  return displays.some((d) => {
    const area = d.workArea;
    return (
      x + width > area.x + 60 &&
      x < area.x + area.width - 60 &&
      y + height > area.y + 60 &&
      y < area.y + area.height - 60
    );
  });
}

function centerWindow() {
  if (!mainWindow) return;
  const primary = screen.getPrimaryDisplay().workArea;
  const [w, h] = mainWindow.getSize();
  const x = Math.round(primary.x + (primary.width - w) / 2);
  const y = Math.round(primary.y + (primary.height - h) / 2);
  mainWindow.setPosition(x, y);
  saveStoredData({ windowBounds: { x, y } });
}

function createWindow() {
  const stored = loadStoredData();
  const settings = stored?.settings || {};
  const savedPos = stored?.windowBounds;

  const initWidth = 468;
  const initHeight = 460;

  let startX;
  let startY;
  if (
    savedPos &&
    typeof savedPos.x === 'number' &&
    typeof savedPos.y === 'number' &&
    isPositionVisible(savedPos.x, savedPos.y, initWidth, initHeight)
  ) {
    startX = savedPos.x;
    startY = savedPos.y;
  } else {
    const primary = screen.getPrimaryDisplay().workArea;
    startX = Math.round(primary.x + primary.width - initWidth - 40);
    startY = Math.round(primary.y + 40);
  }

  mainWindow = new BrowserWindow({
    width: initWidth,
    height: initHeight,
    x: startX,
    y: startY,
    title: '',
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    autoHideMenuBar: true,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: Boolean(settings.alwaysOnTop),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.setMenu(null);
  stripNativeCaption(mainWindow);
  mainWindow.on('show', () => stripNativeCaption(mainWindow));
  mainWindow.on('blur', () => stripNativeCaption(mainWindow));

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
    if (fs.existsSync(distIndex) && !process.env.USE_DEV_SERVER) {
      mainWindow.loadFile(distIndex);
    } else {
      mainWindow.loadURL('http://localhost:5179');
    }
  }

  mainWindow.on('moved', () => {
    if (!mainWindow) return;
    const [x, y] = mainWindow.getPosition();
    saveStoredData({ windowBounds: { x, y } });
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function updateTrayMenu() {
  if (!tray) return;
  const stored = loadStoredData();
  const alwaysOnTop = Boolean(stored?.settings?.alwaysOnTop);
  const lockPosition = Boolean(stored?.settings?.lockPosition);
  const autoLaunch = app.getLoginItemSettings({ path: getLaunchExePath() }).openAtLogin;

  const menu = Menu.buildFromTemplate([
    {
      label: mainWindow && mainWindow.isVisible() ? '隐藏日历' : '显示日历',
      click: () => toggleWindow(),
    },
    { type: 'separator' },
    {
      label: '始终置顶',
      type: 'checkbox',
      checked: alwaysOnTop,
      click: (item) => {
        if (mainWindow) mainWindow.setAlwaysOnTop(item.checked);
        const cur = loadStoredData() || {};
        saveStoredData({
          settings: { ...(cur.settings || {}), alwaysOnTop: item.checked },
        });
        if (mainWindow) {
          mainWindow.webContents.send('settings:sync', { alwaysOnTop: item.checked });
        }
        updateTrayMenu();
      },
    },
    {
      label: '位置固定',
      type: 'checkbox',
      checked: lockPosition,
      click: (item) => {
        const cur = loadStoredData() || {};
        saveStoredData({
          settings: { ...(cur.settings || {}), lockPosition: item.checked },
        });
        if (mainWindow) {
          mainWindow.webContents.send('settings:sync', { lockPosition: item.checked });
        }
        updateTrayMenu();
      },
    },
    {
      label: '开机自启动',
      type: 'checkbox',
      checked: autoLaunch,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, path: getLaunchExePath() });
        const cur = loadStoredData() || {};
        saveStoredData({
          settings: { ...(cur.settings || {}), autoLaunch: item.checked },
        });
        if (mainWindow) {
          mainWindow.webContents.send('settings:sync', { autoLaunch: item.checked });
        }
        updateTrayMenu();
      },
    },
    {
      label: '居中显示',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          centerWindow();
        }
      },
    },
    { type: 'separator' },
    {
      label: '退出素影日历',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function toggleWindow() {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
  updateTrayMenu();
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('素影日历 · Soft Calendar');
  tray.on('click', () => toggleWindow());
  updateTrayMenu();
}

function checkDueReminders() {
  const stored = loadStoredData();
  const events = stored?.events;
  if (!Array.isArray(events) || events.length === 0) return;

  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const todayKey = `${yyyy}-${mm}-${dd}`;
  const curHH = String(now.getHours()).padStart(2, '0');
  const curMM = String(now.getMinutes()).padStart(2, '0');
  const nowTime = `${curHH}:${curMM}`;

  const lang = stored?.settings?.language || 'en';

  for (const ev of events) {
    if (!ev.remind || ev.date !== todayKey || ev.time !== nowTime) continue;
    const dedupeKey = `${ev.id}_${todayKey}_${nowTime}`;
    if (notifiedKeys.has(dedupeKey)) continue;
    notifiedKeys.add(dedupeKey);

    const title = lang === 'zh' ? `日程提醒 · ${ev.time}` : `Reminder · ${ev.time}`;
    const body = ev.meta ? `${ev.title} · ${ev.meta}` : ev.title;

    if (Notification.isSupported()) {
      const n = new Notification({ title, body, silent: false });
      n.on('click', () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      });
      n.show();
    }
  }
}

function registerIpc() {
  ipcMain.handle('data:load', () => {
    const stored = loadStoredData();
    const autoLaunch = app.getLoginItemSettings({ path: getLaunchExePath() }).openAtLogin;
    return {
      ...(stored || {}),
      autoLaunch,
    };
  });

  ipcMain.handle('data:save', (_e, payload) => {
    const ok = saveStoredData(payload);
    updateTrayMenu();
    return ok;
  });

  ipcMain.handle('window:resize', (_e, { width, height }) => {
    if (!mainWindow) return;
    const safeW = Math.max(320, Math.min(960, Math.ceil(width)));
    const safeH = Math.max(280, Math.min(1300, Math.ceil(height)));
    const bounds = mainWindow.getBounds();
    if (Math.abs(bounds.width - safeW) > 1 || Math.abs(bounds.height - safeH) > 1) {
      mainWindow.setBounds({
        x: bounds.x,
        y: bounds.y,
        width: safeW,
        height: safeH,
      });
    }
  });

  // 全界面丝滑拖拽：记录起始窗口坐标，按位移差实时移动并锁定宽高
  let dragStartBounds = null;
  ipcMain.on('window:dragStart', () => {
    if (!mainWindow) return;
    dragStartBounds = mainWindow.getBounds();
  });

  ipcMain.on('window:dragMove', (_e, { dx, dy }) => {
    if (!mainWindow || !dragStartBounds) return;
    const nextX = Math.round(dragStartBounds.x + dx);
    const nextY = Math.round(dragStartBounds.y + dy);
    mainWindow.setBounds({
      x: nextX,
      y: nextY,
      width: dragStartBounds.width,
      height: dragStartBounds.height,
    });
  });

  ipcMain.on('window:dragEnd', () => {
    if (!mainWindow) return;
    dragStartBounds = null;
    const [x, y] = mainWindow.getPosition();
    saveStoredData({ windowBounds: { x, y } });
  });

  ipcMain.handle('window:setAlwaysOnTop', (_e, enabled) => {
    if (mainWindow) mainWindow.setAlwaysOnTop(Boolean(enabled));
    const cur = loadStoredData() || {};
    saveStoredData({
      settings: { ...(cur.settings || {}), alwaysOnTop: Boolean(enabled) },
    });
    updateTrayMenu();
    return Boolean(enabled);
  });

  ipcMain.handle('window:setAutoLaunch', (_e, enabled) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled), path: getLaunchExePath() });
    const cur = loadStoredData() || {};
    saveStoredData({
      settings: { ...(cur.settings || {}), autoLaunch: Boolean(enabled) },
    });
    updateTrayMenu();
    return Boolean(enabled);
  });

  ipcMain.handle('window:hide', () => {
    if (mainWindow) mainWindow.hide();
    updateTrayMenu();
  });

  ipcMain.handle('window:quit', () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle('notify:test', (_e, { title, body }) => {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
      return true;
    }
    return false;
  });
}

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpc();
    createWindow();
    createTray();
    reminderTimer = setInterval(checkDueReminders, 15000);
    checkDueReminders();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (reminderTimer) clearInterval(reminderTimer);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
