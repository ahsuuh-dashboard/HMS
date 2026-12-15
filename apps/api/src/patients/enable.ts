import { randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import {
  objectIdSchema,
  patientPermissions,
  schedulingPermissions,
} from "@medaxis/validation";
import { loadConfig } from "../config.js";
import { connectDatabase } from "../database.js";
import {
  Hospital,
  HospitalAudit,
  initializeAuthModels,
  Permission,
  Role,
  RolePermission,
} from "../auth/models.js";
import { ownerRoleName } from "../workforce/contracts.js";

async function enable() {
  const scheduling = process.argv[2] === "--scheduling";
  const target = objectIdSchema.safeParse(process.argv[scheduling ? 3 : 2]);
  const { MONGODB_URI } = loadConfig(process.env);
  if (!target.success || !MONGODB_URI)
    throw new Error("A hospital ID and MongoDB connection are required.");
  const hospitalId = new Types.ObjectId(target.data);
  await connectDatabase(MONGODB_URI);
  await initializeAuthModels();
  await mongoose.connection.transaction(async (session) => {
    if (!(await Hospital.exists({ _id: hospitalId }).session(session)))
      throw new Error("Hospital unavailable.");
    const role = await Role.findOne({ hospitalId, name: ownerRoleName })
      .select("_id")
      .session(session)
      .lean();
    if (!role)
      throw new Error(
        "The initial hospital administrator role is unavailable.",
      );
    let added = 0;
    for (const key of scheduling ? schedulingPermissions : patientPermissions) {
      await Permission.updateOne(
        { key, scope: "HOSPITAL" },
        { $setOnInsert: { key, scope: "HOSPITAL" } },
        { upsert: true, session },
      );
      const result = await RolePermission.updateOne(
        { hospitalId, roleId: role._id, permission: key },
        { $setOnInsert: { hospitalId, roleId: role._id, permission: key } },
        { upsert: true, session },
      );
      added += result.upsertedCount;
    }
    if (added)
      await new HospitalAudit({
        hospitalId,
        targetId: role._id,
        event: scheduling
          ? "SCHEDULING_PERMISSIONS_ENABLED"
          : "PATIENT_PERMISSIONS_ENABLED",
        outcome: "SUCCESS",
        requestId: randomUUID(),
        occurredAt: new Date(),
      }).save({ session });
  });
  console.info(
    (scheduling ? "Scheduling" : "Patient") +
      " permissions checked for the hospital administrator role.",
  );
}
void enable()
  .catch(() => {
    console.error(
      "Could not enable permissions. Check the hospital ID, initial administrator role, and database access.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
