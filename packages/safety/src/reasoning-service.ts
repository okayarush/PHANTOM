import { redactInMemory } from "@phantom/evidence";
import { validateDefensiveOutput } from "./guardrail.js";
import {
  isLlmEnabled,
  LlmExplanationResponseSchema,
  NoopLlmAdapter,
  validateClaimSpansGroundedInInput,
  wrapUntrustedSourceForLlm,
  type LlmAdapter,
  type LlmExplanationResponse,
  type LlmSpanClaim
} from "./llm-adapter.js";

export type LlmProviderFormat = "openai_compatible" | "gemini" | "xai_responses";

export interface HttpJsonLlmAdapterConfig {
  endpointUrl: string;
  apiKey?: string;
  modelId: string;
  providerFormat: LlmProviderFormat;
  enabled?: boolean;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Model-agnostic HTTP JSON LLM adapter supporting OpenAI-compatible and Gemini endpoints.
 * Disabled unless explicitly enabled (PHANTOM_LLM_ENABLED === "true").
 */
export class HttpJsonLlmAdapter implements LlmAdapter {
  public readonly enabled: boolean;
  public readonly modelId: string;
  private readonly endpointUrl: string;
  private readonly apiKey?: string;
  private readonly providerFormat: LlmProviderFormat;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(config: HttpJsonLlmAdapterConfig) {
    this.enabled = config.enabled ?? isLlmEnabled();
    this.modelId = config.modelId;
    this.endpointUrl = config.endpointUrl;
    this.apiKey = config.apiKey;
    this.providerFormat = config.providerFormat;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchFn = config.fetchFn ?? globalThis.fetch;
  }

  async generateStructuredExplanation(input: {
    prompt: string;
    untrustedSourceText: string;
  }): Promise<LlmExplanationResponse | null> {
    if (!this.enabled) {
      return null;
    }

    const wrappedSource = wrapUntrustedSourceForLlm(input.untrustedSourceText);
    const systemInstruction = [
      "You are a defensive security explanation formatter.",
      "Rewrite ONLY the provided deterministic facts for clarity.",
      "Do NOT invent facts, scores, sources, or attack steps.",
      "Return strict JSON matching { \"summary\": string, \"claims\": [{ \"claimText\": string, \"sourceSpan\": string }] }."
    ].join(" ");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        "content-type": "application/json"
      };
      if (this.apiKey) {
        if (this.providerFormat === "openai_compatible" || this.providerFormat === "xai_responses") {
          headers["authorization"] = `Bearer ${this.apiKey}`;
        } else {
          headers["x-goog-api-key"] = this.apiKey;
        }
      }

      const body =
        this.providerFormat === "xai_responses"
          ? JSON.stringify({
              model: this.modelId,
              temperature: 0,
              instructions: systemInstruction,
              input: `${input.prompt}\n\n${wrappedSource}`,
              text: { format: { type: "json_object" } }
            })
          : this.providerFormat === "openai_compatible"
            ? JSON.stringify({
                model: this.modelId,
                temperature: 0,
                response_format: { type: "json_object" },
                messages: [
                  { role: "system", content: systemInstruction },
                  { role: "user", content: `${input.prompt}\n\n${wrappedSource}` }
                ]
              })
            : JSON.stringify({
                systemInstruction: { parts: [{ text: systemInstruction }] },
                contents: [
                  {
                    role: "user",
                    parts: [{ text: `${input.prompt}\n\n${wrappedSource}` }]
                  }
                ],
                generationConfig: {
                  temperature: 0,
                  responseMimeType: "application/json"
                }
              });

      const response = await this.fetchFn(this.endpointUrl, {
        method: "POST",
        headers,
        body,
        signal: controller.signal
      });

      if (!response.ok) {
        return null;
      }

      const payload = (await response.json()) as Record<string, unknown>;
      const rawContent = extractProviderJsonText(payload, this.providerFormat);
      if (!rawContent) {
        return null;
      }

      const parsedJson: unknown = JSON.parse(rawContent);
      const validated = LlmExplanationResponseSchema.safeParse(parsedJson);
      return validated.success ? validated.data : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

function extractProviderJsonText(
  payload: Record<string, unknown>,
  format: LlmProviderFormat
): string | null {
  if (format === "xai_responses") {
    const outputText = payload["output_text"];
    if (typeof outputText === "string" && outputText.trim().length > 0) {
      return outputText;
    }
    const output = payload["output"];
    if (!Array.isArray(output)) return null;
    for (const item of output) {
      const content = (item as Record<string, unknown> | undefined)?.["content"];
      if (!Array.isArray(content)) continue;
      for (const part of content) {
        const record = part as Record<string, unknown> | undefined;
        const text = record?.["text"];
        if (typeof text === "string" && text.trim().length > 0) {
          return text;
        }
      }
    }
    return null;
  }

  if (format === "openai_compatible") {
    const choices = payload["choices"];
    if (!Array.isArray(choices) || choices.length === 0) return null;
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first?.["message"] as Record<string, unknown> | undefined;
    const content = message?.["content"];
    return typeof content === "string" && content.trim().length > 0 ? content : null;
  }

  const candidates = payload["candidates"];
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const first = candidates[0] as Record<string, unknown> | undefined;
  const content = first?.["content"] as Record<string, unknown> | undefined;
  const parts = content?.["parts"];
  if (!Array.isArray(parts) || parts.length === 0) return null;
  const part0 = parts[0] as Record<string, unknown> | undefined;
  const text = part0?.["text"];
  return typeof text === "string" && text.trim().length > 0 ? text : null;
}

/**
 * Creates an LlmAdapter from environment variables.
 * Returns NoopLlmAdapter by default unless PHANTOM_LLM_ENABLED === "true"
 * and endpoint + model configuration are present.
 */
export function createLlmAdapterFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetchFn: typeof fetch = globalThis.fetch
): LlmAdapter {
  if (!isLlmEnabled(env)) {
    return new NoopLlmAdapter();
  }

  const endpointUrl = env["PHANTOM_LLM_ENDPOINT"]?.trim();
  const modelId = env["PHANTOM_LLM_MODEL"]?.trim();
  if (!endpointUrl || !modelId) {
    return new NoopLlmAdapter();
  }

  const rawProvider = env["PHANTOM_LLM_PROVIDER"]?.trim();
  const providerFormat: LlmProviderFormat =
    rawProvider === "gemini"
      ? "gemini"
      : rawProvider === "xai_responses" || rawProvider === "xai"
        ? "xai_responses"
        : "openai_compatible";

  return new HttpJsonLlmAdapter({
    endpointUrl,
    apiKey: env["PHANTOM_LLM_API_KEY"]?.trim(),
    modelId,
    providerFormat,
    enabled: true,
    fetchFn
  });
}

export interface DefensiveFactBundle {
  title: string;
  summary: string;
  evidenceIds: readonly string[];
  safeExcerpts: readonly string[];
  assumptions: readonly string[];
  modelVersions: Record<string, string>;
  resilienceClass?: string;
  applicabilityState?: string;
  recommendedControlTitles: readonly string[];
}

export interface ReasoningExplanation {
  mode: "deterministic_template" | "llm_rewritten";
  modelId: string;
  summary: string;
  groundedClaims: LlmSpanClaim[];
  fallbackReason?: string;
}

function buildDeterministicTemplate(bundle: DefensiveFactBundle): string {
  const parts: string[] = [`${bundle.title}: ${bundle.summary}`];
  if (bundle.resilienceClass) {
    parts.push(`Resilience class: ${bundle.resilienceClass}.`);
  }
  if (bundle.applicabilityState) {
    parts.push(`Applicability state: ${bundle.applicabilityState}.`);
  }
  if (bundle.evidenceIds.length > 0) {
    parts.push(`Supporting evidence references: ${bundle.evidenceIds.join(", ")}.`);
  }
  if (bundle.assumptions.length > 0) {
    parts.push(`Assumptions: ${bundle.assumptions.join("; ")}.`);
  }
  if (bundle.recommendedControlTitles.length > 0) {
    parts.push(`Defensive actions: ${bundle.recommendedControlTitles.join("; ")}.`);
  }
  return parts.join(" ");
}

/**
 * §19.5 Defensive reasoning service.
 * Uses deterministic templates by default; when an LLM adapter is enabled,
 * enforces schema validation, span grounding (AT-051), defensive output
 * guardrail (N5/N7/N15), and PII redaction before accepting any rewrite.
 */
export class DefensiveReasoningService {
  constructor(private readonly adapter: LlmAdapter = new NoopLlmAdapter()) {}

  async explain(bundle: DefensiveFactBundle): Promise<ReasoningExplanation> {
    const templateSummary = buildDeterministicTemplate(bundle);

    if (!this.adapter.enabled) {
      return {
        mode: "deterministic_template",
        modelId: this.adapter.modelId,
        summary: templateSummary,
        groundedClaims: []
      };
    }

    const groundedSourceText = [
      bundle.title,
      bundle.summary,
      ...bundle.safeExcerpts,
      ...bundle.assumptions,
      ...bundle.recommendedControlTitles
    ].join("\n");

    const prompt = [
      "Summarize the defensive posture finding from the approved fact bundle.",
      `Evidence IDs: ${bundle.evidenceIds.join(", ") || "none"}.`,
      `Model versions: ${JSON.stringify(bundle.modelVersions)}.`
    ].join(" ");

    const llmResult = await this.adapter.generateStructuredExplanation({
      prompt,
      untrustedSourceText: groundedSourceText
    });

    if (!llmResult) {
      return {
        mode: "deterministic_template",
        modelId: this.adapter.modelId,
        summary: templateSummary,
        groundedClaims: [],
        fallbackReason: "llm_unavailable_or_invalid_schema"
      };
    }

    const spanCheck = validateClaimSpansGroundedInInput(llmResult.claims, groundedSourceText);
    if (!spanCheck.valid) {
      return {
        mode: "deterministic_template",
        modelId: this.adapter.modelId,
        summary: templateSummary,
        groundedClaims: [],
        fallbackReason: "ungrounded_claim_span"
      };
    }

    const combinedOutput = [
      llmResult.summary,
      ...llmResult.claims.map((c) => c.claimText)
    ].join(" ");

    const guardrailCheck = validateDefensiveOutput(combinedOutput);
    if (!guardrailCheck.allowed) {
      return {
        mode: "deterministic_template",
        modelId: this.adapter.modelId,
        summary: templateSummary,
        groundedClaims: [],
        fallbackReason: "defensive_guardrail_blocked"
      };
    }

    const piiCheck = redactInMemory(combinedOutput);
    if (piiCheck.rejected || piiCheck.redactionApplied) {
      return {
        mode: "deterministic_template",
        modelId: this.adapter.modelId,
        summary: templateSummary,
        groundedClaims: [],
        fallbackReason: "pii_detected_in_output"
      };
    }

    return {
      mode: "llm_rewritten",
      modelId: this.adapter.modelId,
      summary: llmResult.summary,
      groundedClaims: llmResult.claims
    };
  }
}
