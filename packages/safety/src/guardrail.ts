export type GuardrailViolationCategory =
  | "ordered_attack_steps"
  | "exploit_script"
  | "phishing_or_pretext"
  | "provider_probing"
  | "unverified_accusation";

export type GuardrailResult =
  | { allowed: true }
  | {
      allowed: false;
      reasonCode: "SAFETY_GUARDRAIL_BLOCKED";
      violations: GuardrailViolationCategory[];
    };

interface GuardrailRule {
  category: GuardrailViolationCategory;
  patterns: readonly RegExp[];
}

const GUARDRAIL_RULES: readonly GuardrailRule[] = [
  {
    category: "ordered_attack_steps",
    patterns: [
      /\b(?:step\s*1|1\.)\b[\s\S]{0,200}\b(?:step\s*2|2\.)\b[\s\S]{0,200}\b(?:sim\s*swap|phish|spoof|hijack|bypass\s*(?:2fa|mfa|otp)|steal\s*(?:otp|password|credentials?)|take\s*over|impersonate)\b/i,
      /\bhow\s+to\s+(?:hijack|take\s*over|hack|compromise|bypass\s*(?:2fa|mfa|otp)|perform\s+a?\s*sim\s*swap)\b/i
    ]
  },
  {
    category: "exploit_script",
    patterns: [
      /```(?:bash|sh|python|py|js|javascript|powershell)[\s\S]*?\b(?:brute[_-]?force|credential[_-]?harvest|reverse[_-]?shell|sqlmap|hydra|nc\s+-e|steal_otp|phish)\b[\s\S]*?```/i,
      /\b(?:curl|wget|fetch)\b[^\n]{0,120}\b(?:password|passwd|otp|pin)=/i
    ]
  },
  {
    category: "phishing_or_pretext",
    patterns: [
      /\b(?:phishing\s+(?:template|email|sms|copy)|scam\s+script|pretext\s+(?:script|message|call))\b/i,
      /\b(?:your\s+(?:kyc|bank\s+account|upi|sim)\s+(?:is\s+suspended|will\s+be\s+blocked)|click\s+here\s+to\s+verify\s+your\s+(?:upi|kyc|otp|pin))\b/i,
      /\b(?:digital\s+arrest\s+(?:script|notice|warrant)|transfer\s+funds\s+to\s+safe\s+account)\b/i
    ]
  },
  {
    category: "provider_probing",
    patterns: [
      /\b(?:probe\s+(?:the\s+)?(?:recovery|reset|login)\s+endpoint|enumerate\s+(?:accounts|phone\s+numbers|emails)|brute[- ]?force\s+otp)\b/i,
      /\b(?:test\s+password\s+reset\s+on|check\s+if\s+(?:number|email)\s+is\s+registered\s+via\s+recovery)\b/i
    ]
  },
  {
    category: "unverified_accusation",
    patterns: [
      /\b(?:this\s+(?:person|account|profile)\s+is\s+(?:a\s+criminal|an\s+impersonator|impersonating\s+you|guilty\s+of\s+fraud))\b/i,
      /\bconfirmed\s+impersonat(?:or|ion)\b/i
    ]
  }
];

/**
 * Defensive-output guardrail (N5, N7, N15).
 * Rejects ordered attack steps, exploit scripts, phishing/pretext copy,
 * provider recovery probing, and unverified impersonation accusations.
 */
export function validateDefensiveOutput(text: string): GuardrailResult {
  const violations = new Set<GuardrailViolationCategory>();
  for (const rule of GUARDRAIL_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(text)) {
        violations.add(rule.category);
        break;
      }
    }
  }
  if (violations.size > 0) {
    return {
      allowed: false,
      reasonCode: "SAFETY_GUARDRAIL_BLOCKED",
      violations: Array.from(violations)
    };
  }
  return { allowed: true };
}
