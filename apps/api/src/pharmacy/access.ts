import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { pharmacyGrants, objectIdSchema } from "@medaxis/validation";
import { Hospital, HospitalAudit, Membership, User } from "../auth/models.js";
import { loadConfig } from "../config.js";
import { connectDatabase } from "../database.js";
import { StaffProfile } from "../workforce/models.js";
import { initializePharmacyModels, PharmacyAccess } from "./models.js";

async function update() {
  const [profile, target] = process.argv.slice(2);
  const membershipId = objectIdSchema.parse(target);
  const revoke = profile === "--revoke";
  if (!revoke && (!profile || !Object.hasOwn(pharmacyGrants, profile)))
    throw new Error("Invalid grant profile.");
  const { MONGODB_URI } = loadConfig(process.env);
  if (!MONGODB_URI) throw new Error("MongoDB is required.");
  await connectDatabase(MONGODB_URI);
  await initializePharmacyModels();
  await mongoose.connection.transaction(async (session) => {
    const member = await Membership.findById(membershipId)
      .session(session)
      .lean();
    if (!member) throw new Error("Membership is required.");
    const { hospitalId, userId } = member;
    const filter = { hospitalId, membershipId: member._id, userId };
    const locked = await Hospital.updateOne(
      { _id: hospitalId, ...(revoke ? {} : { status: "ACTIVE" }) },
      { $inc: { workforceVersion: 1 } },
      { session },
    );
    if (!locked.matchedCount) throw new Error("Hospital is unavailable.");
    if (revoke) {
      const result = await PharmacyAccess.deleteOne(filter, { session });
      if (!result.deletedCount) return;
    } else {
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
        throw new Error("Active staff membership is required.");
      const permissions = [
        ...pharmacyGrants[profile as keyof typeof pharmacyGrants],
      ];
      const prior = await PharmacyAccess.findOne(filter)
        .session(session)
        .lean();
      if (prior) {
        if (prior.permissions.join() !== permissions.join())
          throw new Error("Revoke the existing profile before changing it.");
        return;
      }
      await new PharmacyAccess({ ...filter, permissions }).save({ session });
    }
    await new HospitalAudit({
      hospitalId,
      targetId: member._id,
      event: revoke ? "PHARMACY_ACCESS_REVOKED" : "PHARMACY_ACCESS_GRANTED",
      outcome: "SUCCESS",
      requestId: randomUUID(),
      occurredAt: new Date(),
    }).save({ session });
  });
}
void update()
  .then(() =>
    console.info("Pharmacy access checked for the selected membership."),
  )
  .catch(() => {
    console.error(
      "Pharmacy access update failed. Check the staff membership, profile and database.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
