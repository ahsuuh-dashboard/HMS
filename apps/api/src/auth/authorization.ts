import type { ClientSession, Types } from "mongoose";
import { labPermissions, pharmacyPermissions } from "@medaxis/validation";
import { LabAccess } from "../laboratory/models.js";
import { PharmacyAccess } from "../pharmacy/models.js";
import { HttpError } from "../http-error.js";
import {
  Hospital,
  Membership,
  Permission,
  PlatformGrant,
  Role,
  RolePermission,
} from "./models.js";
import type { AccountPrincipal, AuthenticatedSession } from "./sessions.js";
import { requirePasskey } from "./sessions.js";

const verifiedTenant = Symbol("verified tenant");

export type TenantContext = Readonly<{
  [verifiedTenant]: true;
  hospitalId: Types.ObjectId;
  membershipId: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  permissions: readonly string[];
}>;

async function catalogPermissions(
  grants: readonly string[],
  scope: "PLATFORM" | "HOSPITAL",
  transaction: ClientSession | null = null,
) {
  const areaGrants = grants.filter((key) =>
    scope === "PLATFORM"
      ? key.startsWith("platform.")
      : !key.startsWith("platform."),
  );
  const entries = await Permission.find({ scope, key: { $in: areaGrants } })
    .session(transaction)
    .select("key")
    .lean();
  return entries
    .map(({ key }) => key)
    .filter((key) => !/^(?:lab|pharmacy|inventory)\./.test(key))
    .sort();
}

export async function resolveTenant(
  account: AccountPrincipal,
  membershipId?: Types.ObjectId,
  transaction: ClientSession | null = null,
): Promise<TenantContext | null> {
  if (account.accountType !== "HOSPITAL_USER" || !membershipId) return null;
  const membership = await Membership.findOne({
    _id: membershipId,
    userId: account._id,
    status: "ACTIVE",
  })
    .session(transaction)
    .select("hospitalId roleId")
    .lean();
  if (!membership) return null;
  const hospital = await Hospital.findOne({
    _id: membership.hospitalId,
    status: "ACTIVE",
  })
    .session(transaction)
    .select("name")
    .lean();
  const role = await Role.findOne({
    _id: membership.roleId,
    hospitalId: membership.hospitalId,
  })
    .session(transaction)
    .select("_id")
    .lean();
  if (!hospital || !role) return null;
  const grants = await RolePermission.find({
    hospitalId: membership.hospitalId,
    roleId: role._id,
  })
    .session(transaction)
    .select("permission")
    .lean();
  const lab = await LabAccess.findOne({
    hospitalId: hospital._id,
    membershipId: membership._id,
    userId: account._id,
  })
    .session(transaction)
    .select("permissions")
    .lean();
  const pharmacy = await PharmacyAccess.findOne({
    hospitalId: hospital._id,
    membershipId: membership._id,
    userId: account._id,
  })
    .session(transaction)
    .select("permissions")
    .lean();
  return {
    [verifiedTenant]: true,
    hospitalId: hospital._id,
    membershipId: membership._id,
    name: hospital.name,
    userId: account._id,
    permissions: [
      ...(await catalogPermissions(
        grants.map(({ permission }) => permission),
        "HOSPITAL",
        transaction,
      )),
      ...labPermissions.filter((permission) =>
        lab?.permissions.includes(permission),
      ),
      ...new Set(
        pharmacyPermissions.filter((permission) =>
          pharmacy?.permissions.includes(permission),
        ),
      ),
    ],
  };
}

export async function getPlatformPermissions(account: AccountPrincipal) {
  if (account.accountType !== "PLATFORM_ADMIN") return [];
  const grants = await PlatformGrant.find({ userId: account._id })
    .select("permission")
    .lean();
  return catalogPermissions(
    grants.map(({ permission }) => permission),
    "PLATFORM",
  );
}

export async function listMemberships(account: AccountPrincipal) {
  if (account.accountType !== "HOSPITAL_USER") return [];
  const memberships = await Membership.find({
    userId: account._id,
    status: "ACTIVE",
  })
    .select("hospitalId roleId")
    .lean();
  const [hospitals, roles] = await Promise.all([
    Hospital.find({
      _id: { $in: memberships.map(({ hospitalId }) => hospitalId) },
      status: "ACTIVE",
    })
      .select("name")
      .lean(),
    Role.find({ _id: { $in: memberships.map(({ roleId }) => roleId) } })
      .select("hospitalId")
      .lean(),
  ]);
  const names = new Map(
    hospitals.map((hospital) => [String(hospital._id), hospital.name]),
  );
  const roleHospitals = new Map(
    roles.map((role) => [String(role._id), String(role.hospitalId)]),
  );
  return memberships.flatMap((membership) => {
    const name = names.get(String(membership.hospitalId));
    const roleHospital = roleHospitals.get(String(membership.roleId));
    return name && roleHospital === String(membership.hospitalId)
      ? [{ membershipId: String(membership._id), hospitalName: name }]
      : [];
  });
}

export async function requireTenant(
  session: AuthenticatedSession,
  permission: string,
): Promise<TenantContext> {
  if (session.account.accountType !== "HOSPITAL_USER") {
    throw new HttpError(403, "FORBIDDEN", "Hospital access is required.");
  }
  const tenant = await resolveTenant(
    session.account,
    session.record.membershipId,
  );
  if (!tenant)
    throw new HttpError(
      403,
      "TENANT_REQUIRED",
      "Select an active hospital membership.",
    );
  if (!tenant.permissions.includes(permission)) {
    throw new HttpError(403, "FORBIDDEN", "Permission is required.");
  }
  if (
    ![
      "workspace.view",
      "workspace.preferences.view",
      "workspace.preferences.manage",
      "lab.patient",
    ].includes(permission)
  )
    requirePasskey(session);
  return tenant;
}

export async function requirePlatform(
  session: AuthenticatedSession,
  ...required: string[]
) {
  requirePasskey(session);
  const permissions = await getPlatformPermissions(session.account);
  if (!required.every((permission) => permissions.includes(permission))) {
    throw new HttpError(403, "FORBIDDEN", "Platform permission is required.");
  }
  return permissions;
}
