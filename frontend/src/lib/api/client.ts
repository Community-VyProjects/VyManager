/**
 * API Client Configuration
 * Base configuration for communicating with the VyOS backend API
 */

// Use /api proxy in browser to avoid CORS, direct URL in server-side.
// BACKEND_URL is a plain (non-NEXT_PUBLIC_) env var so it is read at runtime,
// not baked in at build time. Set it in .env.
function resolveBackendUrl(): string {
  if (typeof window !== 'undefined') {
    return '/api';
  }
  const url = process.env.BACKEND_URL;
  if (!url) {
    throw new Error('BACKEND_URL environment variable is not set');
  }
  return url;
}

import { ApiError } from "../types/api";
import { recordApiError } from "../error-capture";
import { websocketBaseUrl } from "../ws-base";
import {
  BASE_HEADER, ConfigRevisions, REVISION_HEADER, STAGED_HEADER, changesRouter, rewritesConfig,
} from "./config-revisions";
import { RouterReads, readsRouter, type Reader } from "./router-reads";
import { mayStage, noteStaged, notifyPendingChanged } from "../pending-signal";
import { notifyLoginQuestioned, questionsLogin } from "../login-signal";

const ERROR_FIELDS = ["detail", "message", "error"] as const;
const NESTED_ERROR_FIELDS = ["message", "detail", "error"] as const;
// Where FastAPI found a rejected value: the first entry of a validation item's `loc`.
const LOC_SOURCES = new Set(["body", "query", "path", "header", "cookie"]);
// A validation list can name every field of a large body: the message says the first few.
const MAX_VALIDATION_ITEMS = 5;

/** Whether a body that is not JSON is an HTML page (a proxy's or the server's error page). */
function isHtmlPage(text: string): boolean {
  return /<!doctype|<html[\s>]/i.test(text);
}

function nonBlank(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** A refusal its screen explains, no error to report: a `reason` code, or the conflicts of a pending commit. */
function expectedRefusal(answer: { reason?: unknown; conflicts?: unknown }): boolean {
  return nonBlank(answer.reason) !== null || (Array.isArray(answer.conflicts) && answer.conflicts.length > 0);
}

/** One item of a FastAPI 422 `detail` list as text: "address: Field required". */
function validationItemText(item: unknown): string | null {
  if (!item || typeof item !== "object") {
    return nonBlank(item);
  }
  const { loc, msg } = item as { loc?: unknown; msg?: unknown };
  const text = nonBlank(msg);
  if (!text) {
    return null;
  }
  const field = (Array.isArray(loc) ? loc : [])
    .filter((part, index) => !(index === 0 && typeof part === "string" && LOC_SOURCES.has(part)))
    .filter((part) => typeof part === "string" || typeof part === "number")
    .join(".");
  return field ? `${field}: ${text}` : text;
}

function extractStringFromField(value: unknown): string | null {
  if (Array.isArray(value)) {
    const parts = [...new Set(value.map(validationItemText).filter((part): part is string => part !== null))];
    if (parts.length === 0) {
      return null;
    }
    const said = parts.slice(0, MAX_VALIDATION_ITEMS).join("; ");
    return parts.length > MAX_VALIDATION_ITEMS ? `${said}; (+${parts.length - MAX_VALIDATION_ITEMS} more)` : said;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of NESTED_ERROR_FIELDS) {
      const nested = nonBlank(obj[key]);
      if (nested) {
        return nested;
      }
    }
    return null;
  }
  return nonBlank(value);
}

/**
 * A string error message from any parsed JSON error body, else the fallback.
 * FastAPI 422 responses return `detail` as a list of `{ loc, msg, type }`,
 * and other handlers can return nested objects or `null`.
 */
function extractErrorMessage(errorData: unknown, fallback: string): string {
  if (!errorData || typeof errorData !== "object" || Array.isArray(errorData)) {
    return fallback;
  }
  const record = errorData as Record<string, unknown>;
  for (const field of ERROR_FIELDS) {
    const extracted = extractStringFromField(record[field]);
    if (extracted) {
      return extracted;
    }
  }
  return fallback;
}

/** The page the browser shows. */
const pathname = (): string => window.location?.pathname ?? "";

export class ApiClient {
  private readonly _baseUrl?: string;
  // Which config each page's data was read from (see config-revisions.ts).
  // Only in the browser: on the server one client serves every user.
  private readonly revisions = typeof window !== "undefined" ? new ConfigRevisions() : null;
  // The turns its reads of the router take (see router-reads.ts). Only in the browser, whose connections run out.
  private readonly reads = typeof window !== "undefined" ? new RouterReads(pathname) : null;

  constructor(baseUrl?: string) {
    this._baseUrl = baseUrl;
  }

  /** Whether the open page shows config of this feature, or (no feature) any config: see ConfigRevisions.shows. */
  pageShows(feature?: string): boolean {
    return this.revisions?.shows(feature) ?? false;
  }

  private routerTurns = 0;

  /** Another number once the session turned to another router (or to none): what was asked of the last one is not about this one. */
  router = (): number => this.routerTurns;

  private reader: Reader = "page";

  /**
   * For what stays on screen across pages (the banners): a read started inside
   * `read` is not the open page's, so it does not make the page one that shows that config
   * (pageShows). Only a request started before `read` returns counts: call the service method
   * itself in it, `await apiClient.background(() => service.getConfig())`, one call each.
   */
  background<T>(read: () => T): T {
    return this.readAs("frame", read);
  }

  /** `background` for what nobody waits for (the search index, a poll): the read is sent once no other waits. */
  whenFree<T>(read: () => T): T {
    return this.readAs("whenFree", read);
  }

  private readAs<T>(reader: Reader, read: () => T): T {
    const before = this.reader;
    this.reader = reader;
    try {
      return read();
    } finally {
      this.reader = before;
    }
  }

  /** Names the open page's current load of config: see ConfigRevisions.load. */
  pageLoad = (): number => this.revisions?.load ?? 0;

  /** Calls the listener whenever pageLoad() gives another number; returns how to stop. */
  onPageLoad = (listener: () => void): (() => void) => this.revisions?.onLoad(listener) ?? (() => {});

  private get baseUrl(): string {
    return this._baseUrl ?? resolveBackendUrl();
  }

  private async request<T>(
    endpoint: string,
    options?: RequestInit
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const method = (options?.method ?? "GET").toUpperCase();
    // What this request's answer is recorded with: the page it was sent from.
    const begun = this.revisions?.begin(pathname()) ?? 0;
    const reader = this.reader;
    const byPage = reader === "page";
    const base = method === "GET" ? undefined : this.revisions?.baseFor(endpoint);
    const reads = readsRouter(endpoint, method) ? this.reads : null;
    const turn = reads?.begin(reader);
    if (turn) await turn;

    try {
      const response = await fetch(url, {
        ...options,
        credentials: "include", // Send cookies (including session token) with every request
        headers: {
          "Content-Type": "application/json",
          ...(base ? { [BASE_HEADER]: base } : {}),
          ...options?.headers,
        },
      });

      if (questionsLogin(response)) {
        // SessionWatch asks about the login now. The request still fails below, as it did.
        notifyLoginQuestioned();
      }
      if (response.ok && method === "GET") {
        this.revisions?.record(endpoint, response.headers.get(REVISION_HEADER), begun, byPage);
      }
      if (response.ok && changesRouter(endpoint)) {
        this.routerTurns += 1;
        // An appliance connects to its one router again: what waits is still asked of the same one.
        if (endpoint !== "/session/connect-local") this.reads?.leaveRouter();
      }
      if (response.ok && (changesRouter(endpoint) || rewritesConfig(endpoint))) {
        this.revisions?.clear();
      }
      if (response.headers.get(STAGED_HEADER) === "1") {
        noteStaged();
      }
      if (response.ok && typeof window !== "undefined" && mayStage(endpoint, method)) {
        // A save is staged, not committed: the pending-changes banner fetches its list again.
        notifyPendingChanged();
      }

      if (!response.ok) {
        let errorMessage = `HTTP error! status: ${response.status}`;
        let errorDetails: unknown = undefined;

        // Try to read response body as text first
        const textBody = await response.text();

        try {
          // Try to parse as JSON
          const errorData: unknown = JSON.parse(textBody);
          errorDetails = errorData;
          errorMessage = extractErrorMessage(errorData, errorMessage);
        } catch {
          // Response body is not JSON (could be HTML error page)
          if (isHtmlPage(textBody)) {
            errorMessage = `Server returned an error page (${response.status})`;
          } else if (textBody.trim()) {
            errorMessage = textBody.trim().substring(0, 200);
          }
        }

        // Special handling for connection failures (503)
        if (response.status === 503 && errorMessage.includes("Failed to connect")) {
          errorMessage = "Failed to connect";
        }

        const error: ApiError = {
          message: errorMessage,
          status: response.status,
          details: errorDetails,
        };

        // Capture for the bug reporter: unexpected server errors (5xx) and any
        // failure on a config mutation (/batch), where a 400 usually signals a
        // batching bug. Skip routine 4xx on read endpoints (auth/not-found).
        const isBatch = endpoint.includes("/batch");
        if (response.status >= 500 || (isBatch && response.status >= 400)) {
          const payload = typeof options?.body === "string" ? options.body : undefined;
          recordApiError(endpoint, response.status, errorMessage, payload);
        }

        throw error;
      }

      // Parse JSON response
      const responseText = await response.text();

      try {
        const parsed = JSON.parse(responseText);
        // VyOS commit failures come back as HTTP 200 with { success: false }, so
        // capture those here (with the payload) — they never hit the !ok branch.
        if (
          parsed &&
          typeof parsed === "object" &&
          (parsed as { success?: unknown }).success === false &&
          !expectedRefusal(parsed)
        ) {
          const payload = typeof options?.body === "string" ? options.body : undefined;
          recordApiError(
            endpoint,
            response.status,
            nonBlank((parsed as { error?: unknown }).error) ?? "Operation failed",
            payload,
          );
        }
        return parsed;
      } catch {
        // If response is not valid JSON, throw error
        if (isHtmlPage(responseText)) {
          throw {
            message: "Server returned an HTML page instead of JSON",
            status: response.status,
          } as ApiError;
        }

        throw {
          message: "Server returned non-JSON response",
          status: response.status,
        } as ApiError;
      }
    } catch (error) {
      if ((error as ApiError).status) {
        throw error;
      }

      const message = error instanceof Error ? error.message : "Network error occurred";
      recordApiError(endpoint, 0, message);
      throw {
        message,
        details: error,
      } as ApiError;
    } finally {
      reads?.end(reader);
    }
  }

  async get<T>(endpoint: string, params?: Record<string, string>): Promise<T> {
    let url = endpoint;
    if (params) {
      const queryString = new URLSearchParams(params).toString();
      url = `${endpoint}?${queryString}`;
    }
    return this.request<T>(url, { method: "GET" });
  }

  async post<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: "POST",
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async put<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: "PUT",
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: "DELETE" });
  }

  async patch<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: "PATCH",
      body: data ? JSON.stringify(data) : undefined,
    });
  }
}

export const apiClient = new ApiClient();

/**
 * Resolve the WebSocket base URL.
 *
 * Priority:
 *  1. NEXT_PUBLIC_WS_URL or runtime meta vymanager-ws-base
 *  2. UI port 3000 (compose): backend :8000
 *  3. Otherwise same origin (reverse proxy)
 */
export function resolveWsBase(): string {
  const explicit =
    process.env.NEXT_PUBLIC_WS_URL ||
    (typeof document !== "undefined"
      ? document.querySelector('meta[name="vymanager-ws-base"]')?.getAttribute("content") || undefined
      : undefined);
  return websocketBaseUrl({
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    port: window.location.port,
    explicit,
  });
}
