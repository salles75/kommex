import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.KOMMEX_AGENT_PORT || 8181);
const printer = process.env.KOMMEX_PRINTER || '';
const guid = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(text) {
  const payload = Buffer.from(text, 'utf8');
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

function readFrame(buffer) {
  if (buffer.length < 2) return null;
  const length = buffer[1] & 0x7f;
  let offset = 2;
  let size = length;
  if (length === 126) {
    if (buffer.length < 4) return null;
    size = buffer.readUInt16BE(2);
    offset = 4;
  }
  if (length === 127) return null;
  const masked = (buffer[1] & 0x80) !== 0;
  const maskLength = masked ? 4 : 0;
  if (buffer.length < offset + maskLength + size) return null;
  const mask = buffer.subarray(offset, offset + maskLength);
  const payload = Buffer.from(buffer.subarray(offset + maskLength, offset + maskLength + size));
  if (masked) {
    for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
  }
  return {
    text: payload.toString('utf8'),
    rest: buffer.subarray(offset + maskLength + size),
  };
}

function powershellPath(value) {
  return value.replace(/'/g, "''");
}

async function printText(raw) {
  let text = '';
  try {
    text = String(JSON.parse(raw).text ?? '');
  } catch {
    return false;
  }
  if (!text || process.platform !== 'win32') return false;
  const dir = await mkdtemp(join(tmpdir(), 'kommex-agent-'));
  const file = join(dir, 'cupom.txt');
  try {
    await writeFile(file, text, 'utf8');
    const quoted = powershellPath(file);
    const command = printer
      ? `Get-Content -LiteralPath '${quoted}' -Raw | Out-Printer -Name '${powershellPath(printer)}'`
      : `Get-Content -LiteralPath '${quoted}' -Raw | Out-Printer`;
    const code = await new Promise((resolve) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-Command', command], { windowsHide: true });
      child.on('exit', (status) => resolve(status ?? 1));
      child.on('error', () => resolve(1));
    });
    return code === 0;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const server = createServer();
server.on('upgrade', (request, socket) => {
  const key = request.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = createHash('sha1').update(String(key) + guid).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  let buffer = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    const message = readFrame(buffer);
    if (!message) return;
    buffer = message.rest;
    void printText(message.text).then((printed) => {
      socket.write(frame(JSON.stringify({ printed })));
    });
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Agente do caixa em ws://127.0.0.1:${port}`);
});
