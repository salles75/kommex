import {
  problemDetailsSchema,
  type ProblemDetails,
} from "@kommex/contracts";

const API_TIMEOUT_MS = 12_000;
let accessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export class ApiError extends Error {
  readonly status: number | null;
  readonly code: "http" | "network" | "timeout" | "configuration" | "invalid_response";
  readonly problem: ProblemDetails | null;

  constructor(
    message: string,
    options: {
      status?: number | null;
      code: ApiError["code"];
      problem?: ProblemDetails | null;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status ?? null;
    this.code = options.code;
    this.problem = options.problem ?? null;
  }
}

export function setApiAccessToken(token: string | null): void {
  accessToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function getBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!configured) {
    throw new ApiError(
      "O endereço do servidor não foi configurado.",
      { code: "configuration" },
    );
  }
  return `${configured.replace(/\/+$/, "")}/api/v1`;
}

function httpMessage(status: number): string {
  if (status === 400 || status === 422) return "Verifique os dados informados.";
  if (status === 401) return "Sua sessão expirou. Entre novamente.";
  if (status === 403) return "Você não tem permissão para esta operação.";
  if (status === 404) return "O registro solicitado não foi encontrado.";
  if (status === 409) return "A operação entrou em conflito e precisa de revisão.";
  if (status >= 500) return "O servidor está indisponível no momento.";
  return `Não foi possível concluir a operação (${status}).`;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    authenticated?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? API_TIMEOUT_MS,
  );
  const authenticated = options.authenticated ?? true;

  try {
    if (authenticated && !accessToken) {
      throw new ApiError("Sessão não autenticada.", {
        code: "http",
        status: 401,
      });
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (authenticated && accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    const response = await fetch(`${getBaseUrl()}${path}`, {
      method: options.method ?? "GET",
      headers,
      signal: controller.signal,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });

    if (response.status === 401 && authenticated) {
      unauthorizedHandler?.();
    }

    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      const parsed = problemDetailsSchema.safeParse(payload);
      const problem = parsed.success ? parsed.data : null;
      throw new ApiError(
        httpMessage(response.status),
        { code: "http", status: response.status, problem },
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError("A resposta veio incompleta. Tente de novo.", {
        code: "invalid_response",
        status: response.status,
      });
    }
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError("A operação demorou demais. Tente de novo.", {
        code: "timeout",
      });
    }
    throw new ApiError("Não foi possível conectar ao servidor.", {
      code: "network",
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function getErrorMessage(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : "Ocorreu um erro inesperado.";
}
