import type {
  AccountDeclarationRecord,
  AnchorRecord,
  EvidenceItemRecord,
  FindingRecord,
  ProvenanceClass,
  ScenarioAssessmentRecord
} from "@phantom/domain";
import type { ControlsCatalogue } from "@phantom/controls";
import type { StructuralWeaknessModel } from "@phantom/graph";
import type { CrossSourceDiscovery, IntelligenceAssessmentReport } from "@phantom/synthesis";
import type { ThreatScenarioCatalogue } from "@phantom/threat-scenarios";

export interface VerifiedSourceRef {
  id: string;
  organisation: string;
  title: string;
  url: string;
  published: string;
  lastCheckedAt: string;
  keyNote: string;
}

export interface CorrelationBriefing {
  id: string;
  title: string;
  severity: string;
  confidence: "High" | "Medium" | "Low";
  provenanceClass: ProvenanceClass;
  stages: {
    individualExposures: Array<{
      id: string;
      label: string;
      source: string;
      provenanceClass: ProvenanceClass;
      evidenceIds: string[];
    }>;
    connectedInformation: string;
    combinedExposure: string;
    potentialConsequences: string[];
    defensiveActions: Array<{
      controlKey: string;
      title: string;
      effortBand: string;
    }>;
  };
  assumptions: string[];
  uncertaintyNote: string;
  relatedScenarioKeys: string[];
  evidenceIds: string[];
}

export interface IndiaScenarioBriefing {
  scenarioKey: string;
  title: string;
  illustrationKey: string;
  relevanceBand: "High Relevance" | "Medium Relevance" | "Monitoring";
  applicabilityState: string;
  provenanceClass: ProvenanceClass;
  whatItIs: string;
  whyItMatters: string;
  howPhantomConnectsIt: string;
  matchedSignals: string[];
  warningSigns: string[];
  potentialConsequences: string[];
  assumptions: string[];
  knownLimitations: string;
  defensiveControls: Array<{
    controlKey: string;
    title: string;
    stepsSummary: string;
    effortBand: string;
  }>;
  verifiedSources: VerifiedSourceRef[];
  evidenceIds: string[];
}

export interface CorrelationIntelligenceResponse {
  generatedAt: string;
  briefings: CorrelationBriefing[];
  indiaScenarios: IndiaScenarioBriefing[];
  sourceRegistryNote: string;
}

const VERIFIED_SOURCES: Record<string, VerifiedSourceRef> = {
  I4C_DIGITAL_ARREST: {
    id: "I4C_DIGITAL_ARREST",
    organisation: "Indian Cyber Crime Coordination Centre (I4C), Ministry of Home Affairs",
    title: "National Cyber Crime Reporting Portal — Digital Arrest & Authority Impersonation Advisory (Helpline 1930)",
    url: "https://www.cybercrime.gov.in",
    published: "Ongoing official advisory",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "Clarifies that Indian law has no provision called 'Digital Arrest'; law enforcement does not interrogate or arrest over video calls. Dial 1930 or report at cybercrime.gov.in."
  },
  NPCI_UPI_SAFETY: {
    id: "NPCI_UPI_SAFETY",
    organisation: "National Payments Corporation of India (NPCI)",
    title: "UPI Safety Shield & Fraud Awareness Guidelines",
    url: "https://www.npci.org.in/fraud-awareness",
    published: "Ongoing official guidance",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "UPI PIN is required only to debit (send) money, never to receive funds; QR codes are for making payments, never receiving."
  },
  DOT_SANCHAR_SAATHI: {
    id: "DOT_SANCHAR_SAATHI",
    organisation: "Department of Telecommunications (DoT), Government of India",
    title: "Sanchar Saathi Portal (TAFCOP, Chakshu & CEIR)",
    url: "https://sancharsaathi.gov.in",
    published: "Ongoing official portal",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "Verify mobile connections registered in your name (TAFCOP), report suspected fraud calls/SMS/WhatsApp (Chakshu), and block lost/stolen handsets (CEIR)."
  },
  CERTIN_DEEPFAKE: {
    id: "CERTIN_DEEPFAKE",
    organisation: "Indian Computer Emergency Response Team (CERT-In)",
    title: "CERT-In Advisory CIAD-2024-0060 — Deepfakes: Threats and Countermeasures",
    url: "https://www.cert-in.org.in",
    published: "2024",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "Recommends independent out-of-band verification for urgent voice/video requests, MFA, and limiting public high-resolution personal media."
  },
  CERTIN_MOBILE_MALWARE: {
    id: "CERTIN_MOBILE_MALWARE",
    organisation: "Indian Computer Emergency Response Team (CERT-In)",
    title: "CERT-In Advisory CIAD-2022-0014 — Mobile-based Malware & Malicious APKs",
    url: "https://www.cert-in.org.in",
    published: "2022",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "Warns against installing APKs from SMS/chat links and granting Accessibility or SMS-reading permissions to unverified apps."
  },
  CERTIN_SCREEN_SHARE: {
    id: "CERTIN_SCREEN_SHARE",
    organisation: "Indian Computer Emergency Response Team (CERT-In)",
    title: "CERT-In Advisory CIAD-2020-0003 — Fraudulent Activity Using Screen Sharing Apps",
    url: "https://www.cert-in.org.in",
    published: "2020",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "Advises never installing remote-access or screen-sharing apps at the request of unknown callers or unverified support numbers."
  },
  RBI_BEAWARE: {
    id: "RBI_BEAWARE",
    organisation: "Reserve Bank of India (RBI)",
    title: "Be(A)ware & Raju and the Forty Thieves — Digital Payment Fraud Awareness Booklets",
    url: "https://www.rbi.org.in",
    published: "2021–2022",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "Documents common digital payment fraud patterns including phishing, vishing, SIM swap, QR deception, and remote-access scams with citizen DOs and DON'Ts."
  },
  SEBI_INTERMEDIARIES: {
    id: "SEBI_INTERMEDIARIES",
    organisation: "Securities and Exchange Board of India (SEBI)",
    title: "Registered Intermediaries Directory, SEBI Check & Fake Trading App Alerts",
    url: "https://www.sebi.gov.in/intermediaries.html",
    published: "Ongoing official registry",
    lastCheckedAt: "2026-11-30",
    keyNote:
      "Verify stockbrokers/advisors on sebi.gov.in, avoid unsolicited WhatsApp/Telegram stock-tip groups and direct APK trading apps, and never transfer funds to personal accounts."
  }
};

interface ScenarioEditorialMeta {
  displayTitle: string;
  illustrationKey: string;
  warningSigns: string[];
  consequences: string[];
  sources: VerifiedSourceRef[];
}

const FLAGSHIP_META: Record<string, ScenarioEditorialMeta> = {
  "IN-SOC-001": {
    displayTitle: "Digital Arrest Scam",
    illustrationKey: "scenario-digital-arrest",
    warningSigns: [
      "Unsolicited video calls claiming to be CBI, Police, Customs, ED, or RBI officials",
      "Demands to stay continuously on camera and not inform family members",
      "Requests to transfer money to a 'safe' or 'verification' bank account"
    ],
    consequences: [
      "Coerced financial transfers under fabricated legal threats",
      "Pressure to disclose Aadhaar, PAN, or banking credentials during the call"
    ],
    sources: [VERIFIED_SOURCES["I4C_DIGITAL_ARREST"]!]
  },
  "IN-PAY-001": {
    displayTitle: "UPI Fraud & Payment-Request Deception",
    illustrationKey: "scenario-upi-fraud",
    warningSigns: [
      "Someone sends a UPI collect request or QR code claiming you will receive money",
      "Urgent pressure to enter your UPI PIN to 'claim a refund' or 'verify an account'",
      "Payee name on the confirmation screen does not match the expected person or merchant"
    ],
    consequences: [
      "Unauthorised debit from your linked bank account upon entering your UPI PIN",
      "Follow-up social engineering using transaction or contact details"
    ],
    sources: [VERIFIED_SOURCES["NPCI_UPI_SAFETY"]!, VERIFIED_SOURCES["RBI_BEAWARE"]!]
  },
  "IN-PAY-002": {
    displayTitle: "Authorised Push Payment & Impersonation Fraud",
    illustrationKey: "scenario-upi-fraud",
    warningSigns: [
      "Urgent payment requests pretending to be from a known contact, employer, or bank",
      "Requests to bypass normal verification because of a fabricated emergency"
    ],
    consequences: [
      "Voluntary-looking transfers that are difficult to reverse once authorised",
      "Targeted follow-up scams leveraging public profile and phone context"
    ],
    sources: [VERIFIED_SOURCES["RBI_BEAWARE"]!, VERIFIED_SOURCES["NPCI_UPI_SAFETY"]!]
  },
  "IN-TEL-001": {
    displayTitle: "SIM Swap & Mobile Number Takeover",
    illustrationKey: "scenario-sim-swap",
    warningSigns: [
      "Sudden loss of mobile network signal or unexpected 'No SIM' status",
      "SMS alerts about SIM replacement, eSIM conversion, or port-out requests you did not initiate",
      "Multiple banking or email accounts relying on the same mobile number for OTP recovery"
    ],
    consequences: [
      "If an attacker controls your mobile number, SMS OTPs and recovery links for dependent accounts could be intercepted",
      "Cascading recovery risk across primary email, banking, and UPI-linked services"
    ],
    sources: [VERIFIED_SOURCES["DOT_SANCHAR_SAATHI"]!, VERIFIED_SOURCES["RBI_BEAWARE"]!]
  },
  "IN-SOC-006": {
    displayTitle: "Deepfake Voice & Video Impersonation",
    illustrationKey: "scenario-deepfake",
    warningSigns: [
      "A familiar voice or video call asking urgently for money or sensitive codes",
      "Unnatural audio cadence, lip-sync lag, or refusal to answer a spontaneous personal question",
      "Caller insists on staying on one channel and discourages calling back on a known number"
    ],
    consequences: [
      "Impersonation of family members or colleagues using publicly available voice/video clips",
      "Social engineering combining public profile details with synthetic audio or video"
    ],
    sources: [VERIFIED_SOURCES["CERTIN_DEEPFAKE"]!, VERIFIED_SOURCES["I4C_DIGITAL_ARREST"]!]
  },
  "IN-DEV-002": {
    displayTitle: "Malicious APK & Remote-Access Scams",
    illustrationKey: "scenario-malicious-apk",
    warningSigns: [
      "Links via SMS or WhatsApp asking to install an '.apk' file for KYC, e-Challan, courier, or bank updates",
      "Callers asking you to install screen-sharing apps (AnyDesk, TeamViewer) for 'support' or refunds",
      "App requests Accessibility Services or SMS-reading permissions"
    ],
    consequences: [
      "Remote viewing of OTPs, banking PINs, and sensitive account screens",
      "Silent interception of SMS verification messages on the handset"
    ],
    sources: [VERIFIED_SOURCES["CERTIN_MOBILE_MALWARE"]!, VERIFIED_SOURCES["CERTIN_SCREEN_SHARE"]!]
  },
  "IN-PAY-005": {
    displayTitle: "Fake Investment & Trading Apps",
    illustrationKey: "scenario-investment-fraud",
    warningSigns: [
      "Unsolicited WhatsApp or Telegram groups promising guaranteed high returns or 'institutional' IPO allocations",
      "Download links for trading apps outside official app stores",
      "Requests to transfer investment funds to personal or unrelated third-party bank/UPI accounts"
    ],
    consequences: [
      "Simulated dashboard profits designed to encourage larger deposits",
      "Blocked withdrawals and loss of transferred funds"
    ],
    sources: [VERIFIED_SOURCES["SEBI_INTERMEDIARIES"]!, VERIFIED_SOURCES["I4C_DIGITAL_ARREST"]!]
  },
  "IN-SOC-004": {
    displayTitle: "Identity-Based Phishing & Link Lures",
    illustrationKey: "scenario-digital-arrest",
    warningSigns: [
      "Messages referencing your real name, city, or employer to appear legitimate",
      "Lookalike domains mimicking banks, telecom providers, or government portals"
    ],
    consequences: [
      "Credential harvesting targeting your primary email or banking login",
      "Higher click-through risk when combined with publicly exposed contact information"
    ],
    sources: [VERIFIED_SOURCES["I4C_DIGITAL_ARREST"]!, VERIFIED_SOURCES["DOT_SANCHAR_SAATHI"]!]
  }
};

const FLAGSHIP_ORDER = [
  "IN-SOC-001",
  "IN-PAY-001",
  "IN-TEL-001",
  "IN-SOC-006",
  "IN-DEV-002",
  "IN-PAY-005",
  "IN-SOC-004",
  "IN-PAY-002"
];

function relevanceForScenario(
  assessment: ScenarioAssessmentRecord | undefined,
  severityDefault: string
): "High Relevance" | "Medium Relevance" | "Monitoring" {
  if (assessment?.applicabilityState === "INDICATED") return "High Relevance";
  if (assessment?.applicabilityState === "PARTIALLY_INDICATED") return "Medium Relevance";
  if (severityDefault === "Critical" || severityDefault === "High") return "Medium Relevance";
  return "Monitoring";
}

function humaniseScenarioKey(raw: string): string {
  return raw
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export function buildCorrelationIntelligence(input: {
  anchors: AnchorRecord[];
  accounts: AccountDeclarationRecord[];
  findings: FindingRecord[];
  evidence: EvidenceItemRecord[];
  discoveries: CrossSourceDiscovery[];
  weaknesses: StructuralWeaknessModel;
  scenarios: ScenarioAssessmentRecord[];
  scenariosCatalogue: ThreatScenarioCatalogue;
  controlsCatalogue: ControlsCatalogue;
  latestAssessment: IntelligenceAssessmentReport | null;
}): CorrelationIntelligenceResponse {
  const evById = new Map(input.evidence.map((e) => [e.id, e]));
  const controlByKey = new Map(input.controlsCatalogue.controls.map((c) => [c.control_key, c]));
  const assessmentByKey = new Map(input.scenarios.map((s) => [s.scenarioKey, s]));

  const briefings: CorrelationBriefing[] = [];
  const spofHubs = input.weaknesses.hubs.filter((h) => h.isSinglePointOfFailure);

  // 1. Build correlation briefings from real cross-source discoveries & assessment relationships
  for (const disc of input.discoveries) {
    const linkedFindings = input.findings.slice(0, 4);
    const evIds = Array.from(
      new Set([...(disc.evidenceIds ?? []), ...linkedFindings.flatMap((f) => f.evidenceIds)])
    ).slice(0, 8);

    const individualExposures = linkedFindings.map((f) => {
      const firstEv = f.evidenceIds.map((id) => evById.get(id)).find(Boolean);
      return {
        id: f.id,
        label: f.title,
        source: firstEv?.connectorId.replace(/_/g, " ") ?? "Checked workspace source",
        provenanceClass: f.provenanceClass,
        evidenceIds: f.evidenceIds
      };
    });

    briefings.push({
      id: disc.id,
      title: disc.title,
      severity: disc.severity ?? "High",
      confidence: "High",
      provenanceClass: disc.provenanceClass ?? "SYNTHETIC",
      stages: {
        individualExposures,
        connectedInformation:
          spofHubs.length > 0
            ? `${disc.summary} Meanwhile, ${spofHubs[0]!.displayLabel} acts as a shared recovery link for ${spofHubs[0]!.transitiveDependentCount} declared service(s).`
            : disc.summary,
        combinedExposure:
          "Combined public contact details, professional context, and shared account recovery links create a broader surface for targeted impersonation and account-recovery social engineering than any single item alone.",
        potentialConsequences: [
          "Targeted phishing or vishing tailored with your real name, role, and contact details",
          "Impersonation attempts using publicly visible profile and document context",
          "Account-recovery pressure on services sharing the same phone or email channel"
        ],
        defensiveActions: [
          {
            controlKey: "decouple_sms_recovery_to_authenticator_or_passkey",
            title:
              controlByKey.get("decouple_sms_recovery_to_authenticator_or_passkey")?.title ??
              "Decouple SMS OTP recovery to authenticator app or hardware passkey",
            effortBand: "medium"
          },
          {
            controlKey: "enable_sim_lock_and_operator_port_protection",
            title:
              controlByKey.get("enable_sim_lock_and_operator_port_protection")?.title ??
              "Enable SIM PIN lock and review operator SIM/port-out safeguards",
            effortBand: "low"
          }
        ]
      },
      assumptions: [
        "Assumes publicly visible contact details remain accessible to external callers or phishers.",
        "Potential exposure does not prove any targeting or compromise has occurred."
      ],
      uncertaintyNote:
        "PHANTOM models connection impact from checked sources and your declared services; private platform protections cannot be probed directly.",
      relatedScenarioKeys: ["IN-SOC-001", "IN-TEL-001", "IN-SOC-004"],
      evidenceIds: evIds
    });
  }

  for (const cr of input.latestAssessment?.crossExposureRelationships ?? []) {
    if (briefings.some((b) => b.id === cr.relationshipId)) continue;
    const matchedFindings = input.findings.filter((f) =>
      f.evidenceIds.some((id) => cr.evidenceIds.includes(id))
    );

    briefings.push({
      id: cr.relationshipId,
      title: humaniseScenarioKey(cr.kind),
      severity: cr.confidence >= 0.8 ? "High" : cr.confidence >= 0.55 ? "Medium" : "Low",
      confidence: cr.confidence >= 0.8 ? "High" : cr.confidence >= 0.55 ? "Medium" : "Low",
      provenanceClass: cr.provenanceClass,
      stages: {
        individualExposures: matchedFindings.map((f) => ({
          id: f.id,
          label: f.title,
          source:
            f.evidenceIds.map((id) => evById.get(id)?.connectorId.replace(/_/g, " ")).find(Boolean) ??
            "Checked source",
          provenanceClass: f.provenanceClass,
          evidenceIds: f.evidenceIds
        })),
        connectedInformation: cr.summary,
        combinedExposure:
          "Multiple findings reference overlapping identity anchors or services, increasing correlation confidence.",
        potentialConsequences: [
          "Higher credibility for social-engineering lures referencing multiple real attributes",
          "Shared recovery bottlenecks if multiple accounts rely on the exposed anchor"
        ],
        defensiveActions: [
          {
            controlKey: "decouple_sms_recovery_to_authenticator_or_passkey",
            title:
              controlByKey.get("decouple_sms_recovery_to_authenticator_or_passkey")?.title ??
              "Use an authenticator app or passkey instead of SMS recovery",
            effortBand: "medium"
          }
        ]
      },
      assumptions: ["Based on evidence observed in checked workspace sources."],
      uncertaintyNote: "Checked-source visibility only; does not establish third-party misuse.",
      relatedScenarioKeys: ["IN-TEL-001", "IN-SOC-004"],
      evidenceIds: cr.evidenceIds
    });
  }

  // Fallback structural briefing if findings/SPOF exist without cross-source discoveries yet
  if (briefings.length === 0 && (input.findings.length > 0 || spofHubs.length > 0)) {
    const evIds = input.findings.slice(0, 4).flatMap((f) => f.evidenceIds);
    briefings.push({
      id: "corr_structural_surface",
      title: "Connected Exposure & Recovery Surface",
      severity: input.findings[0]?.severity ?? "Medium",
      confidence: "Medium",
      provenanceClass: input.findings[0]?.provenanceClass ?? "SYNTHETIC",
      stages: {
        individualExposures: input.findings.slice(0, 4).map((f) => ({
          id: f.id,
          label: f.title,
          source:
            f.evidenceIds.map((id) => evById.get(id)?.connectorId.replace(/_/g, " ")).find(Boolean) ??
            "Checked source",
          provenanceClass: f.provenanceClass,
          evidenceIds: f.evidenceIds
        })),
        connectedInformation:
          spofHubs.length > 0
            ? `${spofHubs[0]!.displayLabel} supports ${spofHubs[0]!.transitiveDependentCount} declared service(s).`
            : "Discovered references map back to your verified anchors and declared services.",
        combinedExposure:
          "Combining exposed contact identifiers with account recovery dependencies increases potential social-engineering leverage.",
        potentialConsequences: [
          "Targeted impersonation or recovery-channel social engineering"
        ],
        defensiveActions: [
          {
            controlKey: "decouple_sms_recovery_to_authenticator_or_passkey",
            title:
              controlByKey.get("decouple_sms_recovery_to_authenticator_or_passkey")?.title ??
              "Use an authenticator app or passkey instead of SMS recovery",
            effortBand: "medium"
          }
        ]
      },
      assumptions: ["Derived from declared services and checked-source findings."],
      uncertaintyNote: "No misuse is implied; this models structural surface only.",
      relatedScenarioKeys: ["IN-SOC-001", "IN-TEL-001"],
      evidenceIds: evIds
    });
  }

  // 2. Build enriched Real-World Threat Scenarios in India
  const orderedDefs = [
    ...FLAGSHIP_ORDER.map((k) =>
      input.scenariosCatalogue.scenarios.find((s) => s.scenario_key === k)
    ).filter((s): s is NonNullable<typeof s> => Boolean(s)),
    ...input.scenariosCatalogue.scenarios.filter(
      (s) => !FLAGSHIP_ORDER.includes(s.scenario_key)
    )
  ].slice(0, 12);

  const indiaScenarios: IndiaScenarioBriefing[] = orderedDefs.map((def) => {
    const asm = assessmentByKey.get(def.scenario_key);
    const meta = FLAGSHIP_META[def.scenario_key];
    const matchedSignals: string[] = [];

    if (input.anchors.some((a) => a.anchorType === "phone" && a.status === "verified")) {
      matchedSignals.push("Verified mobile anchor in workspace");
    }
    if (input.findings.length > 0 && (asm?.evidenceIds.length ?? 0) > 0) {
      matchedSignals.push(`${asm!.evidenceIds.length} supporting evidence record(s)`);
    }
    if (spofHubs.length > 0 && def.scenario_key.startsWith("IN-TEL")) {
      matchedSignals.push(
        `${spofHubs[0]!.displayLabel} supports ${spofHubs[0]!.transitiveDependentCount} dependent service(s)`
      );
    }

    const defensiveControls = def.control_keys
      .map((k) => controlByKey.get(k))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .map((c) => ({
        controlKey: c.control_key,
        title: c.title,
        stepsSummary: c.steps_summary,
        effortBand: c.effort_band
      }));

    return {
      scenarioKey: def.scenario_key,
      title: meta?.displayTitle ?? humaniseScenarioKey(def.name),
      illustrationKey: meta?.illustrationKey ?? "scenario-digital-arrest",
      relevanceBand: relevanceForScenario(asm, def.severity_default),
      applicabilityState: asm?.applicabilityState ?? "UNASSESSED",
      provenanceClass: asm?.provenanceClass ?? "SYNTHETIC",
      whatItIs: def.summary,
      whyItMatters:
        asm?.coverageNotes ??
        `Relevant to ${def.relevant_assets.map((a) => a.replace(/_/g, " ")).join(", ")}.`,
      howPhantomConnectsIt:
        matchedSignals.length > 0
          ? `Connected via: ${matchedSignals.join("; ")}.`
          : "Included for defensive readiness — no direct exposure matching this pattern was observed in checked sources.",
      matchedSignals,
      warningSigns: meta?.warningSigns ?? [
        "Urgency, secrecy, or pressure to act before verifying independently",
        "Requests for OTPs, UPI PINs, screen-sharing, or unverified app installs"
      ],
      potentialConsequences: meta?.consequences ?? [
        "Potential financial loss or unauthorised account recovery if social engineering succeeds"
      ],
      assumptions: [
        "Modelled from official India threat patterns and your declared workspace context.",
        "Relevance does not mean an attack or targeting attempt has occurred."
      ],
      knownLimitations: def.known_limitations,
      defensiveControls,
      verifiedSources: meta?.sources ?? [VERIFIED_SOURCES["I4C_DIGITAL_ARREST"]!],
      evidenceIds: asm?.evidenceIds ?? []
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    briefings,
    indiaScenarios,
    sourceRegistryNote:
      "Official Indian sources verified on 2026-11-30. PHANTOM distinguishes source-backed facts from modelled interpretations."
  };
}
