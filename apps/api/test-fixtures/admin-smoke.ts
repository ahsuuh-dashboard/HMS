import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import mongoose from "mongoose";
import {
  initialAdminPermissions,
  hospitalPlatformPermissions,
} from "../src/hospitals/contracts.js";
import { initializeHospitalModels } from "../src/hospitals/models.js";
import {
  Hospital,
  Membership,
  Permission,
  PlatformGrant,
  Role,
  RolePermission,
  User,
  initializeAuthModels,
} from "../src/auth/models.js";
import { initializeWorkforceModels } from "../src/workforce/models.js";
import { createApp } from "../src/app.js";
import { digest, hashPassword } from "../src/auth/crypto.js";
import {
  initializePasskeys,
  PasskeyVoucher,
} from "../src/auth/passkey-models.js";
import { connectDatabase } from "../src/database.js";
import { initializeSchedulingModels } from "../src/scheduling/models.js";

const roles = process.env.MEDAXIS_ROLE_PREVIEW === "1";
const roleWebPort = Number(process.env.MEDAXIS_ROLE_WEB_PORT ?? 5180);
const roleApiPort = Number(process.env.MEDAXIS_ROLE_API_PORT ?? 3200);
const binary = process.env.TEST_MONGOD_BIN;
if (process.env.MEDAXIS_ADMIN_SMOKE !== "1" || !binary)
  throw new Error(
    "The isolated administration smoke fixture requires TEST_MONGOD_BIN.",
  );
const socket = createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const address = socket.address();
if (!address || typeof address === "string")
  throw new Error("Could not allocate a fixture port.");
const host = "127.0.0.1:" + address.port;
await new Promise<void>((resolve) => socket.close(() => resolve()));
const directory = await mkdtemp(join(tmpdir(), "medaxis-admin-smoke-"));
const mongo = spawn(
  binary,
  [
    "--dbpath",
    directory,
    "--bind_ip",
    "127.0.0.1",
    "--port",
    String(address.port),
    "--replSet",
    "medaxis-smoke",
    "--logpath",
    join(directory, "mongo.log"),
  ],
  { stdio: "ignore", windowsHide: true },
);
const done = once(mongo, "exit");
const stop = () => {
  if (mongo.exitCode === null && mongo.signalCode === null) mongo.kill();
};
process.on("exit", stop);
for (let attempt = 0; attempt < 80; attempt++) {
  if (mongo.exitCode !== null) throw new Error("Fixture database stopped.");
  const ready = await new Promise<boolean>((resolve) => {
    const probe = createConnection({ host: "127.0.0.1", port: address.port });
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => resolve(false));
  });
  if (ready) break;
  await setTimeout(100);
}
try {
  const setup = new mongoose.mongo.MongoClient(
    "mongodb://" + host + "/?directConnection=true",
  );
  try {
    await setup.db("admin").command({
      replSetInitiate: { _id: "medaxis-smoke", members: [{ _id: 0, host }] },
    });
  } finally {
    await setup.close();
  }
  await connectDatabase(
    "mongodb://" + host + "/admin_smoke?replicaSet=medaxis-smoke",
  );
  await initializeAuthModels();
  const passkeySmoke = process.env.MEDAXIS_PASSKEY_SMOKE === "1";
  if (passkeySmoke) await initializePasskeys();
  await initializeHospitalModels();
  await initializeWorkforceModels();
  const passwordHash = await hashPassword("synthetic-admin-password");
  const [platform, staff] = await User.create([
    {
      name: "Synthetic Platform Admin",
      email: "platform@admin-smoke.example",
      accountType: "PLATFORM_ADMIN",
      status: "ACTIVE",
      passwordHash,
    },
    {
      name: "Synthetic Workforce Admin",
      email: "staff@admin-smoke.example",
      accountType: "HOSPITAL_USER",
      status: "ACTIVE",
      passwordHash,
    },
  ]);
  if (!platform || !staff) throw new Error("Fixture accounts unavailable.");
  if (passkeySmoke)
    await new PasskeyVoucher({
      userId: platform._id,
      codeDigest: digest("passkey-enrollment:" + "v".repeat(43)),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    }).save();
  await Permission.insertMany([
    ...hospitalPlatformPermissions.map((key) => ({ key, scope: "PLATFORM" })),
    ...initialAdminPermissions.map((key) => ({ key, scope: "HOSPITAL" })),
  ]);
  await PlatformGrant.insertMany(
    hospitalPlatformPermissions.map((permission) => ({
      userId: platform._id,
      permission,
    })),
  );
  for (const name of ["Alpha", "Beta"]) {
    const hospital = await new Hospital({
      code: name.toUpperCase(),
      name: "Synthetic " + name,
    }).save();
    const role = await new Role({
      hospitalId: hospital._id,
      name: "Hospital Administrator",
    }).save();
    await RolePermission.insertMany(
      initialAdminPermissions.map((permission) => ({
        hospitalId: hospital._id,
        roleId: role._id,
        permission,
      })),
    );
    await new Membership({
      hospitalId: hospital._id,
      userId: staff._id,
      roleId: role._id,
      status: "ACTIVE",
    }).save();
  }
  if (roles) {
    await initializeSchedulingModels();
    const alpha = await Hospital.findOne({ code: "ALPHA" });
    if (!alpha) throw new Error("Missing synthetic hospital");
    const { seedRolePreview } = await import("./role-preview.js");
    await seedRolePreview(alpha._id, platform._id, passwordHash);
  }
  const server = createApp(async () => true, {
    origin: roles
      ? "http://127.0.0.1:" + roleWebPort
      : passkeySmoke
        ? "http://localhost:5176"
        : "http://127.0.0.1:5176",
    secureCookies: false,
    available: () => true,
    ...(roles
      ? {
          publicBooking: {
            hospitalCode: "ALPHA",
            services: [
              "primary-care",
              "specialist-consultation",
              "diagnostics",
              "rehabilitation",
            ],
          },
        }
      : {}),
    requirePrivilegedPasskey: passkeySmoke,
    deliverInvitation: async () => {},
  }).listen(roles ? roleApiPort : 3199, "127.0.0.1");
  await once(server, "listening");
  process.once("SIGINT", () => server.close());
  process.once("SIGTERM", () => server.close());
  await once(server, "close");
} finally {
  await mongoose.disconnect();
  stop();
  await done;
}
