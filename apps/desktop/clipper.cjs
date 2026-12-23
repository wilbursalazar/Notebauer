// The browser clipper's endpoint (capture.rs): the paired extension POSTs clips to
// http://127.0.0.1:23120/clip with its pairing code; clips wait in a short queue until the main
// window takes them. NOTEBAUER_CLIPPER_PORT (tests only) moves the port.
const { app } = require('electron');
const { randomBytes } = require('node:crypto');
const http = require('node:http');
const { mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { validateClip, MAX_CLIP } = require('./.build/node-fs.cjs');

const queue = [];
let server = null;
let onReady = () => {};

const tokenFile = () => path.join(app.getPath('userData'), 'clipper-pairing');

function enqueue(clip) {
  if (queue.length >= 20) throw new Error('Finish the pending captures first.');
  queue.push(clip);
  onReady(clip);
}

function serve(request, response, code) {
  const origin = /^(chrome|moz)-extension:\/\//.test(request.headers.origin ?? '') ? request.headers.origin : null;
  const respond = (status, text) => {
    const headers = { 'Content-Type': 'text/plain; charset=utf-8' };
    if (origin) Object.assign(headers, {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Notebauer-Clipper', 'Access-Control-Allow-Private-Network': 'true',
    });
    response.writeHead(status, headers);
    response.end(text);
  };
  if (request.url !== '/clip') return respond(404, 'Unknown route.');
  if (request.method === 'OPTIONS' && origin) return respond(204, '');
  const authenticated = request.headers['x-notebauer-clipper'] === code;
  if (request.method !== 'POST' || !authenticated || (!origin && request.headers.origin)) {
    return respond(403, 'Pair this extension in Notebauer Settings.');
  }
  const length = Number(request.headers['content-length']);
  if (!Number.isFinite(length) || length > MAX_CLIP) return respond(413, 'The clip exceeds 512 KB.');
  const chunks = [];
  let size = 0;
  request.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_CLIP) { respond(413, 'The clip exceeds 512 KB.'); request.destroy(); return; }
    chunks.push(chunk);
  });
  request.on('end', () => {
    if (response.writableEnded) return;
    let clip;
    try { clip = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return respond(400, 'The browser sent an invalid clip.'); }
    try {
      enqueue(validateClip(clip && typeof clip === 'object' ? clip : {}));
      respond(202, 'Sent to Notebauer.');
    } catch (error) {
      respond(400, error.message);
    }
  });
}

/** The pairing code (creating one with enable=true), or null; enable=false unpairs and stops. */
async function clipperCode(enable) {
  if (enable === false) {
    await rm(tokenFile(), { force: true });
    server?.close();
    server = null;
    return null;
  }
  let token;
  try { token = await readFile(tokenFile(), 'utf8'); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (enable !== true) return null;
    token = randomBytes(24).toString('hex');
  }
  if (!server) {
    const next = http.createServer((request, response) => serve(request, response, token));
    await new Promise((resolve, reject) => {
      next.once('error', () => reject(new Error('Port 23120 is in use. Quit the other Notebauer copy and retry.')));
      next.listen(Number(process.env.NOTEBAUER_CLIPPER_PORT) || 23120, '127.0.0.1', resolve);
    });
    if (enable === true) {
      await mkdir(path.dirname(tokenFile()), { recursive: true });
      await writeFile(tokenFile(), token, { mode: 0o600 });
    }
    server = next;
  }
  return token;
}

module.exports = {
  clipperCode,
  takeCapture: () => queue.shift() ?? null,
  onReady(callback) { onReady = callback; },
  stop() { server?.close(); server = null; },
};
