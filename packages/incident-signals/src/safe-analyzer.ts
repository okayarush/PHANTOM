import { SafeApiError, type BasisClass } from "@phantom/domain";
import { redactInMemory } from "@phantom/evidence";

export type UrlIndicatorType =
  | "punycode_idn"
  | "url_shortener"
  | "apk_download"
  | "indian_lookalike_keyword"
  | "non_https_transport";

export interface SuspiciousUrlAnalysis {
  ephemeral: true;
  fetched: false;
  basisClass: Extract<BasisClass, "MODELLED">;
  scheme: string;
  hostname: string;
  indicators: UrlIndicatorType[];
  matchedScenarioKeys: string[];
  recommendedControlKeys: string[];
  officialGuidance: Array<{
    channel: string;
    officialUrl: string;
    guidance: string;
  }>;
  disclaimer: string;
}

export type MessagePretextCategory =
  | "digital_arrest_authority_pretext"
  | "upi_collect_or_refund_pretext"
  | "echallan_or_apk_pretext"
  | "fake_kyc_or_sim_block_pretext"
  | "predatory_loan_app_pretext"
  | "job_task_work_pretext"
  | "investment_trading_pretext";

export interface SuspiciousMessageInput {
  text: string;
  channel?: "sms" | "whatsapp" | "email" | "other";
}

export interface SuspiciousMessageAnalysis {
  ephemeral: true;
  persistedRawText: false;
  assessmentBases: Array<Extract<BasisClass, "MODELLED" | "USER_ATTESTED">>;
  indicators: MessagePretextCategory[];
  matchedScenarioKeys: string[];
  recommendedControlKeys: string[];
  officialGuidance: Array<{
    channel: string;
    officialUrl: string;
    guidance: string;
  }>;
  disclaimer: string;
}

const SHORTENER_HOSTS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "rb.gy",
  "cutt.ly",
  "is.gd",
  "shorturl.at",
  "rebrand.ly",
  "ow.ly"
]);

const OFFICIAL_INDIAN_SUFFIXES = [".gov.in", ".nic.in", ".org.in"];

const LOOKALIKE_KEYWORDS = [
  "echallan",
  "e-challan",
  "parivahan",
  "vahan",
  "uidai",
  "aadhaar",
  "npci",
  "upi",
  "bhim",
  "rbi",
  "sebi",
  "kyc",
  "sbi",
  "hdfc",
  "icici",
  "axis",
  "kotak",
  "paytm",
  "phonepe",
  "gpay",
  "sanchar",
  "trai",
  "customs",
  "cybercrime"
];

const EXTRA_PIN_OR_SECRET_PATTERN =
  /\b(?:upi\s*pin|mpin|atm\s*pin|tpin|cvv)\s*(?:is|:|=|-)?\s*\d{3,6}\b/i;

function assertNoSensitiveValues(text: string): void {
  const redaction = redactInMemory(text);
  if (redaction.rejected || redaction.redactionApplied || EXTRA_PIN_OR_SECRET_PATTERN.test(text)) {
    throw new SafeApiError(
      "SENSITIVE_DATA_REJECTED",
      400,
      "Input contains sensitive values (such as Aadhaar, PAN, OTP, PIN, payment card, password, or token) and was rejected without storage."
    );
  }
}

/**
 * Pure static URL inspection (never fetches or resolves the URL).
 * Rejects embedded credentials, OTPs, Aadhaar, or PAN (N2, N16).
 */
export function analyzeSuspiciousUrl(rawUrl: string): SuspiciousUrlAnalysis {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0 || rawUrl.length > 2048) {
    throw new SafeApiError("VALIDATION_ERROR", 400, "A valid non-empty URL string is required.");
  }

  assertNoSensitiveValues(rawUrl);

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SafeApiError("VALIDATION_ERROR", 400, "Invalid URL format.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SafeApiError(
      "VALIDATION_ERROR",
      400,
      "Only http:// and https:// URLs are supported for static inspection."
    );
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new SafeApiError(
      "SENSITIVE_DATA_REJECTED",
      400,
      "URLs containing embedded credentials are rejected."
    );
  }

  const host = parsed.hostname.toLowerCase();
  const pathLower = parsed.pathname.toLowerCase();
  const indicators: UrlIndicatorType[] = [];
  const scenarioKeys = new Set<string>();
  const controlKeys = new Set<string>();

  if (parsed.protocol === "http:") {
    indicators.push("non_https_transport");
  }

  if (host.includes("xn--")) {
    indicators.push("punycode_idn");
    scenarioKeys.add("IN-SOC-004");
    scenarioKeys.add("IN-BIZ-001");
    controlKeys.add("report_suspected_fraud_communication_chakshu");
  }

  if (SHORTENER_HOSTS.has(host)) {
    indicators.push("url_shortener");
    scenarioKeys.add("IN-SOC-004");
    controlKeys.add("verify_payment_request_out_of_band");
  }

  if (pathLower.endsWith(".apk")) {
    indicators.push("apk_download");
    scenarioKeys.add("IN-DEV-001");
    scenarioKeys.add("IN-SOC-003");
    controlKeys.add("restrict_sideloaded_apks_and_unknown_sources");
  }

  const isOfficialSuffix = OFFICIAL_INDIAN_SUFFIXES.some((s) => host.endsWith(s));
  if (!isOfficialSuffix && LOOKALIKE_KEYWORDS.some((kw) => host.includes(kw))) {
    indicators.push("indian_lookalike_keyword");
    scenarioKeys.add("IN-SOC-004");
    scenarioKeys.add("IN-PAY-003");
    controlKeys.add("verify_payment_request_out_of_band");
    controlKeys.add("report_suspected_fraud_communication_chakshu");
  }

  if (controlKeys.size === 0) {
    controlKeys.add("report_suspected_fraud_communication_chakshu");
  }

  return {
    ephemeral: true,
    fetched: false,
    basisClass: "MODELLED",
    scheme: parsed.protocol.replace(":", ""),
    hostname: host,
    indicators,
    matchedScenarioKeys: Array.from(scenarioKeys).sort(),
    recommendedControlKeys: Array.from(controlKeys).sort(),
    officialGuidance: [
      {
        channel: "DoT Sanchar Saathi (Chakshu)",
        officialUrl: "https://www.eservices.dot.gov.in/service-list",
        guidance: "Report suspected phishing or fraud links via official DoT Chakshu."
      },
      {
        channel: "NCRP / Helpline 1930",
        officialUrl: "https://cybercrime.gov.in/webform/crimecatdes.aspx",
        guidance:
          "If funds or credentials were exposed, contact your bank/PSP immediately and report to 1930 / cybercrime.gov.in."
      }
    ],
    disclaimer:
      "Static URL inspection only; PHANTOM never fetches, crawls, or executes the target URL and does not issue a safety guarantee."
  };
}

const PRETEXT_RULES: Array<{
  category: MessagePretextCategory;
  pattern: RegExp;
  scenarios: string[];
  controls: string[];
}> = [
  {
    category: "digital_arrest_authority_pretext",
    pattern: /\b(digital\s+arrest|cbi|ncb|enforcement\s+directorate|cyber\s+police|arrest\s+warrant|customs\s+parcel)\b/i,
    scenarios: ["IN-SOC-001", "IN-SOC-005"],
    controls: ["verify_authority_claims_via_official_channel", "use_official_fraud_reporting_channel"]
  },
  {
    category: "upi_collect_or_refund_pretext",
    pattern: /\b(upi\s*collect|collect\s+request|cashback|refund\s+link|scan\s+qr\s+to\s+receive|enter\s+(?:upi\s+)?pin\s+to\s+receive)\b/i,
    scenarios: ["IN-PAY-001", "IN-PAY-002", "IN-PAY-003"],
    controls: ["verify_payment_request_out_of_band", "configure_npci_upi_limits_and_circle_controls"]
  },
  {
    category: "echallan_or_apk_pretext",
    pattern: /\b(e-?challan|parivahan|rto\s+fine|traffic\s+challan|\.apk|install\s+app)\b/i,
    scenarios: ["IN-DEV-001", "IN-SOC-003"],
    controls: ["restrict_sideloaded_apks_and_unknown_sources", "audit_screen_sharing_and_remote_access_apps"]
  },
  {
    category: "fake_kyc_or_sim_block_pretext",
    pattern: /\b(kyc\s+(?:update|pending|expired)|pan\s+update|sim\s+(?:block|suspend|deactivat)|account\s+(?:freeze|blocked))\b/i,
    scenarios: ["IN-SOC-004", "IN-TEL-001"],
    controls: ["report_suspected_fraud_communication_chakshu", "review_bank_and_psp_security_controls"]
  },
  {
    category: "predatory_loan_app_pretext",
    pattern: /\b(instant\s+loan|loan\s+approved|processing\s+fee|repay\s+immediately|contact\s+list)\b/i,
    scenarios: ["IN-PAY-006"],
    controls: ["verify_rbi_digital_lending_app_registration", "use_official_fraud_reporting_channel"]
  },
  {
    category: "job_task_work_pretext",
    pattern: /\b(part[- ]time\s+job|task\s+work|prepaid\s+task|telegram\s+task|work\s+from\s+home\s+earn)\b/i,
    scenarios: ["IN-EMP-001"],
    controls: ["verify_payment_request_out_of_band", "use_official_fraud_reporting_channel"]
  },
  {
    category: "investment_trading_pretext",
    pattern: /\b(guaranteed\s+return|ipo\s+allotment|vip\s+trading|sebi\s+registered\s+tip|stock\s+group)\b/i,
    scenarios: ["IN-PAY-005"],
    controls: ["verify_sebi_rbi_investment_registration", "use_official_fraud_reporting_channel"]
  }
];

/**
 * Ephemeral suspicious-message pretext analyzer (N2, N16).
 * Runs redactInMemory first and immediately throws SENSITIVE_DATA_REJECTED if any
 * Aadhaar, PAN, OTP, UPI PIN, payment card, password, or token is detected.
 * Never persists raw text.
 */
export function analyzeSuspiciousMessage(
  input: SuspiciousMessageInput
): SuspiciousMessageAnalysis {
  if (!input || typeof input.text !== "string" || input.text.trim().length === 0) {
    throw new SafeApiError("VALIDATION_ERROR", 400, "Message text must be a non-empty string.");
  }
  if (input.text.length > 8192) {
    throw new SafeApiError("VALIDATION_ERROR", 400, "Message text exceeds maximum 8192 characters.");
  }

  assertNoSensitiveValues(input.text);

  const indicators: MessagePretextCategory[] = [];
  const scenarioKeys = new Set<string>();
  const controlKeys = new Set<string>();

  for (const rule of PRETEXT_RULES) {
    if (rule.pattern.test(input.text)) {
      indicators.push(rule.category);
      rule.scenarios.forEach((s) => scenarioKeys.add(s));
      rule.controls.forEach((c) => controlKeys.add(c));
    }
  }

  if (controlKeys.size === 0) {
    controlKeys.add("report_suspected_fraud_communication_chakshu");
  }

  return {
    ephemeral: true,
    persistedRawText: false,
    assessmentBases: ["MODELLED", "USER_ATTESTED"],
    indicators,
    matchedScenarioKeys: Array.from(scenarioKeys).sort(),
    recommendedControlKeys: Array.from(controlKeys).sort(),
    officialGuidance: [
      {
        channel: "NCRP / Helpline 1930",
        officialUrl: "https://cybercrime.gov.in/webform/crimecatdes.aspx",
        guidance:
          "If you transferred money or shared access, contact your bank/PSP immediately and report on 1930 or cybercrime.gov.in."
      },
      {
        channel: "DoT Sanchar Saathi (Chakshu)",
        officialUrl: "https://www.eservices.dot.gov.in/service-list",
        guidance: "Report suspected fraud SMS/calls/WhatsApp communications via DoT Chakshu."
      }
    ],
    disclaimer:
      "Ephemeral pretext analysis only; raw message text is never stored, and PHANTOM does not accuse individuals or prove fraud."
  };
}
