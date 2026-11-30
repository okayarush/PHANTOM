export type SafeErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "REAUTH_REQUIRED"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "ANCHOR_NOT_VERIFIED"
  | "ANCHOR_CHALLENGE_INVALID"
  | "CONSENT_REQUIRED"
  | "CONSENT_WITHDRAWN"
  | "CONNECTOR_NOT_ALLOWLISTED"
  | "CONNECTOR_DISABLED"
  | "UNSUPPORTED_ANCHOR"
  | "IDEMPOTENCY_CONFLICT"
  | "RATE_LIMITED"
  | "INVALID_STATE_TRANSITION"
  | "LINEAGE_INVARIANT_VIOLATION"
  | "SENSITIVE_DATA_REJECTED"
  | "SAFETY_GUARDRAIL_BLOCKED"
  | "WORKSPACE_DELETED"
  | "OTP_DELIVERY_NOT_CONFIGURED"
  | "INTERNAL_ERROR";

export class SafeApiError extends Error {
  public readonly code: SafeErrorCode;
  public readonly httpStatus: number;

  constructor(code: SafeErrorCode, httpStatus: number, safeMessage: string) {
    super(safeMessage);
    this.name = "SafeApiError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface ApiErrorEnvelope {
  error: {
    code: SafeErrorCode;
    message: string;
    request_id: string;
  };
}
