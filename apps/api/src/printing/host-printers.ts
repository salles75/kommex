import { connect } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type PrinterConnection = 'USB' | 'WIRELESS' | 'NETWORK' | 'LOCAL';

export interface HostPrinter {
  name: string;
  portName: string;
  connection: PrinterConnection;
  usb: boolean;
  online: boolean;
}

export function printerConnection(portName: string): PrinterConnection {
  if (/usb|dot4/i.test(portName)) return 'USB';
  if (/wsd|wi-?fi|wlan|bluetooth/i.test(portName)) return 'WIRELESS';
  if (/ip[_-]|tcp|lpr|ipp|\\\\|http/i.test(portName)) return 'NETWORK';
  return 'LOCAL';
}

const SCRIPT_TIMEOUT_MS = 15_000;

export function assertSystemPrinterName(name: string): string {
  const trimmed = name.trim();
  if (!/^[\p{L}\p{N} ._()\-]{1,120}$/u.test(trimmed)) {
    throw new Error('Invalid system printer name');
  }
  return trimmed;
}

const HOST =
  /^(?:(?:\d{1,3}\.){3}\d{1,3}|[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)$/;

export function assertNetworkHost(host: string): string {
  const trimmed = host.trim();
  if (!HOST.test(trimmed) || trimmed.length > 80) throw new Error('Invalid printer host');
  return trimmed;
}

export async function printOnNetworkPrinter(host: string, port: number, content: string): Promise<void> {
  const address = assertNetworkHost(host);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid printer port');
  const payload = Buffer.concat([
    Buffer.from('\u001b@', 'ascii'),
    Buffer.from(content.replace(/\n/g, '\r\n'), 'latin1'),
    Buffer.from('\r\n\r\n\r\n\u001dV\u0000', 'ascii'),
  ]);
  await new Promise<void>((resolve, reject) => {
    const socket = connect({ host: address, port, timeout: 5000 });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };
    socket.on('error', (error) => finish(error));
    socket.on('timeout', () => finish(new Error('A impressora de rede não respondeu.')));
    socket.on('connect', () => {
      socket.write(payload, (error) => finish(error ?? undefined));
    });
  });
}

export async function listHostPrinters(): Promise<HostPrinter[]> {
  if (process.platform !== 'win32') return [];
  const output = await runPowerShell(
    'Get-Printer | Select-Object Name, PortName, PrinterStatus | ConvertTo-Json -Compress',
  );
  return parsePrinters(output);
}

export async function printOnHostPrinter(printerName: string, content: string): Promise<void> {
  const name = assertSystemPrinterName(printerName);
  if (process.platform !== 'win32') {
    throw new Error('Host printing is available on Windows');
  }
  const directory = await mkdtemp(join(tmpdir(), 'kommex-print-'));
  const file = join(directory, 'nota.txt');
  try {
    await writeFile(file, content, 'utf8');
    await runPowerShell(
      'Get-Content -LiteralPath $env:KOMMEX_PRINT_FILE -Encoding utf8 -Raw | Out-Printer -Name $env:KOMMEX_PRINTER',
      { KOMMEX_PRINT_FILE: file, KOMMEX_PRINTER: name },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function parsePrinters(output: string): HostPrinter[] {
  const trimmed = output.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as unknown;
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const record = row as { Name?: unknown; PortName?: unknown; PrinterStatus?: unknown };
    if (typeof record.Name !== 'string' || !record.Name.trim()) return [];
    const portName = typeof record.PortName === 'string' ? record.PortName : '';
    const status = String(record.PrinterStatus ?? '');
    const connection = printerConnection(portName);
    return [
      {
        name: record.Name.trim(),
        portName,
        connection,
        usb: connection === 'USB',
        online: status === '' || status === '0' || /normal|idle|online/i.test(status),
      },
    ];
  });
}

function runPowerShell(command: string, extraEnv: Record<string, string> = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', command],
      { env: { ...process.env, ...extraEnv }, windowsHide: true },
    );
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Printer command timed out'));
    }, SCRIPT_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || `Printer command failed (${code})`));
    });
  });
}
