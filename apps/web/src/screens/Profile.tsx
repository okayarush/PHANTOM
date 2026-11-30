import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/api/auth";
import { ApiError, V1, del } from "@/api/client";
import {
  useAnchors,
  useArchiveReportToS3,
  useAwsReports,
  useAwsStatus,
  useCloudWatchLogs,
  useConsent,
  useEmitCloudWatchEvent,
  useRetrieveS3Report,
  useSaveConsent,
  useSchedule,
  useWithdrawConsent
} from "@/api/hooks";
import { Button, Icon, StatePanel, Switch, TechDetails } from "@/components/ui";
import { countWord, sourceName } from "@/lib/intel";
import { shortDate } from "@/lib/format";
import { AccountManager, AnchorManager, connectorName } from "./IdentityControls";

const SECTIONS = [
  { id: "permission", label: "Permission" },
  { id: "identifiers", label: "Identifiers" },
  { id: "services", label: "Services" },
  { id: "aws", label: "AWS services" },
  { id: "cadence", label: "Scan cadence" },
  { id: "delete", label: "Delete workspace" }
];

export function ProfileScreen() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const consent = useConsent();
  const saveConsent = useSaveConsent();
  const withdraw = useWithdrawConsent();
  const anchors = useAnchors();
  const schedule = useSchedule();
  const [probeAws, setProbeAws] = useState(false);
  const awsStatus = useAwsStatus(probeAws);
  const awsCfg = awsStatus.data;
  const s3Reports = useAwsReports(Boolean(awsCfg?.s3.configured));
  const archiveS3 = useArchiveReportToS3();
  const retrieveS3 = useRetrieveS3Report();
  const emitCw = useEmitCloudWatchEvent();
  const cwLogs = useCloudWatchLogs(Boolean(awsCfg?.cloudwatch.configured));
  const [deleteText, setDeleteText] = useState("");
  const [err, setErr] = useState<unknown>(null);

  const c = consent.data;
  const hosted = c?.scopeJson.allowHostedLlmReasoning === true;
  const verifiedCount = (anchors.data ?? []).filter((a) => a.status === "verified").length;

  const toggleHosted = () => {
    if (!c) return;
    saveConsent.mutate({
      scopeVersion: c.scopeVersion,
      policyVersion: c.policyVersion,
      anchorIds: c.scopeJson.allowedAnchorIds,
      connectorIds: c.scopeJson.allowedConnectorIds,
      allowSynthetic: c.scopeJson.allowSyntheticDemo,
      allowHostedLlmReasoning: !hosted
    });
  };

  const deleteWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await del(`${V1}/me/workspace`, { confirm: "DELETE_MY_WORKSPACE" });
      await signOut();
      navigate("/");
    } catch (error) {
      setErr(error);
    }
  };

  return (
    <div className="page prof">
      <header className="prof-head">
        <div>
          <h1 className="display-m">Your profile & privacy</h1>
          <p className="lede">What PHANTOM is allowed to do, what it watches over, and how to take it all back.</p>
        </div>
        <div className="ov-actions">
          <Button variant="ghost" to="/app/onboarding">
            Guided setup
          </Button>
          <Button
            variant="quiet"
            icon="signout"
            onClick={async () => {
              await signOut();
              navigate("/");
            }}
          >
            Sign out
          </Button>
        </div>
      </header>

      <div className="prof-layout">
        <nav className="prof-toc" aria-label="Profile sections">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.label}
            </a>
          ))}
        </nav>

        <div className="prof-sections">
          {err ? (
            <StatePanel kind="error" title="That change didn't save" body={err instanceof ApiError ? err.message : "Try again in a moment."} error={err} />
          ) : null}

          <section id="permission" className="prof-sec" aria-labelledby="perm-title">
            <h2 id="perm-title" className="title">
              Permission to scan
            </h2>
            {consent.isLoading ? (
              <p className="small">Loading…</p>
            ) : c ? (
              <>
                <p className="prof-state">
                  <span className="prof-dot is-on" aria-hidden="true" />
                  <span>
                    <strong>Active since {shortDate(c.acceptedAt)}.</strong> PHANTOM may check{" "}
                    {countWord(c.scopeJson.allowedConnectorIds.length)} {c.scopeJson.allowedConnectorIds.length === 1 ? "source" : "sources"} for{" "}
                    {countWord(c.scopeJson.allowedAnchorIds.length)} of your identifiers
                    {c.scopeJson.allowSyntheticDemo ? ", including demo sources" : ""}.
                  </span>
                </p>
                <div className="prof-toggle">
                  <div>
                    <p className="title-s">Let hosted AI explain your evidence</p>
                    <p className="small">
                      When on, PHANTOM AI may send the selected evidence summary and your question to the configured model
                      provider. Transcripts are never saved. When off, answers come only from PHANTOM's own engine.
                    </p>
                  </div>
                  <Switch checked={hosted} onChange={toggleHosted} disabled={saveConsent.isPending} label="Allow hosted AI explanations" />
                </div>
                {saveConsent.isError && <p className="small tone-signal">Couldn't save that setting. Try again.</p>}
                <div className="ov-actions">
                  <Button variant="risk" size="sm" disabled={withdraw.isPending} onClick={() => withdraw.mutate()}>
                    {withdraw.isPending ? "Withdrawing…" : "Withdraw permission"}
                  </Button>
                  <span className="small">Scans stop immediately. Your data stays until you delete the workspace.</span>
                </div>
                <TechDetails
                  rows={[
                    ["Consent record", c.id],
                    ["Scope version", c.scopeVersion],
                    ["Policy version", c.policyVersion],
                    ["Sources", c.scopeJson.allowedConnectorIds.map((id) => connectorName(id, sourceName)).join(", ") || "none"]
                  ]}
                />
              </>
            ) : (
              <p className="prof-state">
                <span className="prof-dot" aria-hidden="true" />
                <span>
                  <strong>No active permission.</strong> PHANTOM won't scan anything until you grant it.{" "}
                  <Button variant="quiet" to="/app/onboarding">
                    Grant permission
                  </Button>
                </span>
              </p>
            )}
          </section>

          <section id="identifiers" className="prof-sec" aria-labelledby="id-title">
            <h2 id="id-title" className="title">
              Your identifiers
            </h2>
            <p className="small">
              {countWord(verifiedCount).replace(/^./, (x) => x.toUpperCase())} verified. Only verified identifiers can be scanned.
            </p>
            <AnchorManager compact />
          </section>

          <section id="services" className="prof-sec" aria-labelledby="svc-title">
            <h2 id="svc-title" className="title">
              Services you rely on
            </h2>
            <p className="small">These shape the connections and recovery chains PHANTOM analyses.</p>
            <AccountManager />
          </section>

          <section id="aws" className="prof-sec" aria-labelledby="aws-title">
            <h2 id="aws-title" className="title">
              AWS cloud integrations
            </h2>
            <p className="small">
              Encrypted report archiving (Amazon S3), structured telemetry (Amazon CloudWatch Logs), and optional Copilot reasoning (Amazon Bedrock). All personal identifiers are redacted before export (N2/N10).
            </p>
            {awsStatus.isLoading ? (
              <p className="small">Checking AWS integration configuration…</p>
            ) : awsCfg ? (
              <div className="prof-aws">
                <div className="ov-actions">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setProbeAws(true);
                      void awsStatus.refetch();
                    }}
                    disabled={awsStatus.isFetching}
                  >
                    {awsStatus.isFetching ? "Verifying AWS…" : "Verify AWS connection"}
                  </Button>
                  <span className="small mono">
                    Region: {awsCfg.region} · IAM:{" "}
                    {awsCfg.identity.verified
                      ? `Verified (${awsCfg.identity.accountMasked ?? "****"})`
                      : awsCfg.liveProbed
                        ? `Unverified (${awsCfg.identity.error ?? "no credentials"})`
                        : "Not probed"}
                  </span>
                </div>

                <div className="prof-aws-block">
                  <h3 className="body">
                    Amazon S3 Report Archive —{" "}
                    <span className="mono">
                      {awsCfg.s3.verified
                        ? `Verified (${awsCfg.s3.bucket})`
                        : awsCfg.s3.configured
                          ? `Configured (${awsCfg.s3.bucket})`
                          : "Local mode (PHANTOM_S3_REPORTS_BUCKET unset)"}
                    </span>
                  </h3>
                  <div className="ov-actions">
                    <Button
                      variant="primary"
                      disabled={!awsCfg.s3.configured || archiveS3.isPending}
                      onClick={() => archiveS3.mutate()}
                    >
                      {archiveS3.isPending ? "Archiving to S3…" : "Archive latest report to S3"}
                    </Button>
                  </div>
                  {archiveS3.error ? (
                    <StatePanel kind="error" title="S3 archive failed" body={archiveS3.error instanceof ApiError ? archiveS3.error.message : "Could not upload report."} error={archiveS3.error} />
                  ) : null}
                  {(s3Reports.data ?? []).length > 0 ? (
                    <ul className="prof-schedule" role="list">
                      {(s3Reports.data ?? []).map((r) => (
                        <li key={r.key}>
                          <span className="mono">{r.key.split("/").pop()}</span>
                          <span className="small">
                            {r.serverSideEncryption} · {r.sizeBytes} B
                          </span>
                          <Button variant="quiet" onClick={() => retrieveS3.mutate(r.key)} disabled={retrieveS3.isPending}>
                            Retrieve
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {retrieveS3.data ? (
                    <TechDetails label={`Retrieved S3 snapshot (${retrieveS3.data.key})`}>
                      <pre className="mono small">{JSON.stringify(retrieveS3.data.payload, null, 2).slice(0, 1200)}</pre>
                    </TechDetails>
                  ) : null}
                </div>

                <div className="prof-aws-block">
                  <h3 className="body">
                    Amazon CloudWatch Logs —{" "}
                    <span className="mono">
                      {awsCfg.cloudwatch.verified
                        ? `Verified (${awsCfg.cloudwatch.logGroup})`
                        : awsCfg.cloudwatch.configured
                          ? `Configured (${awsCfg.cloudwatch.logGroup})`
                          : "Disabled (PHANTOM_CLOUDWATCH_ENABLED !== 'true')"}
                    </span>
                  </h3>
                  <div className="ov-actions">
                    <Button
                      variant="ghost"
                      disabled={!awsCfg.cloudwatch.configured || emitCw.isPending}
                      onClick={() => emitCw.mutate("Manual AWS telemetry verification from PHANTOM UI")}
                    >
                      {emitCw.isPending ? "Sending…" : "Send telemetry event"}
                    </Button>
                  </div>
                  {(cwLogs.data ?? []).length > 0 ? (
                    <ul className="prof-schedule" role="list">
                      {(cwLogs.data ?? []).map((ev, idx) => (
                        <li key={`${ev.timestamp}-${idx}`}>
                          <span className="mono">{ev.eventType}</span>
                          <span className="small">{shortDate(ev.timestamp)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                <div className="prof-aws-block">
                  <h3 className="body">
                    Amazon Bedrock Copilot —{" "}
                    <span className="mono">
                      {awsCfg.bedrock.configured ? `Enabled (${awsCfg.bedrock.modelId})` : `Disabled (deterministic mode)`}
                    </span>
                  </h3>
                  <p className="small">
                    When enabled with hosted reasoning consent above, Copilot uses Amazon Bedrock ({awsCfg.bedrock.modelId}) with strict verbatim evidence-span grounding.
                  </p>
                </div>
              </div>
            ) : null}
          </section>

          <section id="cadence" className="prof-sec" aria-labelledby="cad-title">
            <h2 id="cad-title" className="title">
              Scan cadence
            </h2>
            {schedule.isLoading ? (
              <p className="small">Loading…</p>
            ) : schedule.error ? (
              <StatePanel
                kind="unsupported"
                title="Recurring scans aren't available here"
                body="Scheduled background scans need PHANTOM's database mode, which isn't running in this environment. You can still run scans by hand."
                error={schedule.error}
              />
            ) : (schedule.data?.schedules ?? []).length === 0 ? (
              <p className="small">No recurring scans are scheduled.</p>
            ) : (
              <ul className="prof-schedule" role="list">
                {(schedule.data?.schedules ?? []).map((s) => (
                  <li key={s.connectorId}>
                    <Icon name="clock" />
                    <span>{connectorName(s.connectorId, sourceName)}</span>
                    {s.nextRunAt && <span className="small">next {shortDate(s.nextRunAt)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section id="delete" className="prof-sec prof-danger" aria-labelledby="del-title">
            <h2 id="del-title" className="title">
              Delete your workspace
            </h2>
            <p className="body">
              This permanently ends every session, withdraws permission, cancels scans, deletes your identifiers and
              services, and writes a deletion receipt to PHANTOM's immutable audit ledger.
            </p>
            <form onSubmit={deleteWorkspace} className="prof-delete">
              <div className="field">
                <label htmlFor="del-confirm">
                  Type <span className="value">DELETE_MY_WORKSPACE</span> to confirm
                </label>
                <input id="del-confirm" className="mono" autoComplete="off" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
              </div>
              <Button type="submit" variant="risk" disabled={deleteText !== "DELETE_MY_WORKSPACE"}>
                Delete everything
              </Button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
