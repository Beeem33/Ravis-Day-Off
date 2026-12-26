// Ravi's Day Off, to download: the same game as the website, in a window of its own, off the disk.
const { app, BrowserWindow, protocol, session, shell, Menu, ipcMain, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const GAME = app.isPackaged ? path.join(process.resourcesPath, 'game') : path.join(__dirname, '..', 'dist');
const SETTINGS = () => path.join(app.getPath('userData'), 'window.json');

// (for tests: a folder of its own to save in, and nothing shown or heard)
if (process.env.RAVI_PROFILE) app.setPath('userData', process.env.RAVI_PROFILE);
const TEST = !!process.env.RAVI_TEST;

// The big graphics card on a laptop with two; and room to keep every shader the game builds, so only
// the first visit to a level has any to wait for
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('gpu-disk-cache-size-kb', String(512 * 1024));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Its own address, so saves have a home and modules load (they won't from a bare file)
protocol.registerSchemesAsPrivileged([{ scheme: 'ravi', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

const read = () => {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS(), 'utf8'));
  } catch {
    return {};
  }
};
const keep = (o) => {
  try {
    fs.writeFileSync(SETTINGS(), JSON.stringify({ ...read(), ...o }));
  } catch {
    /* it'll open as it comes next time */
  }
};

let win = null;
let started = Date.now();

function open() {
  const was = read();
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 800,
    minHeight: 480,
    title: "Ravi's Day Off",
    backgroundColor: '#000000',
    show: false,
    fullscreen: !TEST && was.fullscreen !== false,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !TEST, spellcheck: false, devTools: !app.isPackaged || TEST }
  });
  if (TEST) win.webContents.setAudioMuted(true);
  win.once('ready-to-show', () => {
    if (!TEST) win.show();
    else if (process.env.RAVI_AT) {
      win.setPosition(+process.env.RAVI_AT, 0);
      win.showInactive();
    }
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  win.on('closed', () => (win = null));
  win.on('enter-full-screen', () => !TEST && keep({ fullscreen: true }));
  win.on('leave-full-screen', () => !TEST && keep({ fullscreen: false }));

  win.webContents.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown' || k.isAutoRepeat) return;
    if (k.code === 'F11' || (k.alt && k.code === 'Enter')) {
      e.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
  // A level may ask whether you're sure before a browser tab's shut. Here that would only stop the window closing
  win.webContents.on('will-prevent-unload', (e) => e.preventDefault());
  // The game's own process gone (out of memory, a driver falling over): open it again, from the menu
  win.webContents.on('render-process-gone', (_e, why) => {
    if (why.reason !== 'clean-exit' && win && Date.now() - started > 20000) {
      started = Date.now();
      win.reload();
    }
  });
  // Nothing takes the window off the game; a link to somewhere else opens in the browser
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('ravi://game/')) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // (the window does fullscreen here, not the page)
  win.loadURL('ravi://game/index.html?nofs' + (process.env.RAVI_QUERY ? '&' + process.env.RAVI_QUERY : ''));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('ravi', (req) => {
      const url = new URL(req.url);
      const file = path.normalize(path.join(GAME, decodeURIComponent(url.pathname)));
      if (url.host !== 'game' || !file.startsWith(GAME + path.sep)) return new Response('no', { status: 404 });
      return net.fetch(pathToFileURL(file).toString(), { headers: req.headers });
    });
    // What the game asks for, and nothing else: the mouse
    const ok = new Set(['pointerLock', 'fullscreen', 'keyboardLock']);
    session.defaultSession.setPermissionRequestHandler((_w, what, done) => done(ok.has(what)));
    session.defaultSession.setPermissionCheckHandler((_w, what) => ok.has(what));
    ipcMain.on('quit', () => app.quit());
    open();
  });
  app.on('window-all-closed', () => app.quit());
}
