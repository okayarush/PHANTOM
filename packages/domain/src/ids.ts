import crypto from "node:crypto";

export const ID_PREFIXES = {
  workspace: "ws",
  user: "usr",
  session: "ses",
  consent: "cns",
  anchor: "anc",
  anchorVerification: "ver",
  account: "acc",
  scanRun: "scn",
  connectorRun: "cnr",
  evidence: "evd",
  claim: "clm",
  hypothesis: "hyp",
  edge: "edg",
  rfm: "rfm",
  kfd: "kfd",
  scenario: "thsc",
  scenarioVersion: "scv",
  scenarioAssessment: "sca",
  scenarioSignal: "sig",
  controlTemplate: "ctl",
  finding: "fnd",
  recommendation: "rec",
  defenceAction: "def",
  postureEvent: "pst",
  auditEvent: "aud",
  request: "req",
  deletion: "del",
  assessment: "asm",
  lifecycle: "lfc",
  advisory: "adv",
  postureSnapshot: "snp",
  intervention: "itv",
  discovery: "dsc",
  driftSignal: "drf"
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

export function newId(kind: IdKind): string {
  const prefix = ID_PREFIXES[kind];
  const random = crypto.randomBytes(12).toString("hex");
  return `${prefix}_${random}`;
}

export function isOpaqueId(value: string, kind?: IdKind): boolean {
  if (kind) {
    const prefix = ID_PREFIXES[kind];
    return new RegExp(`^${prefix}_[a-zA-Z0-9_-]{8,64}$`).test(value);
  }
  return /^[a-z]{2,5}_[a-zA-Z0-9_-]{8,64}$/.test(value);
}
