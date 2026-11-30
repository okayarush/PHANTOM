import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useCorrelationIntelligence, useHypothesisFeedback, useIdentityMap } from "@/api/hooks";
import type {
  IdentityMapCertainty,
  IdentityMapCluster,
  IdentityMapNode,
  IdentityMapRelationship,
  IdentityMapResponse
} from "@/api/types";
import { useCopilot } from "@/components/copilot-context";
import { EvidenceList } from "@/components/Inspector";
import {
  Button,
  Icon,
  ProvenanceBadge,
  ProvenanceNote,
  QueryState,
  Segmented,
  TechDetails,
  TextLink
} from "@/components/ui";
import { FirstLight } from "@/components/world/FirstLight";
import { IdentityOrbit } from "@/components/world/IdentityOrbit";
import { SignalPaths, type SignalLink } from "@/components/world/SignalPaths";
import {
  anchorInfo,
  countWord,
  exposureShortTitle,
  groupBriefings,
  labelMap,
  nodeIcon,
  nodeKindWord,
  nodeShortLabel,
  hypothesisShortLabel,
  plain,
  serviceInfo,
  severityRank,
  severityWords,
  sourceName
} from "@/lib/intel";
import { describeBasis, describeCertainty, describeResilience } from "@/lib/plain-language";
import { useReduced } from "@/lib/scroll";

type KindFilter = "all" | "anchor" | "account" | "finding" | "hypothesis" | "source";
type CertFilter = "all" | "confirmed" | "plausible" | "uncertain";

const KIND_OPTIONS: Array<{ value: KindFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "anchor", label: "Identifiers" },
  { value: "account", label: "Services" },
  { value: "finding", label: "Findings" },
  { value: "hypothesis", label: "Possible matches" },
  { value: "source", label: "Sources" }
];

const CERT_OPTIONS: Array<{ value: CertFilter; label: string }> = [
  { value: "all", label: "Any certainty" },
  { value: "confirmed", label: "Evidence-backed" },
  { value: "plausible", label: "Plausible" },
  { value: "uncertain", label: "Uncertain" }
];

function matchesKind(n: IdentityMapNode, k: KindFilter) {
  if (k === "all") return true;
  if (k === "finding") return n.kind === "exposure";
  return n.kind === k;
}

function nodeTitle(n: IdentityMapNode, labels: Map<string, string>): string {
  if (n.kind === "self") return "You";
  if (n.kind === "anchor") return n.label;
  if (n.kind === "account") return nodeShortLabel(n);
  if (n.kind === "source") return nodeShortLabel(n);
  if (n.kind === "exposure") {
    const short = exposureShortTitle(n.label);
    return short !== n.label ? plain(short, labels) : plain(n.label, labels);
  }
  return hypothesisShortLabel(n.label);
}

/** Possible matches carry the raw mention text; lead with its first clause. */
function mentionTitle(label: string): string {
  const head = label.split(/\s+[—|]\s+|:\s+|\.\s+/)[0] ?? label;
  return head.length > 64 ? `${head.slice(0, 61).trimEnd()}…` : head;
}

/** Tidies engine count phrasing ("6 account(s)") without changing the facts. */
function tidy(s: string): string {
  return s
    .replace(/\btransitive /gi, "")
    .replace(/\b(\d+) critical class\(es\)/gi, (_m, n: string) => `${n} kinds of service`)
    .replace(/\b(\d+) ([a-z]+)\((?:s|es)\)/gi, (_m, n: string, w: string) => (n === "1" ? `${n} ${w}` : `${n} ${w}${w.endsWith("s") ? "es" : "s"}`))
    .replace(/^Controls /, "Can reach ");
}

function protectionOf(n: IdentityMapNode): string | undefined {
  const m = n.label.match(/— (R[0-4])$/);
  return m?.[1] ?? n.resilienceClass;
}

export function IdentityMapScreen() {
  const map = useIdentityMap();
  if (!map.isLoading && !map.error && (!map.data || map.data.nodes.length <= 1)) {
    return (
      <FirstLight
        title="Your identity map is still dark."
        body="Verify an identifier and run a scan. PHANTOM will place you at the centre and draw every connection it can support with evidence."
        primary={{ label: "Verify an identifier", to: "/app/onboarding" }}
        secondary={{ label: "Run a scan", to: "/app?scan=1" }}
      />
    );
  }
  return (
    <QueryState isLoading={map.isLoading} error={map.error} rows={3} onRetry={() => void map.refetch()}>
      {map.data ? <MapExplorer map={map.data} /> : null}
    </QueryState>
  );
}

function MapExplorer({ map }: { map: IdentityMapResponse }) {
  const [params, setParams] = useSearchParams();
  const copilot = useCopilot();
  const reduced = useReduced();
  const labels = useMemo(() => labelMap(map), [map]);
  const byId = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map.nodes]);

  const initialFilter = params.get("filter");
  const [kind, setKind] = useState<KindFilter>(
    KIND_OPTIONS.some((o) => o.value === initialFilter) ? (initialFilter as KindFilter) : initialFilter === "exposure" ? "finding" : "all"
  );
  const [cert, setCert] = useState<CertFilter>("all");
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const f = params.get("focus");
    return f && map.nodes.some((n) => n.id === f) ? f : null;
  });

  const selected = selectedId ? byId.get(selectedId) ?? null : null;

  // Keep the URL shareable, and keep PHANTOM AI looking at the same thing.
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (selectedId) next.set("focus", selectedId);
    else next.delete("focus");
    if (kind !== "all") next.set("filter", kind);
    else next.delete("filter");
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, kind]);

  useEffect(() => {
    if (selected && selected.kind !== "self") {
      copilot.setContext({ kind: "node", id: selected.id, label: nodeTitle(selected, labels) });
    } else {
      copilot.setContext({ kind: "assessment", label: "Your identity map" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const dimIds = useMemo(() => {
    const s = new Set<string>();
    for (const n of map.nodes) {
      if (n.kind === "self") continue;
      const certOk = cert === "all" || n.certainty === cert;
      if (!matchesKind(n, kind) || !certOk) s.add(n.id);
    }
    return s;
  }, [map.nodes, kind, cert]);

  const visibleCount = map.nodes.filter((n) => n.kind !== "self" && !dimIds.has(n.id)).length;
  const cov = map.coverageSummary;

  return (
    <div className="map">
      <section className={`map-stage ${selected ? "has-detail" : ""}`} aria-labelledby="map-title">
        <div className="map-field">
          <header className="map-head">
            <h1 id="map-title" className="display-s">
              Your identity, in orbit
            </h1>
            <p className="small map-sub">
              You sit at the centre. Your identifiers circle closest, the services that rely on them further out, and
              findings flare beside what they affect. Every line is a recorded connection.
            </p>
          </header>

          <div className="map-filters">
            <Segmented label="Show" value={kind} onChange={setKind} options={KIND_OPTIONS} />
            <Segmented label="Certainty" value={cert} onChange={setCert} options={CERT_OPTIONS} />
            <span className="small map-count" aria-live="polite">
              {kind === "all" && cert === "all" ? `${visibleCount} items` : `${visibleCount} of ${map.nodes.length - 1} in view`}
            </span>
          </div>

          <div className="map-orbit">
            <IdentityOrbit
              map={map}
              variant="explore"
              selectedId={selectedId}
              onSelect={setSelectedId}
              dimIds={dimIds}
              showSources
              zoom={zoom}
              ariaLabel={`Identity map: ${cov.verifiedAnchorsCount} identifiers, ${cov.declaredAccountsCount} services, ${cov.exposuresCount} findings, ${cov.candidateHypothesesCount} possible matches. Select any item to see its evidence.`}
            />
            <div className="map-zoom" role="group" aria-label="Zoom">
              <button type="button" className="icon-btn" aria-label="Zoom out" disabled={zoom <= 0.8} onClick={() => setZoom((z) => Math.max(0.8, +(z - 0.2).toFixed(1)))}>
                <Icon name="minus" />
              </button>
              <button type="button" className="map-zoom-reset" onClick={() => { setZoom(1); setSelectedId(null); }}>
                Reset
              </button>
              <button type="button" className="icon-btn" aria-label="Zoom in" disabled={zoom >= 1.8} onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.2).toFixed(1)))}>
                <Icon name="plus" />
              </button>
            </div>
          </div>

          <div className="map-legend" aria-label="Legend">
            <span>
              <i className="lg-line" /> Recorded link
            </span>
            <span>
              <i className="lg-line hot" /> Raises your exposure
            </span>
            <span>
              <i className="lg-line dash" /> Plausible
            </span>
            <span>
              <i className="lg-line dot" /> Uncertain
            </span>
          </div>
        </div>

        {/* Desktop: side column that is the index or the detail */}
        <aside className="map-side" aria-label={selected ? "Selected item" : "Everything in your map"}>
          <AnimatePresence mode="wait" initial={false}>
            {selected ? (
              <motion.div
                key={selected.id}
                className="map-side-inner"
                initial={reduced ? { opacity: 0 } : { opacity: 0, x: 16, filter: "blur(6px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              >
                <NodeDetail map={map} node={selected} labels={labels} onSelect={setSelectedId} />
              </motion.div>
            ) : (
              <motion.div key="index" className="map-side-inner" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <NodeIndex map={map} dimIds={dimIds} labels={labels} onSelect={setSelectedId} />
              </motion.div>
            )}
          </AnimatePresence>
        </aside>

        {/* Mobile: detail as a bottom sheet (portalled: ancestors may carry filters that trap position:fixed) */}
        {createPortal(
        <AnimatePresence>
          {selected && (
            <motion.div
              className="map-sheet float-glass"
              role="dialog"
              aria-label={nodeTitle(selected, labels)}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
            >
              <span className="map-sheet-grip" aria-hidden="true" />
              <NodeDetail map={map} node={selected} labels={labels} onSelect={setSelectedId} />
            </motion.div>
          )}
        </AnimatePresence>,
          document.body
        )}
      </section>

      <div className="page map-below">
        <MobileIndex map={map} dimIds={dimIds} labels={labels} onSelect={setSelectedId} />
        <Convergence map={map} labels={labels} onSelect={(id) => { setSelectedId(id); window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" }); }} />
        <Coverage map={map} />
      </div>
    </div>
  );
}

/* ---------------- Index (keyboard path through everything) ---------------- */
const GROUPS: Array<{ kinds: IdentityMapNode["kind"][]; title: string }> = [
  { kinds: ["anchor"], title: "Your identifiers" },
  { kinds: ["account"], title: "Services you use" },
  { kinds: ["exposure"], title: "What PHANTOM found" },
  { kinds: ["hypothesis"], title: "Possible matches to review" },
  { kinds: ["source"], title: "Places PHANTOM checked" }
];

function NodeIndex({
  map,
  dimIds,
  labels,
  onSelect
}: {
  map: IdentityMapResponse;
  dimIds: Set<string>;
  labels: Map<string, string>;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="map-index">
      <p className="small">Select anything in the orbit, or pick it here.</p>
      {GROUPS.map((g) => {
        const items = map.nodes
          .filter((n) => g.kinds.includes(n.kind) && !dimIds.has(n.id))
          .sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
        if (!items.length) return null;
        return (
          <section key={g.title} className="map-index-group">
            <h2 className="label">
              {g.title} <span className="num">{items.length}</span>
            </h2>
            <ul role="list">
              {items.map((n) => {
                const sev = n.kind === "exposure" ? severityWords(n.severity) : null;
                return (
                  <li key={n.id}>
                    <button type="button" className="map-index-row" onClick={() => onSelect(n.id)}>
                      <span className={`map-index-icon k-${n.kind} ${sev ? `tone-${sev.tone}` : ""}`}>
                        <Icon name={nodeIcon(n)} />
                      </span>
                      <span className={`map-index-name ${n.kind === "anchor" ? "value" : ""}`}>{nodeTitle(n, labels)}</span>
                      <Icon name="chevron" className="map-index-go" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function MobileIndex(props: { map: IdentityMapResponse; dimIds: Set<string>; labels: Map<string, string>; onSelect: (id: string) => void }) {
  return (
    <section className="map-mobile-index" aria-label="Everything in your map">
      <NodeIndex {...props} />
    </section>
  );
}

/* ---------------- Detail ---------------- */
function relationWords(r: IdentityMapRelationship, outgoing: boolean): string {
  const k = r.kind.toLowerCase();
  if (k === "verified_anchor") return outgoing ? "Your verified identifier" : "Verified as yours";
  if (k === "recovery_dependency")
    return outgoing
      ? r.label === "Recovery link"
        ? "Can recover this account"
        : "Receives its sign-in codes"
      : r.label === "Recovery link"
        ? "Recovered through this"
        : "Sends its sign-in codes here";
  if (k === "account_exposure") return outgoing ? "Affected by this finding" : "Affects this service";
  if (k === "observed_in_source") return outgoing ? "Seen in" : "Source of";
  if (k === "candidate_discovery") return outgoing ? "Possible mention" : "Possibly mentions";
  if (k.includes("dependency") || k.includes("relationship")) return "Exposure combines";
  return r.label;
}

function NodeDetail({
  map,
  node,
  labels,
  onSelect
}: {
  map: IdentityMapResponse;
  node: IdentityMapNode;
  labels: Map<string, string>;
  onSelect: (id: string | null) => void;
}) {
  const copilot = useCopilot();
  const feedback = useHypothesisFeedback();
  const [sent, setSent] = useState<string | null>(null);
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const title = nodeTitle(node, labels);
  const cert = describeCertainty(node.certainty);
  const protection = protectionOf(node);
  const prot = protection ? describeResilience(protection) : null;
  const sev = node.kind === "exposure" ? severityWords(node.severity) : null;

  // Connections, deduped per neighbour (the engine may return the same pair under two kinds).
  const conns = new Map<string, { other: IdentityMapNode; words: string[]; amplifies: boolean; certainty: IdentityMapCertainty }>();
  for (const r of map.relationships) {
    if (r.from !== node.id && r.to !== node.id) continue;
    const otherId = r.from === node.id ? r.to : r.from;
    const other = byId.get(otherId);
    if (!other) continue;
    const c = conns.get(otherId) ?? { other, words: [], amplifies: false, certainty: r.certainty };
    const w = relationWords(r, r.from === node.id);
    if (!c.words.includes(w)) c.words.push(w);
    if (c.words.length > 1) c.words = c.words.filter((x) => x !== "Exposure combines");
    c.amplifies = c.amplifies || r.amplifiesRisk;
    conns.set(otherId, c);
  }
  const connections = [...conns.values()].sort((a, b) => Number(b.amplifies) - Number(a.amplifies));

  const why =
    node.kind === "self"
      ? `${countWord(map.coverageSummary.verifiedAnchorsCount)} verified identifiers and ${countWord(map.coverageSummary.declaredAccountsCount)} services orbit you. Select any of them to see how they connect.`
      : tidy(plain(node.whyItMatters, labels));

  return (
    <div className="map-detail">
      <div className="map-detail-top">
        <button type="button" className="link map-back" onClick={() => onSelect(null)}>
          <Icon name="arrow-left" />
          <span>Everything</span>
        </button>
        <button type="button" className="icon-btn map-close" aria-label="Close details" onClick={() => onSelect(null)}>
          <Icon name="x" />
        </button>
      </div>

      <div className="map-detail-head">
        <span className={`map-detail-icon k-${node.kind} ${sev ? `tone-${sev.tone}` : ""}`}>
          <Icon name={nodeIcon(node)} />
        </span>
        <h2 className={`title ${node.kind === "anchor" ? "value map-detail-value" : ""}`}>{title}</h2>
        <p className="small">
          {node.kind === "account" ? `A service you use · ${serviceInfo(node.subKind).noun}` : node.kind === "anchor" ? `Your ${anchorInfo(node.subKind).noun}` : nodeKindWord(node)}
          {sev && <span className={`tone-${sev.tone}`}> · {sev.label}</span>}
        </p>
      </div>

      {node.kind === "hypothesis" && mentionTitle(node.label) !== node.label && (
        <blockquote className="map-quote">{node.label}</blockquote>
      )}

      {why && <p className="body map-why">{why}</p>}

      <dl className="map-facts">
        <div>
          <dt>How certain PHANTOM is</dt>
          <dd>
            <strong>{cert.label}</strong>
            <span>{cert.detail}</span>
          </dd>
        </div>
        {prot && (
          <div>
            <dt>Protection</dt>
            <dd>
              <strong className={prot.needsAttention ? "signal-text" : ""}>{prot.label}</strong>
              <span>{prot.summary}</span>
            </dd>
          </div>
        )}
        {node.kind !== "self" && (
          <div>
            <dt>Where this comes from</dt>
            <dd>
              <span className="map-prov">
                <ProvenanceBadge provenance={node.provenanceClass} />
                <span>{describeBasis(node.basisClass)}</span>
              </span>
            </dd>
          </div>
        )}
      </dl>

      {node.kind === "hypothesis" && (
        <div className="map-feedback">
          <h3 className="title-s">Is this you?</h3>
          <p className="small">
            Your answer only changes how PHANTOM treats this mention. A “not me” is remembered across future scans.
          </p>
          <div className="map-feedback-row" role="group" aria-label="Is this you?">
            {(
              [
                ["confirm", "This is me"],
                ["uncertain", "Not sure"],
                ["reject_not_me", "Not me"]
              ] as const
            ).map(([d, l]) => (
              <Button
                key={d}
                size="sm"
                variant={d === "confirm" ? "light" : "ghost"}
                disabled={feedback.isPending}
                onClick={() =>
                  feedback.mutate(
                    { id: node.id, decision: d },
                    { onSuccess: () => setSent(l) }
                  )
                }
              >
                {l}
              </Button>
            ))}
          </div>
          {feedback.isPending && <p className="small" role="status">Saving your answer…</p>}
          {sent && !feedback.isPending && !feedback.isError && (
            <p className="small map-saved" role="status">
              <Icon name="check" /> Saved: “{sent}”. Your map updates on the next refresh.
            </p>
          )}
          {feedback.isError && (
            <p className="small signal-text" role="alert">
              That answer didn't save. Try again.
            </p>
          )}
        </div>
      )}

      {connections.length > 0 && (
        <section className="map-conns">
          <h3 className="label">Connected to</h3>
          <ul role="list">
            {connections.map((c) => (
              <li key={c.other.id}>
                <button type="button" className="map-conn" onClick={() => onSelect(c.other.id)}>
                  <span className={`map-conn-line ${c.amplifies ? "hot" : ""} ${c.certainty !== "confirmed" ? "soft" : ""}`} aria-hidden="true" />
                  <span className="map-conn-text">
                    <span className="map-conn-name">{c.other.kind === "self" ? "You" : nodeTitle(c.other, labels)}</span>
                    <span className="map-conn-how">
                      {c.words.join(" · ")}
                      {c.amplifies && <span className="signal-text"> · raises exposure</span>}
                    </span>
                  </span>
                  <Icon name="arrow" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {node.kind !== "self" && (
        <section className="map-evidence">
          <h3 className="label">Supporting evidence</h3>
          <EvidenceList ids={node.evidenceIds} />
        </section>
      )}

      <div className="map-detail-actions">
        <Button
          variant="primary"
          icon="sparkle"
          onClick={() => copilot.openWithContext({ kind: node.kind === "self" ? "assessment" : "node", id: node.kind === "self" ? undefined : node.id, label: title })}
        >
          Ask PHANTOM AI about this
        </Button>
      </div>

      {node.kind !== "self" && (
        <TechDetails
          rows={[
            ["Record", node.id],
            ["Kind", `${node.kind} / ${node.subKind}`],
            ["Engine label", node.label],
            ["Certainty", node.certainty],
            ...(node.confidence !== undefined ? ([["Confidence", node.confidence.toFixed(2)]] as Array<[string, string]>) : []),
            ...(node.resolutionTier ? ([["Resolution tier", node.resolutionTier]] as Array<[string, string]>) : []),
            ...(protection ? ([["Resilience class", protection]] as Array<[string, string]>) : []),
            ["Basis", node.basisClass],
            ["Provenance", node.provenanceClass],
            ...Object.entries(node.technicalMeta ?? {})
              .filter(([, v]) => v !== undefined && v !== "")
              .slice(0, 8)
              .map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)] as [string, string])
          ]}
        />
      )}
    </div>
  );
}

/* ---------------- How separate discoveries combine ---------------- */
interface ClusterGroup {
  key: string;
  root?: IdentityMapNode;
  members: IdentityMapNode[];
  clusters: IdentityMapCluster[];
  severity: string;
  uses: string[];
}

function groupClusters(map: IdentityMapResponse): ClusterGroup[] {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const out = new Map<string, ClusterGroup>();
  for (const c of map.convergenceClusters) {
    const nodes = c.nodeIds.map((id) => byId.get(id)).filter((n): n is IdentityMapNode => !!n);
    const root = nodes.find((n) => n.kind === "anchor");
    const key = root ? root.id : c.id;
    const g = out.get(key) ?? { key, root, members: [], clusters: [], severity: c.severity, uses: [] };
    for (const n of nodes) if (n !== root && !g.members.some((m) => m.id === n.id)) g.members.push(n);
    g.clusters.push(c);
    if (severityRank(c.severity) > severityRank(g.severity)) g.severity = c.severity;
    // What the dependency is used for, as stated by the engine, e.g. "(OTP, recovery-channel)".
    const m = (c.whyCombinedMatters || c.summary).match(/\(((?:OTP|[a-z]+-[a-z]+)(?:,\s*[A-Za-z-]+)*)\)/);
    if (m?.[1]) {
      for (const u of m[1].split(/,\s*/).filter((x) => !x.includes("_"))) {
        const w = u
          .replace(/^OTP$/i, "one-time codes")
          .replace(/recovery-channel/i, "account recovery")
          .replace(/notification-channel/i, "alerts")
          .replace(/device-binding/i, "device binding")
          .replace(/messaging-identity/i, "messaging identity");
        if (!g.uses.includes(w)) g.uses.push(w);
      }
    }
    out.set(key, g);
  }
  return [...out.values()].sort((a, b) => severityRank(b.severity) - severityRank(a.severity) || b.members.length - a.members.length);
}

function Convergence({ map, labels, onSelect }: { map: IdentityMapResponse; labels: Map<string, string>; onSelect: (id: string) => void }) {
  const corr = useCorrelationIntelligence();
  const groups = useMemo(() => groupClusters(map), [map]);
  const briefingGroups = useMemo(() => groupBriefings(corr.data?.briefings ?? [], map), [corr.data, map]);
  if (!groups.length) return null;
  return (
    <section className="band map-combine" aria-labelledby="map-combine-title">
      <div className="band-head-row">
        <div className="band-head">
          <h2 id="map-combine-title" className="display-s">
            How separate discoveries combine
          </h2>
          <p className="body">
            Each link on its own is ordinary. When several meet at the same identifier, losing that one thing reaches all of
            them together.
          </p>
        </div>
        <TextLink to="/app/correlation">Full correlation briefing</TextLink>
      </div>
      <ol className="combine-list" role="list">
        {groups.map((g) => (
          <CombineRow
            key={g.key}
            g={g}
            labels={labels}
            consequences={briefingGroups.find((b) => g.root && b.root?.id === g.root.id)?.members[0]?.stages.potentialConsequences ?? []}
            onSelect={onSelect}
          />
        ))}
      </ol>
    </section>
  );
}

function CombineRow({
  g,
  labels,
  consequences,
  onSelect
}: {
  g: ClusterGroup;
  labels: Map<string, string>;
  consequences: string[];
  onSelect: (id: string) => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const hot = severityRank(g.severity) >= 3 || g.clusters.length > 1;
  const inputs = [...(g.root ? [g.root] : []), ...g.members];
  const outKey = `out-${g.key}`;
  const links: SignalLink[] = inputs.map((n) => ({
    from: `in-${g.key}-${n.id}`,
    to: outKey,
    hot,
    active: hover === n.id,
    muted: !!hover && hover !== n.id
  }));
  const noun = g.root ? anchorInfo(g.root.subKind).noun : "item";
  const title =
    g.root && g.members.length > 1
      ? `Your ${noun} connects ${countWord(g.members.length)} services`
      : g.root && g.members[0]
        ? `Your ${noun} unlocks your ${nodeShortLabel(g.members[0])}`
        : plain(g.clusters[0]?.title, labels);
  const sev = severityWords(g.severity);

  return (
    <li className="combine-row" ref={ref}>
      <SignalPaths containerRef={ref} links={links} />
      <ul className="combine-inputs" role="list">
        {inputs.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              className={`combine-in k-${n.kind}`}
              data-sp={`in-${g.key}-${n.id}`}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(n.id)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect(n.id)}
            >
              <Icon name={nodeIcon(n)} />
              <span className={n.kind === "anchor" ? "value" : ""}>{n.kind === "anchor" ? n.label : nodeShortLabel(n)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className={`combine-out ${hot ? "is-hot" : ""}`} data-sp={outKey}>
        <p className={`combine-sev tone-${sev.tone}`}>{sev.label}</p>
        <h3 className="title">{title}</h3>
        {g.uses.length > 0 && (
          <p className="small">
            They rely on it for {g.uses.join(", ")}.
          </p>
        )}
        {consequences.length > 0 && (
          <ul className="combine-cons" role="list">
            {consequences.slice(0, 2).map((c) => (
              <li key={c}>{plain(c, labels)}</li>
            ))}
          </ul>
        )}
        <ProvenanceNote provenance={g.clusters[0]?.provenanceClass ?? null}>worked out from the identifiers and services you declared</ProvenanceNote>
      </div>
    </li>
  );
}

/* ---------------- Coverage ---------------- */
function Coverage({ map }: { map: IdentityMapResponse }) {
  const c = map.coverageSummary;
  return (
    <section className="band map-coverage" aria-labelledby="map-cov-title">
      <h2 id="map-cov-title" className="display-s">
        What was checked, and what stays unknown
      </h2>
      <div className="map-cov-cols">
        <p className="body">
          PHANTOM looked in{" "}
          <strong>{c.checkedSources.length ? c.checkedSources.map(sourceName).join(", ") : "no sources yet"}</strong>.
          {c.uncheckedCount > 0 && ` ${countWord(c.uncheckedCount)} more sources weren't checked this time.`}
        </p>
        <p className="body">
          {c.unsupportedCount > 0
            ? `${countWord(c.unsupportedCount)} kinds of private systems, like your mobile operator, bank, devices and identity services, are outside what PHANTOM can see. It never probes them.`
            : "PHANTOM never probes private telecom, banking or device systems."}{" "}
          Finding nothing in a checked place doesn't prove nothing is out there.
        </p>
      </div>
      <ProvenanceNote provenance={c.weakestProvenance}>the weakest source behind anything on this map</ProvenanceNote>
    </section>
  );
}
