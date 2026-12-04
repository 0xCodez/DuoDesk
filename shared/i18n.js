// DuoDesk — GPL-3.0, see LICENSE.
// The UI language: English (the strings in the code) or Hebrew (i18n-he.js, English → Hebrew).
// initMain() runs at the top of each platform's main.js: it reads the choice from lang.json and, in
// Hebrew, translates every window of the app (DOM text and attributes, including what is added later,
// and right to left), and the menus, notifications, dialogs and tray tooltip in the main process.
// Changing the language restarts DuoDesk.
'use strict';

// Translates a string with the dictionary: an exact match, then templates with placeholders ({} or
// {name}). Self-contained (no outside variables): it is also sent to the pages as text.
function makeT(dict) {
  const PH = /\{\w*\}/g;
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const esc = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const exact = new Map();
  const pats = [];
  for (const [k, v] of Object.entries(dict)) {
    const key = norm(k);
    exact.set(key, v);
    const names = key.match(PH);
    if (!names) continue;
    const chunks = key.split(PH);
    const longest = chunks.reduce((a, b) => (b.trim().length > a.length ? b.trim() : a), '');
    if (!longest || !/[A-Za-z]/.test(longest)) continue; // "{} {}" alone would match anything
    // a space in the key needs a space; an empty placeholder only as a suffix on a word (file{} → files)
    const src = chunks.map((c, i) => esc(c).replace(/ +/g, '\\s+') + (i === chunks.length - 1 ? '' : /[A-Za-z]$/.test(c) ? '(.*?)' : '(.+?)')).join('');
    pats.push({ re: new RegExp('^' + src + '$', 's'), names, v, longest, size: chunks.join('').length });
  }
  pats.sort((a, b) => b.size - a.size); // the most specific template first
  const cache = new Map();
  function core(s) {
    const hit = exact.get(s);
    if (hit != null) return hit;
    for (const p of pats) {
      if (!s.includes(p.longest)) continue;
      const m = p.re.exec(s);
      // an English value of four words or more is likely part of another sentence, not a name
      if (!m || m.slice(1).some((g) => /^[A-Za-z’'.,]+( [A-Za-z’'.,]+){3,}$/.test(g) && !exact.has(norm(g)))) continue;
      const byName = {};
      const plain = [];
      p.names.forEach((n, i) => {
        const g = m[i + 1];
        const val = /^e?s$/.test(g) ? '' : exact.get(norm(g)) || g; // an English plural "s" stays out of the Hebrew
        if (n === '{}') plain.push(val); else byName[n] = val;
      });
      let j = 0;
      return p.v.replace(PH, (n) => (n === '{}' ? (plain[j++] ?? '') : (byName[n] ?? n)));
    }
    return null;
  }
  return function t(s) {
    if (typeof s !== 'string' || s.length > 400 || !/[A-Za-z]/.test(s)) return s; // UI strings are short; long text is content (and keeps the regexes cheap)
    let r = cache.get(s);
    if (r !== undefined) return r;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    const out = core(norm(m[2]));
    r = out == null ? s : m[1] + out + m[3];
    if (cache.size > 5000) cache.clear();
    cache.set(s, r);
    return r;
  };
}

// Runs in each page (sent as text): translates the DOM, follows its changes, and turns it right to left.
function localizePage(dict) {
  if (window.__duoI18n) return;
  window.__duoI18n = true;
  const t = makeT(dict);
  const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'data-au-label', 'data-tip']; // data-*: text the CSS shows (content: attr)
  // The user's own content (messages, clipboard, terminal) stays as it is.
  const SKIP = 'script,style,textarea,input,[contenteditable],[data-noi18n],[translate=no],.xterm,code,pre,.hub-bubble,.hub-text,.hub-thread-snippet,.selectable';
  const skip = (el) => !el || (el.closest && el.closest(SKIP));
  const text = (n) => { if (skip(n.parentElement)) return; const v = t(n.data); if (v !== n.data) n.data = v; };
  const attrs = (el) => {
    if (el.closest('[data-noi18n],[translate=no]')) return;
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const tv = t(v); if (tv !== v) el.setAttribute(a, tv); } }
    if (el.tagName === 'INPUT' && /^(button|submit)$/.test(el.type) && el.value) el.value = t(el.value);
  };
  const walk = (root) => {
    if (root.nodeType === 3) return text(root);
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) attrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) (n.nodeType === 3 ? text(n) : attrs(n));
  };
  document.documentElement.lang = 'he';
  document.documentElement.dir = 'rtl';
  walk(document.documentElement);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') text(m.target);
      else if (m.type === 'attributes') attrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

let dict = null;
let tMain = (s) => s;
const t = (s) => tMain(s);

function initMain() {
  const { app, ipcMain, Menu, Notification, Tray, dialog } = require('electron');
  const fs = require('fs');
  const path = require('path');
  const file = () => path.join(app.getPath('userData'), 'lang.json');
  let setting = 'auto';
  try { setting = JSON.parse(fs.readFileSync(file(), 'utf8')).lang || 'auto'; } catch (e) { /* none chosen yet */ }
  const sysHe = () => {
    try { return /^(he|iw)\b/i.test((app.getPreferredSystemLanguages && app.getPreferredSystemLanguages()[0]) || app.getLocale()); } catch (e) { return false; }
  };
  // Automatic follows the system's language, known only once the app is ready; English until then.
  let he = setting === 'he';
  const isHe = () => (setting === 'auto' ? sysHe() : he);
  if (he) app.commandLine.appendSwitch('lang', 'he'); // Chromium's own menus and file dialogs in Hebrew too

  ipcMain.handle('i18n:get', () => ({ lang: setting, he: isHe() }));
  ipcMain.handle('i18n:set', (_e, lang) => {
    if (!['auto', 'en', 'he'].includes(lang) || lang === setting) return false;
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify({ lang }));
    app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') });
    app.quit();
    return true;
  });

  let page = null;
  const load = () => {
    if (dict) return;
    dict = require('./i18n-he.js');
    tMain = makeT(dict);
    page = '(() => { const makeT = ' + makeT + ';\n(' + localizePage + ')(' + JSON.stringify(dict) + '); })();';
  };
  app.on('web-contents-created', (_e, wc) => {
    wc.on('dom-ready', () => {
      if (!isHe() || !/^file:/.test(wc.getURL())) return;
      load();
      wc.executeJavaScript(page, true).catch(() => {});
    });
  });

  // The main process: menu labels, notifications, dialogs and the tray tooltip go through t as they show.
  const trItem = (i) => {
    if (!i || typeof i !== 'object') return i;
    const o = { ...i };
    for (const k of ['label', 'sublabel', 'toolTip']) if (o[k]) o[k] = t(o[k]);
    if (Array.isArray(o.submenu)) o.submenu = o.submenu.map(trItem);
    return o;
  };
  const build = Menu.buildFromTemplate.bind(Menu);
  Menu.buildFromTemplate = (tpl) => (isHe() ? (load(), build(tpl.map(trItem))) : build(tpl));
  const show = Notification.prototype.show;
  Notification.prototype.show = function () {
    if (isHe() && !this.noi18n) { load(); for (const k of ['title', 'subtitle', 'body']) if (this[k]) this[k] = t(this[k]); }
    return show.call(this);
  };
  const tip = Tray.prototype.setToolTip;
  Tray.prototype.setToolTip = function (s) { if (isHe()) load(); return tip.call(this, isHe() ? t(s) : s); };
  const trOpts = (o) => {
    if (!o || typeof o !== 'object' || !isHe()) return o;
    load();
    const r = { ...o };
    for (const k of ['title', 'message', 'detail', 'buttonLabel', 'checkboxLabel']) if (r[k]) r[k] = t(r[k]);
    if (Array.isArray(r.buttons)) r.buttons = r.buttons.map(t);
    return r;
  };
  for (const name of ['showOpenDialog', 'showOpenDialogSync', 'showSaveDialog', 'showSaveDialogSync', 'showMessageBox', 'showMessageBoxSync']) {
    const fn = dialog[name].bind(dialog);
    // the window is an optional first argument
    dialog[name] = (a, b) => (b === undefined ? fn(trOpts(a)) : fn(a, trOpts(b)));
  }
  const err = dialog.showErrorBox.bind(dialog);
  dialog.showErrorBox = (title, content) => (isHe() ? (load(), err(t(title), t(content))) : err(title, content));
}

if (typeof module !== 'undefined') module.exports = { initMain, makeT, t };
