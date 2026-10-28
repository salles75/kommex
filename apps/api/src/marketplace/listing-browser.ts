import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DomainError } from '../common/http';
import { assertPublicHttpUrl } from './listing-page';

const READY_PRICE =
  '.ui-pdp-price__second-line [itemprop="price"], .apex-pricetopay-value .a-offscreen, #corePrice_feature_div .a-offscreen, meta[itemprop="price"], meta[property="product:price:amount"], [data-testid*="price" i]';

type SharedBrowser = { port: number; websocket: string; stop: () => void };

let shared: Promise<SharedBrowser | null> | null = null;
let turn: Promise<void> = Promise.resolve();
let stopShared: (() => void) | null = null;
process.on('exit', () => stopShared?.());

export function prepareListingBrowser(): void {
  if (process.env.JEST_WORKER_ID) return;
  void sharedBrowser();
}

export async function renderListingHtml(rawUrl: string): Promise<{ url: string; html: string } | null> {
  const start = await assertPublicHttpUrl(rawUrl);
  const url = start.toString();
  const run = turn.then(() => renderOnSharedBrowser(url));
  turn = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function renderOnSharedBrowser(url: string): Promise<{ url: string; html: string } | null> {
  const browser = await sharedBrowser();
  if (!browser) return null;
  try {
    return await readPage(browser.websocket, browser.port, url);
  } catch (error) {
    if (error instanceof DomainError) throw error;
    if (!(await browserAlive(browser.port))) {
      browser.stop();
      shared = null;
    }
    return null;
  }
}

function sharedBrowser(): Promise<SharedBrowser | null> {
  if (!shared) {
    shared = launchShared().then((browser) => {
      if (!browser) shared = null;
      return browser;
    });
  }
  return shared;
}

async function launchShared(): Promise<SharedBrowser | null> {
  const executable = browserExecutable();
  if (!executable) return null;
  await retireStaleBrowsers();
  const profile = await mkdtemp(join(tmpdir(), 'kommex-listing-'));
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const launched = await launchBrowser(executable, profile, port);
  if (!launched) return null;
  const version = await waitForJson<{ webSocketDebuggerUrl?: string }>(`http://127.0.0.1:${port}/json/version`);
  if (!version?.webSocketDebuggerUrl) {
    launched.stop();
    return null;
  }
  const browser: SharedBrowser = {
    port,
    websocket: version.webSocketDebuggerUrl,
    stop: () => {
      launched.stop();
      setTimeout(() => {
        void rm(profile, { recursive: true, force: true }).catch(() => undefined);
      }, 1_500);
    },
  };
  stopShared = browser.stop;
  return browser;
}

async function browserAlive(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(800) });
    return response.ok;
  } catch {
    return false;
  }
}

async function retireStaleBrowsers(): Promise<void> {
  if (process.platform !== 'win32') return;
  await new Promise<void>((resolve) => {
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-WindowStyle',
        'Hidden',
        '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name = 'chrome.exe'\" | Where-Object { $_.CommandLine -like '*user-data-dir*' -and $_.CommandLine -like '*kommex-listing-*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    const timer = setTimeout(() => resolve(), 4_000);
    child.on('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function launchBrowser(
  executable: string,
  profile: string,
  port: number,
): Promise<{ stop: () => void } | null> {
  if (process.platform !== 'win32') {
    const child = spawn(
      executable,
      [
        '--headless=new',
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-sync',
        '--disable-gpu',
        '--window-size=1366,900',
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    return { stop: () => stopBrowser(child) };
  }
  const scriptPath = join(profile, 'launch.ps1');
  await writeFile(scriptPath, HIDDEN_DESKTOP_LAUNCHER, 'utf8');
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      scriptPath,
      '-Chrome',
      executable,
      '-Profile',
      profile,
      '-Port',
      String(port),
      '-Desktop',
      `Kommex${port}`,
    ],
    { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
  );
  const pid = await new Promise<string | null>((resolve) => {
    let buffer = '';
    const timer = setTimeout(() => resolve(null), 8_000);
    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      const line = buffer.trim().split(/\s+/).pop() ?? '';
      if (/^\d+$/.test(line)) {
        clearTimeout(timer);
        resolve(line);
      }
    });
    child.on('exit', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
  if (!pid) {
    child.kill();
    return null;
  }
  return {
    stop: () => {
      spawn('taskkill', ['/pid', pid, '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      child.kill();
    },
  };
}

function browserExecutable(): string | null {
  const local = process.env.LOCALAPPDATA;
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    local ? join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((path): path is string => Boolean(path));
  return candidates.find((path) => existsSync(path)) ?? null;
}

async function readPage(
  browserWebsocket: string,
  port: number,
  url: string,
): Promise<{ url: string; html: string } | null> {
    const browser = await openSocket(browserWebsocket);
  const session = new Cdp(browser);
  let targetId = '';
  try {
    const created = await session.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    targetId = created.targetId;
    const list = await waitForJson<Array<{ id: string; webSocketDebuggerUrl: string }>>(
      `http://127.0.0.1:${port}/json/list`,
    );
    const page = list?.find((item) => item.id === created.targetId);
    if (!page?.webSocketDebuggerUrl) return null;
    const pageSocket = await openSocket(page.webSocketDebuggerUrl);
    const pageSession = new Cdp(pageSocket);
    const allowedHosts = new Map<string, boolean>();
    pageSocket.addEventListener('message', (event) => {
      const data = JSON.parse(String(event.data)) as {
        method?: string;
        params?: { requestId: string; resourceType?: string; request: { url: string } };
      };
      if (data.method !== 'Fetch.requestPaused' || !data.params) return;
      const heavy = data.params.resourceType === 'Image' || data.params.resourceType === 'Media' || data.params.resourceType === 'Font';
      if (heavy) {
        void pageSession.send('Fetch.failRequest', { requestId: data.params.requestId, errorReason: 'BlockedByClient' }).catch(() => undefined);
        return;
      }
      void allowRequest(pageSession, data.params.requestId, data.params.request.url, allowedHosts);
    });
    try {
      await pageSession.send('Page.enable');
      await pageSession.send('Fetch.enable', {
        patterns: [
          { urlPattern: '*', resourceType: 'Document', requestStage: 'Request' },
          { urlPattern: '*', resourceType: 'XHR', requestStage: 'Request' },
          { urlPattern: '*', resourceType: 'Fetch', requestStage: 'Request' },
          { urlPattern: '*', resourceType: 'Image', requestStage: 'Request' },
          { urlPattern: '*', resourceType: 'Media', requestStage: 'Request' },
          { urlPattern: '*', resourceType: 'Font', requestStage: 'Request' },
        ],
      });
      await pageSession.send('Page.navigate', { url });
      const deadline = Date.now() + 12_000;
      while (Date.now() < deadline) {
        await delay(400);
        const ready = await pageSession.evaluate(
          `Boolean(document.querySelector(${JSON.stringify(READY_PRICE)}) || /R\\$\\s*\\d/.test((document.body && document.body.innerText) || ''))`,
        );
        if (ready === true) break;
      }
      const href = await pageSession.evaluate('location.href');
      const html = await pageSession.evaluate('document.documentElement ? document.documentElement.outerHTML.slice(0, 2000000) : ""');
      if (typeof href !== 'string' || typeof html !== 'string' || html.length < 1000) return null;
      if (/hubo un error accediendo/i.test(html)) return null;
      const finalUrl = await assertPublicHttpUrl(href);
      return { url: finalUrl.toString(), html };
    }     finally {
      pageSocket.close();
    }
  } finally {
    if (targetId) await session.send('Target.closeTarget', { targetId }).catch(() => undefined);
    browser.close();
  }
}

async function allowRequest(
  session: Cdp,
  requestId: string,
  url: string,
  allowedHosts: Map<string, boolean>,
): Promise<void> {
  const allow = await hostAllowed(url, allowedHosts);
  const method = allow ? 'Fetch.continueRequest' : 'Fetch.failRequest';
  const params = allow ? { requestId } : { requestId, errorReason: 'BlockedByClient' };
  await session.send(method, params).catch(() => undefined);
}

async function hostAllowed(rawUrl: string, cache: Map<string, boolean>): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'about:') return true;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  const cached = cache.get(host);
  if (cached != null) return cached;
  try {
    await assertPublicHttpUrl(`${url.protocol}//${url.host}/`);
    cache.set(host, true);
    return true;
  } catch {
    cache.set(host, false);
    return false;
  }
}

class Cdp {
  private next = 1;
  private readonly pending = new Map<number, (message: { id?: number; result?: unknown; error?: { message: string } }) => void>();

  constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number; error?: { message: string } };
      if (message.id == null) return;
      const resolve = this.pending.get(message.id);
      if (!resolve) return;
      this.pending.delete(message.id);
      resolve(message);
    });
  }

  send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.next++;
    const result = new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(method));
      }, 15_000);
      this.pending.set(id, (message) => {
        clearTimeout(timer);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result as T);
      });
    });
    this.socket.send(JSON.stringify({ id, method, params }));
    return result;
  }

  async evaluate(expression: string): Promise<unknown> {
    const result = await this.send<{ result?: { value?: unknown } }>('Runtime.evaluate', {
      expression,
      returnByValue: true,
    });
    return result.result?.value;
  }
}

function openSocket(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('navegador')), 8_000);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('navegador'));
    });
  });
}

async function waitForJson<T>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return (await response.json()) as T;
    } catch {
      await delay(200);
    }
  }
  return null;
}

const HIDDEN_DESKTOP_LAUNCHER = `
param(
  [string]$Chrome,
  [string]$Profile,
  [int]$Port,
  [string]$Desktop
)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KommexHiddenDesktop {
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern IntPtr CreateDesktop(string lpszDesktop, IntPtr lpszDevice, IntPtr pDevmode, int dwFlags, uint dwDesiredAccess, IntPtr lpsa);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct STARTUPINFO {
    public int cb;
    public IntPtr lpReserved;
    public IntPtr lpDesktop;
    public IntPtr lpTitle;
    public int dwX;
    public int dwY;
    public int dwXSize;
    public int dwYSize;
    public int dwXCountChars;
    public int dwYCountChars;
    public int dwFillAttribute;
    public int dwFlags;
    public short wShowWindow;
    public short cbReserved2;
    public IntPtr lpReserved2;
    public IntPtr hStdInput;
    public IntPtr hStdOutput;
    public IntPtr hStdError;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct PROCESS_INFORMATION {
    public IntPtr hProcess;
    public IntPtr hThread;
    public int dwProcessId;
    public int dwThreadId;
  }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool CreateProcess(string lpApplicationName, string lpCommandLine, IntPtr a, IntPtr b, bool c, uint d, IntPtr e, string f, ref STARTUPINFO g, out PROCESS_INFORMATION h);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool CloseHandle(IntPtr hObject);
  public static int Start(string command, string desktop) {
    IntPtr created = CreateDesktop(desktop, IntPtr.Zero, IntPtr.Zero, 0, 0x01FF, IntPtr.Zero);
    if (created == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    STARTUPINFO si = new STARTUPINFO();
    si.cb = Marshal.SizeOf(si);
    si.lpDesktop = Marshal.StringToHGlobalUni("WinSta0\\\\" + desktop);
    PROCESS_INFORMATION pi;
    bool ok = CreateProcess(null, command, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi);
    int error = Marshal.GetLastWin32Error();
    Marshal.FreeHGlobal(si.lpDesktop);
    if (!ok) throw new System.ComponentModel.Win32Exception(error);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return pi.dwProcessId;
  }
}
'@
$command = '"' + $Chrome + '" --remote-debugging-port=' + $Port + ' --user-data-dir="' + $Profile + '" --no-first-run --no-default-browser-check --disable-extensions --disable-sync --disable-gpu --window-size=1366,900 about:blank'
Write-Output ([KommexHiddenDesktop]::Start($command, $Desktop))
while ($true) { Start-Sleep -Seconds 30 }
`;

function stopBrowser(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  child.kill();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
