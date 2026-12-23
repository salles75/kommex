import { createHmac } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  operators: new Map<string, { email: string; active: boolean }>(),
  query: vi.fn(),
}));

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.cookies.has(name) ? { name, value: state.cookies.get(name) } : undefined),
    set: (name: string, value: string) => {
      if (value) state.cookies.set(name, value);
      else state.cookies.delete(name);
    },
  }),
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

vi.mock('@/lib/platform/db', () => ({
  database: () => ({ query: state.query }),
  isMissingRelation: () => false,
  isAuthFailure: () => false,
  isUniqueViolation: () => false,
  isPoolBusy: () => false,
}));

const services = vi.hoisted(() => ({
  setCompanyActive: vi.fn(),
  setCompanyPlan: vi.fn(),
  resetOwnerPassword: vi.fn(),
  savePlan: vi.fn(),
  publishRelease: vi.fn(),
  unpublishRelease: vi.fn(),
  deleteRelease: vi.fn(),
  startUpload: vi.fn(),
  appendChunk: vi.fn(),
  finishUpload: vi.fn(),
  cancelUpload: vi.fn(),
}));

vi.mock('@/lib/platform/companies', () => ({
  setCompanyActive: services.setCompanyActive,
  setCompanyPlan: services.setCompanyPlan,
  resetOwnerPassword: services.resetOwnerPassword,
}));

vi.mock('@/lib/platform/plans', () => ({ savePlan: services.savePlan }));

vi.mock('@/lib/platform/releases', () => ({
  publishRelease: services.publishRelease,
  unpublishRelease: services.unpublishRelease,
  deleteRelease: services.deleteRelease,
  startUpload: services.startUpload,
  appendChunk: services.appendChunk,
  finishUpload: services.finishUpload,
  cancelUpload: services.cancelUpload,
  uploadChunkBytes: () => 1024,
}));

const { COOKIE, readOperatorId, signSession } = await import('./session');
const { hasSystemSession, requireSystemSession, sameOrigin } = await import('./guard');
const actions = await import('@/app/admin/platform-actions');
const route = await import('@/app/admin/releases/upload/route');

const SECRET = 'a'.repeat(64);
const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const COMPANY = '33333333-3333-4333-8333-333333333333';

function sign(payload: object, secret = SECRET): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

function login(operatorId: string): void {
  state.cookies.set(COOKIE, signSession(operatorId));
}

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if (error instanceof Redirect) return error.url;
    throw error;
  }
  throw new Error('Esperava redirecionamento.');
}

function uploadRequest(method: 'POST' | 'PUT', headers: Record<string, string>, body?: BodyInit): Request {
  const query = method === 'PUT' ? '?id=x&offset=0' : '';
  return new Request(`http://painel.test/admin/releases/upload${query}`, {
    method,
    headers: { host: 'painel.test', ...headers },
    body: body ?? JSON.stringify({ action: 'start', fileName: 'kommex.exe', size: 10 }),
  });
}

beforeEach(() => {
  vi.stubEnv('PLATFORM_SESSION_SECRET', SECRET);
  vi.stubEnv('PLATFORM_DATABASE_URL', 'postgresql://teste@localhost/teste');
  vi.stubEnv('PLATFORM_OWNER_EMAIL', 'dono@kommex.test');
  vi.stubEnv('PLATFORM_OWNER_PASSWORD', 'senha-forte-123');
  state.cookies.clear();
  state.operators.clear();
  state.operators.set(OWNER, { email: 'dono@kommex.test', active: true });
  state.operators.set(OTHER, { email: 'admin@lojacliente.test', active: true });
  state.query.mockReset();
  state.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM platform_operators')) {
      const row = state.operators.get(String(params[0]));
      return { rows: row ? [row] : [] };
    }
    throw new Error(`consulta inesperada: ${sql}`);
  });
  Object.values(services).forEach((mock) => mock.mockReset());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('sessão do painel', () => {
  it('aceita o cookie assinado pelo próprio painel', async () => {
    login(OWNER);
    await expect(readOperatorId()).resolves.toBe(OWNER);
  });

  it('recusa cookie adulterado', async () => {
    const [, mac] = signSession(OWNER).split('.');
    const forged = Buffer.from(JSON.stringify({ sub: OTHER, exp: Date.now() + 60_000 })).toString('base64url');
    state.cookies.set(COOKIE, `${forged}.${mac}`);
    await expect(readOperatorId()).resolves.toBeNull();
  });

  it('recusa cookie assinado com outro segredo', async () => {
    state.cookies.set(COOKIE, sign({ sub: OWNER, exp: Date.now() + 60_000 }, 'b'.repeat(64)));
    await expect(readOperatorId()).resolves.toBeNull();
  });

  it('recusa cookie vencido', async () => {
    login(OWNER);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    await expect(readOperatorId()).resolves.toBeNull();
  });

  it('não abre sessão quando o painel não está configurado', async () => {
    login(OWNER);
    vi.stubEnv('PLATFORM_SESSION_SECRET', 'curto');
    await expect(readOperatorId()).resolves.toBeNull();
  });
});

describe('quem entra no painel', () => {
  it('libera só o proprietário do sistema', async () => {
    login(OWNER);
    await expect(hasSystemSession()).resolves.toBe(true);
  });

  it('barra o admin de uma empresa cliente, mesmo com sessão válida', async () => {
    login(OTHER);
    await expect(hasSystemSession()).resolves.toBe(false);
  });

  it('barra quem só tem o login do programa da empresa', async () => {
    state.cookies.set('kommex_session', 'jwt-da-api');
    await expect(hasSystemSession()).resolves.toBe(false);
    expect(state.query).not.toHaveBeenCalled();
  });

  it('barra o proprietário desativado', async () => {
    state.operators.set(OWNER, { email: 'dono@kommex.test', active: false });
    login(OWNER);
    await expect(hasSystemSession()).resolves.toBe(false);
  });

  it('barra quando o banco falha, sem liberar por engano', async () => {
    login(OWNER);
    state.query.mockRejectedValue(new Error('offline'));
    await expect(hasSystemSession()).resolves.toBe(false);
  });

  it('sem sessão, limpa o cookie e manda para o login', async () => {
    state.cookies.set(COOKIE, 'lixo');
    await expect(redirectOf(() => requireSystemSession())).resolves.toBe('/admin/login');
    expect(state.cookies.has(COOKIE)).toBe(false);
  });
});

describe('ações do servidor', () => {
  const calls: Array<[string, () => Promise<void>, ReturnType<typeof vi.fn>]> = [
    ['ativar ou desativar empresa', () => actions.setCompanyActiveAction(form({ organizationId: COMPANY, active: 'false' })), services.setCompanyActive],
    ['trocar plano', () => actions.setCompanyPlanAction(form({ organizationId: COMPANY, plan: 'ouro' })), services.setCompanyPlan],
    [
      'redefinir senha',
      () => actions.resetOwnerPasswordAction(form({ organizationId: COMPANY, password: 'nova-senha-1', confirm: 'nova-senha-1' })),
      services.resetOwnerPassword,
    ],
    ['salvar plano', () => actions.savePlanAction(form({ tier: 'prata', description: 'Plano', monthlyPrice: '10' })), services.savePlan],
    ['publicar versão', () => actions.publishReleaseAction(form({ id: COMPANY })), services.publishRelease],
    ['tirar do ar', () => actions.unpublishReleaseAction(), services.unpublishRelease],
    ['excluir versão', () => actions.deleteReleaseAction(form({ id: COMPANY })), services.deleteRelease],
  ];

  it.each(calls)('%s exige o proprietário do sistema', async (_name, run, service) => {
    login(OTHER);
    await expect(redirectOf(run)).resolves.toBe('/admin/login');
    expect(service).not.toHaveBeenCalled();
  });

  it.each(calls)('%s funciona para o proprietário', async (_name, run, service) => {
    login(OWNER);
    const url = await redirectOf(run);
    expect(service).toHaveBeenCalledTimes(1);
    expect(url).toContain('ok=');
  });
});

describe('envio de instalador', () => {
  it('recusa pedido de outro site, mesmo com sessão', async () => {
    login(OWNER);
    const response = await route.POST(uploadRequest('POST', { origin: 'https://ataque.test' }));
    expect(response.status).toBe(403);
    expect(services.startUpload).not.toHaveBeenCalled();
  });

  it('recusa pedido sem sessão do proprietário', async () => {
    login(OTHER);
    const response = await route.POST(uploadRequest('POST', { origin: 'http://painel.test' }));
    expect(response.status).toBe(401);
    expect(services.startUpload).not.toHaveBeenCalled();
  });

  it('recusa parte maior que o limite', async () => {
    login(OWNER);
    const response = await route.PUT(uploadRequest('PUT', { origin: 'http://painel.test' }, new Uint8Array(2048)));
    expect(response.status).toBe(413);
    expect(services.appendChunk).not.toHaveBeenCalled();
  });

  it('aceita o proprietário no mesmo site', async () => {
    login(OWNER);
    services.startUpload.mockResolvedValue({ uploadId: 'abc', chunkBytes: 1024 });
    const response = await route.POST(uploadRequest('POST', { origin: 'http://painel.test' }));
    expect(response.status).toBe(200);
    expect(services.startUpload).toHaveBeenCalledWith({ fileName: 'kommex.exe', size: 10 });
  });
});

describe('mesma origem', () => {
  const request = (headers: Record<string, string>) => new Request('http://painel.test/admin', { headers });

  it('aceita a origem igual ao host', () => {
    expect(sameOrigin(request({ origin: 'https://painel.test', host: 'painel.test' }))).toBe(true);
  });

  it('respeita o host repassado pelo proxy', () => {
    expect(
      sameOrigin(request({ origin: 'https://kommex.com.br', host: 'web:3000', 'x-forwarded-host': 'kommex.com.br' })),
    ).toBe(true);
  });

  it('recusa outra origem', () => {
    expect(sameOrigin(request({ origin: 'https://ataque.test', host: 'painel.test' }))).toBe(false);
  });

  it('sem origem, só aceita navegação do próprio site', () => {
    expect(sameOrigin(request({ host: 'painel.test', 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(sameOrigin(request({ host: 'painel.test', 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(sameOrigin(request({ host: 'painel.test' }))).toBe(false);
  });
});
