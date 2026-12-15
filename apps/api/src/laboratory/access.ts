import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { labGrants, objectIdSchema } from "@medaxis/validation";
import { Hospital, HospitalAudit, Membership, User } from "../auth/models.js";
import { loadConfig } from "../config.js";
import { connectDatabase } from "../database.js";
import { Patient } from "../patients/models.js";
import { DoctorProfile } from "../scheduling/models.js";
import { StaffProfile } from "../workforce/models.js";
import { initializeLabModels, LabAccess } from "./models.js";

async function update() {
  const [profile, target, patient] = process.argv.slice(2);
  const membershipId = objectIdSchema.parse(target);
  const revoke = profile === "--revoke";
  if (!revoke && (!profile || !Object.hasOwn(labGrants, profile)))
    throw new Error("Invalid grant profile.");
  if (profile !== "patient" && patient)
    throw new Error("Unexpected patient ID.");
  const { MONGODB_URI } = loadConfig(process.env);
  if (!MONGODB_URI) throw new Error("MongoDB is required.");
  await connectDatabase(MONGODB_URI);
  await initializeLabModels();
  await mongoose.connection.transaction(async (session) => {
    const membership = await Membership.findById(membershipId)
      .session(session)
      .lean();
    if (!membership) throw new Error("Membership is required.");
    const { hospitalId, userId } = membership;
    const filter = { hospitalId, membershipId: membership._id, userId };
    const locked = await Hospital.updateOne(
      { _id: hospitalId, ...(revoke ? {} : { status: "ACTIVE" }) },
      { $inc: { workforceVersion: 1 } },
      { session },
    );
    if (!locked.matchedCount) throw new Error("Hospital is unavailable.");
    if (revoke) {
      await LabAccess.deleteOne(filter, { session });
    } else {
      if (
        membership.status !== "ACTIVE" ||
        !(await User.exists({
          _id: userId,
          accountType: "HOSPITAL_USER",
          status: "ACTIVE",
        }).session(session))
      )
        throw new Error("Active hospital account is required.");
      const staff = await StaffProfile.findOne({ hospitalId, membershipId })
        .session(session)
        .lean();
      if (profile === "patient") {
        if (
          staff ||
          !(await Patient.exists({
            _id: objectIdSchema.parse(patient),
            hospitalId,
          }).session(session))
        )
          throw new Error(
            "A dedicated patient membership and same-hospital patient record are required.",
          );
      } else if (profile === "doctor") {
        if (
          !staff ||
          staff.kind !== "DOCTOR" ||
          !(await DoctorProfile.exists({
            hospitalId,
            staffId: staff._id,
          }).session(session))
        )
          throw new Error("A doctor profile is required.");
      } else if (staff?.kind !== "STAFF") {
        throw new Error("A staff assignment is required.");
      }
      const current = await LabAccess.findOne(filter).session(session).lean();
      const permissions = [...labGrants[profile as keyof typeof labGrants]];
      if (current) {
        if (
          current.permissions.join() !== permissions.join() ||
          String(current.patientId ?? "") !==
            String(patient ?? "").toLowerCase()
        )
          throw new Error("Revoke the existing profile before changing it.");
        return;
      }
      await new LabAccess({ ...filter, permissions, patientId: patient }).save({
        session,
      });
    }
    await new HospitalAudit({
      hospitalId,
      targetId: membership._id,
      event: revoke ? "LAB_ACCESS_REVOKED" : "LAB_ACCESS_GRANTED",
      outcome: "SUCCESS",
      requestId: randomUUID(),
      occurredAt: new Date(),
    }).save({ session });
  });
}

void update()
  .then(() =>
    console.info("Laboratory access checked for the selected membership."),
  )
  .catch(() => {
    console.error(
      "Laboratory access update failed. Check the active account, profile, patient link, and database.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
