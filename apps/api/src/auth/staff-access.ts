import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import {
  billingPermissions,
  nursingPermissions,
  reportPermissions,
  objectIdSchema,
} from "@medaxis/validation";
import {
  Hospital,
  HospitalAudit,
  initializeAuthModels,
  Membership,
  Permission,
  Role,
  RolePermission,
  User,
} from "./models.js";
import { connectDatabase } from "../database.js";
import { loadConfig } from "../config.js";
import { ownerRoleName } from "../workforce/contracts.js";
import { StaffProfile } from "../workforce/models.js";

async function update() {
  const [group, profile, target] = process.argv.slice(2);
  const groups = {
    billing: {
      catalog: billingPermissions,
      event: "BILLING_ACCESS_UPDATED",
      profiles: {
        cashier: ["billing.view", "billing.manage"],
        refund: ["billing.view", "billing.refund"],
        viewer: ["billing.view"],
      },
    },
    nursing: {
      catalog: nursingPermissions,
      event: "NURSING_ACCESS_UPDATED",
      profiles: { nurse: nursingPermissions },
    },
    reporting: {
      catalog: reportPermissions,
      event: "REPORTING_ACCESS_UPDATED",
      profiles: { viewer: ["reports.view"], exporter: reportPermissions },
    },
  } as const;
  if (!group || !Object.hasOwn(groups, group))
    throw new Error("Invalid grant group.");
  const {
    catalog,
    event,
    profiles: options,
  } = groups[group as keyof typeof groups];
  const profiles: Readonly<Record<string, readonly string[]>> = options;
  const id = objectIdSchema.parse(target);
  if (!profile || (profile !== "--revoke" && !Object.hasOwn(profiles, profile)))
    throw new Error("Invalid staff profile.");
  const { MONGODB_URI } = loadConfig(process.env);
  if (!MONGODB_URI) throw new Error("MongoDB is required.");
  await connectDatabase(MONGODB_URI);
  await initializeAuthModels();
  await mongoose.connection.transaction(async (session) => {
    const member = await Membership.findById(id).session(session).lean();
    if (!member) throw new Error("Membership is required.");
    const { hospitalId, roleId, userId } = member;
    const locked = await Hospital.updateOne(
      {
        _id: hospitalId,
        ...(profile === "--revoke" ? {} : { status: "ACTIVE" }),
      },
      { $inc: { workforceVersion: 1 } },
      { session },
    );
    const role = await Role.findOne({ hospitalId, _id: roleId })
      .session(session)
      .lean();
    if (
      !locked.matchedCount ||
      !role ||
      role.name.toLowerCase() === ownerRoleName.toLowerCase() ||
      (await Membership.countDocuments({ hospitalId, roleId }).session(
        session,
      )) !== 1
    )
      throw new Error("A dedicated non-administrator role is required.");
    const filter = {
      hospitalId,
      roleId,
      permission: { $in: [...catalog] },
    };
    if (profile !== "--revoke") {
      if (
        member.status !== "ACTIVE" ||
        !(await User.exists({
          _id: userId,
          accountType: "HOSPITAL_USER",
          status: "ACTIVE",
        }).session(session)) ||
        !(await StaffProfile.exists({
          hospitalId,
          membershipId: member._id,
          kind: "STAFF",
        }).session(session))
      )
        throw new Error("An active staff account is required.");
    }
    await RolePermission.deleteMany(filter, { session });
    const grants = profile === "--revoke" ? [] : (profiles[profile] ?? []);
    for (const key of grants) {
      await Permission.updateOne(
        { key, scope: "HOSPITAL" },
        { $setOnInsert: { key, scope: "HOSPITAL" } },
        { upsert: true, session },
      );
      await new RolePermission({ hospitalId, roleId, permission: key }).save({
        session,
      });
    }
    await new HospitalAudit({
      hospitalId,
      targetId: roleId,
      outcome: "SUCCESS",
      event,
      requestId: randomUUID(),
      occurredAt: new Date(),
    }).save({ session });
  });
}
void update()
  .then(() => console.info("Staff role checked."))
  .catch(() => {
    console.error(
      "Staff role update failed. Check the dedicated role, membership and database.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
