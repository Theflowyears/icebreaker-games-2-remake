/* 促融共竞 · 极简 CDP 求值器（给 3D 线的构建期探针复用，零依赖）
   —— 与 游戏/_dev/__probe.js 同一套做法，只是把结果**返回值**交给调用方。 */
'use strict';
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = url => new Promise((res, rej) => {
  http.get(url, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

async function run(url, waitMs, expr, opts) {
  opts = opts || {};
  const W = opts.w || 1920, H = opts.h || 1080;
  const PORT = 9700 + Math.floor(Math.random() * 250);
  const PROFILE = path.join(os.tmpdir(), 'cr_cdp_' + Date.now());
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
    '--window-size=' + W + ',' + H, url
  ], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(250);
    try {
      const list = await getJSON('http://127.0.0.1:' + PORT + '/json/list');
      target = list.find(t => t.type === 'page' && /8899/.test(t.url || ''))
        || list.find(t => t.type === 'page');
    } catch (e) { }
  }
  if (!target) { chrome.kill(); throw new Error('无法连接调试端口'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const waits = new Map(); const logs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && waits.has(m.id)) { waits.get(m.id)(m); waits.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled') logs.push((m.params.args || []).map(a => a.value || a.description || '').join(' '));
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + ((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text));
  };
  const send = (method, params) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params: params || {} })); return new Promise(r => waits.set(i, r)); };
  await send('Runtime.enable');
  await send('Page.enable');
  await sleep(waitMs);
  /* 兜底：万一连到的是 about:blank / 别开错的标签，强导航到目标 URL 再等一轮 */
  const chk = await send('Runtime.evaluate', { expression: 'location.href', returnByValue: true });
  const href = ((chk.result || {}).result || {}).value || '';
  if (!/8899/.test(href)) {
    await send('Page.navigate', { url });
    await sleep(waitMs);
  }
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  const rr = r.result || {};
  let val;
  if (rr.exceptionDetails) val = 'ERR ' + (rr.exceptionDetails.exception ? rr.exceptionDetails.exception.description : rr.exceptionDetails.text);
  else val = rr.result ? rr.result.value : undefined;
  try { ws.close(); } catch (e) { }
  chrome.kill(); await sleep(250);
  return { value: val, logs, href };
}
module.exports = { run };
