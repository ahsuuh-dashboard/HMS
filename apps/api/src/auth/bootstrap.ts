import { randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { z } from "zod";
import { connectDatabase } from "../database.js";
import { loadConfig } from "../config.js";
import { hashPassword } from "./crypto.js";
import { hospitalPlatformPermissions } from "../hospitals/contracts.js";
import {
  initializeAuthModels,
  Permission,
  PlatformAudit,
  PlatformGrant,
  User,
} from "./models.js";

const inputs = z.object({
  MEDAXIS_BOOTSTRAP_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
  MEDAXIS_BOOTSTRAP_NAME: z.string().trim().min(1).max(120),
  MEDAXIS_BOOTSTRAP_PASSWORD: z.string().min(12).max(128),
});

// A reserved identity serializes competing first-owner bootstrap attempts.
const firstOwnerId = new Types.ObjectId("000000000000000000000001");

async function bootstrap() {
  const grantExisting = process.argv[2] === "--grant-hospital-management";
  const input = inputs.safeParse(process.env);
  if (!grantExisting && !input.success)
    throw new Error("Set the three MEDAXIS_BOOTSTRAP environment values.");
  const config = loadConfig(process.env);
  if (!config.MONGODB_URI) throw new Error("MONGODB_URI is required.");
  await connectDatabase(config.MONGODB_URI);
  await initializeAuthModels();
  if (grantExisting) {
    await mongoose.connection.transaction(async (session) => {
      if (
        !(await User.exists({
          _id: firstOwnerId,
          accountType: "PLATFORM_ADMIN",
          status: "ACTIVE",
        }).session(session))
      ) {
        throw new Error("The active bootstrap owner was not found.");
      }
      let added = 0;
      for (const key of hospitalPlatformPermissions) {
        await Permission.updateOne(
          { key, scope: "PLATFORM" },
          { $setOnInsert: { key, scope: "PLATFORM" } },
          { upsert: true, session },
        );
        const grant = await PlatformGrant.updateOne(
          { userId: firstOwnerId, permission: key },
          { $setOnInsert: { userId: firstOwnerId, permission: key } },
          { upsert: true, session },
        );
        added += grant.upsertedCount;
      }
      if (added)
        await new PlatformAudit({
          event: "HOSPITAL_MANAGEMENT_GRANTED",
          outcome: "SUCCESS",
          targetId: firstOwnerId,
          requestId: randomUUID(),
          occurredAt: new Date(),
        }).save({ session });
    });
    console.info("Hospital management grants checked for the initial owner.");
    return;
  }
  if (!input.success) throw new Error("Bootstrap credentials are required.");
  const passwordHash = await hashPassword(
    input.data.MEDAXIS_BOOTSTRAP_PASSWORD,
  );
  await mongoose.connection.transaction(async (session) => {
    if (await User.exists({ accountType: "PLATFORM_ADMIN" }).session(session)) {
      throw new Error("A platform administrator already exists.");
    }
    await new User({
      _id: firstOwnerId,
      email: input.data.MEDAXIS_BOOTSTRAP_EMAIL,
      name: input.data.MEDAXIS_BOOTSTRAP_NAME,
      passwordHash,
      accountType: "PLATFORM_ADMIN",
      status: "ACTIVE",
    }).save({ session });
    for (const key of [
      "platform.reports.view",
      ...hospitalPlatformPermissions,
    ]) {
      await Permission.updateOne(
        { key, scope: "PLATFORM" },
        { $setOnInsert: { key, scope: "PLATFORM" } },
        { upsert: true, session },
      );
      await new PlatformGrant({
        userId: firstOwnerId,
        permission: key,
      }).save({ session });
    }
    await new PlatformAudit({
      event: "PLATFORM_ADMIN_BOOTSTRAPPED",
      outcome: "SUCCESS",
      targetId: firstOwnerId,
      requestId: randomUUID(),
      occurredAt: new Date(),
    }).save({ session });
  });
  console.info("Initial platform administrator created.");
}

void bootstrap()
  .catch(() => {
    console.error(
      "Platform bootstrap failed. Check input, database access, and whether a platform administrator already exists.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
