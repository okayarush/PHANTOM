import type { ApiErrorBody } from "./types";

/** Safe API error: carries the machine code + request id only — never raw payloads. */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly requestId = ""
  ) {
    super(message);
    this.name = "ApiError";
  }
  get isUnauthorized() {
    return this.status === 401;
  }
  get isNotFound() {
    return this.status === 404 || this.code === "NOT_FOUND";
  }
  /** Backend is running in a mode that cannot serve this capability (e.g. durable scheduling). */
  get isUnsupported() {
    return this.status === 503 || this.status === 501;
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "include",
      ...rest,
      headers: {
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
        ...headers
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body
    });
  } catch {
    throw new ApiError("NETWORK_UNREACHABLE", 0, "PHANTOM could not reach the service.");
  }
  if (!res.ok) {
    let body: ApiErrorBody | null = null;
    try {
      body = (await res.json()) as ApiErrorBody;
    } catch {
      body = null;
    }
    throw new ApiError(
      body?.error?.code ?? "INTERNAL_ERROR",
      res.status,
      body?.error?.message ?? "The request could not be completed.",
      body?.error?.request_id ?? ""
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, json?: unknown) =>
  api<T>(path, { method: "POST", json: json ?? undefined, ...(json === undefined ? {} : {}) });
export const patch = <T>(path: string, json: unknown) => api<T>(path, { method: "PATCH", json });
export const del = <T>(path: string, json?: unknown) => api<T>(path, { method: "DELETE", json });

export const V1 = "/api/v1";
