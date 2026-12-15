import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { labGrants, objectIdSchema } from "@medaxis/validation";
import { hashPassword, mintToken } from "../auth/crypto.js";
import {
  Hospital,
  HospitalAudit,
  initializeAuthModels,
  Membership,
  Role,
  RolePermission,
  User,
} from "../auth/models.js";
import { loadConfig } from "../config.js";
import { connectDatabase } from "../database.js";
import { Patient } from "../patients/models.js";
import { initializeLabModels, LabAccess } from "./models.js";

const patientRole = "Laboratory Patient";

async function provision() {
  const [hospital, record, address] = process.argv.slice(2);
  const hospitalId = objectIdSchema.parse(hospital);
  const patientId = objectIdSchema.parse(record);
  const email = z.email().max(254).parse(address).toLowerCase();
  const config = loadConfig(process.env);
  if (!config.MONGODB_URI) throw new Error("MongoDB is required.");
  const passwordHash = await hashPassword(mintToken());
  await connectDatabase(config.MONGODB_URI);
  await initializeAuthModels();
  await initializeLabModels();
  await mongoose.connection.transaction(async (session) => {
    const locked = await Hospital.updateOne(
      { _id: hospitalId, status: "ACTIVE" },
      { $inc: { workforceVersion: 1 } },
      { session },
    );
    const patient = await Patient.findOne({
      _id: patientId,
      hospitalId,
      status: "ACTIVE",
    })
      .select("fullName")
      .session(session)
      .lean();
    if (!locked.matchedCount || !patient)
      throw new Error("Active hospital and patient are required.");
    const role = await Role.findOneAndUpdate(
      { hospitalId, name: patientRole },
      {
        $setOnInsert: {
          hospitalId,
          name: patientRole,
          nameKey: patientRole.toLowerCase(),
        },
      },
      { upsert: true, returnDocument: "after", session },
    );
    if (
      !role ||
      (await RolePermission.exists({ hospitalId, roleId: role._id }).session(
        session,
      ))
    )
      throw new Error("Dedicated no-grant patient role is required.");
    const existing = await User.findOne({ email })
      .select("accountType status")
      .session(session)
      .lean();
    if (
      existing &&
      (existing.accountType !== "HOSPITAL_USER" || existing.status !== "ACTIVE")
    )
      throw new Error("The account cannot be linked.");
    const userId =
      existing?._id ??
      (
        await new User({
          email,
          name: patient.fullName,
          accountType: "HOSPITAL_USER",
          status: "ACTIVE",
          passwordHash,
        }).save({ session })
      )._id;
    const previous = await Membership.findOne({ hospitalId, userId })
      .session(session)
      .lean();
    if (
      previous &&
      (previous.status !== "ACTIVE" || !previous.roleId.equals(role._id))
    )
      throw new Error(
        "A different membership already exists in this hospital.",
      );
    const membership =
      previous ??
      (await new Membership({
        hospitalId,
        userId,
        roleId: role._id,
        status: "ACTIVE",
      }).save({ session }));
    const link = await LabAccess.findOne({
      hospitalId,
      membershipId: membership._id,
      userId,
    })
      .session(session)
      .lean();
    if (link) {
      if (
        String(link.patientId) !== String(patient._id) ||
        !link.permissions.includes("lab.patient")
      )
        throw new Error("This account already has a different lab link.");
      return;
    }
    await new LabAccess({
      hospitalId,
      membershipId: membership._id,
      userId,
      patientId: patient._id,
      permissions: [...labGrants.patient],
    }).save({ session });
    await new HospitalAudit({
      hospitalId,
      targetId: membership._id,
      event: "LAB_PATIENT_ACCESS_PROVISIONED",
      outcome: "SUCCESS",
      requestId: randomUUID(),
      occurredAt: new Date(),
    }).save({ session });
  });
}

void provision()
  .then(() =>
    console.info(
      "Patient report access provisioned. New accounts use the existing password reset flow.",
    ),
  )
  .catch(() => {
    console.error(
      "Could not provision patient access. Check the verified account, same-hospital patient record, and existing links.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
