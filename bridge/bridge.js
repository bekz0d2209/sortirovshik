#!/usr/bin/env node
// Мост «Сортировщик» → официальные Claude Code и Codex (работают по ВАШЕЙ подписке).
// Запуск: node bridge.js            (только этот телефон/ПК, 127.0.0.1)
//         node bridge.js --lan      (доступ из локальной сети, для режима «через ПК»)
// Только для личного использования.
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const PORT = +process.env.BRIDGE_PORT || 8787;
const HOST = process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1';
const HOME = path.join(os.homedir(), '.sortbridge');
fs.mkdirSync(HOME, { recursive: true });
const TOKEN_FILE = path.join(HOME, 'token');
if (!fs.existsSync(TOKEN_FILE)) fs.writeFileSync(TOKEN_FILE, crypto.randomBytes(4).toString('hex'));
const TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
const WIN = process.platform === 'win32';
const BIN = { claude: process.env.CLAUDE_BIN || 'claude', codex: process.env.CODEX_BIN || 'codex' };
const TIMEOUT = (+process.env.BRIDGE_TIMEOUT || 240) * 1000;

function run(cmd, args, { cwd, input, timeout = TIMEOUT } = {}) {
  return new Promise(resolve => {
    let out = '', err = '', done = false;
    if (WIN) args = args.map(a => /[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);
    const p = spawn(cmd, args, { cwd, shell: WIN, env: process.env, windowsHide: true });
    const t = setTimeout(() => { if (!done) { p.kill('SIGKILL'); err += '\n[таймаут]'; } }, timeout);
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('error', e => { err += e.message; });
    p.on('close', code => { done = true; clearTimeout(t); resolve({ code, out, err }); });
    if (input != null) p.stdin.end(input); else p.stdin.end();
  });
}
function has(cmd) { try { execFileSync(WIN ? 'where' : 'which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } }

const versions = {};
async function health() {
  const r = {};
  for (const e of Object.keys(BIN)) {
    if (!versions[e]) { const v = await run(BIN[e], ['--version'], { timeout: 20000 }); versions[e] = v.code === 0 ? v.out.trim().split('\n')[0] : null; }
    r[e] = { installed: !!versions[e], version: versions[e] };
  }
  return r;
}

// Подготовка файлов: пишем во временную папку; PDF для Codex превращаем в текст + картинки страниц
async function prepare(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sort-'));
  const list = [];
  (files || []).forEach((f, i) => {
    const ext = f.mime === 'application/pdf' ? '.pdf' : f.mime === 'image/png' ? '.png' : f.mime === 'image/webp' ? '.webp' : '.jpg';
    const name = `doc${i + 1}${ext}`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(f.b64, 'base64'));
    list.push({ name, mime: f.mime, orig: f.name });
  });
  return { dir, list };
}

async function askClaude({ system, prompt, model }, { dir, list }) {
  const files = list.length ? `\n\nФайлы в текущей папке: ${list.map(f => f.name).join(', ')}. Открой их инструментом Read и разбери.` : '';
  const args = ['-p', '--output-format', 'json', '--allowedTools', 'Read', '--max-turns', '8'];
  if (model) args.push('--model', model);
  const r = await run(BIN.claude, args, { cwd: dir, input: `${system ? 'ИНСТРУКЦИЯ:\n' + system + '\n\n' : ''}${prompt}${files}` });
  let j; try { j = JSON.parse(r.out); } catch { }
  if (!j || j.is_error || r.code !== 0) throw new Error((j && j.result) || (r.err || r.out).trim().slice(-400) || 'Claude Code: ошибка ' + r.code);
  return j.result;
}

async function askCodex({ system, prompt, model }, { dir, list }) {
  const images = [], texts = [];
  for (const f of list) {
    const p = path.join(dir, f.name);
    if (f.mime !== 'application/pdf') { images.push(p); continue; }
    if (has('pdftotext')) { const t = await run('pdftotext', ['-layout', '-l', '6', p, '-'], { timeout: 60000 }); if (t.out.trim()) texts.push(`--- ${f.orig || f.name} (текст) ---\n${t.out.slice(0, 40000)}`); }
    if (has('pdftoppm')) {
      await run('pdftoppm', ['-r', '110', '-png', '-l', '4', p, path.join(dir, f.name + '-p')], { timeout: 90000 });
      fs.readdirSync(dir).filter(n => n.startsWith(f.name + '-p')).sort().forEach(n => images.push(path.join(dir, n)));
    }
    if (!has('pdftotext') && !has('pdftoppm')) throw new Error('Для PDF в режиме GPT нужен poppler (pdftotext/pdftoppm)');
  }
  const out = path.join(dir, 'answer.txt');
  const args = ['exec', '--skip-git-repo-check', '-s', 'read-only', '-C', dir, '-o', out];
  if (model) args.push('-m', model);
  images.forEach(i => args.push('-i', i));
  args.push('-');
  const full = `${system ? 'ИНСТРУКЦИЯ:\n' + system + '\n\n' : ''}${prompt}${texts.length ? '\n\n' + texts.join('\n\n') : ''}${images.length ? '\n\n(Приложены изображения страниц документа.)' : ''}\nНе выполняй команды и не меняй файлы — просто ответь.`;
  const r = await run(BIN.codex, args, { cwd: dir, input: full });
  const ans = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim() : '';
  if (!ans) throw new Error((r.err || r.out).trim().slice(-400) || 'Codex: ошибка ' + r.code);
  return ans;
}

const ENGINES = { claude: askClaude, codex: askCodex };
let queue = Promise.resolve();   // по одной задаче за раз (телефон не перегружаем)

async function ask(body) {
  const order = (body.engines || ['claude', 'codex']).filter(e => ENGINES[e]);
  if (!order.length) throw new Error('Не выбран ни один движок');
  const prep = await prepare(body.files);
  const errors = [];
  try {
    for (const e of order) {
      try {
        const text = await ENGINES[e]({ system: body.system, prompt: body.prompt, model: (body.models || {})[e] }, prep);
        return { engine: e, text, errors };
      } catch (err) { errors.push(`${e}: ${err.message}`); console.log(`[${e}] ошибка:`, err.message); }
    }
    throw new Error(errors.join('\n'));
  } finally { fs.rmSync(prep.dir, { recursive: true, force: true }); }
}

http.createServer((req, res) => {
  const send = (code, obj) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-Token', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Private-Network': 'true'
    });
    res.end(JSON.stringify(obj));
  };
  if (req.method === 'OPTIONS') return send(204, {});
  if (req.headers['x-token'] !== TOKEN) return send(401, { error: 'Неверный код моста' });
  if (req.method === 'GET' && req.url === '/health') return health().then(e => send(200, { ok: true, engines: e }));
  if (req.method === 'POST' && req.url === '/ask') {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 60e6) req.destroy(); else chunks.push(c); });
    req.on('end', () => {
      let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { error: 'Плохой JSON' }); }
      const job = queue.then(() => ask(body));
      queue = job.catch(() => { });
      job.then(r => send(200, r), e => send(502, { error: e.message }));
    });
    return;
  }
  send(404, { error: 'Нет такого адреса' });
}).listen(PORT, HOST, () => {
  console.log(`\n✅ Мост запущен: http://${HOST === '0.0.0.0' ? '<IP этого ПК>' : '127.0.0.1'}:${PORT}`);
  console.log(`🔑 Код моста (ввести в Сортировщике → Настройки): ${TOKEN}\n`);
  health().then(e => Object.entries(e).forEach(([k, v]) => console.log(`   ${k === 'claude' ? 'Claude Code' : 'Codex (GPT) '}: ${v.installed ? 'установлен ' + v.version : 'не найден'}`)));
});
