/**
 * §13.5 Retention and deletion defaults (in days).
 * 0 indicates volatile memory only; never persisted.
 */
export const RETENTION_POLICY_DAYS = {
  unredactedBytes: 0,
  connectorOperationalLogs: 30,
  securityAuditEvents: 365,
  backupExpiryAfterDeletion: 35
} as const;

export type RetentionCategory = keyof typeof RETENTION_POLICY_DAYS;

export function computeRetentionExpiry(
  category: RetentionCategory,
  fromDate: Date = new Date()
): Date {
  const days = RETENTION_POLICY_DAYS[category];
  const expiry = new Date(fromDate.getTime());
  expiry.setUTCDate(expiry.getUTCDate() + days);
  return expiry;
}
