import type {
  AnchorType,
  Connector,
  ConnectorContext,
  ConnectorObservation,
  ConnectorResult,
  ProvenanceClass
} from "@phantom/domain";
import { loadJsonFixture } from "../cassettes.js";
import { CONNECTOR_REGISTRY } from "../registry.js";
import { SafeFetchError, safeFetchJson } from "../ssrf.js";

const SECRET_LIKE_PATTERNS: readonly RegExp[] = [
  /\b(?:ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{20,})\b/g,
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /\b(api_key|apikey|secret|password|passwd|access_token|client_secret)\s*([:=])\s*[^\s,;'"`]{4,}/gi
];

function stripSecretLikeStrings(text: string): { sanitized: string; detected: boolean } {
  let detected = false;
  let current = text;
  for (const pattern of SECRET_LIKE_PATTERNS) {
    current = current.replace(pattern, () => {
      detected = true;
      return "[SECRET-LIKE PATTERN FLAGGED AND STRIPPED]";
    });
  }
  return { sanitized: current, detected };
}

interface GithubCassetteEntry {
  anchorMatch: string;
  anchorType: "email" | "handle";
  sourceUri: string;
  observedAt: string;
  repository: string;
  authorLogin: string;
  commitMessage: string;
  snippet: string;
  hasSecretLikePattern: boolean;
}

interface GithubCassetteFile {
  connectorId: string;
  recordedAt: string;
  entries: GithubCassetteEntry[];
}

interface GithubUserSearchResponse {
  total_count: number;
  items?: Array<{
    login: string;
    html_url: string;
    type?: string;
  }>;
}

interface GithubCommitSearchResponse {
  total_count: number;
  items?: Array<{
    html_url: string;
    repository?: { full_name?: string };
    commit?: {
      message?: string;
      author?: { date?: string; name?: string };
    };
    author?: { login?: string } | null;
  }>;
}

const MAX_RESULTS_PER_ANCHOR = 10;

export class GithubPublicConnector implements Connector {
  public readonly id = "github_public";
  public readonly version = CONNECTOR_REGISTRY.github_public!.version;
  public readonly minIntervalSeconds = CONNECTOR_REGISTRY.github_public!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.github_public!.supportedAnchorTypes
  ];

  public async run(context: ConnectorContext): Promise<ConnectorResult> {
    const anchors = context.anchors.filter((a) =>
      this.supportedAnchorTypes.includes(a.type)
    );
    if (anchors.length === 0) {
      return {
        status: "no_observation",
        observations: [],
        resultCount: 0,
        safeErrorCode: "UNSUPPORTED_ANCHOR"
      };
    }

    const retrievedAt = new Date().toISOString();
    const provenanceClass: ProvenanceClass =
      context.mode === "synthetic" ? "SYNTHETIC" : "REAL";

    if (context.mode !== "live") {
      return this.runCached(anchors, retrievedAt, provenanceClass);
    }

    const observations: ConnectorObservation[] = [];
    const allowedHosts = CONNECTOR_REGISTRY.github_public!.allowedHosts;
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json"
    };
    const token = process.env["GITHUB_PUBLIC_TOKEN"];
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    try {
      for (const anchor of anchors) {
        if (anchor.type === "handle") {
          const handle = anchor.value.replace(/^@/, "");
          const url = `https://api.github.com/search/users?q=${encodeURIComponent(handle)}&per_page=${MAX_RESULTS_PER_ANCHOR}`;
          const res = await safeFetchJson<GithubUserSearchResponse>(url, {
            allowedHosts,
            headers
          });
          for (const item of res.data?.items ?? []) {
            const { sanitized, detected } = stripSecretLikeStrings(
              `GitHub public profile @${item.login} (${item.type ?? "User"})`
            );
            observations.push({
              connectorId: this.id,
              sourceClass: "code_repository",
              sourceUri: item.html_url,
              retrievedAt,
              temporalPrecision: "unknown",
              contentType: "application/json",
              safeToFetchAgain: true,
              rawText: sanitized,
              metadata: {
                authorLogin: item.login,
                matchedAnchorType: anchor.type,
                secretLikePatternDetected: detected
              },
              provenanceClass
            });
          }
        } else if (anchor.type === "email") {
          const url = `https://api.github.com/search/commits?q=${encodeURIComponent(`author-email:${anchor.value}`)}&per_page=${MAX_RESULTS_PER_ANCHOR}`;
          const res = await safeFetchJson<GithubCommitSearchResponse>(url, {
            allowedHosts,
            headers
          });
          for (const item of res.data?.items ?? []) {
            const repoName = item.repository?.full_name ?? "unknown/repo";
            const rawMessage = item.commit?.message ?? "";
            const { sanitized, detected } = stripSecretLikeStrings(
              `Public commit in ${repoName}: ${rawMessage}`
            );
            observations.push({
              connectorId: this.id,
              sourceClass: "code_repository",
              sourceUri: item.html_url,
              observedAt: item.commit?.author?.date,
              temporalPrecision: item.commit?.author?.date ? "exact" : "unknown",
              retrievedAt,
              contentType: "application/json",
              safeToFetchAgain: true,
              rawText: sanitized,
              metadata: {
                repository: repoName,
                authorLogin: item.author?.login ?? null,
                matchedAnchorType: anchor.type,
                secretLikePatternDetected: detected
              },
              provenanceClass
            });
          }
        }
      }

      return {
        status: observations.length > 0 ? "complete" : "no_observation",
        observations,
        resultCount: observations.length
      };
    } catch (err) {
      if (err instanceof SafeFetchError) {
        return {
          status: err.code === "RATE_LIMITED" || err.code === "POLICY_BLOCKED" ? "blocked" : "failed",
          observations,
          resultCount: observations.length,
          retryAfterSeconds: err.retryAfterSeconds,
          safeErrorCode: err.code
        };
      }
      return {
        status: "failed",
        observations,
        resultCount: observations.length,
        safeErrorCode: "INTERNAL_ERROR"
      };
    }
  }

  private runCached(
    anchors: ConnectorContext["anchors"],
    retrievedAt: string,
    provenanceClass: ProvenanceClass
  ): ConnectorResult {
    const cassette = loadJsonFixture<GithubCassetteFile>(
      "connector-cassettes",
      "github_public.json"
    );
    const observations: ConnectorObservation[] = [];

    for (const anchor of anchors) {
      const normalizedAnchor = anchor.value.toLowerCase();
      for (const entry of cassette.entries) {
        if (
          entry.anchorType === anchor.type &&
          entry.anchorMatch.toLowerCase() === normalizedAnchor
        ) {
          const msgCheck = stripSecretLikeStrings(entry.commitMessage);
          const snippetCheck = stripSecretLikeStrings(entry.snippet);
          const detected =
            entry.hasSecretLikePattern || msgCheck.detected || snippetCheck.detected;

          observations.push({
            connectorId: this.id,
            sourceClass: "code_repository",
            sourceUri: entry.sourceUri,
            observedAt: entry.observedAt,
            temporalPrecision: "exact",
            retrievedAt,
            contentType: "application/json",
            safeToFetchAgain: true,
            rawText: `${snippetCheck.sanitized} (Commit: ${msgCheck.sanitized})`,
            metadata: {
              repository: entry.repository,
              authorLogin: entry.authorLogin,
              matchedAnchorType: anchor.type,
              secretLikePatternDetected: detected
            },
            provenanceClass
          });
        }
      }
    }

    return {
      status: observations.length > 0 ? "complete" : "no_observation",
      observations,
      resultCount: observations.length
    };
  }
}
