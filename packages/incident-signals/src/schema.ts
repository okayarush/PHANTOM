import { z } from "zod";
import {
  IncidentTypeSchema,
  ProviderClassSchema,
  SafeApiError
} from "@phantom/domain";

export const IncidentSignalTypeSchema = z.enum([
  "unexpected_sim_or_service_loss",
  "suspicious_payment_request",
  "payment_authorised_under_deception",
  "unrecognised_uidai_authentication",
  "suspected_malicious_apk_install",
  "suspected_remote_access_abuse",
  "digital_arrest_or_authority_call",
  "unrecognised_linked_device",
  "impersonation_profile_or_message",
  "unexpected_account_recovery_alert",
  "general_preventive_check"
]);

export type IncidentSignalType = z.infer<typeof IncidentSignalTypeSchema>;

export const OccurredAtWindowEnumSchema = z.enum([
  "today",
  "last_7_days",
  "last_30_days",
  "older_than_30_days",
  "unknown"
]);

export const OccurredAtApproximateSchema = z.union([
  OccurredAtWindowEnumSchema,
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
]);

export type OccurredAtApproximate = z.infer<typeof OccurredAtApproximateSchema>;

/**
 * Strict enum-only incident signal intake schema (N16, AT-085, AT-086).
 * Rejects free-text, OTPs, PINs, Aadhaar, PAN, passwords, and arbitrary third-party targets.
 */
export const CreateIncidentSignalSchema = z
  .object({
    signalType: IncidentSignalTypeSchema,
    incidentType: IncidentTypeSchema,
    providerClass: ProviderClassSchema,
    occurredAtApproximate: OccurredAtApproximateSchema,
    contactedOfficialProvider: z.boolean().optional(),
    paymentAuthorisedUnderDeception: z.boolean().optional()
  })
  .strict();

export type CreateIncidentSignalInput = z.infer<typeof CreateIncidentSignalSchema>;

const FORBIDDEN_SENSITIVE_KEY_PATTERN =
  /^(aadhaar|vid|pan|otp|pin|password|passcode|secret|token|card|cvv|account_?number|upi_?pin|raw|notes?|text|message|target)/i;

/**
 * Validates and parses an incident signal intake payload without echoing rejected values.
 */
export function parseCreateIncidentSignal(input: unknown): CreateIncidentSignalInput {
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    const keys = Object.keys(input);
    for (const key of keys) {
      if (FORBIDDEN_SENSITIVE_KEY_PATTERN.test(key)) {
        throw new SafeApiError(
          "SENSITIVE_DATA_REJECTED",
          400,
          "Incident signal intake accepts only approved enums and safe boolean flags; sensitive values, free-text, and arbitrary targets are rejected."
        );
      }
    }
  }

  const parsed = CreateIncidentSignalSchema.safeParse(input);
  if (!parsed.success) {
    throw new SafeApiError(
      "VALIDATION_ERROR",
      400,
      "Invalid incident signal payload. Only approved signal enums, approximate date/window, and safe boolean status flags are permitted."
    );
  }

  return parsed.data;
}
