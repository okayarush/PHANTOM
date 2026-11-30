import {
  SafeApiError,
  newId,
  type DeletionReceipt,
  type RepositoryBundle
} from "@phantom/domain";

/**
 * Executes the workspace deletion workflow (§13.5):
 * 1. Revokes all active sessions for the workspace.
 * 2. Withdraws all active consent records.
 * 3. Cancels any in-flight or queued scan runs.
 * 4. Deletes all declared anchors and account declarations.
 * 5. Writes a deletion ledger receipt via `workspaces.markDeleting`.
 * 6. Emits a safe audit event with zero PII.
 */
export async function executeWorkspaceDeletion(
  repos: RepositoryBundle,
  workspaceId: string,
  actorId = "system",
  requestId = newId("request")
): Promise<DeletionReceipt> {
  const workspace = await repos.workspaces.findById(workspaceId);
  if (!workspace) {
    throw new SafeApiError("NOT_FOUND", 404, "Workspace not found.");
  }

  const now = new Date().toISOString();

  await repos.sessions.revokeAllForWorkspace(workspaceId);
  await repos.consents.withdrawAll(workspaceId, now);
  const cancelledScans = await repos.scans.cancelActiveScans(workspaceId);

  const anchors = await repos.anchors.listByWorkspace(workspaceId);
  for (const anchor of anchors) {
    await repos.anchors.delete(workspaceId, anchor.id);
  }

  const accounts = await repos.accounts.listByWorkspace(workspaceId);
  for (const account of accounts) {
    await repos.accounts.delete(workspaceId, account.id);
  }

  const receipt = await repos.workspaces.markDeleting(workspaceId, requestId);

  await repos.audit.append({
    id: newId("auditEvent"),
    workspaceId,
    actorId,
    action: "workspace.deletion_executed",
    objectType: "workspace",
    objectId: workspaceId,
    createdAt: now,
    safeMetadata: {
      request_id: requestId,
      cancelled_scans: cancelledScans,
      deleted_anchors: anchors.length,
      deleted_accounts: accounts.length
    }
  });

  return {
    ...receipt,
    status: "completed",
    completedAt: now
  };
}
