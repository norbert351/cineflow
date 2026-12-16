import type { ApprovalAction, ApprovalDecision, SaasApproval } from '@cineflow/shared';
import { saasApprovalSchema } from '@cineflow/shared';

/**
 * Approval center (Phase 15). Approvals are tenant-scoped decision records
 * with a full trail: approver, decision, timestamps, previous and new
 * status. Only PENDING approvals can be decided, so concurrent decisions
 * resolve to the first writer.
 */

export interface ApprovalStore {
  create(approval: SaasApproval): Promise<SaasApproval>;
  get(organizationId: string, approvalId: string): Promise<SaasApproval | undefined>;
  listPending(organizationId: string): Promise<SaasApproval[]>;
  listForProduction(organizationId: string, productionId: string): Promise<SaasApproval[]>;
  decide(organizationId: string, approvalId: string, decision: ApprovalDecision, decidedBy: string, decisionReason: string | undefined, previousStatus: string, newStatus: string): Promise<SaasApproval>;
}

export class InMemoryApprovalStore implements ApprovalStore {
  private readonly approvals = new Map<string, SaasApproval>();

  private key(organizationId: string, approvalId: string): string {
    return `${organizationId}:${approvalId}`;
  }

  async create(approval: SaasApproval): Promise<SaasApproval> {
    const parsed = saasApprovalSchema.parse(approval);
    this.approvals.set(this.key(parsed.organizationId, parsed.approvalId), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(organizationId: string, approvalId: string): Promise<SaasApproval | undefined> {
    const approval = this.approvals.get(this.key(organizationId, approvalId));
    return approval ? structuredClone(approval) : undefined;
  }

  async listPending(organizationId: string): Promise<SaasApproval[]> {
    return [...this.approvals.values()]
      .filter((approval) => approval.organizationId === organizationId && approval.status === 'PENDING')
      .map((approval) => structuredClone(approval));
  }

  async listForProduction(organizationId: string, productionId: string): Promise<SaasApproval[]> {
    return [...this.approvals.values()]
      .filter((approval) => approval.organizationId === organizationId && approval.productionId === productionId)
      .map((approval) => structuredClone(approval));
  }

  async decide(
    organizationId: string, approvalId: string, decision: ApprovalDecision, decidedBy: string,
    decisionReason: string | undefined, previousStatus: string, newStatus: string,
  ): Promise<SaasApproval> {
    const existing = this.approvals.get(this.key(organizationId, approvalId));
    if (!existing) throw new Error(`approval ${approvalId} not found in organization ${organizationId}`);
    if (existing.status !== 'PENDING') {
      throw new Error(`approval ${approvalId} is already ${existing.status}; concurrent decision lost the race`);
    }
    const updated = saasApprovalSchema.parse({
      ...existing,
      status: 'DECIDED',
      decision,
      decidedBy,
      decidedAt: new Date().toISOString(),
      decisionReason,
      previousStatus: previousStatus as SaasApproval['previousStatus'],
      newStatus: newStatus as SaasApproval['newStatus'],
    });
    this.approvals.set(this.key(organizationId, approvalId), updated);
    return structuredClone(updated);
  }
}

export interface ApprovalServiceOptions {
  /** Production statuses that must gate an approval action. */
  requiresPendingRun?: boolean;
}

/** Decision -> next production status mapping. A passing production continue
 * approval releases the already-reviewed video as VIDEO_READY. A start
 * approval only authorizes the production workflow to proceed. */
export function nextStatusFor(action: ApprovalAction, decision: ApprovalDecision, currentStatus: string): string {
  if (decision === 'REJECTED' || decision === 'REVISION_REQUESTED') return 'REVISION_REQUIRED';
  if (action === 'PRODUCTION_CONTINUE' && currentStatus === 'AWAITING_APPROVAL') return 'VIDEO_READY';
  return 'APPROVED';
}
