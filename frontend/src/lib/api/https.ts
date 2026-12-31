import type { NumberRange } from "@/lib/validators/number-range";
import { apiClient } from "./client";
import { throwIfFailed } from "../api-error";
import { buildHttpsSaveOps, type HttpsSaveOptions } from "./https-save-ops";

export interface HTTPSCertificates {
  certificate?: string | null;
  ca_certificate?: string | null;
  dh_params?: string | null;
  /** 1.5 only. */
  verify_client?: string | null;
}

export interface HTTPSApiKey {
  id: string;
  key: string;
}

export interface HTTPSGraphQLAuth {
  auth_type?: string | null;
  expiration?: number | null;
  secret_length?: number | null;
}

export interface HTTPSGraphQL {
  enabled: boolean;
  introspection: boolean;
  authentication: HTTPSGraphQLAuth;
  cors_allow_origins: string[];
}

export interface HTTPSRestOidc {
  issuer?: string | null;
  audience?: string | null;
  jwks_url?: string | null;
}

/** 1.5 only: every leaf is unset on 1.4. */
export interface HTTPSRestAuth {
  expiration?: number | null;
  secret_length?: number | null;
  oidc: HTTPSRestOidc;
}

export interface HTTPSRestAPI {
  enabled: boolean;
  debug: boolean;
  strict: boolean;
  authentication: HTTPSRestAuth;
}

export interface HTTPSApi {
  keys: HTTPSApiKey[];
  graphql: HTTPSGraphQL;
  rest: HTTPSRestAPI;
}

export interface HTTPSConfig {
  listen_addresses: string[];
  allow_client_addresses: string[];
  port?: number | null;
  request_body_size_limit?: number | null;
  tls_versions: string[];
  vrf?: string | null;
  enable_http_redirect: boolean;
  certificates: HTTPSCertificates;
  api: HTTPSApi;
}

export type HTTPSRangeKey = "port" | "request_body_size_limit" | "token_expiration" | "secret_length";

export type HTTPSRanges = Record<HTTPSRangeKey, NumberRange>;

export interface HTTPSCapabilities {
  version: string;
  ranges: HTTPSRanges;
  /** The value the device uses while the leaf is unset. */
  defaults: Record<HTTPSRangeKey, number>;
  features: Record<string, unknown>;
}

export interface BatchOperation {
  op: string;
  value?: string | null;
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

class HTTPSService {
  async getCapabilities(): Promise<HTTPSCapabilities> {
    return apiClient.get<HTTPSCapabilities>("/vyos/https/capabilities");
  }

  async getConfig(refresh = false): Promise<HTTPSConfig> {
    return apiClient.get<HTTPSConfig>("/vyos/https/config", {
      refresh: refresh.toString(),
    });
  }

  /** Commits the changed leaves. A commit the device rejects throws its error text. */
  async saveConfig(
    original: HTTPSConfig,
    updated: HTTPSConfig,
    options: HttpsSaveOptions,
  ): Promise<VyOSResponse> {
    const operations = buildHttpsSaveOps(original, updated, options);
    if (operations.length === 0) return { success: true };
    return throwIfFailed(await this.batchConfigure(operations));
  }

  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    return apiClient.post<VyOSResponse>("/vyos/https/batch", { operations });
  }
}

export const httpsService = new HTTPSService();
