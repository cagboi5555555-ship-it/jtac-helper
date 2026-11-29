'use strict';

const { BrowserWindow, screen } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const KNEEBOARD_W = 1920;
const KNEEBOARD_H = 1080;

function uiPath(root, file) {
  return path.join(root, 'ui', file);
}

function trustedSender(event, win, root, pages) {
  if (!win || win.isDestroyed() || event.sender !== win.webContents ||
      !event.senderFrame || event.senderFrame !== win.webContents.mainFrame) return false;
  return pages.some((page) => event.senderFrame.url === pathToFileURL(uiPath(root, `${page}.html`)).href);
}

function secureWindow(win) {
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-redirect', (event) => event.preventDefault());
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
}

function pickDisplays() {
  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const main = all.slice().sort((a, b) =>
    (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height) ||
    Number(b.id === primary.id) - Number(a.id === primary.id))[0] || primary;
  const second = all.find((d) => d.id !== main.id) || main;
  return { main, second };
}

const MIN_W = 360;
const MIN_H = 400;
const COMPACT_W = 480;
const PILL_W = 330, PILL_ASK_W = 420;

function fullBounds(display) {
  const wa = display.workArea;
  const fits = KNEEBOARD_W <= wa.width && KNEEBOARD_H <= wa.height;
  const width = fits ? KNEEBOARD_W : Math.round(wa.width * 0.9);
  const height = fits ? KNEEBOARD_H : Math.round(wa.height * 0.9);
  return {
    x: wa.x + Math.round((wa.width - width) / 2),
    y: wa.y + Math.round((wa.height - height) / 2),
    width,
    height
  };
}

function compactBounds(display) {
  const wa = display.workArea;
  const width = Math.min(COMPACT_W, wa.width);
  return { x: wa.x + wa.width - width, y: wa.y, width, height: wa.height };
}

function resize(win, bounds) {
  if (!win || win.isDestroyed()) return;
  if (win.isMaximized()) win.unmaximize();
  win.setBounds(bounds);
}

function createKneeboard(root, cfg, display) {
  const bounds = cfg.kneeboard.bounds || compactBounds(display);
  const wa = display.workArea;
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: Math.min(MIN_W, wa.width),
    minHeight: Math.min(MIN_H, wa.height),
    frame: false,
    resizable: true,
    show: false,
    backgroundColor: '#161615',
    title: 'JTAC Helper',
    webPreferences: {
      preload: path.join(root, 'electron', 'preload-board.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      offscreen: process.env.JTAC_E2E === '1',
      backgroundThrottling: false
    }
  });

  secureWindow(win);
  win.loadFile(uiPath(root, 'kneeboard.html'));
  return win;
}

function pillBounds(display, at, asking = false) {
  const wa = display.workArea, w = asking ? PILL_ASK_W : PILL_W;
  const x = at === 'left' ? wa.x + 12 : at === 'center' ? wa.x + Math.round((wa.width - w) / 2) : wa.x + wa.width - w - 12;
  return { x, y: wa.y + 12, width: w, height: asking ? 118 : 44 };
}

function createPill(root, display, at) {
  const win = new BrowserWindow({
    ...pillBounds(display, at),
    frame: false, resizable: false, show: false, transparent: true, skipTaskbar: true,
    alwaysOnTop: true, focusable: false, title: 'JTAC Helper pill',
    webPreferences: {
      preload: path.join(root, 'electron', 'preload-board.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      offscreen: process.env.JTAC_E2E === '1'
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  secureWindow(win);
  win.loadFile(uiPath(root, 'pill.html'));
  return win;
}

function ensureVisible(win) {
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const displays = screen.getAllDisplays();
  const visible = displays.some((d) => {
    const wa = d.workArea;
    const horizontal = Math.min(b.x + b.width, wa.x + wa.width) - Math.max(b.x, wa.x);
    return horizontal >= Math.min(160, b.width) && b.y >= wa.y && b.y + 42 <= wa.y + wa.height &&
      b.width <= wa.width && b.height <= wa.height;
  });
  if (visible) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.min(b.width, wa.width);
  const height = Math.min(b.height, wa.height);
  win.setBounds({
    x: wa.x + Math.round((wa.width - width) / 2),
    y: wa.y + Math.round((wa.height - height) / 2),
    width,
    height
  });
}

module.exports = {
  createKneeboard, createPill, pillBounds, pickDisplays, ensureVisible, compactBounds, fullBounds, resize, uiPath, trustedSender
};
