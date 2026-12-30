'use strict';

const {WebSocket} = require('./duplex.cjs');
const execFile = require('node:util').promisify(require('node:child_process').execFile);

const origin = 'http://127.0.0.1:46330';
const desktop = '/Applications/CPM-o Desktop.app/Contents/MacOS/cpm-node';
const proxy = 'http://127.0.0.1:46335/octopus/v1';
let active = null;

function brief(value) {
  return typeof value === 'string' ? value.replace(/(?:Bearer\s+|sk-|key-)\S+/gi, '[redacted]').slice(0, 240) : '';
}

async function unlocked(signal) {
  const {stdout} = await execFile('/usr/sbin/ioreg', ['-n', 'Root', '-d1', '-a'],
    {signal, timeout: 1500, maxBuffer: 4 * 1024 * 1024});
  // Fail closed if the console is unavailable or any session is marked locked.
  return /<key>kCGSSessionOnConsoleKey<\/key>\s*<true\s*\/>/.test(stdout) &&
    !/<key>CGSSessionScreenIsLocked<\/key>\s*<true\s*\/>/.test(stdout);
}

async function identify(signal) {
  const {stdout} = await execFile('/usr/sbin/lsof', ['-nP', '-iTCP:46330', '-sTCP:LISTEN', '-t'], {signal});
  const pids = [...new Set(stdout.trim().split(/\s+/))];
  if (pids.length !== 1 || !/^\d+$/.test(pids[0])) return false;
  const proc = await execFile('/bin/ps', ['-p', pids[0], '-o', 'comm='], {signal});
  return proc.stdout.trim() === desktop;
}

async function api(path, signal) {
  const res = await fetch(origin + '/api/v1/' + path, {redirect: 'error', signal});
  if (!res.ok) throw new Error('Desktop API');
  const {data} = await res.json();
  if (!data) throw new Error('Desktop status');
  return data;
}

function failure(message) { return {ok: false, message}; }

class Desktop {
  constructor(emit = () => {}) {
    this.emit = emit;
  }

  async check(parent) {
    const timeout = AbortSignal.timeout(6000);
    const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;
    try {
      if (!await identify(signal)) return failure('无法确认 CPM-o Desktop 进程身份');
      if (!await unlocked(signal)) return failure('请先解锁 Mac');
      if ((await api('interaction/live', signal)).active !== false) return failure('Desktop 已有其他会话');
      const s = await api('cua/status', signal);
      if (!s.enabled || !s.helper) return failure('Desktop 桌面控制助手未就绪');
      if (s.route !== 'asr' || !s.asrReady) return failure('Desktop 文字通道未就绪');
      if (!s.llmConfigured || s.planner?.model !== 'minimax-m4' || s.planner.endpoint !== proxy)
        return failure('Desktop 未连接指定的 MiniMax M4 代理');
      const p = s.permissions;
      if (!p?.accessibility || !p.screen_recording || !p.post_events)
        return failure('请确认 Desktop 的辅助功能、屏幕录制和输入事件权限');
      return {ok: true, message: 'Desktop 文字通道已就绪'};
    } catch {
      return failure(timeout.aborted ? 'Desktop 检查超时' : '无法检查 Desktop，请确认应用正在运行');
    }
  }

  cancel() {
    if (active?.owner === this) active.stop('已取消桌面任务');
  }

  async run(message) {
    if (active) return failure('已有桌面任务在执行');
    if (typeof message !== 'string' || !message.trim() || message.length > 500)
      return failure('桌面指令应为 1 至 500 个字符');

    return new Promise(resolve => {
      const start = Date.now();
      const controller = new AbortController();
      const {signal} = controller;
      let ws, readyTimer, monitor, sent = false, ready = false;
      const finish = (result, cancel = false) => {
        if (signal.aborted) return;
        clearTimeout(deadline);
        clearTimeout(readyTimer);
        clearTimeout(monitor);
        controller.abort();
        if (ws?.readyState === WebSocket.OPEN) {
          if (cancel) {
            try { ws.send(JSON.stringify({type: 'cua.cancel'})); } catch {}
          }
          ws.close();
        } else if (ws?.readyState === WebSocket.CONNECTING) {
          ws.terminate();
        }
        active = null;
        resolve(result);
        this.emit('desktop_done', {...result, ms: Date.now() - start});
      };
      const stop = reason => finish(failure(reason), true);
      active = {owner: this, stop};
      const deadline = setTimeout(() => stop('桌面任务超时'), 90000);

      const watch = async () => {
        if (signal.aborted) return;
        if (!await unlocked(signal).catch(() => false)) return stop('屏幕已锁定或无法确认解锁状态');
        if (!signal.aborted) monitor = setTimeout(watch, 500);
      };
      const dispatch = async () => {
        if ((await api('interaction/live', signal)).active !== false) return stop('Desktop 已有其他会话');
        if (!await unlocked(signal)) return stop('屏幕已锁定');
        if (signal.aborted) return;
        clearTimeout(readyTimer);
        sent = true;
        ws.send(JSON.stringify({type: 'cua.text', text: message}));
        this.emit('dispatch', {length: message.length});
        if (!signal.aborted) monitor = setTimeout(watch, 500);
      };
      const receive = raw => {
        if (signal.aborted) return;
        let e;
        try { e = JSON.parse(raw.toString()); } catch { return stop('Desktop 事件格式错误'); }
        if (!e || typeof e.kind !== 'string') return stop('Desktop 事件无效');
        if (e.kind === 'error') return stop(brief(e.message) || 'Desktop 执行出错');
        if (e.kind === 'ready') {
          if (ready) return;
          ready = true;
          if (e.route && e.route !== 'asr') return stop('Desktop 文字通道已切换');
          dispatch().catch(() => stop('无法发送桌面指令'));
          return;
        }
        if (!sent) return;
        if (e.kind === 'action') {
          this.emit('action', {action: brief(e.action), status: brief(e.status),
            label: brief(e.label), step: Number.isInteger(e.step) ? e.step : null});
        } else if (e.kind === 'done') {
          const ok = e.ok === true;
          finish({ok, message: brief(e.message) || (ok ? '桌面任务完成' : '桌面任务未完成')});
        }
      };
      this.check(signal).then(state => {
        if (signal.aborted) return;
        if (!state.ok) return finish(state);
        ws = new WebSocket('ws://127.0.0.1:46330/ws/cua?locale=zh-CN', {
          origin, followRedirects: false, perMessageDeflate: false, handshakeTimeout: 5000, maxPayload: 2097152
        });
        ws.on('error', () => stop('Desktop 连接出错'));
        ws.on('close', () => stop('Desktop 连接已断开'));
        ws.on('message', receive);
        readyTimer = setTimeout(() => stop('等待 Desktop 文字通道超时'), 12000);
      }).catch(() => stop('无法连接 Desktop'));
    });
  }
}

module.exports = {Desktop};
