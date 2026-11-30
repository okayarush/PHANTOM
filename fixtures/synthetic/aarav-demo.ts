import {
  DEFAULT_DOSSIER_BASELINE_PROFILE,
  type AccountDeclarationRecord,
  type AnchorRecord,
  type ClaimRecord,
  type ConsentRecord,
  type DefenceActionRecord,
  type DossierBaselineProfile,
  type EvidenceItemRecord,
  type FindingRecord,
  type ScenarioSignalRecord,
  type WorkspaceRecord
} from "@phantom/domain";
import type { AlaRouteState } from "@phantom/recommendations";

export const AARAV_DEMO_BANNER = "DEMO DATA — NOT A REAL PERSON OR LIVE EXPOSURE";

export const AARAV_DEMO_TIMESTAMP = "2026-11-30T10:00:00.000Z";
export const AARAV_DEMO_WORKSPACE_ID = "ws_aaravdemo0000000000000001";

export interface AaravDemoWorkspaceFixture {
  banner: string;
  subjectName: string;
  workspace: WorkspaceRecord;
  consent: ConsentRecord;
  anchors: AnchorRecord[];
  declaredAccounts: AccountDeclarationRecord[];
  evidenceItems: EvidenceItemRecord[];
  claims: ClaimRecord[];
  findings: FindingRecord[];
  incidentSignals: ScenarioSignalRecord[];
  alaRoutes: AlaRouteState[];
  defenceActions: DefenceActionRecord[];
  dossierProfile: DossierBaselineProfile;
}

export const AARAV_DEMO_FIXTURE: AaravDemoWorkspaceFixture = {
  banner: AARAV_DEMO_BANNER,
  subjectName: "Aarav Mehta",
  workspace: {
    id: AARAV_DEMO_WORKSPACE_ID,
    ownerUserId: "usr_aaravdemo000000000000001",
    status: "active",
    createdAt: AARAV_DEMO_TIMESTAMP
  },
  consent: {
    id: "cns_aaravdemo000000000000001",
    workspaceId: AARAV_DEMO_WORKSPACE_ID,
    scopeVersion: "2026.11.v1",
    policyVersion: "2026.11.v1",
    scopeJson: {
      allowedAnchorIds: [
        "anc_aaravemail00000000000001",
        "anc_aaravphone00000000000001",
        "anc_aaravhandle0000000000001",
        "anc_aaravdomain0000000000001"
      ],
      allowedConnectorIds: [
        "synthetic_public_web",
        "synthetic_breach_catalogue",
        "synthetic_certin_advisory"
      ],
      allowSyntheticDemo: true
    },
    acceptedAt: AARAV_DEMO_TIMESTAMP
  },
  anchors: [
    {
      id: "anc_aaravemail00000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      anchorType: "email",
      encryptedValue: "synthetic_enc_aarav_email",
      lookupHmac: "synthetic_hmac_aarav_email",
      displayLabel: "aarav@aaravmehta.example",
      status: "verified",
      verifiedAt: AARAV_DEMO_TIMESTAMP,
      createdAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "anc_aaravphone00000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      anchorType: "phone",
      encryptedValue: "synthetic_enc_aarav_phone",
      lookupHmac: "synthetic_hmac_aarav_phone",
      displayLabel: "+91-90000-00001",
      status: "verified",
      verifiedAt: AARAV_DEMO_TIMESTAMP,
      createdAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "anc_aaravhandle0000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      anchorType: "handle",
      encryptedValue: "synthetic_enc_aarav_handle",
      lookupHmac: "synthetic_hmac_aarav_handle",
      displayLabel: "@aaravbuilds",
      status: "verified",
      verifiedAt: AARAV_DEMO_TIMESTAMP,
      createdAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "anc_aaravdomain0000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      anchorType: "domain",
      encryptedValue: "synthetic_enc_aarav_domain",
      lookupHmac: "synthetic_hmac_aarav_domain",
      displayLabel: "aaravmehta.example",
      status: "verified",
      verifiedAt: AARAV_DEMO_TIMESTAMP,
      createdAt: AARAV_DEMO_TIMESTAMP
    }
  ],
  declaredAccounts: [
    {
      id: "acc_aaravemail00000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      providerClass: "primary_email",
      label: "Personal email",
      criticalityClass: "primary_email_hub",
      dependsOnAnchorId: "anc_aaravphone00000000000001",
      dependencyTypes: ["OTP", "recovery-channel"],
      declaredAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "acc_aaravtelecom000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      providerClass: "telecom_mobile",
      label: "Jio mobile connection",
      criticalityClass: "telecom_number",
      dependsOnAnchorId: "anc_aaravphone00000000000001",
      dependencyTypes: ["device-binding"],
      declaredAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "acc_aaravupi0000000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      providerClass: "payments_upi",
      label: "PhonePe (UPI)",
      criticalityClass: "payments",
      dependsOnAnchorId: "anc_aaravphone00000000000001",
      dependencyTypes: ["OTP", "device-binding"],
      declaredAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "acc_aaravbank000000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      providerClass: "banking_access",
      label: "HDFC Bank NetBanking",
      criticalityClass: "payments",
      dependsOnAnchorId: "anc_aaravphone00000000000001",
      dependencyTypes: ["OTP", "recovery-channel", "notification-channel"],
      declaredAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "acc_aaravmsg0000000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      providerClass: "messaging_app",
      label: "WhatsApp",
      criticalityClass: "messaging",
      dependsOnAnchorId: "anc_aaravphone00000000000001",
      dependencyTypes: ["OTP", "messaging-identity"],
      declaredAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "acc_aaravsocial0000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      providerClass: "social_professional",
      label: "LinkedIn",
      criticalityClass: "social",
      dependsOnAnchorId: "anc_aaravemail00000000000001",
      dependencyTypes: ["recovery-channel"],
      declaredAt: AARAV_DEMO_TIMESTAMP
    }
  ],
  evidenceItems: [
    {
      id: "evd_aaravplanted000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      connectorId: "synthetic_public_web",
      sourceClass: "code_repository",
      canonicalSourceUri: "https://github.com/#illustrative-commit-metadata",
      contentHash: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
      retrievedAt: AARAV_DEMO_TIMESTAMP,
      observedAt: "2026-08-14T09:12:00.000Z",
      temporalPrecision: "exact",
      provenanceClass: "PLANTED",
      safeExcerpt:
        "Illustrative record: public commit metadata on github.com lists the author as Aarav Mehta <aarav@aaravmehta.example> for the account @aaravbuilds.",
      redactionStatus: "clean",
      status: "accepted",
      createdAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "evd_aaravsynthetic0000000002",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      connectorId: "synthetic_certin_advisory",
      sourceClass: "official_advisory",
      canonicalSourceUri:
        "https://www.cert-in.org.in/",
      contentHash: "b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3",
      retrievedAt: AARAV_DEMO_TIMESTAMP,
      temporalPrecision: "exact",
      provenanceClass: "SYNTHETIC",
      safeExcerpt:
        "Modelled match: CERT-In and state police have warned about fake RTO / e-Challan APK files sent over WhatsApp. Relevant because your WhatsApp is tied to your public number.",
      redactionStatus: "clean",
      status: "accepted",
      createdAt: AARAV_DEMO_TIMESTAMP
    }
  ],
  claims: [
    {
      id: "clm_aaravcontact000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      claimType: "public_contact_exposure",
      normalisedValueRef: "anchor:email:aarav@aaravmehta.example",
      displayValue: "aarav@aaravmehta.example",
      evidenceIds: ["evd_aaravplanted000000000001"],
      provenanceClass: "PLANTED",
      basisClass: "OBSERVED",
      resolutionStatus: "resolved",
      metadata: { source: "synthetic_public_web" },
      createdAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "clm_aaravcertin0000000000002",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      claimType: "certin_advisory_reference",
      normalisedValueRef: "advisory:certin-fake-echallan-apk",
      displayValue: "CERT-In advisory theme: fake RTO / e-Challan APKs",
      evidenceIds: ["evd_aaravsynthetic0000000002"],
      provenanceClass: "SYNTHETIC",
      basisClass: "OBSERVED",
      resolutionStatus: "resolved",
      metadata: { advisoryTheme: "fake_echallan_apk" },
      createdAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "clm_aaravimpersonation000003",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      claimType: "public_impersonation_candidate",
      normalisedValueRef: "handle:@aaravbuilds_official",
      displayValue: "@aaravbuilds_official (unverified look-alike handle)",
      evidenceIds: ["evd_aaravplanted000000000001"],
      provenanceClass: "SYNTHETIC",
      basisClass: "OBSERVED",
      resolutionStatus: "unresolved",
      metadata: { accusationGateSatisfied: false },
      createdAt: AARAV_DEMO_TIMESTAMP
    }
  ],
  findings: [
    {
      id: "fnd_aaravala0000000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      findingType: "ALA_RESILIENCE",
      accountId: "acc_aaravemail00000000000001",
      title: "Personal email recovery depends on single SMS channel",
      summary:
        "Under K1 assume-leak conditions, SMS OTP recovery leaves Personal email at R1 resilience.",
      severity: "High",
      confidence: 0.85,
      freshness: 1,
      resilienceClass: "R1",
      breakTier: "K1",
      lastWall: ["SMS OTP possession"],
      oracleSensitive: false,
      evidenceIds: ["evd_aaravplanted000000000001"],
      provenanceClass: "SYNTHETIC",
      basisClass: "MODELLED",
      assumptionIds: ["dossier:telecom_metadata_class_assumed_known"],
      modelVersions: { rfm: "1.0.0", ala: "1.0.0" },
      createdAt: AARAV_DEMO_TIMESTAMP
    },
    {
      id: "fnd_aaravsoceng0000000000002",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      findingType: "SOCIAL_ENGINEERING_SURFACE",
      accountId: "acc_aaravupi0000000000000001",
      title: "Modelled APP social-engineering surface for declared UPI account",
      summary:
        "Public contact exposure + declared payment account creates a modelled social-engineering surface (not a transaction claim).",
      severity: "Medium",
      confidence: 0.7,
      freshness: 1,
      evidenceIds: ["evd_aaravplanted000000000001"],
      provenanceClass: "SYNTHETIC",
      basisClass: "MODELLED",
      assumptionIds: [],
      modelVersions: { itsl: "1.0.0" },
      createdAt: AARAV_DEMO_TIMESTAMP
    }
  ],
  incidentSignals: [
    {
      id: "sig_aaravuidai00000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      signalType: "unrecognised_uidai_authentication",
      incidentType: "IDENTITY_MISUSE_CONCERN",
      providerClass: "banking_access",
      basis: "USER_ATTESTED",
      safeSummary:
        "USER_ATTESTED incident signal (signal=unrecognised_uidai_authentication; incident_type=IDENTITY_MISUSE_CONCERN; provider_class=banking_access; occurred=last_7_days)",
      occurredAtApproximate: "last_7_days",
      recordedAt: AARAV_DEMO_TIMESTAMP,
      evidenceIds: ["evd_aaravplanted000000000001"],
      retentionExpiresAt: "2027-02-28T10:00:00.000Z"
    }
  ],
  alaRoutes: [
    {
      routeId: "route_email_sms_recovery",
      accountId: "acc_aaravemail00000000000001",
      accountLabel: "Personal email",
      providerClass: "primary_email",
      dependencyTypes: ["OTP", "recovery-channel"],
      resilienceClass: "R1",
      independentBarrierCount: 1,
      rfmVersion: "1.0.0",
      rfmStale: false,
      rfmConfidence: 0.85
    },
    {
      routeId: "route_bank_sms_recovery",
      accountId: "acc_aaravbank000000000000001",
      accountLabel: "HDFC Bank NetBanking",
      providerClass: "banking_access",
      dependencyTypes: ["OTP", "recovery-channel", "notification-channel"],
      resilienceClass: "R1",
      independentBarrierCount: 1,
      rfmVersion: "1.0.0",
      rfmStale: false,
      rfmConfidence: 0.8
    },
    {
      routeId: "route_messaging_otp",
      accountId: "acc_aaravmsg0000000000000001",
      accountLabel: "WhatsApp",
      providerClass: "messaging_app",
      dependencyTypes: ["OTP", "messaging-identity"],
      resilienceClass: "R1",
      independentBarrierCount: 1,
      rfmVersion: "1.0.0",
      rfmStale: false,
      rfmConfidence: 0.8
    },
    {
      routeId: "route_social_recovery",
      accountId: "acc_aaravsocial0000000000001",
      accountLabel: "LinkedIn",
      providerClass: "social_professional",
      dependencyTypes: ["recovery-channel"],
      resilienceClass: "R1",
      independentBarrierCount: 1,
      rfmVersion: "1.0.0",
      rfmStale: false,
      rfmConfidence: 0.75
    }
  ],
  defenceActions: [
    {
      id: "def_aarav0000000000000000001",
      workspaceId: AARAV_DEMO_WORKSPACE_ID,
      actionTemplateId: "decouple_sms_recovery_to_authenticator_or_passkey",
      status: "recommended",
      verificationLevel: "V0",
      evidenceIds: [],
      updatedAt: AARAV_DEMO_TIMESTAMP
    }
  ],
  dossierProfile: DEFAULT_DOSSIER_BASELINE_PROFILE
};
