import type {
  AnchorType,
  Connector,
  ConnectorContext,
  ConnectorObservation,
  ConnectorResult,
  TemporalPrecision
} from "@phantom/domain";
import { loadJsonFixture } from "../cassettes.js";
import { CONNECTOR_REGISTRY } from "../registry.js";

interface PlantedFixtureObservation {
  id: string;
  sourceClass: string;
  sourceUri: string;
  observedAt?: string;
  temporalPrecision?: TemporalPrecision;
  contentType?: string;
  safeToFetchAgain: boolean;
  rawText: string;
  metadata: Record<string, string | number | boolean | null>;
}

interface PlantedFixtureFile {
  fixtureId: string;
  persona: string;
  domain: string;
  observations: PlantedFixtureObservation[];
}

export class PlantedDemoConnector implements Connector {
  public readonly id = "planted_demo";
  public readonly version = CONNECTOR_REGISTRY.planted_demo!.version;
  public readonly minIntervalSeconds = CONNECTOR_REGISTRY.planted_demo!.minIntervalSeconds;
  public readonly supportedAnchorTypes: AnchorType[] = [
    ...CONNECTOR_REGISTRY.planted_demo!.supportedAnchorTypes
  ];

  public async run(context: ConnectorContext): Promise<ConnectorResult> {
    const matchingAnchors = context.anchors.filter((a) =>
      this.supportedAnchorTypes.includes(a.type)
    );
    if (matchingAnchors.length === 0) {
      return {
        status: "no_observation",
        observations: [],
        resultCount: 0,
        safeErrorCode: "UNSUPPORTED_ANCHOR"
      };
    }

    if (context.mode === "live") {
      return {
        status: "no_observation",
        observations: [],
        resultCount: 0
      };
    }

    const fixture = loadJsonFixture<PlantedFixtureFile>("planted", "aarav-demo.json");
    const retrievedAt = new Date().toISOString();

    const observations: ConnectorObservation[] = fixture.observations.map((item) => ({
      connectorId: this.id,
      sourceClass: item.sourceClass,
      sourceUri: item.sourceUri,
      observedAt: item.observedAt,
      temporalPrecision: item.temporalPrecision ?? "exact",
      retrievedAt,
      contentType: item.contentType ?? "text/plain",
      safeToFetchAgain: item.safeToFetchAgain,
      rawText: item.rawText,
      metadata: {
        ...item.metadata,
        fixtureId: fixture.fixtureId,
        persona: fixture.persona
      },
      provenanceClass: "PLANTED"
    }));

    return {
      status: observations.length > 0 ? "complete" : "no_observation",
      observations,
      resultCount: observations.length
    };
  }
}
