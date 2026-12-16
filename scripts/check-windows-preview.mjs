import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { normalize, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_OS !== 'Windows' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw Error('Hosted Windows CI only');

// Drive the installed WebView2 pages. Do not log configuration, responses or user data.
async function connect(path) {
  for (let i = 0; i < 30; ++i) {
    const pages = await fetch('http://127.0.0.1:9248/json/list').then(r => r.json()).catch(() => []);
    const target = pages.find(p => p.type === 'page' && new URL(p.url).hostname === 'tauri.localhost' && new URL(p.url).pathname === path);
    if (!target) { await wait(500); continue; }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await once(ws, 'open');
    let id = 0;
    return async expression => {
      ws.send(JSON.stringify({ id: ++id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
      const signal = AbortSignal.timeout(30000);
      while (true) {
        const [event] = await once(ws, 'message', { signal });
        const reply = JSON.parse(event.data);
        if (reply.id !== id) continue;
        if (reply.error || reply.result.exceptionDetails) throw Error('WebView2 evaluation failed');
        return reply.result.result.value;
      }
    };
  }
  throw Error('WebView2 target missing');
}

// Use native mouse input: synthetic DOM events cannot exercise the Windows move loop.
function mouse(x, y, gesture) {
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    Add-Type @'
using System.Runtime.InteropServices;
public class Mouse {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags,uint dx,uint dy,uint data,System.UIntPtr extra);
}
'@
    if (![Mouse]::SetCursorPos(${x},${y})) { throw 'No interactive desktop' }
    Start-Sleep -Milliseconds 200
    [Mouse]::mouse_event(2,0,0,0,0)
    try {
      Start-Sleep -Milliseconds 150
      for ($i = ${{ slow: 1, fast: 5, click: 17 }[gesture]}; $i -le 16; ++$i) {
        [void][Mouse]::SetCursorPos((${x} + $i * 7), (${y} + $i * 5))
        Start-Sleep -Milliseconds 40
      }
    } finally { [Mouse]::mouse_event(4,0,0,0,0) }
  `], { windowsHide: true, timeout: 12000 });
  if (result.status !== 0) throw Error('Failed to operate CI cursor');
}

const main = await connect('/');
const orb = await connect('/orb.html');
const env = await main(`window.__TAURI_INTERNALS__.invoke('agent_env_check').then(({node, bridgePath}) =>
  node.ok && node.version === ${JSON.stringify(process.version)} && node.path === ${JSON.stringify(process.execPath)}
  && bridgePath === ${JSON.stringify(normalize(process.argv[2]))})`);
const check = await main(`window.__TAURI_INTERNALS__.invoke('agent_selftest')`);
console.log('Installed self-test', { node: process.version, pathsMatch: env, ok: check.ok, tools: check.toolCount, ms: check.millis });
if (!env || !check.ok || !(check.toolCount > 0)) throw Error('Installed bridge or self-test failed');
const fonts = await main(`getComputedStyle(document.body).fontFamily`);
if (!fonts.includes('Segoe UI Variable') || !fonts.includes('Microsoft YaHei UI')) throw Error('Missing Windows fonts');

// Use only this runner's fresh WebView2 profile. Return a boolean, never font names.
const fontCheck = await main(`(async () => {
  const families = await window.__TAURI_INTERNALS__.invoke('list_system_fonts');
  if (!families.some(f => f.family && f.label)) return false;
  const key = 'sandglass.uiFont';
  const root = document.documentElement;
  const before = [root.dataset.motif, root.dataset.theme, getComputedStyle(document.body).fontFamily];
  if (localStorage.getItem(key) !== null) return false;
  const sync = () => window.dispatchEvent(new StorageEvent('storage', { key }));
  try {
    localStorage.setItem(key, JSON.stringify({ family: 'Consolas', size: 'large' }));
    sync();
    if (root.dataset.uiSize !== 'large' || !getComputedStyle(document.body).fontFamily.includes('Consolas')
        || getComputedStyle(document.body).fontSize !== '16px') return false;
  } finally {
    localStorage.removeItem(key);
    sync();
  }
  return !root.hasAttribute('data-ui-size') && !root.hasAttribute('data-ui-font')
    && before[0] === root.dataset.motif && before[1] === root.dataset.theme
    && before[2] === getComputedStyle(document.body).fontFamily;
})()`);
if (!fontCheck) throw Error('Installed font enumeration, sizing or reset failed');
console.log('Installed font list, size and theme reset passed');

await main(`window.__TAURI_INTERNALS__.invoke('timer_start', { mode: 'pomodoro', targetSeconds: 1500 }).then(() => true)`);
await wait(500);
const position = () => orb(`window.__TAURI_INTERNALS__.invoke('plugin:window|outer_position', {label:'orb'})`);
const visible = () => orb(`window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', {label:'orb'})`);
for (const gesture of ['slow', 'fast']) {
  await main(`window.__TAURI_INTERNALS__.invoke('orb_collapse_cmd', {animate:false,anchor:{x:260,y:150,width:104,height:32}})`);
  await wait(500);
  const before = await position();
  const point = await orb(`(() => {
    const digits = document.querySelector('.sg-orb .font-mono-num');
    if (digits.firstChild.textContent !== '25' || !getComputedStyle(digits).fontFamily.includes('Consolas')) return null;
    const range = new Range();
    range.selectNodeContents(digits.firstChild);
    const r = range.getBoundingClientRect();
    return {x: Math.round((r.x + r.width/2)*devicePixelRatio), y: Math.round((r.y + r.height/2)*devicePixelRatio)};
  })()`);
  if (!point) throw Error('Expected timer digits with Windows font fallback');
  mouse(before.x + point.x, before.y + point.y, gesture);
  await wait(400);
  const after = await position();
  console.log('Drag from timer digits', { gesture, before, after });
  if (!(await visible()) || after.x <= before.x + 30 || after.y <= before.y + 20) throw Error('Orb drag failed');
  mouse(after.x + point.x, after.y + point.y, 'click');
  await wait(400);
  if (await visible()) throw Error('Click did not restore the workbench');
  console.log('Click to restore OK');
}
await main(`window.__TAURI_INTERNALS__.invoke('timer_reset').then(() => true)`);

// Reuse the same installed UI controls, without accessing the app's store directly.
const interaction = actions => main(`(async () => {
  async function until(read, label) {
    for (let i = 0; i < 120; i++) {
      const result = read();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 75));
    }
    throw label;
  }
  const button = name => [...document.querySelectorAll('button')].find(b =>
    b.getAttribute('aria-label') === name || b.textContent.trim().startsWith(name));
  const click = async name => (await until(() => button(name), name)).click();
  try {
    ${actions}
    return 'ok';
  } catch (stage) { return typeof stage === 'string' ? stage : 'interaction'; }
})()`);

// Edit the disposable runner's example note in the installed WebView2, including Windows shortcuts.
const writing = await interaction(`
    await click('就用');
    await click('先看看示例项目');
    await until(() => !document.querySelector('[aria-label="欢迎使用流沙"]'), 'onboarding');
    const nav = await until(() => button('笔记') || button('推进视图'), 'sidebar');
    if (!button('笔记')) nav.click();
    await click('笔记');
    const editor = await until(() => document.querySelector('[aria-label="笔记正文"]'), 'editor');
    const formatted = () => [...editor.querySelectorAll('strong')].some(el => el.textContent === '双端编辑');
    editor.focus();
    document.execCommand('selectAll');
    document.execCommand('insertText', false, '测试 **双端编辑**');
    await until(formatted, 'inline Markdown');
    await click('源码');
    await until(() => editor.textContent.includes('**双端编辑**'), 'source');
    await click('分屏');
    await until(() => document.querySelector('.sg-prose strong')?.textContent === '双端编辑', 'split');
    await click('阅读');
    await until(() => !editor.offsetHeight, 'read');
    await click('即时');
    await until(() => editor.offsetHeight && formatted(), 'switch back');
    const key = letter => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: letter, code: 'Key' + letter.toUpperCase(),
        keyCode: letter.toUpperCase().charCodeAt(0), ctrlKey: true, bubbles: true, cancelable: true }));
    };
    key('z');
    await until(() => !editor.textContent.includes('双端编辑'), 'Ctrl+Z');
    key('y');
    await until(formatted, 'Ctrl+Y');
`);
if (writing !== 'ok') throw Error('Installed notes check failed at ' + writing);
console.log('Installed notes: live Markdown, source, split, reading and Ctrl+Z / Ctrl+Y passed');

// Bind a local folder containing a repeated Word header and a sectioned PowerPoint deck.
const office = await interaction(`
    await click('项目工作台');
    await click('资料与设置');
    const input = await until(() => document.querySelector('input[placeholder*="绝对路径"]'), 'path input');
    const path = ${JSON.stringify(resolve('scripts/fixtures/Office 样例'))};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, path);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.form.requestSubmit();
    const byTitle = name => [...document.querySelectorAll('button')].find(b => b.title === name);
    (await until(() => byTitle(path), 'bound folder')).click();
    (await until(() => byTitle('复核.docx'), 'Word file')).click();
    const word = () => document.querySelector('iframe[title="Word 排版预览"]')?.contentDocument;
    await until(() => word()?.querySelector('table')?.textContent.includes('样例表格') &&
      word().querySelectorAll('section.docx').length === 2 &&
      [...word().querySelectorAll('header img')].filter(img => img.naturalWidth > 0).length === 2, 'Word table and headers');
    await click('关闭预览');
    await until(() => !button('关闭预览'), 'close Word');
    (await until(() => byTitle('复核.pptx'), 'PowerPoint file')).click();
    const slide = n => document.querySelector('img[alt="幻灯片第 ' + n + ' 页"]')?.naturalWidth > 0;
    await until(() => slide(1), 'slide 1');
    await click('下一页');
    await until(() => slide(2), 'slide 2');
    await click('纯文本');
    await until(() => [...document.querySelectorAll('p')].some(p => p.textContent === '阶段 2'), 'slide text');
    await click('关闭预览');
`);
if (office !== 'ok') throw Error('Installed Office check failed at ' + office);
console.log('Installed Office: folder binding, Word table and repeated header images, PowerPoint sections, paging and text passed');
process.exit(0);
