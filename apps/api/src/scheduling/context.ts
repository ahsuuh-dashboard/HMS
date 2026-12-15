import mongoose, { Types, type ClientSession } from "mongoose";
import { resolveTenant, type TenantContext } from "../auth/authorization.js";
import { HospitalAudit, User } from "../auth/models.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import { HttpError } from "../http-error.js";
export type SchedulingAccess = {
  tenant: TenantContext;
  auth: AuthenticatedSession;
  permission: string;
  requestId: string;
};
export type Page = { limit?: number | undefined; after?: string | undefined };
export const oid = (value: string) => new Types.ObjectId(value);
export const missing = () =>
  new HttpError(
    404,
    "SCHEDULING_NOT_FOUND",
    "The scheduling record was not found.",
  );
export const duplicate = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === 11000;
export const paginate = (query: Page) => ({
  limit: query.limit ?? 20,
  filter: query.after ? { _id: { $lt: oid(query.after) } } : {},
});
export function pageOf<T, R>(
  rows: (T & { _id: Types.ObjectId })[],
  limit: number,
  map: (item: T & { _id: Types.ObjectId }) => R,
) {
  return {
    items: rows.slice(0, limit).map(map),
    nextCursor: rows.length > limit ? String(rows[limit - 1]?._id) : null,
  };
}
export function audit(
  { tenant, requestId }: SchedulingAccess,
  id: Types.ObjectId,
  event: string,
  session?: ClientSession,
) {
  return new HospitalAudit({
    hospitalId: tenant.hospitalId,
    actorId: tenant.userId,
    targetId: id,
    event,
    outcome: "SUCCESS",
    requestId,
    occurredAt: new Date(),
  }).save(session ? { session } : {});
}
export function write<T>(
  access: SchedulingAccess,
  action: (session: ClientSession) => Promise<T>,
) {
  return mongoose.connection.transaction(async (session) => {
    const { account, record } = access.auth;
    const user = await User.exists({
      _id: account._id,
      status: "ACTIVE",
      credentialVersion: account.credentialVersion,
    }).session(session);
    const tenant =
      user && (await resolveTenant(account, record.membershipId, session));
    if (
      !tenant ||
      !tenant.hospitalId.equals(access.tenant.hospitalId) ||
      !tenant.permissions.includes(access.permission)
    ) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Scheduling permissions are required.",
      );
    }
    return action(session);
  });
}
