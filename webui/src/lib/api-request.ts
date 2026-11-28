import type { ApiResponse } from "./api-types";
import { deepClone } from "./deep-clone";
import { emitSessionExpired, shouldTreatAsSessionExpired } from "./session-events";

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

/**
 * Product calls target the versioned /api/v2/* contract by default.
 * NEXT_PUBLIC_USE_V1_COMPAT remains the explicit rollback switch for
 * production incidents; nothing else may opt a call back into V1.
 */
export const DEFAULT_API_VERSION: "v1" | "v2" =
  process.env.NEXT_PUBLIC_USE_V1_COMPAT === "true" ? "v1" : "v2";

/**
 * ApiError 承载 HTTP 状态码 + 后端 envelope.error_code，
 * 让业务层可以通过 instanceof ApiError 分流处理：
 *   - 401  → 跳登录 / 刷新会话
 *   - 403  → 权限提示
 *   - 429  → 退避重试
 *   - 5xx  → 显示通用故障
 *   - 自定义 error_code（如 AUTH_ACCOUNT_DISABLED） → 业务级处理
 *
 *
 */
export class ApiError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly method: string;
  readonly errorCode?: string;
  readonly backendMessage?: string;
  /**
   * 后端在 envelope.data 上携带的结构化元数据。绝大多数失败响应 data 为 null
   * 或 undefined；少数 handler（典型如 admin 绑定 Emby 冲突）会把 conflict
   * 上下文塞进 data，让前端在拿到 errorCode 后还能读出 conflict_uid /
   * conflict_username 这种二次决策需要的字段。无类型约束—— consumer 自己负
   * 责类型断言（与底层 ApiResponse<T> 的 data: T | null 对齐）。
   */
  readonly data?: unknown;

  constructor(init: {
    status: number;
    endpoint: string;
    method: string;
    errorCode?: string;
    backendMessage?: string;
    message: string;
    data?: unknown;
  }) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.endpoint = init.endpoint;
    this.method = init.method;
    this.errorCode = init.errorCode;
    this.backendMessage = init.backendMessage;
    this.data = init.data;
  }

  isAuth(): boolean {
    return this.status === 401;
  }
  isForbidden(): boolean {
    return this.status === 403;
  }
  isRateLimited(): boolean {
    return this.status === 429;
  }
  /** 5xx 与 429 都建议退避重试 */
  isRetryable(): boolean {
    return this.status === 429 || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return true;
  }
  return false;
}

function isTimeoutError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return true;
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    return true;
  }
  return false;
}

function requestMethod(options: RequestInit, fallback = "GET"): string {
  return (options.method || fallback).toString().toUpperCase();
}

function headersInitToRecord(init?: HeadersInit): Record<string, string> {
  if (!init) return {};
  const out: Record<string, string> = {};
  new Headers(init).forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());
}

/** 默认 fetch 超时（毫秒）。慢响应或 socket 挂起时让 Promise 不至于永挂。 */
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
/** 表单 / multipart 上传放宽到 2 分钟，覆盖较大背景图 / 头像。 */
const FORM_REQUEST_TIMEOUT_MS = 120_000;
const READ_REQUEST_DEDUPE_WINDOW_MS = 750;
const READ_RESPONSE_CACHE_TTL_MS = 3_000;
const READ_RESPONSE_CACHE_MAX_ENTRIES = 32;
const READ_RESPONSE_CACHE_MAX_SOURCE_CHARS = 64 * 1024;
const READ_RESPONSE_CACHE_TOTAL_SOURCE_CHARS = 256 * 1024;
/** API envelope responses are JSON; bound browser-side parsing before allocating a large string. */
const MAX_API_RESPONSE_BYTES = 8 * 1024 * 1024;

const inFlightReadRequests = new Map<string, { promise: Promise<ApiResponse<unknown>>; startedAt: number }>();
const readResponseCache = new Map<string, { data: ApiResponse<unknown>; cachedAt: number; sourceChars: number }>();
let readResponseCacheSourceChars = 0;
let readCacheEpoch = 0;

function headerCacheKey(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([key, value]) => [key.toLowerCase(), value] as const)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}:${value}`)
    .join("|");
}

function readRequestDedupeKey(url: string, method: string, headers: Record<string, string>): string {
  return `${method} ${url} ${headerCacheKey(headers)}`;
}

function requestCacheKey(url: string, method: string, headers: Record<string, string>): string {
  return readRequestDedupeKey(url, method, headers);
}

function isSessionIdentityRead(url: string): boolean {
  try {
    const parsed = new URL(url, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    return parsed.pathname.endsWith("/api/v1/users/me") || parsed.pathname.endsWith("/api/v1/auth/me") ||
      parsed.pathname.endsWith("/api/v2/users/me") || parsed.pathname.endsWith("/api/v2/auth/me");
  } catch {
    return url.endsWith("/api/v1/users/me") || url.endsWith("/api/v1/auth/me") ||
      url.endsWith("/api/v2/users/me") || url.endsWith("/api/v2/auth/me");
  }
}

function isSharedReadAllowed(
  url: string,
  method: string,
  headers: Record<string, string>,
  cache?: RequestCache,
  credentials?: RequestCredentials,
): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  // Cookie-authenticated responses are session scoped, but HttpOnly cookies are
  // intentionally invisible to JavaScript and therefore cannot be part of the
  // cache key. Only explicitly public requests may use either shared cache or
  // in-flight coalescing.
  if (credentials !== "omit") return false;
  if (cache === "no-store" || cache === "reload") return false;
  if (hasHeader(headers, "x-twilight-intent")) return false;
  if (isSessionIdentityRead(url)) return false;
  try {
    const parsed = new URL(url, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    if (parsed.searchParams.has("refresh")) return false;
  } catch {
    if (url.includes("refresh=")) return false;
  }
  return true;
}

function cloneApiResponse<T>(data: ApiResponse<T>): ApiResponse<T> {
  return deepClone(data);
}

function deleteCachedReadResponse(key: string): void {
  const cached = readResponseCache.get(key);
  if (!cached) return;
  readResponseCacheSourceChars = Math.max(0, readResponseCacheSourceChars - cached.sourceChars);
  readResponseCache.delete(key);
}

function getCachedReadResponse<T>(key: string, now = Date.now()): ApiResponse<T> | null {
  const cached = readResponseCache.get(key);
  if (!cached) return null;
  if (now - cached.cachedAt > READ_RESPONSE_CACHE_TTL_MS) {
    deleteCachedReadResponse(key);
    return null;
  }
  // Refresh insertion order so the bounded map evicts the least recently used response.
  readResponseCache.delete(key);
  readResponseCache.set(key, cached);
  return cloneApiResponse(cached.data as ApiResponse<T>);
}

function setCachedReadResponse(key: string, data: ApiResponse<unknown>, sourceChars: number): void {
  if (sourceChars > READ_RESPONSE_CACHE_MAX_SOURCE_CHARS) return;

  deleteCachedReadResponse(key);
  const now = Date.now();
  for (const [cachedKey, cached] of readResponseCache) {
    if (now - cached.cachedAt <= READ_RESPONSE_CACHE_TTL_MS) continue;
    deleteCachedReadResponse(cachedKey);
  }
  while (
    readResponseCache.size >= READ_RESPONSE_CACHE_MAX_ENTRIES ||
    readResponseCacheSourceChars + sourceChars > READ_RESPONSE_CACHE_TOTAL_SOURCE_CHARS
  ) {
    const oldest = readResponseCache.keys().next().value;
    if (!oldest) break;
    deleteCachedReadResponse(oldest);
  }
  readResponseCache.set(key, { data: cloneApiResponse(data), cachedAt: now, sourceChars });
  readResponseCacheSourceChars += sourceChars;
}

function invalidateReadCaches(): void {
  readResponseCache.clear();
  readResponseCacheSourceChars = 0;
  inFlightReadRequests.clear();
  readCacheEpoch++;
}

export function clearApiRequestCaches(): void {
  invalidateReadCaches();
}

/**
 * 把"调用方 signal"与"超时 signal"合并成一个：任一触发都 abort。
 * 走 AbortSignal.timeout + AbortSignal.any 优先（现代浏览器/Node 18+），
 * 退化路径手写同样语义，保证 SSR / 老浏览器也能跑。
 *
 * timeoutMs 传 0 / Infinity 表示不加超时；典型用于 SSE / 长轮询通道，调用方
 * 应当传入自己的 signal。超时 signal 会保持到响应正文读取结束。
 *
 * 返回 cleanup 函数，无论 fetch 成功/失败都应调用，否则未触发的 setTimeout
 * 会留 200~500 个挂起的定时器。
 */
function withTimeoutSignal(
  caller: AbortSignal | null | undefined,
  timeoutMs: number,
): { signal: AbortSignal | undefined; cleanup: () => void; isTimeout: () => boolean } {
  const finite = Number.isFinite(timeoutMs) && timeoutMs > 0;
  if (!finite && !caller) {
    return { signal: undefined, cleanup: () => {}, isTimeout: () => false };
  }
  if (!finite) {
    return { signal: caller ?? undefined, cleanup: () => {}, isTimeout: () => false };
  }

  // 优先使用原生 AbortSignal.timeout / any（Node 20、Chromium 124+、Safari 17+）。
  type AbortStatic = typeof AbortSignal & {
    timeout?: (ms: number) => AbortSignal;
    any?: (signals: AbortSignal[]) => AbortSignal;
  };
  const native = AbortSignal as AbortStatic;
  if (typeof native.timeout === "function") {
    const timeoutSig = native.timeout(timeoutMs);
    if (!caller) {
      return { signal: timeoutSig, cleanup: () => {}, isTimeout: () => timeoutSig.aborted };
    }
    if (typeof native.any === "function") {
      return {
        signal: native.any([caller, timeoutSig]),
        cleanup: () => {},
        isTimeout: () => timeoutSig.aborted && !caller.aborted,
      };
    }
  }

  // 退化路径：手动桥接。
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("timeout", "TimeoutError"));
  }, timeoutMs);
  const onCallerAbort = () => controller.abort(caller?.reason);
  if (caller) {
    if (caller.aborted) controller.abort(caller.reason);
    else caller.addEventListener("abort", onCallerAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      caller?.removeEventListener("abort", onCallerAbort);
    },
    isTimeout: () => timedOut,
  };
}

type ApiVersion = "v1" | "v2";

function describeApiTarget(endpoint: string, method: string, apiVersion: ApiVersion): string {
  return `${method} /api/${apiVersion}${endpoint}`;
}

function buildHttpErrorMessage(
  status: number,
  endpoint: string,
  method: string,
  apiVersion: ApiVersion,
  backendMessage?: string,
): string {
  const target = describeApiTarget(endpoint, method, apiVersion);
  const detail = backendMessage && backendMessage !== "接口不存在" ? `后端返回：${backendMessage}` : "";

  if (status === 404) {
    if (backendMessage && backendMessage !== "接口不存在") {
      return backendMessage;
    }
    return [
      `接口不存在：${target}`,
      detail,
      "常见原因：后端未更新/未重启、前后端版本不一致，或当前功能在后端尚未实现。",
    ].filter(Boolean).join("\n");
  }
  if (status === 405) {
    return [
      `请求方法不允许：${target}`,
      detail,
      "请确认前端调用的方法与后端路由一致，例如 GET/POST/PUT/DELETE 是否写反。",
    ].filter(Boolean).join("\n");
  }
  if (status === 401) {
    return backendMessage || "登录状态已失效，请重新登录。";
  }
  if (status === 403) {
    return backendMessage || `权限不足：当前账号无权访问 ${target}。`;
  }
  if (status === 413) {
    return backendMessage || "上传内容过大，请压缩文件或联系管理员调整上传上限。";
  }
  if (status === 429) {
    return backendMessage || "请求过于频繁，请稍后再试。";
  }
  if (status === 500) {
    return [
      `后端接口执行失败：${target}`,
      detail || "服务器内部错误，请查看后端日志。",
    ].filter(Boolean).join("\n");
  }
  if (status === 502 || status === 503 || status === 504) {
    // 网关类状态同样可能携带后端给出的具体原因（如 Emby 上游超时/鉴权失败），
    // 优先展示它，避免把可排查的故障统一压成“后端服务暂不可用”。
    if (backendMessage) {
      return backendMessage;
    }
    return `后端服务暂不可用 (${status})：${target}\n请确认 API 服务、反向代理或网关正在运行。`;
  }
  return backendMessage || `请求失败 (${status})：${target}`;
}

function buildParseErrorMessage(status: number, endpoint: string, method: string, apiVersion: ApiVersion): string {
  const target = describeApiTarget(endpoint, method, apiVersion);
  if (status === 404) {
    return `接口不存在：${target}\n服务器没有返回标准 JSON，可能命中了前端页面 404、反向代理路径错误，或后端缺少该路由。`;
  }
  if (status >= 500) {
    return `后端响应格式异常：${target}\nHTTP ${status} 未返回标准 JSON，请查看后端或网关日志。`;
  }
  return `服务器响应解析失败 (${status})：${target}\n接口没有返回标准 JSON。`;
}

async function parseApiResponse<T>(
  response: Response,
  endpoint: string,
  method: string,
  apiVersion: ApiVersion,
): Promise<{ data: ApiResponse<T>; sourceChars: number }> {
  if (response.status === 204) {
    return { data: { success: true, message: "OK" }, sourceChars: 0 };
  }

  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_API_RESPONSE_BYTES) {
    throw new Error(
      `服务器响应过大：${describeApiTarget(endpoint, method, apiVersion)}\n` +
      `响应超过 ${MAX_API_RESPONSE_BYTES / (1024 * 1024)} MiB 限制。`,
    );
  }

  let text: string;
  if (!response.body) {
    throw new Error(`服务器响应不可读取：${describeApiTarget(endpoint, method, apiVersion)}\n响应没有可用的数据流。`);
  } else {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    let responseBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        responseBytes += value.byteLength;
        if (responseBytes > MAX_API_RESPONSE_BYTES) {
          void reader.cancel().catch(() => undefined);
          throw new Error(
            `服务器响应过大：${describeApiTarget(endpoint, method, apiVersion)}\n` +
            `响应超过 ${MAX_API_RESPONSE_BYTES / (1024 * 1024)} MiB 限制。`,
          );
        }
        const chunk = decoder.decode(value, { stream: true });
        if (chunk) chunks.push(chunk);
      }
      const finalChunk = decoder.decode();
      if (finalChunk) chunks.push(finalChunk);
      text = chunks.join("");
    } finally {
      reader.releaseLock();
    }
  }
  if (!text) {
    if (response.ok) {
      throw new Error(`服务器返回空响应：${describeApiTarget(endpoint, method, apiVersion)}\nHTTP ${response.status} 没有返回标准 JSON。`);
    }
    return { data: { success: false, message: response.statusText }, sourceChars: 0 };
  }

  try {
    return { data: JSON.parse(text) as ApiResponse<T>, sourceChars: text.length };
  } catch (error) {
    if (!response.ok) {
      return {
        data: { success: false, message: response.statusText || `HTTP ${response.status}` },
        sourceChars: text.length,
      };
    }
    console.error("JSON parse error:", error);
    throw new Error(buildParseErrorMessage(response.status, endpoint, method, apiVersion));
  }
}

export interface ApiRequestExtraOptions {
  /** API major version. Callers default to v2; V1 must be opted into explicitly. */
  apiVersion?: "v1" | "v2";
  /** 自定义超时（毫秒）；传 0 / Infinity 表示不加超时（SSE / 长轮询场景）。 */
  timeoutMs?: number;
  /** 调用方取消信号；表单上传也必须支持页面卸载/重复操作时的取消。 */
  signal?: AbortSignal;
  /** Disable same-tick GET/HEAD request coalescing for endpoints that must be fetched independently. */
  dedupe?: boolean;
  /** Disable the short successful GET/HEAD memory cache. Writes always clear this cache. */
  cacheRead?: boolean;
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  extra: ApiRequestExtraOptions = {},
): Promise<ApiResponse<T>> {
  const method = requestMethod(options);
  const headers: Record<string, string> = {
    "Accept": "application/json; charset=utf-8",
    ...headersInitToRecord(options.headers),
  };
  if (options.body !== undefined && !hasHeader(headers, "content-type")) {
    headers["Content-Type"] = "application/json; charset=utf-8";
  }
  if ((options.body !== undefined || (method !== "GET" && method !== "HEAD")) && !hasHeader(headers, "x-twilight-client")) {
    headers["X-Twilight-Client"] = "webui";
  }

  const apiVersion = extra.apiVersion ?? DEFAULT_API_VERSION;
  const url = `${API_BASE}/api/${apiVersion}${endpoint}`;
  const isReadRequest = (method === "GET" || method === "HEAD") && options.body === undefined;
  const effectiveCache = options.cache ?? (isReadRequest ? "no-cache" : "no-store");
  const requestReadCacheEpoch = readCacheEpoch;
  const canShareRead = isReadRequest && !options.signal?.aborted && isSharedReadAllowed(
    url,
    method,
    headers,
    effectiveCache,
    options.credentials,
  );
  const canUseReadCache = canShareRead && extra.cacheRead !== false;
  const cacheKey = canUseReadCache ? requestCacheKey(url, method, headers) : "";
  if (cacheKey) {
    const cached = getCachedReadResponse<T>(cacheKey);
    if (cached) return cached;
  }
  if (canShareRead && options.signal === undefined && extra.dedupe !== false) {
    const key = readRequestDedupeKey(url, method, headers);
    const now = Date.now();
    const existing = inFlightReadRequests.get(key);
    if (existing && now - existing.startedAt <= READ_REQUEST_DEDUPE_WINDOW_MS) {
      return existing.promise as Promise<ApiResponse<T>>;
    }
    const promise = apiRequest<T>(endpoint, options, { ...extra, dedupe: false }) as Promise<ApiResponse<unknown>>;
    inFlightReadRequests.set(key, { promise, startedAt: now });
    void promise.finally(() => {
      if (inFlightReadRequests.get(key)?.promise === promise) {
        inFlightReadRequests.delete(key);
      }
    }).catch(() => undefined);
    return promise as Promise<ApiResponse<T>>;
  }
  if (!isReadRequest) {
    invalidateReadCaches();
  }

  const timeoutMs = extra.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const guard = withTimeoutSignal(options.signal ?? null, timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      cache: effectiveCache,
      credentials: options.credentials ?? "include",
      signal: guard.signal ?? options.signal ?? null,
    });
  } catch (error) {
    guard.cleanup();
    if (guard.isTimeout() || isTimeoutError(error)) {
      throw new ApiError({
        status: 0,
        endpoint,
        method,
        errorCode: "REQUEST_TIMEOUT",
        message: `请求超时：${describeApiTarget(endpoint, method, apiVersion)}\n网络或后端响应过慢，请稍后重试。`,
      });
    }
    if (isAbortError(error)) {
      throw error;
    }
    console.error("Network error:", error);
    throw new Error(
      `无法连接后端接口：${describeApiTarget(endpoint, method, apiVersion)}\n请检查后端服务是否启动、API 地址是否正确、反向代理是否可达.`
    );
  }

  try {
    // 保持超时 signal 到正文读取结束：fetch 只代表响应头已到达，响应体
    // 仍可能因为代理或上游卡住。若此处提前 cleanup，退化定时器会失效。
    const parsed = await parseApiResponse<T>(response, endpoint, method, apiVersion);
    const data = parsed.data;
    if (isReadRequest && response.ok && data?.success !== false && cacheKey && requestReadCacheEpoch === readCacheEpoch) {
      setCachedReadResponse(cacheKey, data as ApiResponse<unknown>, parsed.sourceChars);
    }

    if (!response.ok) {
      if (shouldTreatAsSessionExpired(response.status, data?.error_code, endpoint)) {
        emitSessionExpired({ endpoint, status: response.status, errorCode: data?.error_code });
      }
      throw new ApiError({
        status: response.status,
        endpoint,
        method,
        errorCode: data?.error_code,
        backendMessage: data?.message,
        message: buildHttpErrorMessage(response.status, endpoint, method, apiVersion, data?.message),
        data: data?.data,
      });
    }

    return data;
  } catch (error) {
    if (guard.isTimeout() || isTimeoutError(error)) {
      throw new ApiError({
        status: 0,
        endpoint,
        method,
        errorCode: "REQUEST_TIMEOUT",
        message: `请求超时：${describeApiTarget(endpoint, method, apiVersion)}\n网络或后端响应过慢，请稍后重试。`,
      });
    }
    throw error;
  } finally {
    guard.cleanup();
  }
}

export async function apiRequestForm<T>(
  endpoint: string,
  formData: FormData,
  method: "POST" | "PUT" = "POST",
  extra: ApiRequestExtraOptions = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {
    "Accept": "application/json; charset=utf-8",
    "X-Twilight-Client": "webui",
  };
  const apiVersion = extra.apiVersion ?? DEFAULT_API_VERSION;
  const url = `${API_BASE}/api/${apiVersion}${endpoint}`;
  const methodName = method.toUpperCase();

  const timeoutMs = extra.timeoutMs ?? FORM_REQUEST_TIMEOUT_MS;
  const guard = withTimeoutSignal(extra.signal ?? null, timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: formData,
      cache: "no-store",
      credentials: "include",
      signal: guard.signal ?? extra.signal ?? null,
    });
  } catch (error) {
    guard.cleanup();
    if (guard.isTimeout() || isTimeoutError(error)) {
      throw new ApiError({
        status: 0,
        endpoint,
        method: methodName,
        errorCode: "REQUEST_TIMEOUT",
        message: `上传超时：${describeApiTarget(endpoint, methodName, apiVersion)}\n文件较大或网络较慢，请稍后重试。`,
      });
    }
    if (isAbortError(error)) {
      throw error;
    }
    console.error("Network error:", error);
    throw new Error(
      `无法连接后端接口：${describeApiTarget(endpoint, methodName, apiVersion)}\n请检查后端服务是否启动、API 地址是否正确、反向代理是否可达。`
    );
  }

  try {
    const { data } = await parseApiResponse<T>(response, endpoint, methodName, apiVersion);

    if (!response.ok) {
      if (shouldTreatAsSessionExpired(response.status, data?.error_code, endpoint)) {
        emitSessionExpired({ endpoint, status: response.status, errorCode: data?.error_code });
      }
      throw new ApiError({
        status: response.status,
        endpoint,
        method: methodName,
        errorCode: data?.error_code,
        backendMessage: data?.message,
        message: buildHttpErrorMessage(response.status, endpoint, methodName, apiVersion, data?.message),
        data: data?.data,
      });
    }

    return data;
  } catch (error) {
    if (guard.isTimeout() || isTimeoutError(error)) {
      throw new ApiError({
        status: 0,
        endpoint,
        method: methodName,
        errorCode: "REQUEST_TIMEOUT",
        message: `上传超时：${describeApiTarget(endpoint, methodName, apiVersion)}\n文件较大或网络较慢，请稍后重试。`,
      });
    }
    throw error;
  } finally {
    guard.cleanup();
  }
}
