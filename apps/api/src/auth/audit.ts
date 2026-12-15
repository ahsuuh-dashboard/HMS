import type { Types } from "mongoose";
import { AuthenticationAudit, HospitalAudit, PlatformAudit } from "./models.js";
import type { TenantContext } from "./authorization.js";

type AuditEvent = {
  event:
    | "LOGIN"
    | "LOGOUT"
    | "SESSION_ROTATED"
    | "MEMBERSHIP_SELECTED"
    | "PASSWORD_RESET_REQUESTED"
    | "PASSWORD_RESET_COMPLETED"
    | "PLATFORM_CONTEXT_VIEWED"
    | "PLATFORM_REPORT_VIEWED"
    | "PASSKEY_VERIFIED"
    | "MEMBERSHIP_PREFERENCES_UPDATED";
  outcome: "SUCCESS" | "DENIED" | "FAILED";
  actorId?: Types.ObjectId;
  targetId?: Types.ObjectId;
  requestId: string;
};

export function auditAuthentication(event: AuditEvent) {
  return AuthenticationAudit.create({ ...event, occurredAt: new Date() });
}

export function auditPlatform(event: AuditEvent) {
  return PlatformAudit.create({ ...event, occurredAt: new Date() });
}

export function auditHospital(context: TenantContext, event: AuditEvent) {
  return HospitalAudit.create({
    ...event,
    hospitalId: context.hospitalId,
    occurredAt: new Date(),
  });
}
