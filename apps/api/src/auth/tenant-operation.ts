import mongoose, { type ClientSession, type Types } from "mongoose";
import { resolveTenant, type TenantContext } from "./authorization.js";
import { Hospital, HospitalAudit, Session, User } from "./models.js";
import type { AuthenticatedSession } from "./sessions.js";
import { HttpError } from "../http-error.js";

export type TenantOperation = {
  tenant: TenantContext;
  auth: AuthenticatedSession;
  permission: string;
  requestId: string;
};
export function auditTenant(
  { tenant, requestId }: TenantOperation,
  targetId: Types.ObjectId,
  event: string,
  session?: ClientSession,
  outcome: "SUCCESS" | "DENIED" = "SUCCESS",
) {
  return new HospitalAudit({
    hospitalId: tenant.hospitalId,
    actorId: tenant.userId,
    targetId,
    event,
    outcome,
    requestId,
    occurredAt: new Date(),
  }).save(session ? { session } : {});
}
export function writeTenant<T>(
  access: TenantOperation,
  action: (session: ClientSession) => Promise<T>,
) {
  return mongoose.connection.transaction(async (session) => {
    const { account, record } = access.auth;
    if (
      !record.membershipId ||
      !record.membershipId.equals(access.tenant.membershipId)
    )
      throw new HttpError(
        403,
        "FORBIDDEN",
        "An active hospital membership is required.",
      );
    const hospital = await Hospital.updateOne(
      { _id: access.tenant.hospitalId, status: "ACTIVE" },
      { $inc: { workforceVersion: 1 } },
      { session },
    );
    const user = await User.updateOne(
      {
        _id: account._id,
        status: "ACTIVE",
        credentialVersion: account.credentialVersion,
      },
      { $inc: { authorizationFence: 1 } },
      { session },
    );
    const currentSession = await Session.updateOne(
      {
        _id: record._id,
        userId: account._id,
        tokenDigest: record.tokenDigest,
        membershipId: record.membershipId,
        credentialVersion: account.credentialVersion,
        expiresAt: { $gt: new Date() },
      },
      { $inc: { authorizationFence: 1 } },
      { session },
    );
    const tenant =
      hospital.matchedCount &&
      user.matchedCount &&
      currentSession.matchedCount &&
      (await resolveTenant(account, record.membershipId, session));
    if (
      !tenant ||
      !tenant.hospitalId.equals(access.tenant.hospitalId) ||
      !tenant.permissions.includes(access.permission)
    ) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "The requested operation requires an active membership and permission.",
      );
    }
    return action(session);
  });
}
