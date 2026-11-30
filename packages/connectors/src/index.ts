import type { Connector } from "@phantom/domain";
import { ArchiveCdxConnector } from "./adapters/archive-cdx.js";
import { CrtShRdapConnector } from "./adapters/crtsh-rdap.js";
import { DnsSecurityPostureConnector } from "./adapters/dns-security-posture.js";
import { GithubPublicConnector } from "./adapters/github-public.js";
import { HibpEmailConnector } from "./adapters/hibp-email.js";
import { OfficialIndiaAdvisoriesConnector } from "./adapters/official-india-advisories.js";
import { PlantedDemoConnector } from "./adapters/planted-demo.js";
import { PublicDocumentIndexConnector } from "./adapters/public-document-index.js";
import { SyntheticDossierConnector } from "./adapters/synthetic-dossier.js";

export * from "./registry.js";
export * from "./ssrf.js";
export * from "./cassettes.js";
export * from "./reliability.js";
export * from "./adapters/planted-demo.js";
export * from "./adapters/synthetic-dossier.js";
export * from "./adapters/github-public.js";
export * from "./adapters/crtsh-rdap.js";
export * from "./adapters/archive-cdx.js";
export * from "./adapters/hibp-email.js";
export * from "./adapters/dns-security-posture.js";
export * from "./adapters/public-document-index.js";
export * from "./adapters/official-india-advisories.js";

export function getAllP0Connectors(): Connector[] {
  return [
    new PlantedDemoConnector(),
    new SyntheticDossierConnector(),
    new GithubPublicConnector(),
    new CrtShRdapConnector(),
    new ArchiveCdxConnector(),
    new HibpEmailConnector(),
    new DnsSecurityPostureConnector(),
    new PublicDocumentIndexConnector(),
    new OfficialIndiaAdvisoriesConnector()
  ];
}

export function createConnectorMap(): Map<string, Connector> {
  const map = new Map<string, Connector>();
  for (const connector of getAllP0Connectors()) {
    map.set(connector.id, connector);
  }
  return map;
}
