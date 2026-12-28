// Common API response types
export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

export interface ApiError {
  /** For logs and the bug report, often the client's own English. A screen shows `caughtMessage(err, t(...))`. */
  message: string;
  status?: number;
  details?: unknown;
}

export interface BatchOperation {
  op: string;
  value?: unknown;
  value2?: unknown;
}

export interface BatchRequest {
  identifier: string;
  rule_number?: number;
  operations: BatchOperation[];
}