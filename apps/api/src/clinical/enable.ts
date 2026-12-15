import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { clinicalPermissions, objectIdSchema } from "@medaxis/validation";
import {
  Hospital,
  HospitalAudit,
  Membership,
  Permission,
  Role,
  RolePermission,
  initializeAuthModels,
} from "../auth/models.js";
import { loadConfig } from "../config.js";
import { connectDatabase } from "../database.js";
import { DoctorProfile } from "../scheduling/models.js";
import { StaffProfile } from "../workforce/models.js";
import { ownerRoleName } from "../workforce/contracts.js";

async function apply() {
  const revoke = process.argv[2] === "--revoke";
  const target = objectIdSchema.safeParse(process.argv[revoke ? 3 : 2]);
  const { MONGODB_URI } = loadConfig(process.env);
  if (!target.success || !MONGODB_URI)
    throw new Error("A membership ID and database connection are required.");
  await connectDatabase(MONGODB_URI);
  await initializeAuthModels();
  await mongoose.connection.transaction(async (session) => {
    const membership = await Membership.findById(target.data)
      .session(session)
      .lean();
    if (!membership) throw new Error("Membership not found.");
    const { hospitalId, roleId } = membership;
    const locked = await Hospital.updateOne(
      { _id: hospitalId },
      { $inc: { workforceVersion: 1 } },
      { session },
    );
    if (!locked.matchedCount) throw new Error("Hospital not found.");
    const role = await Role.findOne({ _id: roleId, hospitalId })
      .session(session)
      .lean();
    if (
      !role ||
      role.name.toLowerCase() === ownerRoleName.toLowerCase() ||
      (await Membership.countDocuments({ hospitalId, roleId }).session(
        session,
      )) !== 1
    ) {
      throw new Error(
        "A dedicated non-administrator clinical role is required.",
      );
    }
    let changed = 0;
    if (revoke) {
      const result = await RolePermission.deleteMany(
        { hospitalId, roleId, permission: { $in: [...clinicalPermissions] } },
        { session },
      );
      changed = result.deletedCount;
    } else {
      const staff = await StaffProfile.findOne({
        hospitalId,
        membershipId: membership._id,
        kind: "DOCTOR",
      })
        .select("_id")
        .session(session)
        .lean();
      if (
        membership.status !== "ACTIVE" ||
        !staff ||
        !(await DoctorProfile.exists({
          hospitalId,
          staffId: staff._id,
        }).session(session))
      ) {
        throw new Error("An active doctor membership is required.");
      }
      for (const key of clinicalPermissions) {
        await Permission.updateOne(
          { key, scope: "HOSPITAL" },
          { $setOnInsert: { key, scope: "HOSPITAL" } },
          { upsert: true, session },
        );
        const result = await RolePermission.updateOne(
          { hospitalId, roleId, permission: key },
          { $setOnInsert: { hospitalId, roleId, permission: key } },
          { upsert: true, session },
        );
        changed += result.upsertedCount;
      }
    }
    if (changed)
      await new HospitalAudit({
        hospitalId,
        targetId: roleId,
        event: revoke ? "CLINICAL_GRANTS_REVOKED" : "CLINICAL_GRANTS_ENABLED",
        outcome: "SUCCESS",
        requestId: randomUUID(),
        occurredAt: new Date(),
      }).save({ session });
  });
  console.info("Clinical grants checked for the selected role.");
}
void apply()
  .catch(() => {
    console.error(
      "Could not update clinical grants. Check the database, membership, active doctor profile and dedicated role.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
