import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { createServer, createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import express from "express";
import { configureVercelApp } from "../vercel-app.js";
import {
  billingPermissions,
  billingPatient,
  sourcePage,
  invoiceEntry,
  paymentEntry,
  invoiceDetail,
  receiptSchema,
  revenueSchema,
  nursingPermissions,
  nursePage,
  careQueue,
  vitalEntry,
  vitalsPage,
  notificationPage,
  reportPermissions,
  reportResult,
  authenticatedSessionSchema,
  appointmentSchema,
  labGrants,
  labQueue,
  labRecord,
  testDefinition,
  pharmacyGrants,
  medicineSchema,
  medicineLabel,
  movementSchema,
  movementPage,
  supplierSchema,
  lowStockPage,
  stockBatchPage,
  pharmacyPrescription,
  clinicalPrescriptionSchema,
  clinicalPermissions,
  clinicalVisitDetailSchema,
  clinicalVisitSchema,
  doctorSchema,
  schedulingPermissions,
  patientHistorySchema,
  patientPermissions,
  patientProfileSchema,
  patientSummarySchema,
} from "@medaxis/validation";
import { initializeLabModels, LabAccess } from "../laboratory/models.js";
import {
  initializePharmacyModels,
  PharmacyAccess,
  StockBatch,
} from "../pharmacy/models.js";
import { initializeBillingModels } from "../billing/models.js";
import { LabOrder } from "../laboratory/models.js";
import { StockMovement } from "../pharmacy/models.js";
import { initializeCareModels } from "../care/models.js";
import {
  initializeReportingModels,
  Notification,
} from "../reporting/models.js";
import { runHospitalJob } from "../reporting/worker.js";
import { csv } from "../reporting/reports.js";
import { createApp } from "../app.js";
import type { AttachmentServices } from "../clinical/attachments.js";
import { connectDatabase, isDatabaseReady } from "../database.js";
import { csrfFor, digest, hashPassword } from "./crypto.js";
import { createSession } from "./sessions.js";
import {
  Encounter,
  ClinicalAttachment,
  initializeClinicalModels,
} from "../clinical/models.js";
import { hospitalPlatformPermissions } from "../hospitals/contracts.js";
import {
  HospitalSettings,
  initializeHospitalModels,
} from "../hospitals/models.js";
import {
  Department,
  StaffProfile,
  initializeWorkforceModels,
} from "../workforce/models.js";
import { Patient, initializePatientModels } from "../patients/models.js";
import {
  initializeSchedulingModels,
  AppointmentRecord,
  DoctorProfile,
  SlotReservation,
} from "../scheduling/models.js";
import {
  AuthenticationAudit,
  Hospital,
  HospitalAudit,
  Membership,
  Permission,
  PlatformAudit,
  PlatformGrant,
  Role,
  RolePermission,
  Session,
  Subscription,
  User,
  initializeAuthModels,
} from "./models.js";

const binary = process.env.TEST_MONGOD_BIN;
const origin = "https://medaxis.example";
const samplePassword = "synthetic-password-for-test";
const replacementPassword = "replacement-test-password";

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const closed = once(server, "close");
  server.close();
  await closed;
  return address.port;
}

test(
  "auth, membership, and permission boundaries with isolated MongoDB",
  { skip: !binary, timeout: 180000 },
  async (suite) => {
    assert.ok(binary);
    const directory = await mkdtemp(join(tmpdir(), "medaxis-auth-test-"));
    const mongoPort = await freePort();
    const mongo = spawn(
      binary,
      [
        "--dbpath",
        directory,
        "--bind_ip",
        "127.0.0.1",
        "--port",
        String(mongoPort),
        "--replSet",
        "medaxis-test",
        "--logpath",
        join(directory, "mongo.log"),
      ],
      { stdio: "ignore", windowsHide: true },
    );
    const mongoExit = once(mongo, "exit");
    suite.after(async () => {
      await mongoose.disconnect();
      if (mongo.exitCode === null && mongo.signalCode === null) mongo.kill();
      await mongoExit;
    });
    for (let index = 0; index < 60; index++) {
      if (mongo.exitCode !== null)
        throw new Error("Temporary MongoDB exited before startup.");
      const reachable = await new Promise<boolean>((resolve) => {
        const socket = createConnection({ host: "127.0.0.1", port: mongoPort });
        socket.once("connect", () => {
          socket.destroy();
          resolve(true);
        });
        socket.once("error", () => resolve(false));
      });
      if (reachable) break;
      await setTimeout(100);
    }
    const host = "127.0.0.1:" + mongoPort;
    const setup = new mongoose.mongo.MongoClient(
      "mongodb://" + host + "/?directConnection=true",
    );
    try {
      await setup.db("admin").command({
        replSetInitiate: { _id: "medaxis-test", members: [{ _id: 0, host }] },
      });
    } finally {
      await setup.close();
    }
    await connectDatabase(
      "mongodb://" + host + "/medaxis_auth_test?replicaSet=medaxis-test",
    );
    await initializeAuthModels();
    await initializeHospitalModels();
    await initializeWorkforceModels();
    await initializePatientModels();
    await initializeSchedulingModels();
    await initializeClinicalModels();
    await initializeLabModels();
    await initializePharmacyModels();
    await initializeBillingModels();
    await initializeCareModels();
    await initializeReportingModels();

    await suite.test(
      "bootstraps one initial platform account in an empty database",
      async () => {
        const environment = {
          ...process.env,
          NODE_ENV: "test",
          MONGODB_URI:
            "mongodb://" +
            host +
            "/medaxis_bootstrap_test?replicaSet=medaxis-test",
          MEDAXIS_BOOTSTRAP_EMAIL: "bootstrap@demo.example",
          MEDAXIS_BOOTSTRAP_NAME: "Synthetic platform owner",
          MEDAXIS_BOOTSTRAP_PASSWORD: samplePassword,
        };
        async function bootstrap(...args: string[]) {
          const child = spawn(
            process.execPath,
            [
              "--import",
              "tsx",
              fileURLToPath(new URL("./bootstrap.ts", import.meta.url)),
              ...args,
            ],
            {
              env: environment,
              stdio: "ignore",
              windowsHide: true,
            },
          );
          const [code] = await once(child, "exit");
          return code;
        }
        assert.equal(await bootstrap(), 0);
        assert.equal(await bootstrap(), 1);
        const db = mongoose.connection.useDb("medaxis_bootstrap_test");
        assert.equal(
          await db
            .collection("users")
            .countDocuments({ accountType: "PLATFORM_ADMIN" }),
          1,
        );
        assert.equal(
          await db
            .collection("platformgrants")
            .countDocuments({ permission: "platform.reports.view" }),
          1,
        );
        assert.equal(
          await db
            .collection("platformaudits")
            .countDocuments({ event: "PLATFORM_ADMIN_BOOTSTRAPPED" }),
          1,
        );
        await db.collection("platformgrants").deleteMany({
          permission: { $in: [...hospitalPlatformPermissions] },
        });
        assert.equal(await bootstrap("--grant-hospital-management"), 0);
        assert.equal(
          await db.collection("platformgrants").countDocuments({
            permission: { $in: [...hospitalPlatformPermissions] },
          }),
          3,
        );
        assert.equal(
          await db
            .collection("platformaudits")
            .countDocuments({ event: "HOSPITAL_MANAGEMENT_GRANTED" }),
          1,
        );
      },
    );

    const passwordHash = await hashPassword(samplePassword);
    assert.ok(passwordHash.startsWith("$argon2id$"));
    const [a, b] = await Hospital.create([
      { name: "Cedar Test", code: "CED", status: "ACTIVE" },
      { name: "Harbor Test", code: "HAR", status: "ACTIVE" },
    ]);
    assert.ok(a && b);
    const [roleA, roleB] = await Role.create([
      { hospitalId: a._id, name: "Front desk" },
      { hospitalId: b._id, name: "Front desk" },
    ]);
    const [hospitalUser, otherUser, platformUser] = await User.create([
      {
        name: "Test user",
        email: "hospital@demo.example",
        accountType: "HOSPITAL_USER",
        passwordHash,
        status: "ACTIVE",
      },
      {
        name: "Other user",
        email: "other@demo.example",
        accountType: "HOSPITAL_USER",
        passwordHash,
        status: "ACTIVE",
      },
      {
        name: "Test owner",
        email: "owner@demo.example",
        accountType: "PLATFORM_ADMIN",
        passwordHash,
        status: "ACTIVE",
      },
    ]);
    assert.ok(roleA && roleB && hospitalUser && otherUser && platformUser);
    const [memberA, memberB, otherMember] = await Membership.create([
      {
        userId: hospitalUser._id,
        hospitalId: a._id,
        roleId: roleA._id,
        status: "ACTIVE",
      },
      {
        userId: hospitalUser._id,
        hospitalId: b._id,
        roleId: roleB._id,
        status: "ACTIVE",
      },
      {
        userId: otherUser._id,
        hospitalId: b._id,
        roleId: roleB._id,
        status: "ACTIVE",
      },
    ]);
    assert.ok(memberA && memberB && otherMember);
    const grants = [
      "workspace.view",
      "workspace.preferences.view",
      "workspace.preferences.manage",
    ];
    await Permission.create([
      ...grants.map((key) => ({ key, scope: "HOSPITAL" as const })),
      { key: "platform.reports.view", scope: "PLATFORM" },
    ]);
    await RolePermission.create([
      ...[roleA, roleB].flatMap(({ _id, hospitalId }) =>
        grants.map((permission) => ({ hospitalId, roleId: _id, permission })),
      ),
      {
        hospitalId: a._id,
        roleId: roleA._id,
        permission: "platform.reports.view",
      },
    ]);
    await PlatformGrant.create({
      userId: platformUser._id,
      permission: "platform.reports.view",
    });
    const mail: { to: string; url: string }[] = [];
    const invites: { to: string; url: string }[] = [];
    const staffMail: { to: string; url: string }[] = [];
    const attachmentServices: AttachmentServices = {
      key: Buffer.alloc(32, 9),
      scan: async (bytes) =>
        !bytes.includes(Buffer.from("synthetic rejection marker")),
    };
    const app = createApp(isDatabaseReady, {
      origin,
      secureCookies: true,
      available: () => true,
      publicBooking: { hospitalCode: a.code, services: ["primary-care"] },
      clinicalAttachments: attachmentServices,
      deliverReset: async (to, url) => {
        mail.push({ to, url });
      },
      deliverInvitation: async (to, url) => {
        invites.push({ to, url });
      },
      deliverStaffInvitation: async (to, url) => {
        staffMail.push({ to, url });
      },
    });
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    suite.after(
      () => new Promise<void>((resolve) => server.close(() => resolve())),
    );
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = "http://127.0.0.1:" + address.port + "/api/v1";

    await suite.test(
      "serves the Vercel API entry with shared database initialization",
      async () => {
        const vercelApp = configureVercelApp(express(), {
          MONGODB_URI:
            "mongodb://" + host + "/medaxis_auth_test?replicaSet=medaxis-test",
          PUBLIC_ORIGIN: origin,
          PUBLIC_BOOKING_HOSPITAL_CODE: a.code,
          PUBLIC_BOOKING_SERVICES: "primary-care",
        });
        const functionServer = vercelApp.listen(0, "127.0.0.1");
        try {
          await once(functionServer, "listening");
          const address = functionServer.address();
          assert.ok(address && typeof address === "object");
          const functionBase = "http://127.0.0.1:" + address.port + "/api/v1";
          const health = await fetch(functionBase + "/health");
          assert.equal(health.status, 200);
          const [ready, catalog] = await Promise.all([
            fetch(functionBase + "/ready"),
            fetch(functionBase + "/public/booking"),
          ]);
          assert.equal(ready.status, 200, await ready.clone().text());
          assert.equal(catalog.status, 200, await catalog.clone().text());
          assert.deepEqual(await catalog.json(), {
            hospitalName: a.name,
            services: ["primary-care"],
          });
          const vercelUser = await User.create({
            name: "Staging smoke user",
            email: "staging-smoke@demo.example",
            accountType: "HOSPITAL_USER",
            status: "ACTIVE",
            passwordHash,
          });
          const login = await fetch(functionBase + "/auth/login", {
            method: "POST",
            headers: {
              Origin: origin,
              "X-MedAxis-Request": "1",
              "Content-Type": "application/json",
              "X-Forwarded-For": "192.0.2.10",
            },
            body: JSON.stringify({
              email: vercelUser.email,
              password: samplePassword,
            }),
          });
          assert.equal(login.status, 200, await login.clone().text());
          assert.match(
            login.headers.get("Set-Cookie") ?? "",
            /__Host-medaxis_session=.*;.*Secure/,
          );
          await login.body?.cancel();
        } finally {
          await new Promise<void>((resolve) =>
            functionServer.close(() => resolve()),
          );
        }
      },
    );

    function send(
      path: string,
      method = "GET",
      data?: unknown,
      cookie?: string,
      csrf?: string,
      source = origin,
      key?: string,
      patientMembership?: string,
    ) {
      const headers = new Headers({ Origin: source, "X-MedAxis-Request": "1" });
      if (cookie) headers.set("Cookie", cookie);
      if (csrf) headers.set("X-CSRF-Token", csrf);
      if (key) headers.set("Idempotency-Key", key);
      if (patientMembership)
        headers.set("X-MedAxis-Membership", patientMembership);
      if (data !== undefined) headers.set("Content-Type", "application/json");
      return fetch(base + path, {
        method,
        headers,
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
    }

    async function login(
      email = hospitalUser!.email,
      password = samplePassword,
    ) {
      const response = await send("/auth/login", "POST", { email, password });
      assert.equal(response.status, 200, await response.clone().text());
      const setCookie = response.headers.get("Set-Cookie");
      assert.ok(setCookie && setCookie.startsWith("__Host-medaxis_session="));
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /Secure/);
      assert.match(setCookie, /SameSite=Lax/);
      return {
        cookie: setCookie.split(";")[0]!,
        data: authenticatedSessionSchema.parse(await response.json()),
      };
    }

    let tenantSession = await login();
    await suite.test(
      "requires valid credentials, an origin, and an active account",
      async () => {
        assert.equal(
          (
            await send("/auth/login", "POST", {
              email: hospitalUser.email,
              password: "wrong",
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await send("/auth/login", "POST", {
              email: "unknown@demo.example",
              password: samplePassword,
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await send(
              "/auth/login",
              "POST",
              { email: hospitalUser.email, password: samplePassword },
              undefined,
              undefined,
              "https://untrusted.example",
            )
          ).status,
          403,
        );
        assert.equal((await send("/tenant/context")).status, 401);
        assert.equal(
          (
            await send(
              "/tenant/context",
              "GET",
              undefined,
              tenantSession.cookie,
            )
          ).status,
          403,
        );
        assert.equal(tenantSession.data.tenant, null);
        assert.equal(tenantSession.data.memberships.length, 2);
        const stored = await Session.findOne({
          tokenDigest: digest(tenantSession.cookie.split("=")[1]!),
        }).lean();
        assert.equal(String(stored?.userId), String(hospitalUser._id));
      },
    );

    await suite.test(
      "requires verified membership and rotates the cookie on selection",
      async () => {
        const selection = { membershipId: String(memberA._id) };
        assert.equal(
          (
            await send(
              "/auth/membership",
              "POST",
              selection,
              tenantSession.cookie,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await send(
              "/auth/membership",
              "POST",
              { membershipId: String(otherMember._id) },
              tenantSession.cookie,
              tenantSession.data.csrfToken,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await send(
              "/auth/membership",
              "POST",
              { ...selection, hospitalId: String(b._id) },
              tenantSession.cookie,
              tenantSession.data.csrfToken,
            )
          ).status,
          422,
        );
        const previous = tenantSession.cookie;
        const response = await send(
          "/auth/membership",
          "POST",
          selection,
          previous,
          tenantSession.data.csrfToken,
        );
        assert.equal(response.status, 200, await response.clone().text());
        tenantSession = {
          cookie: response.headers.get("Set-Cookie")!.split(";")[0]!,
          data: authenticatedSessionSchema.parse(await response.json()),
        };
        assert.notEqual(tenantSession.cookie, previous);
        assert.equal(tenantSession.data.tenant?.hospitalId, String(a._id));
        assert.equal(
          (await send("/auth/session", "GET", undefined, previous)).status,
          401,
        );
        const spoofedContext = await send(
          "/tenant/context?hospitalId=" + b._id,
          "GET",
          undefined,
          tenantSession.cookie,
        );
        assert.equal(spoofedContext.status, 200);
        assert.equal((await spoofedContext.json()).hospitalId, String(a._id));
      },
    );

    await suite.test(
      "persists public booking retries and scopes the staff request queue",
      async () => {
        const path = "/public/booking";
        const queue = "/tenant/booking-requests";
        const input = {
          service: "primary-care",
          name: "Synthetic Patient",
          email: "patient@demo.example",
          phone: "+1 (202) 555-0100",
        };
        const key = "synthetic-booking-01";
        const submit = (data: unknown, replayKey = key, source = origin) =>
          send(path, "POST", data, undefined, undefined, source, replayKey);
        assert.deepEqual(await (await send(path)).json(), {
          hospitalName: a.name,
          services: ["primary-care"],
        });
        assert.equal(
          (await submit(input, key, "https://untrusted.example")).status,
          403,
        );
        assert.equal(
          (await submit({ ...input, hospitalId: b._id })).status,
          422,
        );
        assert.equal(
          (await submit({ ...input, service: "diagnostics" })).status,
          422,
        );
        const results = await Promise.all([submit(input), submit(input)]);
        const receipts = await Promise.all(
          results.map(async (response) => {
            assert.equal(response.status, 202, await response.clone().text());
            return response.json();
          }),
        );
        assert.deepEqual(receipts[0], receipts[1]);
        assert.deepEqual(Object.keys(receipts[0]), ["reference"]);
        assert.equal(
          (await submit({ ...input, name: "Different name" })).status,
          409,
        );
        const staff = (
          path: string,
          method = "GET",
          membership = String(memberA._id),
          session = tenantSession,
        ) =>
          send(
            path,
            method,
            undefined,
            session.cookie,
            session.data.csrfToken,
            origin,
            undefined,
            membership,
          );
        assert.equal((await send(queue)).status, 401);
        assert.equal((await staff(queue)).status, 403);
        await Permission.updateOne(
          { key: "appointments.create", scope: "HOSPITAL" },
          { $setOnInsert: { key: "appointments.create", scope: "HOSPITAL" } },
          { upsert: true },
        );
        const grants = await RolePermission.create(
          [roleA, roleB].map((role) => ({
            hospitalId: role.hospitalId,
            roleId: role._id,
            permission: "appointments.create",
          })),
        );
        try {
          const own = await staff(queue);
          assert.equal(own.status, 200, await own.clone().text());
          const page = await own.json();
          assert.equal(page.items.length, 1);
          assert.equal(page.items[0].phone, "+12025550100");
          assert.equal(page.items[0].reference, receipts[0].reference);
          assert.equal(
            (await staff(queue, "GET", String(memberB._id))).status,
            409,
          );
          const other = await login(otherUser.email);
          const selection = await send(
            "/auth/membership",
            "POST",
            { membershipId: String(otherMember._id) },
            other.cookie,
            other.data.csrfToken,
          );
          assert.equal(selection.status, 200, await selection.clone().text());
          const otherSession = {
            cookie: selection.headers.get("Set-Cookie")!.split(";")[0]!,
            data: authenticatedSessionSchema.parse(await selection.json()),
          };
          const foreign = await staff(
            queue,
            "GET",
            String(otherMember._id),
            otherSession,
          );
          assert.equal(foreign.status, 200);
          assert.deepEqual(await foreign.json(), {
            items: [],
            nextCursor: null,
          });
          const closePath = queue + "/" + receipts[0].reference + "/close";
          assert.equal(
            (
              await staff(
                closePath,
                "POST",
                String(otherMember._id),
                otherSession,
              )
            ).status,
            404,
          );
          assert.equal((await staff(closePath, "POST")).status, 200);
          assert.equal((await staff(closePath, "POST")).status, 200);
          assert.deepEqual(await (await staff(queue)).json(), {
            items: [],
            nextCursor: null,
          });
        } finally {
          await RolePermission.deleteMany({
            _id: { $in: grants.map((grant) => grant._id) },
          });
          await Permission.deleteOne({
            key: "appointments.create",
            scope: "HOSPITAL",
          });
        }
        for (let n = 0; n < 3; n++)
          assert.equal((await submit(input)).status, 202);
        assert.equal((await submit(input)).status, 429);
      },
    );

    await suite.test(
      "scopes reads and writes even when one account belongs to both hospitals",
      async () => {
        const own = "/tenant/memberships/" + memberA._id + "/preferences";
        const foreign = "/tenant/memberships/" + memberB._id + "/preferences";
        const requested = { preferredName: "Avery" };
        assert.equal(
          (await send(own, "GET", undefined, tenantSession.cookie)).status,
          200,
        );
        assert.equal(
          (await send(foreign, "GET", undefined, tenantSession.cookie)).status,
          404,
        );
        assert.equal(
          (
            await send(
              foreign,
              "PATCH",
              requested,
              tenantSession.cookie,
              tenantSession.data.csrfToken,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await send(
              own,
              "PATCH",
              { ...requested, roleId: String(roleB._id) },
              tenantSession.cookie,
              tenantSession.data.csrfToken,
            )
          ).status,
          422,
        );
        assert.equal(
          (
            await send(
              own,
              "PATCH",
              requested,
              tenantSession.cookie,
              tenantSession.data.csrfToken,
            )
          ).status,
          200,
        );
        assert.equal(
          (await Membership.findById(memberA._id).lean())?.preferredName,
          "Avery",
        );
        assert.equal(
          (await Membership.findById(memberB._id).lean())?.preferredName,
          undefined,
        );
        assert.equal(
          await HospitalAudit.countDocuments({
            hospitalId: a._id,
            targetId: memberA._id,
          }),
          1,
        );
      },
    );

    await suite.test(
      "detects permission changes and rejects platform and tenant boundary violations",
      async () => {
        assert.equal(
          (
            await send(
              "/platform/context",
              "GET",
              undefined,
              tenantSession.cookie,
            )
          ).status,
          403,
        );
        const owner = await login(platformUser.email);
        assert.equal(
          (await send("/platform/context", "GET", undefined, owner.cookie))
            .status,
          200,
        );
        assert.equal(
          (await send("/tenant/context", "GET", undefined, owner.cookie))
            .status,
          403,
        );
        assert.equal(
          await PlatformAudit.countDocuments({
            actorId: platformUser._id,
            event: "PLATFORM_CONTEXT_VIEWED",
          }),
          1,
        );
        await RolePermission.deleteOne({
          hospitalId: a._id,
          roleId: roleA._id,
          permission: "workspace.preferences.manage",
        });
        assert.equal(
          (
            await send(
              "/tenant/memberships/" + memberA._id + "/preferences",
              "PATCH",
              { preferredName: "Forbidden" },
              tenantSession.cookie,
              tenantSession.data.csrfToken,
            )
          ).status,
          403,
        );
        await Membership.updateOne({ _id: memberA._id }, { roleId: roleB._id });
        assert.equal(
          (
            await send(
              "/tenant/context",
              "GET",
              undefined,
              tenantSession.cookie,
            )
          ).status,
          403,
        );
        await Membership.updateOne({ _id: memberA._id }, { roleId: roleA._id });
        await Hospital.updateOne({ _id: a._id }, { status: "SUSPENDED" });
        assert.equal(
          (
            await send(
              "/tenant/context",
              "GET",
              undefined,
              tenantSession.cookie,
            )
          ).status,
          403,
        );
        await Hospital.updateOne({ _id: a._id }, { status: "ACTIVE" });
        await Membership.updateOne(
          { _id: memberA._id },
          { status: "SUSPENDED" },
        );
        assert.equal(
          (
            await send(
              "/tenant/context",
              "GET",
              undefined,
              tenantSession.cookie,
            )
          ).status,
          403,
        );
        await Membership.updateOne({ _id: memberA._id }, { status: "ACTIVE" });
        await User.updateOne(
          { _id: hospitalUser._id },
          { status: "SUSPENDED" },
        );
        assert.equal(
          (await send("/auth/session", "GET", undefined, tenantSession.cookie))
            .status,
          401,
        );
        await User.updateOne({ _id: hospitalUser._id }, { status: "ACTIVE" });
      },
    );

    await suite.test(
      "rotates atomically, expires sessions, and revokes on logout",
      async () => {
        const old = await login(platformUser.email);
        const responses = await Promise.all(
          [1, 2].map(() =>
            send(
              "/auth/rotate",
              "POST",
              undefined,
              old.cookie,
              old.data.csrfToken,
            ),
          ),
        );
        assert.deepEqual(
          responses.map((response) => response.status).sort(),
          [200, 401],
        );
        const renewed = responses.find((response) => response.ok)!;
        const cookie = renewed.headers.get("Set-Cookie")!.split(";")[0]!;
        const session = authenticatedSessionSchema.parse(await renewed.json());
        assert.equal(session.expiresAt, old.data.expiresAt);
        assert.equal(
          (
            await send(
              "/auth/logout",
              "POST",
              undefined,
              cookie,
              old.data.csrfToken,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await send(
              "/auth/logout",
              "POST",
              undefined,
              cookie,
              session.csrfToken,
            )
          ).status,
          204,
        );
        assert.equal(
          (await send("/auth/session", "GET", undefined, cookie)).status,
          401,
        );
        const expired = await login(platformUser.email);
        await Session.collection.updateOne(
          { tokenDigest: digest(expired.cookie.split("=")[1]!) },
          { $set: { expiresAt: new Date(0) } },
        );
        assert.equal(
          (await send("/auth/session", "GET", undefined, expired.cookie))
            .status,
          401,
        );
      },
    );

    await suite.test(
      "delivers reset links privately and redeems exactly once, invalidating existing sessions",
      async () => {
        const old = await login(otherUser.email);
        const unknown = await send("/auth/password-reset", "POST", {
          email: "unknown@example.test",
        });
        const known = await send("/auth/password-reset", "POST", {
          email: otherUser.email,
        });
        assert.equal(unknown.status, 202);
        assert.equal(await unknown.text(), await known.text());
        assert.equal(mail.length, 1);
        assert.equal(mail[0]?.to, otherUser.email);
        const link = new URL(mail[0]!.url);
        assert.equal(link.pathname, "/auth/reset");
        assert.equal(link.search, "");
        const token = new URLSearchParams(link.hash.slice(1)).get("token")!;
        const user = await User.findById(otherUser._id)
          .select("+resetDigest")
          .lean();
        assert.equal(user?.resetDigest, digest(token));
        const attempts = await Promise.all(
          [1, 2].map(() =>
            send("/auth/password-reset/complete", "POST", {
              token,
              password: replacementPassword,
            }),
          ),
        );
        assert.deepEqual(
          attempts.map((response) => response.status).sort(),
          [204, 400],
        );
        assert.equal(
          (await send("/auth/session", "GET", undefined, old.cookie)).status,
          401,
        );
        assert.equal(
          (
            await send("/auth/login", "POST", {
              email: otherUser.email,
              password: samplePassword,
            })
          ).status,
          401,
        );
        assert.equal(
          (await login(otherUser.email, replacementPassword)).data.account
            .email,
          otherUser.email,
        );
        const audit = JSON.stringify(
          await AuthenticationAudit.find({
            event: "PASSWORD_RESET_COMPLETED",
          }).lean(),
        );
        assert.ok(
          !audit.includes(token) && !audit.includes(replacementPassword),
        );
        await send("/auth/password-reset", "POST", { email: otherUser.email });
        const expiring = new URL(mail.at(-1)!.url);
        const expiredToken = new URLSearchParams(expiring.hash.slice(1)).get(
          "token",
        );
        await User.updateOne(
          { _id: otherUser._id },
          { $set: { resetExpiresAt: new Date(0) } },
        );
        assert.equal(
          (
            await send("/auth/password-reset/complete", "POST", {
              token: expiredToken,
              password: samplePassword,
            })
          ).status,
          400,
        );
      },
    );

    await suite.test(
      "onboards and manages a hospital with retry-safe invitations and audit events",
      async () => {
        const owner = await login(platformUser.email);
        const basePath = "/platform/hospitals";
        const payload = {
          name: "Phase Five Hospital",
          code: "phase-5",
          contactName: "Synthetic Contact",
          email: "contact@phasefive.example",
          phone: "+1 202 555 0115",
          address: "123 Test Avenue",
          city: "Test City",
          planId: "essential",
          adminName: "Synthetic Admin",
          adminEmail: "admin@phasefive.example",
        };
        const key = "phase-five-onboard-1";
        const create = (record = payload, useKey = key, identity = owner) =>
          send(
            basePath,
            "POST",
            record,
            identity.cookie,
            identity.data.csrfToken,
            origin,
            useKey,
          );
        assert.equal((await create(payload, key, tenantSession)).status, 403);
        assert.equal((await create()).status, 403);
        await Permission.insertMany(
          hospitalPlatformPermissions.map((permission) => ({
            key: permission,
            scope: "PLATFORM",
          })),
        );
        await PlatformGrant.insertMany(
          hospitalPlatformPermissions.map((permission) => ({
            userId: platformUser._id,
            permission,
          })),
        );
        assert.equal(
          (
            await send(
              basePath,
              "POST",
              payload,
              owner.cookie,
              undefined,
              origin,
              key,
            )
          ).status,
          403,
        );
        assert.equal(
          (await create({ ...payload, planId: "unknown" })).status,
          422,
        );
        const responses = await Promise.all([create(), create()]);
        assert.deepEqual(
          responses.map((response) => response.status).sort(),
          [200, 201],
          await Promise.all(
            responses.map((response) => response.clone().text()),
          ).then(JSON.stringify),
        );
        const created = await responses[0]!.json();
        const path = basePath + "/" + created._id;
        assert.equal(created.code, "PHASE-5");
        assert.equal(created.subscription.planCode, "essential");
        assert.equal(created.invitation.tokenDigest, undefined);
        assert.equal(invites.length, 1);
        assert.equal(
          (await create({ ...payload, city: "Changed" })).status,
          409,
        );
        assert.equal(
          (await create(payload, "phase-five-onboard-2")).status,
          409,
        );
        assert.equal(await Hospital.countDocuments({ code: "PHASE-5" }), 1);
        assert.equal(
          (await send(basePath + "?limit=1", "GET", undefined, owner.cookie))
            .status,
          200,
        );
        assert.equal(
          (
            await send(
              path,
              "PATCH",
              { city: "Updated City" },
              owner.cookie,
              owner.data.csrfToken,
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await send(
              path + "/settings",
              "PUT",
              { timeZone: "Asia/Karachi", locale: "en-PK", currency: "PKR" },
              owner.cookie,
              owner.data.csrfToken,
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await send(
              path + "/subscription",
              "PUT",
              { planId: "professional" },
              owner.cookie,
              owner.data.csrfToken,
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await send(
              path + "/invitation",
              "POST",
              undefined,
              owner.cookie,
              owner.data.csrfToken,
            )
          ).status,
          202,
        );
        const token = (index: number) =>
          new URLSearchParams(new URL(invites[index]!.url).hash.slice(1)).get(
            "token",
          );
        const accept = (index: number) =>
          send("/auth/invitations/accept", "POST", {
            token: token(index),
            password: samplePassword,
          });
        assert.equal((await accept(0)).status, 400);
        assert.equal(
          (
            await send(
              path + "/status",
              "POST",
              { status: "SUSPENDED" },
              owner.cookie,
              owner.data.csrfToken,
            )
          ).status,
          200,
        );
        assert.equal((await accept(1)).status, 400);
        assert.equal(
          (
            await send(
              path + "/status",
              "POST",
              { status: "ACTIVE" },
              owner.cookie,
              owner.data.csrfToken,
            )
          ).status,
          200,
        );
        const redemption = await Promise.all([accept(1), accept(1)]);
        assert.deepEqual(
          redemption.map((response) => response.status).sort(),
          [204, 400],
        );
        const administrator = await login(payload.adminEmail);
        assert.equal(administrator.data.memberships.length, 1);
        const selection = await send(
          "/auth/membership",
          "POST",
          { membershipId: administrator.data.memberships[0]?.membershipId },
          administrator.cookie,
          administrator.data.csrfToken,
        );
        assert.equal(selection.status, 200);
        const selectedCookie = selection.headers
          .get("Set-Cookie")
          ?.split(";")[0];
        assert.equal(
          (await send("/tenant/context", "GET", undefined, selectedCookie))
            .status,
          200,
        );
        assert.equal(
          (
            await send(
              path + "/status",
              "POST",
              { status: "SUSPENDED" },
              owner.cookie,
              owner.data.csrfToken,
            )
          ).status,
          200,
        );
        assert.equal(
          (await send("/tenant/context", "GET", undefined, selectedCookie))
            .status,
          401,
        );
        const final = await (
          await send(path, "GET", undefined, owner.cookie)
        ).json();
        assert.equal(final.city, "Updated City");
        assert.equal(final.settings.currency, "PKR");
        assert.equal(final.subscription.planCode, "professional");
        const events = await PlatformAudit.find({
          targetId: created._id,
        }).distinct("event");
        assert.ok(
          events.includes("HOSPITAL_CREATED") &&
            events.includes("HOSPITAL_INVITATION_ACCEPTED") &&
            events.includes("HOSPITAL_SUSPENDED"),
        );
      },
    );

    await suite.test(
      "scopes workforce changes and verifies new and existing staff invitations",
      async () => {
        const hospital = await Hospital.create({
          name: "Workforce Test",
          code: "WORK6",
        });
        const role = await Role.create({
          name: "Hospital Administrator",
          hospitalId: hospital._id,
        });
        const owner = await User.create({
          name: "Workforce Owner",
          email: "workforce-owner@demo.example",
          status: "ACTIVE",
          accountType: "HOSPITAL_USER",
          passwordHash,
        });
        const ownerMember = await Membership.create({
          roleId: role._id,
          hospitalId: hospital._id,
          userId: owner._id,
          status: "ACTIVE",
        });
        const ownerKeys = [
          "workspace.view",
          "staff.manage",
          "departments.manage",
          "roles.manage",
        ];
        for (const key of ownerKeys)
          await Permission.updateOne(
            { key, scope: "HOSPITAL" },
            { $setOnInsert: { key, scope: "HOSPITAL" } },
            { upsert: true },
          );
        await RolePermission.insertMany(
          ownerKeys.map((permission) => ({
            roleId: role._id,
            hospitalId: hospital._id,
            permission,
          })),
        );
        const ownerLogin = await login(owner.email);
        async function select(
          identity: Awaited<ReturnType<typeof login>>,
          membershipId: string,
        ) {
          const response = await send(
            "/auth/membership",
            "POST",
            { membershipId },
            identity.cookie,
            identity.data.csrfToken,
          );
          assert.equal(response.status, 200);
          const cookie = response.headers.get("Set-Cookie")!.split(";")[0]!;
          return {
            cookie,
            data: authenticatedSessionSchema.parse(await response.json()),
          };
        }
        assert.equal(
          (await send("/tenant/staff", "GET", undefined, ownerLogin.cookie))
            .status,
          403,
        );
        const scoped = await select(ownerLogin, String(ownerMember._id));
        const call = (path: string, method = "GET", data?: unknown) =>
          send(
            "/tenant" + path,
            method,
            data,
            scoped.cookie,
            scoped.data.csrfToken,
            origin,
            undefined,
            scoped.data.tenant?.membershipId,
          );
        const foreignDepartment = await Department.create({
          hospitalId: b._id,
          name: "Foreign",
          nameKey: "foreign",
        });
        const departmentResponse = await call("/departments", "POST", {
          name: "Emergency Care",
        });
        assert.equal(
          departmentResponse.status,
          201,
          await departmentResponse.clone().text(),
        );
        const department = await departmentResponse.json();
        assert.equal(
          (await call("/departments", "POST", { name: "emergency  care" }))
            .status,
          409,
        );
        assert.equal(
          (
            await call("/departments/" + foreignDepartment._id, "PATCH", {
              name: "Forbidden",
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await call("/roles", "POST", {
              name: "Platform role",
              permissions: ["platform.reports.view"],
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call("/roles", "POST", {
              name: "Unowned role",
              permissions: ["settings.manage"],
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call("/roles/" + roleB._id + "/permissions", "PUT", {
              permissions: [],
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await call("/roles/" + role._id + "/permissions", "PUT", {
              permissions: [],
            })
          ).status,
          403,
        );
        const roleResponse = await call("/roles", "POST", {
          name: "Emergency Clinician",
          permissions: ["workspace.view"],
        });
        assert.equal(roleResponse.status, 201);
        const clinician = await roleResponse.json();
        assert.equal(
          (
            await call("/roles/" + clinician._id + "/permissions", "PUT", {
              permissions: ["workspace.view"],
            })
          ).status,
          200,
        );
        const payload = {
          displayName: "Doctor Fixture",
          email: "doctor@demo.example",
          kind: "DOCTOR",
          jobTitle: "Emergency physician",
          departmentId: department._id,
          roleId: clinician._id,
        };
        assert.equal(
          (
            await call("/staff/invitations", "POST", {
              ...payload,
              hospitalId: String(b._id),
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await call("/staff/invitations", "POST", {
              ...payload,
              departmentId: String(foreignDepartment._id),
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await call("/staff/invitations", "POST", {
              ...payload,
              roleId: String(roleB._id),
            })
          ).status,
          404,
        );
        const invited = await call("/staff/invitations", "POST", payload);
        assert.equal(invited.status, 201, await invited.clone().text());
        const employee = await invited.json();
        assert.equal(employee.token, undefined);
        assert.equal(
          (await call("/staff/" + employee.id + "/invitation", "POST")).status,
          202,
        );
        const accept = (index: number, password: string) => {
          const url = new URL(staffMail[index]!.url);
          assert.equal(url.pathname, "/auth/accept-staff-invitation");
          return send("/auth/staff-invitations/accept", "POST", {
            token: new URLSearchParams(url.hash.slice(1)).get("token"),
            password,
          });
        };
        assert.equal((await accept(0, samplePassword)).status, 400);
        assert.equal((await accept(1, "short")).status, 422);
        const races = await Promise.all([
          accept(1, samplePassword),
          accept(1, samplePassword),
        ]);
        assert.deepEqual(
          races.map((response) => response.status).sort(),
          [204, 400],
        );
        const employeeLogin = await login(payload.email);
        const employeeSession = await select(
          employeeLogin,
          employeeLogin.data.memberships[0]!.membershipId,
        );
        assert.equal(
          (
            await send(
              "/tenant/staff",
              "GET",
              undefined,
              employeeSession.cookie,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await call("/staff/" + employee.id, "PATCH", {
              jobTitle: "Lead physician",
              status: "SUSPENDED",
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await send(
              "/tenant/context",
              "GET",
              undefined,
              employeeSession.cookie,
            )
          ).status,
          401,
        );
        assert.equal(
          (await call("/staff/" + employee.id, "PATCH", { status: "ACTIVE" }))
            .status,
          200,
        );
        const linked = await call("/staff/invitations", "POST", {
          ...payload,
          email: otherUser.email,
          displayName: "Existing employee",
          kind: "STAFF",
        });
        assert.equal(linked.status, 201);
        assert.equal((await accept(2, samplePassword)).status, 400);
        assert.equal((await accept(2, replacementPassword)).status, 204);
        const linkedUser = await login(otherUser.email, replacementPassword);
        assert.equal(linkedUser.data.memberships.length, 2);
        const roster = await (await call("/staff")).json();
        assert.equal(roster.items.length, 2);
        assert.ok(
          roster.items.some(
            (item: { jobTitle: string }) => item.jobTitle === "Lead physician",
          ),
        );
        assert.equal(
          await HospitalAudit.countDocuments({
            hospitalId: hospital._id,
            event: "STAFF_INVITATION_ACCEPTED",
          }),
          2,
        );
      },
    );

    await suite.test(
      "enables patient and scheduling grants for the chosen legacy hospital",
      async () => {
        const target = await Hospital.create({
          name: "Legacy patient hospital",
          code: "LEGACY7",
        });
        const role = await Role.create({
          hospitalId: target._id,
          name: "Hospital Administrator",
        });
        async function enable(flags: string[]) {
          const child = spawn(
            process.execPath,
            [
              "--import",
              "tsx",
              fileURLToPath(new URL("../patients/enable.ts", import.meta.url)),
              ...flags,
              String(target._id),
            ],
            {
              env: {
                ...process.env,
                NODE_ENV: "test",
                MONGODB_URI:
                  "mongodb://" +
                  host +
                  "/medaxis_auth_test?replicaSet=medaxis-test",
              },
              stdio: "ignore",
              windowsHide: true,
            },
          );
          const [code] = await once(child, "exit");
          assert.equal(code, 0);
        }
        await enable([]);
        assert.equal(
          await RolePermission.countDocuments({
            hospitalId: target._id,
            roleId: role._id,
          }),
          patientPermissions.length,
        );
        assert.equal(
          await RolePermission.countDocuments({
            hospitalId: b._id,
            permission: { $in: [...patientPermissions] },
          }),
          0,
        );
        assert.equal(
          await HospitalAudit.countDocuments({
            hospitalId: target._id,
            event: "PATIENT_PERMISSIONS_ENABLED",
          }),
          1,
        );
        await enable(["--scheduling"]);
        assert.equal(
          await RolePermission.countDocuments({
            hospitalId: target._id,
            roleId: role._id,
            permission: { $in: [...schedulingPermissions] },
          }),
          schedulingPermissions.length,
        );
        assert.equal(
          await HospitalAudit.countDocuments({
            hospitalId: target._id,
            event: "SCHEDULING_PERMISSIONS_ENABLED",
          }),
          1,
        );
      },
    );

    await suite.test(
      "scopes registration, search, profile updates, and history to the selected hospital",
      async () => {
        for (const key of patientPermissions)
          await Permission.updateOne(
            { key, scope: "HOSPITAL" },
            { $setOnInsert: { key, scope: "HOSPITAL" } },
            { upsert: true },
          );
        await RolePermission.insertMany(
          [roleA, roleB].flatMap((role) =>
            patientPermissions.map((permission) => ({
              hospitalId: role.hospitalId,
              roleId: role._id,
              permission,
            })),
          ),
        );
        async function patientSession(memberId: string) {
          const account = await login();
          const result = await send(
            "/auth/membership",
            "POST",
            { membershipId: memberId },
            account.cookie,
            account.data.csrfToken,
          );
          assert.equal(result.status, 200);
          const details = authenticatedSessionSchema.parse(await result.json());
          const cookie = result.headers.get("Set-Cookie")!.split(";")[0]!;
          return (
            path = "",
            method = "GET",
            body?: unknown,
            requestKey?: string,
            membership = memberId,
          ) =>
            send(
              "/tenant/patients" + path,
              method,
              body,
              cookie,
              details.csrfToken,
              origin,
              requestKey,
              membership,
            );
        }
        const callA = await patientSession(String(memberA._id));
        const callB = await patientSession(String(memberB._id));
        const input = {
          fullName: "Avery Example",
          birthDate: "1990-06-10",
          sex: "UNKNOWN",
          phone: "+1 202 555 0111",
          address: "Synthetic address",
          emergencyName: "Casey Sample",
          emergencyPhone: "+1 202 555 0112",
        };
        const key = "synthetic-patient-key-001";
        assert.equal(
          (
            await callA(
              "",
              "POST",
              { ...input, hospitalId: String(b._id) },
              key,
            )
          ).status,
          422,
        );
        assert.equal(
          (await callA("", "POST", { ...input, birthDate: "2199-01-01" }, key))
            .status,
          422,
        );
        assert.equal(
          (await callA("", "POST", input, key, String(memberB._id))).status,
          409,
        );
        const creation = await Promise.all([
          callA("", "POST", input, key),
          callA("", "POST", input, key),
        ]);
        assert.deepEqual(
          creation.map((response) => response.status).sort(),
          [200, 201],
          JSON.stringify(
            await Promise.all(
              creation.map((response) => response.clone().text()),
            ),
          ),
        );
        const created = patientSummarySchema.parse(await creation[0]!.json());
        const path = "/" + created.id;
        assert.equal(
          (await callA("", "POST", { ...input, fullName: "Different" }, key))
            .status,
          409,
        );
        assert.equal((await callB(path)).status, 404);
        assert.equal(
          (await callB(path, "PATCH", { ...input, version: 0 })).status,
          404,
        );
        assert.equal((await callB(path + "/history")).status, 404);
        assert.equal(
          (
            await callA(
              "",
              "POST",
              { ...input, fullName: "Second Synthetic" },
              "synthetic-patient-key-002",
            )
          ).status,
          201,
        );
        const page = await (await callA("?limit=1")).json();
        assert.equal(page.items.length, 1);
        assert.ok(page.nextCursor);
        assert.equal(
          (await (await callA("?limit=1&after=" + page.nextCursor)).json())
            .items[0].id,
          created.id,
        );
        assert.deepEqual((await (await callA("?q=avery")).json()).items, [
          created,
        ]);
        assert.deepEqual((await (await callB("?q=avery")).json()).items, []);
        assert.deepEqual((await (await callA("?q=.*")).json()).items, []);
        const details = patientProfileSchema.parse(
          await (await callA(path)).json(),
        );
        assert.equal(details.address, input.address);
        assert.equal(
          (
            await callA(path, "PATCH", {
              ...input,
              address: "Updated synthetic address",
              version: details.version,
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await callA(path + "/status", "POST", {
              status: "INACTIVE",
              version: details.version,
            })
          ).status,
          409,
        );
        const changed = patientProfileSchema.parse(
          await (await callA(path)).json(),
        );
        assert.equal(
          (
            await callA(path + "/status", "POST", {
              status: "INACTIVE",
              version: changed.version,
            })
          ).status,
          200,
        );
        const timeline = patientHistorySchema.parse(
          await (await callA(path + "/history")).json(),
        );
        assert.deepEqual(
          timeline.items.map(({ event }) => event),
          ["STATUS_CHANGED", "PROFILE_UPDATED", "REGISTERED"],
        );
        assert.deepEqual(timeline.items[1]?.fields, ["address"]);
        const audit = await HospitalAudit.find({
          hospitalId: a._id,
          targetId: created.id,
        }).lean();
        assert.ok(
          audit.some(({ event }) => event === "PATIENT_PROFILE_VIEWED"),
        );
        assert.ok(
          audit.some(({ event }) => event === "PATIENT_STATUS_CHANGED"),
        );
        assert.ok(!JSON.stringify(audit).includes("Synthetic address"));
        await RolePermission.deleteOne({
          hospitalId: a._id,
          roleId: roleA._id,
          permission: "patients.profile.view",
        });
        assert.equal((await callA(path)).status, 403);
        assert.equal((await callA()).status, 200);
      },
    );

    await suite.test(
      "enforces scheduling scope, working hours, and concurrent doctor and patient reservations",
      async () => {
        for (const key of schedulingPermissions)
          await Permission.updateOne(
            { key, scope: "HOSPITAL" },
            { $setOnInsert: { key, scope: "HOSPITAL" } },
            { upsert: true },
          );
        await RolePermission.insertMany(
          [roleA, roleB].flatMap((role) =>
            schedulingPermissions.map((permission) => ({
              hospitalId: role.hospitalId,
              roleId: role._id,
              permission,
            })),
          ),
        );
        const scheduler = await User.create({
          name: "Synthetic scheduler",
          email: "scheduler@demo.example",
          status: "ACTIVE",
          accountType: "HOSPITAL_USER",
          passwordHash,
        });
        const membership = await Membership.create({
          hospitalId: a._id,
          userId: scheduler._id,
          roleId: roleA._id,
          status: "ACTIVE",
        });
        const foreignMembership = await Membership.create({
          hospitalId: b._id,
          userId: scheduler._id,
          roleId: roleB._id,
          status: "ACTIVE",
        });
        const department = await Department.create({
          hospitalId: a._id,
          name: "Consultations",
          nameKey: "consultations",
        });
        const foreignDepartment = await Department.create({
          hospitalId: b._id,
          name: "Consultations",
          nameKey: "consultations",
        });
        const [first, second, foreign] = await StaffProfile.create([
          {
            hospitalId: a._id,
            membershipId: memberA._id,
            departmentId: department._id,
            displayName: "Dr Synthetic One",
            email: "one@demo.example",
            jobTitle: "Doctor",
            kind: "DOCTOR",
          },
          {
            hospitalId: a._id,
            membershipId: membership._id,
            departmentId: department._id,
            displayName: "Dr Synthetic Two",
            email: "two@demo.example",
            jobTitle: "Doctor",
            kind: "DOCTOR",
          },
          {
            hospitalId: b._id,
            membershipId: otherMember._id,
            departmentId: foreignDepartment._id,
            displayName: "Dr Synthetic Foreign",
            email: "foreign@demo.example",
            jobTitle: "Doctor",
            kind: "DOCTOR",
          },
        ]);
        assert.ok(first && second && foreign);
        await HospitalSettings.create({
          hospitalId: a._id,
          timeZone: "Asia/Karachi",
          locale: "en-PK",
          currency: "PKR",
        });
        async function scoped(member: string) {
          const loginResult = await login(scheduler.email);
          const response = await send(
            "/auth/membership",
            "POST",
            { membershipId: member },
            loginResult.cookie,
            loginResult.data.csrfToken,
          );
          assert.equal(response.status, 200);
          const session = authenticatedSessionSchema.parse(
            await response.json(),
          );
          const cookie = response.headers.get("Set-Cookie")!.split(";")[0]!;
          return (path: string, method = "GET", body?: unknown, key?: string) =>
            send(
              "/tenant" + path,
              method,
              body,
              cookie,
              session.csrfToken,
              origin,
              key,
              member,
            );
        }
        const own = await scoped(String(membership._id));
        const outside = await scoped(String(foreignMembership._id));
        const profile = {
          specialization: "General medicine",
          qualifications: ["Synthetic qualification"],
        };
        assert.equal(
          (
            await own("/doctors", "POST", {
              ...profile,
              staffId: String(foreign._id),
            })
          ).status,
          404,
        );
        async function addDoctor(call: typeof own, staffId: string) {
          const response = await call("/doctors", "POST", {
            ...profile,
            staffId,
          });
          assert.equal(response.status, 201, await response.clone().text());
          return doctorSchema.parse(await response.json());
        }
        const doctor = await addDoctor(own, String(first._id));
        const otherDoctor = await addDoctor(own, String(second._id));
        const foreignDoctor = await addDoctor(outside, String(foreign._id));
        const hours = Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          startMinute: 540,
          endMinute: 1020,
        }));
        for (const item of [doctor, otherDoctor]) {
          const response = await own(
            "/doctors/" + item.id + "/availability",
            "PUT",
            { hours },
          );
          assert.equal(response.status, 200, await response.clone().text());
        }
        assert.equal(
          (
            await own("/doctors/" + doctor.id + "/availability", "PUT", {
              hours: [hours[0], hours[0]],
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await own("/doctors/" + foreignDoctor.id + "/availability", "PUT", {
              hours,
            })
          ).status,
          404,
        );
        await Patient.create({
          hospitalId: a._id,
          patientNumber: "PT-SCHEDULING",
          registrationKey: "own-scheduling-test",
          registrationDigest: "synthetic",
          fullName: "Synthetic booking patient",
          searchName: "synthetic booking patient",
        });
        const patients = await Patient.find({
          hospitalId: a._id,
          status: "ACTIVE",
        })
          .limit(2)
          .lean();
        const foreignPatient = await Patient.create({
          hospitalId: b._id,
          patientNumber: "PT-FOREIGN",
          registrationKey: "foreign-scheduling-test",
          registrationDigest: "synthetic",
          fullName: "Synthetic foreign patient",
          searchName: "synthetic foreign patient",
        });
        assert.equal(patients.length, 2);
        const date = new Date(Date.now() + 86_400_000)
          .toISOString()
          .slice(0, 10);
        const booking = {
          doctorId: doctor.id,
          departmentId: String(department._id),
          patientId: String(patients[0]!._id),
          startsAt: date + "T05:00:00.000Z",
          durationMinutes: 30,
        };
        const book = (key: string, data = booking) =>
          own("/appointments", "POST", data, key);
        assert.equal(
          (
            await book("scheduling-invalid-patient", {
              ...booking,
              patientId: String(foreignPatient._id),
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await book("scheduling-invalid-dept", {
              ...booking,
              departmentId: String(foreignDepartment._id),
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await book("scheduling-out-of-hours", {
              ...booking,
              startsAt: date + "T22:00:00.000Z",
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await book("scheduling-unrounded-time", {
              ...booking,
              startsAt: date + "T05:01:00.000Z",
            })
          ).status,
          422,
        );
        const parallel = await Promise.all([
          book("scheduling-book-one"),
          book("scheduling-book-two", {
            ...booking,
            patientId: String(patients[1]!._id),
          }),
        ]);
        assert.deepEqual(
          parallel.map((response) => response.status).sort(),
          [201, 409],
        );
        const winningKey = parallel[0]?.ok
          ? "scheduling-book-one"
          : "scheduling-book-two";
        const winningRequest = parallel[0]?.ok
          ? booking
          : { ...booking, patientId: String(patients[1]!._id) };
        const row = appointmentSchema.parse(
          await parallel.find((response) => response.ok)!.json(),
        );
        assert.equal((await book(winningKey, winningRequest)).status, 200);
        assert.equal(
          (
            await book("scheduling-patient-overlap", {
              ...winningRequest,
              doctorId: otherDoctor.id,
            })
          ).status,
          409,
        );
        const path = "/appointments/" + row.id;
        assert.equal((await outside(path)).status, 404);
        assert.equal(
          (
            await outside(path + "/transitions", "POST", {
              status: "CANCELLED",
              version: 0,
            })
          ).status,
          404,
        );
        assert.equal((await outside(path + "/history")).status, 404);
        const slots = await (
          await own(
            "/doctors/" +
              doctor.id +
              "/availability?date=" +
              date +
              "&durationMinutes=30&departmentId=" +
              department._id,
          )
        ).json();
        assert.equal(slots.timeZone, "Asia/Karachi");
        assert.ok(!slots.starts.includes(booking.startsAt));
        assert.ok(!slots.starts.includes(date + "T03:45:00.000Z"));
        const action = (status: string, version: number) =>
          own(path + "/transitions", "POST", { status, version });
        assert.equal((await action("NO_SHOW", 0)).status, 409);
        assert.equal((await action("CONFIRMED", 0)).status, 200);
        const move = {
          doctorId: doctor.id,
          departmentId: booking.departmentId,
          startsAt: date + "T05:15:00.000Z",
          durationMinutes: 30,
          version: 1,
        };
        const shifted = await own(path + "/reschedule", "POST", move);
        assert.equal(shifted.status, 200, await shifted.clone().text());
        const differentPatient = patients.find(
          (patient) => String(patient._id) !== winningRequest.patientId,
        );
        assert.ok(differentPatient);
        const blocking = await book("scheduling-blocked-reschedule", {
          ...booking,
          doctorId: otherDoctor.id,
          patientId: String(differentPatient._id),
          startsAt: move.startsAt,
        });
        assert.equal(blocking.status, 201, await blocking.clone().text());
        const blocker = appointmentSchema.parse(await blocking.json());
        const conflicted = await own(path + "/reschedule", "POST", {
          ...move,
          doctorId: otherDoctor.id,
          version: 2,
        });
        assert.equal(conflicted.status, 409, await conflicted.clone().text());
        assert.equal(
          await SlotReservation.countDocuments({
            hospitalId: a._id,
            appointmentId: row.id,
            doctorId: doctor.id,
          }),
          2,
        );
        assert.equal(
          (
            await own("/appointments/" + blocker.id + "/transitions", "POST", {
              status: "CANCELLED",
              version: 0,
            })
          ).status,
          200,
        );
        const reassign = await own(path + "/reschedule", "POST", {
          ...move,
          doctorId: otherDoctor.id,
          version: 2,
        });
        assert.equal(reassign.status, 200, await reassign.clone().text());
        assert.equal(
          await SlotReservation.countDocuments({
            hospitalId: a._id,
            appointmentId: row.id,
            doctorId: otherDoctor.id,
          }),
          2,
        );
        assert.equal((await action("CHECKED_IN", 3)).status, 200);
        assert.equal((await action("IN_PROGRESS", 4)).status, 200);
        assert.equal((await action("COMPLETED", 5)).status, 200);
        const nextBooking = await book("scheduling-cancel-release", {
          ...winningRequest,
          startsAt: date + "T06:00:00.000Z",
        });
        const next = appointmentSchema.parse(await nextBooking.json());
        assert.equal(
          (
            await own("/appointments/" + next.id + "/transitions", "POST", {
              status: "CANCELLED",
              version: 0,
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await book("scheduling-rebook-released", {
              ...winningRequest,
              startsAt: date + "T06:00:00.000Z",
            })
          ).status,
          201,
        );
        const history = await (await own(path + "/history")).json();
        assert.equal(history.items.length, 7);
        assert.equal(history.items[0].status, "COMPLETED");
        const missed = await AppointmentRecord.create({
          hospitalId: a._id,
          patientId: winningRequest.patientId,
          patientNumber: row.patientNumber,
          doctorId: doctor.id,
          doctorName: doctor.name,
          departmentId: booking.departmentId,
          departmentName: department.name,
          startsAt: new Date(Date.now() - 3_600_000),
          durationMinutes: 30,
          status: "SCHEDULED",
          requestKey: "synthetic-missed-test",
          requestDigest: "synthetic",
        });
        const noShow = await own(
          "/appointments/" + missed._id + "/transitions",
          "POST",
          { status: "NO_SHOW", version: 0 },
        );
        assert.equal(noShow.status, 200, await noShow.clone().text());
        assert.equal(
          appointmentSchema.parse(await noShow.json()).status,
          "NO_SHOW",
        );
        assert.equal(
          (await own("/appointments?date=" + date + "&status=COMPLETED"))
            .status,
          200,
        );
        await Membership.updateOne(
          { _id: memberA._id, hospitalId: a._id },
          { $set: { status: "SUSPENDED" } },
        );
        assert.equal(
          (
            await book("scheduling-inactive-doctor", {
              ...winningRequest,
              startsAt: date + "T07:00:00.000Z",
            })
          ).status,
          409,
        );
        await Membership.updateOne(
          { _id: memberA._id, hospitalId: a._id },
          { $set: { status: "ACTIVE" } },
        );
      },
    );

    await suite.test(
      "protects assigned clinical visits, signed revisions, and private attachments",
      async () => {
        const completed = await AppointmentRecord.findOne({
          hospitalId: a._id,
          status: "COMPLETED",
        }).lean();
        assert.ok(completed);
        const doctor = await DoctorProfile.findById(completed.doctorId).lean();
        assert.ok(doctor);
        const staff = await StaffProfile.findById(doctor.staffId).lean();
        assert.ok(staff);
        const clinician = await Membership.findById(staff.membershipId).lean();
        assert.ok(clinician);
        const role = await Role.create({
          hospitalId: a._id,
          name: "Dedicated clinician",
        });
        await Membership.updateOne(
          { _id: clinician._id, hospitalId: a._id },
          { $set: { roleId: role._id } },
        );
        const grant = spawn(
          process.execPath,
          [
            "--import",
            "tsx",
            fileURLToPath(new URL("../clinical/enable.ts", import.meta.url)),
            String(clinician._id),
          ],
          {
            env: {
              ...process.env,
              NODE_ENV: "test",
              MONGODB_URI:
                "mongodb://" +
                host +
                "/medaxis_auth_test?replicaSet=medaxis-test",
            },
            stdio: "ignore",
            windowsHide: true,
          },
        );
        const [grantResult] = await once(grant, "exit");
        assert.equal(grantResult, 0);
        assert.equal(
          await RolePermission.countDocuments({
            hospitalId: a._id,
            roleId: role._id,
          }),
          clinicalPermissions.length,
        );
        assert.equal(
          await RolePermission.countDocuments({
            hospitalId: a._id,
            roleId: roleA._id,
            permission: { $in: [...clinicalPermissions] },
          }),
          0,
        );
        async function clinicalSession(member: NonNullable<typeof clinician>) {
          const user = await User.findById(member.userId).lean();
          assert.ok(user);
          const session = await createSession(user);
          const result = await send(
            "/auth/membership",
            "POST",
            { membershipId: String(member._id) },
            "__Host-medaxis_session=" + session.token,
            csrfFor(session.token),
          );
          assert.equal(result.status, 200, await result.clone().text());
          const data = authenticatedSessionSchema.parse(await result.json());
          const cookie = result.headers.get("Set-Cookie")!.split(";")[0]!;
          const path = "/tenant/clinical";
          return {
            request: (url: string, method = "GET", payload?: unknown) =>
              send(
                path + url,
                method,
                payload,
                cookie,
                data.csrfToken,
                origin,
                undefined,
                String(member._id),
              ),
            upload: (
              url: string,
              text: string,
              name = "synthetic.txt",
              mediaType = "text/plain",
            ) =>
              fetch(base + path + url, {
                method: "POST",
                body: text,
                headers: {
                  Origin: origin,
                  Cookie: cookie,
                  "X-MedAxis-Request": "1",
                  "X-CSRF-Token": data.csrfToken,
                  "X-MedAxis-Membership": String(member._id),
                  "Content-Type": "application/octet-stream",
                  "X-Clinical-Filename": encodeURIComponent(name),
                  "X-Clinical-Media-Type": mediaType,
                },
              }),
          };
        }
        const assigned = await clinicalSession(clinician);
        const receptionMember = await Membership.findById(memberA._id).lean();
        assert.ok(receptionMember);
        const reception = await clinicalSession(receptionMember);
        assert.equal((await reception.request("/visits")).status, 403);
        await RolePermission.insertMany(
          clinicalPermissions.map((permission) => ({
            hospitalId: a._id,
            roleId: roleA._id,
            permission,
          })),
        );
        const unrelated = await clinicalSession(receptionMember);
        assert.equal(
          (
            await unrelated.request("/visits", "POST", {
              appointmentId: String(completed._id),
            })
          ).status,
          404,
        );
        const outsideMember = await Membership.findById(otherMember._id).lean();
        assert.ok(outsideMember);
        await RolePermission.insertMany(
          clinicalPermissions.map((permission) => ({
            hospitalId: b._id,
            roleId: outsideMember.roleId,
            permission,
          })),
        );
        const outside = await clinicalSession(outsideMember);
        const eligible = await assigned.request("/queue");
        assert.equal(eligible.status, 200);
        assert.ok(
          (await eligible.json()).items.some(
            (row: { appointmentId: string }) =>
              row.appointmentId === String(completed._id),
          ),
        );
        const opening = await Promise.all([
          assigned.request("/visits", "POST", {
            appointmentId: String(completed._id),
          }),
          assigned.request("/visits", "POST", {
            appointmentId: String(completed._id),
          }),
        ]);
        assert.deepEqual(
          opening.map((response) => response.status).sort(),
          [200, 201],
          JSON.stringify(
            await Promise.all(
              opening.map((response) => response.clone().text()),
            ),
          ),
        );
        const visit = clinicalVisitSchema.parse(await opening[0]!.json());
        const path = "/visits/" + visit.id;
        assert.equal((await outside.request(path)).status, 404);
        assert.equal((await unrelated.request(path)).status, 404);
        assert.equal(
          (await assigned.request("/visits?patientId=" + visit.patientId))
            .status,
          200,
        );
        const narrative = "Synthetic note version one";
        const noteResult = await assigned.request(path + "/notes", "POST", {
          narrative,
          diagnoses: [{ name: "Synthetic diagnosis", code: "TEST" }],
        });
        assert.equal(noteResult.status, 201, await noteResult.clone().text());
        const note = await noteResult.json();
        const sign = (id: string) =>
          assigned.request(path + "/entries/" + id + "/sign", "POST", {});
        assert.equal(
          (
            await unrelated.request(
              path + "/entries/" + note.id + "/sign",
              "POST",
              {},
            )
          ).status,
          404,
        );
        assert.equal((await sign(note.id)).status, 200);
        assert.equal((await sign(note.id)).status, 409);
        const amended = await assigned.request(
          path + "/notes/amendments",
          "POST",
          {
            predecessorId: note.id,
            reason: "Synthetic correction",
            revision: {
              narrative: "Synthetic note version two",
              diagnoses: [],
            },
          },
        );
        assert.equal(amended.status, 201, await amended.clone().text());
        const revision = await amended.json();
        assert.equal((await sign(revision.id)).status, 200);
        const treatment = {
          instructions: "Synthetic test only",
          medications: [
            {
              medication: "Synthetic medication",
              dose: "Test dose",
              route: "Test route",
              frequency: "Test frequency",
              duration: "Test duration",
              instructions: "",
            },
          ],
        };
        const created = await assigned.request(
          path + "/prescriptions",
          "POST",
          treatment,
        );
        assert.equal(created.status, 201, await created.clone().text());
        const prescription = await created.json();
        const print = path + "/prescriptions/" + prescription.id + "/print";
        assert.equal((await assigned.request(print)).status, 404);
        assert.equal((await sign(prescription.id)).status, 200);
        assert.equal((await assigned.request(print)).status, 200);
        const newer = await assigned.request(
          path + "/prescriptions/amendments",
          "POST",
          {
            predecessorId: prescription.id,
            reason: "Synthetic update",
            revision: treatment,
          },
        );
        assert.equal(newer.status, 201, await newer.clone().text());
        assert.equal((await sign((await newer.json()).id)).status, 200);
        assert.equal((await assigned.request(print)).status, 409);
        const fileContent = "Synthetic confidential attachment";
        assert.equal(
          (
            await assigned.upload(
              path + "/attachments",
              fileContent,
              "fake.pdf",
              "application/pdf",
            )
          ).status,
          422,
        );
        assert.equal(
          (
            await assigned.upload(
              path + "/attachments",
              "synthetic rejection marker",
            )
          ).status,
          422,
        );
        assert.equal(
          (await outside.upload(path + "/attachments", fileContent)).status,
          404,
        );
        const uploaded = await assigned.upload(
          path + "/attachments",
          fileContent,
        );
        assert.equal(uploaded.status, 201, await uploaded.clone().text());
        const file = await uploaded.json();
        const sensitive = await ClinicalAttachment.findById(file.id).select(
          "+payload",
        );
        assert.ok(
          sensitive &&
            !Buffer.from(sensitive.payload).equals(Buffer.from(fileContent)),
        );
        const downloaded = await assigned.request(
          path + "/attachments/" + file.id,
        );
        assert.equal(downloaded.status, 200, await downloaded.clone().text());
        assert.match(
          downloaded.headers.get("Content-Disposition") ?? "",
          /^attachment/,
        );
        assert.equal(await downloaded.text(), fileContent);
        assert.equal(
          (await outside.request(path + "/attachments/" + file.id)).status,
          404,
        );
        const keys = new Map([
          ["rotation-one", Buffer.alloc(32, 10)],
          ["rotation-two", Buffer.alloc(32, 11)],
        ]);
        attachmentServices.active = { id: "rotation-one", keys };
        const rotated = await assigned.upload(
          path + "/attachments",
          fileContent,
        );
        assert.equal(rotated.status, 201, await rotated.clone().text());
        const rotatedFile = await rotated.json();
        assert.equal(
          (await ClinicalAttachment.findById(rotatedFile.id).lean())?.keyId,
          "rotation-one",
        );
        attachmentServices.active = { id: "rotation-two", keys };
        assert.equal(
          await (
            await assigned.request(path + "/attachments/" + rotatedFile.id)
          ).text(),
          fileContent,
        );
        assert.equal(
          await (
            await assigned.request(path + "/attachments/" + file.id)
          ).text(),
          fileContent,
        );
        attachmentServices.active = {
          id: "rotation-two",
          keys: new Map([["rotation-two", Buffer.alloc(32, 11)]]),
        };
        assert.equal(
          (await assigned.request(path + "/attachments/" + rotatedFile.id))
            .status,
          503,
        );
        delete attachmentServices.active;
        const complete = clinicalVisitDetailSchema.parse(
          await (await assigned.request(path)).json(),
        );
        const original = complete.notes.find(({ id }) => id === note.id);
        assert.equal(original?.content.narrative, narrative);
        assert.ok(original?.signedAt && original.signerName);
        assert.equal(
          complete.notes.find(({ id }) => id === revision.id)?.predecessorId,
          note.id,
        );
        const audit = JSON.stringify(
          await HospitalAudit.find({
            hospitalId: a._id,
            event: /^CLINICAL_/,
          }).lean(),
        );
        assert.ok(
          audit.includes("CLINICAL_VISIT_VIEWED") &&
            audit.includes("CLINICAL_ATTACHMENT_DOWNLOADED"),
        );
        assert.ok(!audit.includes(narrative) && !audit.includes(fileContent));
      },
    );

    await suite.test(
      "enforces laboratory transitions, independent verification, and private report access",
      async () => {
        const encounter = await Encounter.findOne({ hospitalId: a._id }).lean();
        assert.ok(encounter);
        const doctor = await DoctorProfile.findOne({
          _id: encounter.doctorId,
          hospitalId: a._id,
        }).lean();
        assert.ok(doctor);
        const profile = await StaffProfile.findOne({
          _id: doctor.staffId,
          hospitalId: a._id,
        }).lean();
        assert.ok(profile);
        const physician = await Membership.findOne({
          _id: profile.membershipId,
          hospitalId: a._id,
        }).lean();
        assert.ok(physician);

        type Member = NonNullable<typeof physician>;
        type Grant = keyof typeof labGrants;
        const passwordHash = await hashPassword(samplePassword);
        const homeHospitalId = a._id;
        async function makeMember(label: string, hospitalId = homeHospitalId) {
          const user = await new User({
            name: "Synthetic " + label,
            email: label + "@lab.example",
            accountType: "HOSPITAL_USER",
            status: "ACTIVE",
            passwordHash,
          }).save();
          const role = await new Role({
            name: "Lab fixture " + label,
            hospitalId,
          }).save();
          return new Membership({
            hospitalId,
            userId: user._id,
            roleId: role._id,
            status: "ACTIVE",
          }).save();
        }
        async function operate(script: string, args: string[]) {
          const child = spawn(
            process.execPath,
            [
              "--import",
              "tsx",
              fileURLToPath(
                new URL("../laboratory/" + script + ".ts", import.meta.url),
              ),
              ...args,
            ],
            {
              env: {
                ...process.env,
                NODE_ENV: "test",
                MONGODB_URI:
                  "mongodb://" +
                  host +
                  "/medaxis_auth_test?replicaSet=medaxis-test",
              },
              stdio: "ignore",
              windowsHide: true,
            },
          );
          const [code] = await once(child, "exit");
          assert.equal(code, 0);
        }
        async function grant(
          member: Member,
          level: Grant,
          staff = true,
          patientId?: mongoose.Types.ObjectId,
        ) {
          if (staff) {
            await new StaffProfile({
              hospitalId: member.hospitalId,
              membershipId: member._id,
              displayName: "Synthetic " + level,
              email: member._id + "@lab.example",
              jobTitle: level,
              kind: "STAFF",
            }).save();
          }
          await new LabAccess({
            hospitalId: member.hospitalId,
            membershipId: member._id,
            userId: member.userId,
            permissions: [...labGrants[level]],
            patientId,
          }).save();
        }
        async function lab(member: Member) {
          const user = await User.findById(member.userId).lean();
          assert.ok(user);
          const session = await createSession(user);
          const selected = await send(
            "/auth/membership",
            "POST",
            { membershipId: String(member._id) },
            "__Host-medaxis_session=" + session.token,
            csrfFor(session.token),
          );
          assert.equal(selected.status, 200, await selected.clone().text());
          const data = authenticatedSessionSchema.parse(await selected.json());
          const cookie = selected.headers.get("Set-Cookie")?.split(";")[0];
          assert.ok(cookie);
          return (
            path: string,
            view?: string,
            method = "GET",
            body?: unknown,
          ) =>
            fetch(base + "/tenant/laboratory" + path, {
              method,
              headers: {
                Origin: origin,
                Cookie: cookie,
                "X-MedAxis-Request": "1",
                "X-CSRF-Token": data.csrfToken,
                "X-MedAxis-Membership": String(member._id),
                ...(view ? { "X-MedAxis-Lab-View": view } : {}),
                ...(body === undefined
                  ? {}
                  : { "Content-Type": "application/json" }),
              },
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
        }
        const catalogMember = await makeMember("catalog");
        const coordinateMember = await makeMember("coordinator");
        const techMember = await makeMember("technician");
        const unassignedMember = await makeMember("unassigned");
        const verifierMember = await makeMember("verifier");
        const foreignMember = await makeMember("foreign-verifier", b._id);
        const otherPatient = await makeMember("other-patient");
        const otherRecord = await Patient.findOne({
          hospitalId: a._id,
          _id: { $ne: encounter.patientId },
        }).lean();
        assert.ok(otherRecord);
        await grant(catalogMember, "catalog");
        await grant(coordinateMember, "coordinator");
        await grant(techMember, "technician");
        await grant(unassignedMember, "technician");
        await grant(verifierMember, "verifier");
        await grant(foreignMember, "verifier");
        await grant(otherPatient, "patient", false, otherRecord._id);
        await operate("access", ["doctor", String(physician._id)]);
        await operate("patient-account", [
          String(a._id),
          String(encounter.patientId),
          "patient@lab.example",
        ]);
        const linkedUser = await User.findOne({
          email: "patient@lab.example",
        }).lean();
        assert.ok(linkedUser);
        const linkedMember = await Membership.findOne({
          hospitalId: a._id,
          userId: linkedUser._id,
        }).lean();
        assert.ok(linkedMember);
        const catalogApi = await lab(catalogMember),
          ordering = await lab(physician),
          coordinator = await lab(coordinateMember);
        const technician = await lab(techMember),
          unassigned = await lab(unassignedMember);
        const verifier = await lab(verifierMember),
          foreign = await lab(foreignMember);
        const patient = await lab(linkedMember),
          wrongPatient = await lab(otherPatient);
        const testData = {
          code: "SYNTH-01",
          name: "Synthetic test",
          specimen: "Synthetic specimen",
          unit: "µg/L",
          referenceRange: "Fixture interval",
        };
        const inserted = await catalogApi(
          "/catalog",
          undefined,
          "POST",
          testData,
        );
        assert.equal(inserted.status, 201, await inserted.clone().text());
        const test = testDefinition.parse(await inserted.json());
        assert.equal(
          (await catalogApi("/catalog", undefined, "POST", testData)).status,
          409,
        );
        assert.equal(
          (await coordinator("/catalog", undefined, "POST", testData)).status,
          403,
        );
        const requested = {
          encounterId: String(encounter._id),
          testId: test.id,
          requestKey: String(new mongoose.Types.ObjectId()),
        };
        const repeated = await Promise.all([
          ordering("/orders", undefined, "POST", requested),
          ordering("/orders", undefined, "POST", requested),
        ]);
        const [order, duplicateOrder] = await Promise.all(
          repeated.map(async (response) => {
            assert.equal(response.status, 201, await response.clone().text());
            return labRecord.parse(await response.json());
          }),
        );
        assert.ok(order && duplicateOrder);
        assert.equal(order.id, duplicateOrder.id);
        const path = "/orders/" + order.id;
        assert.equal(
          (await patient(path + "/report.pdf", "lab.patient")).status,
          404,
        );
        assert.equal(
          (
            await verifier(path + "/finalize", undefined, "POST", {
              version: 0,
            })
          ).status,
          409,
        );
        const collected = await coordinator(
          path + "/collect",
          undefined,
          "POST",
          { version: 0, accession: "synthetic-sample" },
        );
        assert.equal(collected.status, 200, await collected.clone().text());
        assert.equal(
          labRecord.parse(await collected.json()).accession,
          "SYNTHETIC-SAMPLE",
        );
        assert.equal(
          (
            await coordinator(path + "/assign", undefined, "POST", {
              version: 0,
              membershipId: String(techMember._id),
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await coordinator(path + "/assign", undefined, "POST", {
              version: 1,
              membershipId: String(foreignMember._id),
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await coordinator(path + "/assign", undefined, "POST", {
              version: 1,
              membershipId: String(techMember._id),
            })
          ).status,
          200,
        );
        const result = { version: 2, result: "Synthetic result only" };
        assert.equal(
          (await unassigned(path + "/result", undefined, "POST", result))
            .status,
          404,
        );
        assert.equal(
          (await technician(path + "/result", undefined, "POST", result))
            .status,
          200,
        );
        const doctorHistory = labQueue.parse(
          await (await ordering("/orders", "lab.doctor")).json(),
        );
        assert.equal(doctorHistory.items[0]?.result, undefined);
        const patientHistory = labQueue.parse(
          await (await patient("/orders", "lab.patient")).json(),
        );
        assert.equal(patientHistory.items.length, 0);
        await LabAccess.updateOne(
          { hospitalId: a._id, membershipId: techMember._id },
          { $addToSet: { permissions: "lab.verify" } },
        );
        assert.equal(
          (
            await technician(path + "/verify", undefined, "POST", {
              version: 3,
            })
          ).status,
          409,
        );
        assert.equal(
          (await foreign(path + "/verify", undefined, "POST", { version: 3 }))
            .status,
          404,
        );
        assert.equal(
          (await verifier(path + "/verify", undefined, "POST", { version: 3 }))
            .status,
          200,
        );
        assert.equal(
          (
            await technician(path + "/result", undefined, "POST", {
              ...result,
              version: 4,
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await verifier(path + "/finalize", undefined, "POST", {
              version: 4,
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await verifier(path + "/finalize", undefined, "POST", {
              version: 5,
            })
          ).status,
          409,
        );
        const pdf = await patient(path + "/report.pdf", "lab.patient");
        assert.equal(pdf.status, 200, await pdf.clone().text());
        assert.match(
          pdf.headers.get("Content-Type") ?? "",
          /^application\/pdf/,
        );
        assert.equal(pdf.headers.get("Cache-Control"), "no-store");
        assert.equal(
          Buffer.from(await pdf.arrayBuffer())
            .subarray(0, 5)
            .toString(),
          "%PDF-",
        );
        assert.equal(
          (await wrongPatient(path + "/report.pdf", "lab.patient")).status,
          404,
        );
        assert.equal(
          (await foreign(path + "/report.pdf", "lab.verify")).status,
          404,
        );
        assert.equal(
          (await ordering(path + "/report.pdf", "lab.doctor")).status,
          200,
        );
        const history = labQueue.parse(
          await (await patient("/orders", "lab.patient")).json(),
        );
        assert.equal(history.items[0]?.result, result.result);
        const audit = JSON.stringify(
          await HospitalAudit.find({
            hospitalId: a._id,
            event: /^LAB_/,
          }).lean(),
        );
        assert.ok(
          audit.includes("LAB_FINALIZE") &&
            audit.includes("LAB_REPORT_DOWNLOADED"),
        );
        assert.ok(
          !audit.includes(result.result) && !audit.includes("SYNTHETIC-SAMPLE"),
        );
        await operate("access", ["--revoke", String(linkedMember._id)]);
        assert.equal(
          (await patient(path + "/report.pdf", "lab.patient")).status,
          403,
        );
      },
    );

    await suite.test(
      "keeps pharmacy stock, prescription fills, returns, and hospital access consistent",
      async () => {
        const homeId = a._id;
        const foreignId = b._id;
        const passwordHash = await hashPassword(samplePassword);
        async function member(label: string, hospitalId = homeId) {
          const user = await new User({
            name: "Synthetic " + label,
            email: label + "@pharmacy.example",
            accountType: "HOSPITAL_USER",
            status: "ACTIVE",
            passwordHash,
          }).save();
          const role = await new Role({
            name: "Pharmacy fixture " + label,
            hospitalId,
          }).save();
          const account = await new Membership({
            hospitalId,
            userId: user._id,
            roleId: role._id,
            status: "ACTIVE",
          }).save();
          await new StaffProfile({
            hospitalId,
            membershipId: account._id,
            displayName: "Synthetic " + label,
            email: user.email,
            jobTitle: label,
            kind: "STAFF",
          }).save();
          return account;
        }
        const manager = await member("inventory");
        const first = await member("pharmacist-a");
        const second = await member("pharmacist-b");
        const stockCounter = await member("adjustment");
        const outside = await member("foreign-pharmacist", foreignId);
        const child = spawn(
          process.execPath,
          [
            "--import",
            "tsx",
            fileURLToPath(new URL("../pharmacy/access.ts", import.meta.url)),
            "inventory",
            String(manager._id),
          ],
          {
            env: {
              ...process.env,
              NODE_ENV: "test",
              MONGODB_URI:
                "mongodb://" +
                host +
                "/medaxis_auth_test?replicaSet=medaxis-test",
            },
            stdio: "ignore",
            windowsHide: true,
          },
        );
        assert.equal((await once(child, "exit"))[0], 0);
        await PharmacyAccess.insertMany([
          ...[first, second, outside].map(({ _id, userId, hospitalId }) => ({
            hospitalId,
            membershipId: _id,
            userId,
            permissions: [...pharmacyGrants.pharmacist],
          })),
          {
            hospitalId: homeId,
            membershipId: stockCounter._id,
            userId: stockCounter.userId,
            permissions: [...pharmacyGrants.adjustment],
          },
        ]);
        async function loginAs(
          account: {
            _id: mongoose.Types.ObjectId;
            userId: mongoose.Types.ObjectId;
          },
          area = "/tenant/pharmacy",
        ) {
          const user = await User.findById(account.userId).lean();
          assert.ok(user);
          const issued = await createSession(user);
          const selected = await send(
            "/auth/membership",
            "POST",
            { membershipId: String(account._id) },
            "__Host-medaxis_session=" + issued.token,
            csrfFor(issued.token),
          );
          assert.equal(selected.status, 200, await selected.clone().text());
          const auth = authenticatedSessionSchema.parse(await selected.json());
          const cookie = selected.headers.get("Set-Cookie")?.split(";")[0];
          assert.ok(cookie);
          return (path: string, method = "GET", body?: unknown) =>
            send(
              area + path,
              method,
              body,
              cookie,
              auth.csrfToken,
              origin,
              undefined,
              String(account._id),
            );
        }
        const inventory = await loginAs(manager),
          pharmacy = await loginAs(first),
          otherPharmacy = await loginAs(second);
        const adjustment = await loginAs(stockCounter),
          foreign = await loginAs(outside);
        const pharmacyKey = () => String(new mongoose.Types.ObjectId());
        async function expectResponse(response: Response, status: number) {
          assert.equal(response.status, status, await response.clone().text());
          return response.json() as Promise<unknown>;
        }
        const common = {
          genericName: "Synthetic generic",
          brandName: "Synthetic brand",
          strength: "Fixture strength",
          unit: "fixture unit",
          lowStock: 2,
          salePriceMinor: 250,
        };
        const direct = medicineSchema.parse(
          await expectResponse(
            await inventory("/medicines", "POST", {
              ...common,
              code: "SYNTH-OTC",
              prescriptionRequired: false,
            }),
            201,
          ),
        );
        const restricted = medicineSchema.parse(
          await expectResponse(
            await inventory("/medicines", "POST", {
              ...common,
              genericName: "Synthetic restricted",
              code: "SYNTH-RX",
              prescriptionRequired: true,
            }),
            201,
          ),
        );
        assert.equal(
          (
            await pharmacy("/medicines", "POST", {
              ...common,
              code: "DENIED",
              prescriptionRequired: false,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await inventory("/medicines", "POST", {
              ...common,
              code: "SYNTH-OTC",
              prescriptionRequired: false,
            })
          ).status,
          409,
        );
        const source = supplierSchema.parse(
          await expectResponse(
            await inventory("/suppliers", "POST", {
              code: "SYNTH-SUP",
              name: "Synthetic supplier",
              contact: "",
            }),
            201,
          ),
        );
        const purchase = {
          key: pharmacyKey(),
          medicineId: direct.id,
          supplierId: source.id,
          lot: "SYNTH-LOT",
          expiry: "2099-01-01",
          quantity: 6,
          unitCostMinor: 120,
          purchaseReference: "Synthetic PO",
        };
        const receipt = movementSchema.parse(
          await expectResponse(
            await inventory("/purchases", "POST", purchase),
            201,
          ),
        );
        const retry = movementSchema.parse(
          await expectResponse(
            await inventory("/purchases", "POST", purchase),
            201,
          ),
        );
        assert.equal(retry.id, receipt.id);
        assert.equal(receipt.availableAfter, 6);
        assert.equal(
          (await inventory("/purchases", "POST", { ...purchase, quantity: 1 }))
            .status,
          409,
        );
        assert.equal(
          (
            await inventory("/purchases", "POST", {
              ...purchase,
              key: pharmacyKey(),
              expiry: "2001-01-01",
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await inventory("/purchases", "POST", {
              ...purchase,
              key: pharmacyKey(),
              expiry: "2099-01-02",
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await foreign("/sales", "POST", {
              key: pharmacyKey(),
              batchId: receipt.batchId,
              quantity: 1,
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await inventory("/adjustments", "POST", {
              key: pharmacyKey(),
              batchId: receipt.batchId,
              quantity: 1,
              direction: "ADD",
              reason: "Fixture count",
            })
          ).status,
          403,
        );
        const requests = await Promise.all(
          [pharmacy, otherPharmacy].map((actor) =>
            actor("/sales", "POST", {
              key: pharmacyKey(),
              batchId: receipt.batchId,
              quantity: 4,
            }),
          ),
        );
        assert.deepEqual(
          requests.map((response) => response.status).sort(),
          [201, 409],
        );
        const success = requests.find((response) => response.status === 201);
        assert.ok(success);
        const sale = movementSchema.parse(await success.json());
        assert.equal(sale.availableAfter, 2);
        const returned = movementSchema.parse(
          await expectResponse(
            await pharmacy("/returns", "POST", {
              key: pharmacyKey(),
              movementId: sale.id,
              quantity: 3,
              reason: "Synthetic return",
            }),
            201,
          ),
        );
        assert.equal(returned.availableAfter, 2);
        assert.equal(returned.quarantinedAfter, 3);
        assert.equal(
          (
            await otherPharmacy("/returns", "POST", {
              key: pharmacyKey(),
              movementId: sale.id,
              quantity: 2,
              reason: "Excess return",
            })
          ).status,
          409,
        );
        const discarded = movementSchema.parse(
          await expectResponse(
            await adjustment("/adjustments", "POST", {
              key: pharmacyKey(),
              batchId: receipt.batchId,
              quantity: 1,
              direction: "REMOVE_QUARANTINE",
              reason: "Synthetic disposal",
            }),
            201,
          ),
        );
        assert.equal(discarded.quarantinedAfter, 2);
        const low = lowStockPage.parse(
          await expectResponse(await inventory("/alerts/low-stock"), 200),
        );
        assert.equal(
          low.items.find((item) => item.id === direct.id)?.available,
          2,
        );
        await StockBatch.collection.updateOne(
          {
            hospitalId: homeId,
            _id: new mongoose.Types.ObjectId(receipt.batchId),
          },
          { $set: { expiry: "2001-01-01" } },
        );
        const expired = stockBatchPage.parse(
          await expectResponse(await inventory("/batches?expired=true"), 200),
        );
        assert.equal(expired.items[0]?.id, receipt.batchId);
        assert.equal(
          (
            await pharmacy("/sales", "POST", {
              key: pharmacyKey(),
              batchId: receipt.batchId,
              quantity: 1,
            })
          ).status,
          409,
        );

        const issue = movementSchema.parse(
          await expectResponse(
            await inventory("/purchases", "POST", {
              ...purchase,
              key: pharmacyKey(),
              medicineId: restricted.id,
              lot: "SYNTH-RX",
              quantity: 10,
            }),
            201,
          ),
        );
        assert.equal(
          (
            await pharmacy("/sales", "POST", {
              key: pharmacyKey(),
              batchId: issue.batchId,
              quantity: 1,
            })
          ).status,
          409,
        );
        const encounter = await Encounter.findOne({
          hospitalId: homeId,
        }).lean();
        assert.ok(encounter);
        const doctor = await DoctorProfile.findOne({
          hospitalId: homeId,
          _id: encounter.doctorId,
        }).lean();
        assert.ok(doctor);
        const employee = await StaffProfile.findOne({
          hospitalId: homeId,
          _id: doctor.staffId,
        }).lean();
        assert.ok(employee);
        const clinician = await Membership.findOne({
          hospitalId: homeId,
          _id: employee.membershipId,
        }).lean();
        assert.ok(clinician);
        const clinical = await loginAs(clinician, "/tenant/clinical");
        const visit = "/visits/" + encounter._id;
        const rxContent = {
          medications: [
            {
              medication: medicineLabel(restricted),
              dose: "Fixture dose",
              route: "Fixture route",
              frequency: "Fixture frequency",
              duration: "Fixture duration",
              instructions: "Synthetic directions",
              pharmacy: { medicineId: restricted.id, quantity: 5 },
            },
          ],
          instructions: "",
        };
        const rx = clinicalPrescriptionSchema.parse(
          await expectResponse(
            await clinical(visit + "/prescriptions", "POST", rxContent),
            201,
          ),
        );
        assert.equal((await pharmacy("/prescriptions/" + rx.id)).status, 404);
        await expectResponse(
          await clinical(visit + "/entries/" + rx.id + "/sign", "POST", {}),
          200,
        );
        assert.equal((await foreign("/prescriptions/" + rx.id)).status, 404);
        assert.equal((await inventory("/prescriptions/" + rx.id)).status, 403);
        const view = pharmacyPrescription.parse(
          await expectResponse(await pharmacy("/prescriptions/" + rx.id), 200),
        );
        assert.equal(view.medications[0]?.remaining, 5);
        const fill = {
          key: pharmacyKey(),
          prescriptionId: rx.id,
          batchId: issue.batchId,
          quantity: 3,
        };
        const partial = movementSchema.parse(
          await expectResponse(await pharmacy("/dispenses", "POST", fill), 201),
        );
        assert.equal(partial.availableAfter, 7);
        assert.equal(
          (
            await pharmacy("/dispenses", "POST", {
              ...fill,
              key: pharmacyKey(),
            })
          ).status,
          409,
        );
        const amendment = clinicalPrescriptionSchema.parse(
          await expectResponse(
            await clinical(visit + "/prescriptions/amendments", "POST", {
              predecessorId: rx.id,
              reason: "Synthetic revision",
              revision: rxContent,
            }),
            201,
          ),
        );
        await expectResponse(
          await clinical(
            visit + "/entries/" + amendment.id + "/sign",
            "POST",
            {},
          ),
          200,
        );
        assert.equal((await pharmacy("/prescriptions/" + rx.id)).status, 409);
        const amended = pharmacyPrescription.parse(
          await expectResponse(
            await pharmacy("/prescriptions/" + amendment.id),
            200,
          ),
        );
        assert.equal(amended.medications[0]?.remaining, 2);
        const last = {
          key: pharmacyKey(),
          prescriptionId: amendment.id,
          batchId: issue.batchId,
          quantity: 2,
        };
        const fills = await Promise.all([
          pharmacy("/dispenses", "POST", last),
          otherPharmacy("/dispenses", "POST", { ...last, key: pharmacyKey() }),
        ]);
        assert.deepEqual(
          fills.map((response) => response.status).sort(),
          [201, 409],
        );
        const exhausted = pharmacyPrescription.parse(
          await expectResponse(
            await pharmacy("/prescriptions/" + amendment.id),
            200,
          ),
        );
        assert.equal(exhausted.medications[0]?.remaining, 0);
        const ledger = movementPage.parse(
          await expectResponse(
            await inventory("/movements?batchId=" + receipt.batchId),
            200,
          ),
        );
        assert.equal(
          ledger.items.reduce((total, item) => total + item.availableDelta, 0),
          2,
        );
        assert.equal(
          ledger.items.reduce((total, item) => total + item.quarantineDelta, 0),
          2,
        );
        const audit = JSON.stringify(
          await HospitalAudit.find({
            hospitalId: homeId,
            event: /^PHARMACY_/,
          }).lean(),
        );
        assert.ok(
          audit.includes("PHARMACY_DISPENSE") &&
            audit.includes("PHARMACY_PRESCRIPTION_VIEWED"),
        );
        assert.ok(
          !audit.includes("Synthetic directions") &&
            !audit.includes("Synthetic return"),
        );
      },
    );

    await suite.test(
      "posts tenant-scoped invoices, bounded payments and refunds, and reconciles daily revenue",
      async () => {
        const hospitalId = a._id;
        const visit = await Encounter.findOne({ hospitalId }).lean();
        assert.ok(visit);
        const lab = await LabOrder.findOne({
          hospitalId,
          patientId: visit.patientId,
          stage: "FINALIZED",
        }).lean();
        const dispensed = await StockMovement.findOne({
          hospitalId,
          kind: "DISPENSE",
        }).lean();
        assert.ok(lab && dispensed);
        const passwordHash = await hashPassword(samplePassword);
        async function session(
          label: string,
          tenant: mongoose.Types.ObjectId,
          permissions: string[],
        ) {
          const user = await new User({
            email: label + "@billing.example",
            name: "Synthetic " + label,
            passwordHash,
            accountType: "HOSPITAL_USER",
            status: "ACTIVE",
          }).save();
          const role = await new Role({
            hospitalId: tenant,
            name: label,
          }).save();
          const membership = await new Membership({
            hospitalId: tenant,
            userId: user._id,
            roleId: role._id,
            status: "ACTIVE",
          }).save();
          await RolePermission.insertMany(
            permissions.map((permission) => ({
              hospitalId: tenant,
              roleId: role._id,
              permission,
            })),
          );
          const auth = await createSession(user);
          const selected = await send(
            "/auth/membership",
            "POST",
            { membershipId: String(membership._id) },
            "__Host-medaxis_session=" + auth.token,
            csrfFor(auth.token),
          );
          assert.equal(selected.status, 200, await selected.clone().text());
          const data = authenticatedSessionSchema.parse(await selected.json());
          const cookie = selected.headers.get("Set-Cookie")?.split(";")[0];
          assert.ok(cookie);
          return (path: string, method = "GET", payload?: unknown) =>
            send(
              "/tenant/billing" + path,
              method,
              payload,
              cookie,
              data.csrfToken,
              origin,
              undefined,
              String(membership._id),
            );
        }
        for (const key of billingPermissions)
          await Permission.updateOne(
            { key },
            { $setOnInsert: { key, scope: "HOSPITAL" } },
            { upsert: true },
          );
        const cashier = await session("cashier", hospitalId, [
          "billing.view",
          "billing.manage",
        ]);
        const manager = await session("refund-manager", hospitalId, [
          "billing.view",
          "billing.refund",
        ]);
        const outside = await session("foreign-finance", b._id, [
          "billing.view",
          "billing.manage",
          "billing.refund",
        ]);
        const unprivileged = await session("unprivileged", hospitalId, []);
        const key = () => String(new mongoose.Types.ObjectId());
        async function body(
          response: Response,
          status: number,
        ): Promise<unknown> {
          assert.equal(response.status, status, await response.clone().text());
          return response.json();
        }
        const patient = billingPatient.parse(
          await body(
            await cashier("/patient?number=" + visit.patientNumber),
            200,
          ),
        );
        assert.equal(patient.id, String(visit.patientId));
        assert.equal(
          (await outside("/patient?number=" + visit.patientNumber)).status,
          404,
        );
        const lines = [
          {
            kind: "CONSULTATION",
            sourceId: String(visit.appointmentId),
            amountMinor: 500,
          },
          { kind: "LAB", sourceId: String(lab._id), amountMinor: 200 },
          { kind: "MEDICINE", sourceId: String(dispensed._id) },
        ];
        for (const line of lines) {
          const listed = sourcePage.parse(
            await body(
              await cashier(
                "/patients/" + patient.id + "/sources?kind=" + line.kind,
              ),
              200,
            ),
          );
          assert.ok(listed.items.some((item) => item.id === line.sourceId));
        }
        const input = {
          key: key(),
          patientId: patient.id,
          lines,
          discountMinor: 50,
        };
        assert.equal((await outside("/invoices", "POST", input)).status, 404);
        assert.equal((await unprivileged("/invoices")).status, 403);
        const invoice = invoiceEntry.parse(
          await body(await cashier("/invoices", "POST", input), 201),
        );
        assert.equal(invoice.totalMinor, invoice.subtotalMinor - 50);
        assert.equal(invoice.lines.length, 3);
        assert.equal(
          invoiceEntry.parse(
            await body(await cashier("/invoices", "POST", input), 201),
          ).id,
          invoice.id,
        );
        assert.equal(
          (await cashier("/invoices", "POST", { ...input, key: key() })).status,
          409,
        );
        const path = "/invoices/" + invoice.id;
        assert.equal((await outside(path)).status, 404);
        const first = {
          key: key(),
          amountMinor: 100,
          method: "CASH",
          reference: "Synthetic cash receipt",
        };
        const paid = paymentEntry.parse(
          await body(await cashier(path + "/payments", "POST", first), 201),
        );
        assert.equal(
          paymentEntry.parse(
            await body(await cashier(path + "/payments", "POST", first), 201),
          ).id,
          paid.id,
        );
        assert.equal(
          (
            await cashier(path + "/payments", "POST", {
              ...first,
              amountMinor: 200,
            })
          ).status,
          409,
        );
        const close = {
          ...first,
          key: key(),
          amountMinor: invoice.totalMinor - 100,
        };
        const concurrent = await Promise.all([
          cashier(path + "/payments", "POST", close),
          cashier(path + "/payments", "POST", { ...close, key: key() }),
        ]);
        assert.deepEqual(
          concurrent.map((response) => response.status).sort(),
          [201, 409],
        );
        const refunds = {
          key: key(),
          paymentId: paid.id,
          amountMinor: 60,
          reason: "Synthetic refunded amount",
          reference: "",
        };
        assert.equal(
          (await cashier(path + "/refunds", "POST", refunds)).status,
          403,
        );
        const race = await Promise.all([
          manager(path + "/refunds", "POST", refunds),
          manager(path + "/refunds", "POST", { ...refunds, key: key() }),
        ]);
        assert.deepEqual(
          race.map((response) => response.status).sort(),
          [201, 409],
        );
        const result = invoiceDetail.parse(
          await body(await cashier(path), 200),
        );
        assert.equal(result.invoice.balanceMinor, 60);
        assert.equal(result.payments.length, 2);
        assert.equal(result.refunds.length, 1);
        const receiptPath = path + "/payments/" + paid.id + "/receipt";
        const receipt = receiptSchema.parse(
          await body(await cashier(receiptPath), 200),
        );
        assert.equal(receipt.payment.refundedMinor, 60);
        assert.equal((await outside(receiptPath)).status, 404);
        const revenue = revenueSchema.parse(
          await body(await cashier("/revenue"), 200),
        );
        assert.deepEqual(revenue.items, [
          {
            currency: invoice.currency,
            paymentsMinor: invoice.totalMinor,
            refundsMinor: 60,
            netMinor: invoice.totalMinor - 60,
          },
        ]);
        const audit = JSON.stringify(
          await HospitalAudit.find({ hospitalId, event: /^BILLING_/ }).lean(),
        );
        assert.ok(
          audit.includes("BILLING_REFUND_RECORDED") &&
            audit.includes("BILLING_RECEIPT_VIEWED"),
        );
        assert.ok(
          !audit.includes(first.reference) && !audit.includes(refunds.reason),
        );
      },
    );

    await suite.test(
      "scopes live hospital settings to the selected membership and current grant",
      async () => {
        const user = await User.findById(hospitalUser._id).lean();
        const membership = await Membership.findById(memberA._id).lean();
        assert.ok(user && membership);
        await Permission.updateOne(
          { key: "settings.manage" },
          { $setOnInsert: { key: "settings.manage", scope: "HOSPITAL" } },
          { upsert: true },
        );
        const grant = {
          hospitalId: a._id,
          roleId: membership.roleId,
          permission: "settings.manage",
        };
        await RolePermission.deleteOne(grant);
        const session = await createSession(user);
        const selected = await send(
          "/auth/membership",
          "POST",
          { membershipId: String(memberA._id) },
          "__Host-medaxis_session=" + session.token,
          csrfFor(session.token),
        );
        assert.equal(selected.status, 200, await selected.clone().text());
        const context = authenticatedSessionSchema.parse(await selected.json());
        const cookie = selected.headers.get("Set-Cookie")?.split(";")[0];
        assert.ok(cookie);
        const write = (expected?: string, path = "/tenant/settings") =>
          send(
            path,
            "PUT",
            { timeZone: "Asia/Karachi", locale: "en-PK", currency: "PKR" },
            cookie,
            context.csrfToken,
            origin,
            undefined,
            expected,
          );
        assert.equal((await write(String(memberA._id))).status, 403);
        await RolePermission.create(grant);
        assert.equal((await write(undefined, "/tenant/settings/")).status, 409);
        assert.equal((await write(String(memberB._id))).status, 409);
        assert.equal((await write(String(memberA._id))).status, 200);
        const after = await send(
          "/tenant/settings",
          "GET",
          undefined,
          cookie,
          undefined,
          origin,
          undefined,
          String(memberA._id),
        );
        assert.equal(after.status, 200);
        assert.equal((await after.json()).currency, "PKR");
        assert.notEqual(
          (await HospitalSettings.findOne({ hospitalId: b._id }).lean())
            ?.currency,
          "PKR",
        );
        assert.ok(
          await HospitalAudit.exists({
            hospitalId: a._id,
            actorId: user._id,
            event: "HOSPITAL_SETTINGS_UPDATED",
          }),
        );
        await RolePermission.deleteOne(grant);
        assert.equal((await write(String(memberA._id))).status, 403);
      },
    );

    await suite.test(
      "limits nurse care to assigned visits and preserves audited vital observations",
      async () => {
        const hospitalId = a._id;
        const foreignId = b._id;
        const visit = await Encounter.findOne({ hospitalId }).lean();
        assert.ok(visit);
        const profile = await DoctorProfile.findOne({
          hospitalId,
          _id: visit.doctorId,
        }).lean();
        assert.ok(profile);
        const staff = await StaffProfile.findOne({
          hospitalId,
          _id: profile.staffId,
        }).lean();
        assert.ok(staff);
        const doctor = await Membership.findOne({
          hospitalId,
          _id: staff.membershipId,
        }).lean();
        assert.ok(doctor);
        const passwordHash = await hashPassword(samplePassword);
        async function nurse(label: string, tenant: mongoose.Types.ObjectId) {
          const user = await new User({
            name: label,
            email: label + "@care.example",
            accountType: "HOSPITAL_USER",
            status: "ACTIVE",
            passwordHash,
          }).save();
          const role = await new Role({
            hospitalId: tenant,
            name: label,
          }).save();
          const membership = await new Membership({
            hospitalId: tenant,
            roleId: role._id,
            userId: user._id,
            status: "ACTIVE",
          }).save();
          await new StaffProfile({
            hospitalId: tenant,
            membershipId: membership._id,
            kind: "STAFF",
            jobTitle: "Nurse",
            displayName: label,
            email: user.email,
          }).save();
          await RolePermission.insertMany(
            nursingPermissions.map((permission) => ({
              hospitalId: tenant,
              roleId: role._id,
              permission,
            })),
          );
          return membership;
        }
        for (const key of nursingPermissions)
          await Permission.updateOne(
            { key },
            { $setOnInsert: { key, scope: "HOSPITAL" } },
            { upsert: true },
          );
        const assigned = await nurse("synthetic-assigned", hospitalId);
        const unrelated = await nurse("synthetic-unrelated", hospitalId);
        const foreign = await nurse("synthetic-foreign", foreignId);
        async function useCare(member: NonNullable<typeof doctor>) {
          const user = await User.findById(member.userId).lean();
          assert.ok(user);
          const issued = await createSession(user);
          const selected = await send(
            "/auth/membership",
            "POST",
            { membershipId: String(member._id) },
            "__Host-medaxis_session=" + issued.token,
            csrfFor(issued.token),
          );
          assert.equal(selected.status, 200, await selected.clone().text());
          const auth = authenticatedSessionSchema.parse(await selected.json());
          const cookie = selected.headers.get("Set-Cookie")?.split(";")[0];
          assert.ok(cookie);
          return (
            path: string,
            method = "GET",
            data?: unknown,
            area = "/tenant/care",
          ) =>
            send(
              area + path,
              method,
              data,
              cookie,
              auth.csrfToken,
              origin,
              undefined,
              String(member._id),
            );
        }
        const physician = await useCare(doctor),
          nursing = await useCare(assigned),
          other = await useCare(unrelated),
          outside = await useCare(foreign);
        const path = "/visits/" + visit._id;
        const doctorPath = "/doctor" + path;
        const request = {
          key: String(new mongoose.Types.ObjectId()),
          pulseBpm: 71,
          temperatureC: 36.4,
        };
        assert.equal(
          (await nursing(path + "/vitals", "POST", request)).status,
          404,
        );
        assert.equal(
          (
            await nursing(doctorPath + "/assignments", "PUT", {
              membershipId: String(assigned._id),
              active: true,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await physician(doctorPath + "/assignments", "PUT", {
              membershipId: String(foreign._id),
              active: true,
            })
          ).status,
          404,
        );
        const candidates = nursePage.parse(
          await (await physician(doctorPath + "/nurses")).json(),
        );
        assert.ok(
          candidates.items.some((item) => item.id === String(assigned._id)),
        );
        assert.ok(
          !candidates.items.some((item) => item.id === String(foreign._id)),
        );
        assert.equal(
          (
            await physician(doctorPath + "/assignments", "PUT", {
              membershipId: String(assigned._id),
              active: true,
            })
          ).status,
          204,
        );
        const queue = careQueue.parse(await (await nursing("/queue")).json());
        assert.equal(queue.items[0]?.id, String(visit._id));
        assert.equal((await other(path + "/vitals")).status, 404);
        assert.equal((await outside(path + "/vitals")).status, 404);
        assert.equal(
          (
            await nursing(path + "/vitals", "POST", {
              ...request,
              oxygenPercent: 101,
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await nursing(path + "/vitals", "POST", {
              ...request,
              systolicMmHg: 120,
            })
          ).status,
          422,
        );
        const saved = await nursing(path + "/vitals", "POST", request);
        assert.equal(saved.status, 201, await saved.clone().text());
        const observation = vitalEntry.parse(await saved.json());
        assert.equal(
          vitalEntry.parse(
            await (await nursing(path + "/vitals", "POST", request)).json(),
          ).id,
          observation.id,
        );
        assert.equal(
          (
            await nursing(path + "/vitals", "POST", {
              ...request,
              pulseBpm: 72,
            })
          ).status,
          409,
        );
        const chart = vitalsPage.parse(
          await (await physician(doctorPath + "/vitals")).json(),
        );
        assert.equal(chart.items[0]?.values.pulseBpm, 71);
        assert.equal(
          (await nursing(path, "GET", undefined, "/tenant/clinical")).status,
          403,
        );
        assert.equal(
          (
            await physician(doctorPath + "/assignments", "PUT", {
              membershipId: String(assigned._id),
              active: false,
            })
          ).status,
          204,
        );
        assert.equal((await nursing(path + "/vitals")).status, 404);
        assert.equal((await physician(doctorPath + "/vitals")).status, 200);
        assert.ok(
          await HospitalAudit.exists({
            hospitalId,
            targetId: observation.id,
            event: "CARE_VITALS_RECORDED",
          }),
        );
      },
    );

    await suite.test(
      "reconciles scoped reports and retries recipient-scoped notifications",
      async () => {
        const hospitalId = a._id,
          foreignId = b._id;
        const passwordHash = await hashPassword(samplePassword);
        async function finance(
          label: string,
          tenant: mongoose.Types.ObjectId,
          permissions: string[],
        ) {
          const user = await new User({
            name: label,
            email: label + "@report.example",
            accountType: "HOSPITAL_USER",
            status: "ACTIVE",
            passwordHash,
          }).save();
          const role = await new Role({
            hospitalId: tenant,
            name: label,
          }).save();
          const membership = await new Membership({
            hospitalId: tenant,
            roleId: role._id,
            userId: user._id,
            status: "ACTIVE",
          }).save();
          await RolePermission.insertMany(
            permissions.map((permission) => ({
              hospitalId: tenant,
              roleId: role._id,
              permission,
            })),
          );
          return { user, membership, role };
        }
        for (const key of reportPermissions)
          await Permission.updateOne(
            { key },
            { $setOnInsert: { key, scope: "HOSPITAL" } },
            { upsert: true },
          );
        const exporter = await finance("synthetic-exporter", hospitalId, [
          "reports.view",
          "reports.export",
          "appointments.manage",
          "settings.manage",
          "staff.manage",
        ]);
        const viewer = await finance("synthetic-viewer", hospitalId, [
          "reports.view",
        ]);
        const outsider = await finance("synthetic-foreign-reports", foreignId, [
          "reports.view",
          "reports.export",
        ]);
        async function client(
          user: { _id: mongoose.Types.ObjectId },
          membership?: { _id: mongoose.Types.ObjectId },
        ) {
          const account = await User.findById(user._id).lean();
          assert.ok(account);
          const issued = await createSession(account);
          let cookie = "__Host-medaxis_session=" + issued.token;
          let csrf = csrfFor(issued.token);
          if (membership) {
            const selected = await send(
              "/auth/membership",
              "POST",
              { membershipId: String(membership._id) },
              cookie,
              csrf,
            );
            assert.equal(selected.status, 200, await selected.clone().text());
            csrf = authenticatedSessionSchema.parse(
              await selected.json(),
            ).csrfToken;
            cookie = selected.headers.get("Set-Cookie")?.split(";")[0] ?? "";
          }
          return (
            path: string,
            method = "GET",
            body?: unknown,
            expected = membership ? String(membership._id) : undefined,
          ) =>
            send(path, method, body, cookie, csrf, origin, undefined, expected);
        }
        const reports = await client(exporter.user, exporter.membership);
        const view = await client(viewer.user, viewer.membership);
        const other = await client(outsider.user, outsider.membership);
        const platform = await client(platformUser);
        const now = new Date();
        const from = new Date(now.getTime() - 86_400_000)
          .toISOString()
          .slice(0, 10);
        const to = new Date(now.getTime() + 86_400_000)
          .toISOString()
          .slice(0, 10);
        const dates = "?from=" + from + "&to=" + to;
        async function report(path: string, call = reports) {
          const result = await call(path);
          assert.equal(result.status, 200, await result.clone().text());
          return reportResult.parse(await result.json());
        }
        const ownRevenue = await report("/tenant/reports/revenue" + dates);
        assert.ok(ownRevenue.rows.length);
        const outsiderRevenue = await report(
          "/tenant/reports/revenue" + dates,
          other,
        );
        assert.equal(outsiderRevenue.rows.length, 0);
        for (const kind of [
          "registrations",
          "appointments",
          "laboratory",
          "stock",
          "performance",
        ]) {
          const checked = await report("/tenant/reports/" + kind + dates);
          assert.ok(checked.rows.length, kind);
          assert.ok(!JSON.stringify(checked).includes("Synthetic result only"));
        }
        assert.equal(
          (
            await reports(
              "/tenant/reports/revenue?from=2025-01-01&to=2026-01-01",
            )
          ).status,
          422,
        );
        assert.equal(
          (await view("/tenant/reports/revenue/export.csv" + dates)).status,
          403,
        );
        assert.equal(
          (
            await reports(
              "/tenant/reports/revenue",
              "GET",
              undefined,
              String(outsider.membership._id),
            )
          ).status,
          409,
        );
        const exported = await reports(
          "/tenant/reports/revenue/export.csv" + dates,
        );
        assert.equal(exported.status, 200, await exported.clone().text());
        assert.match(exported.headers.get("Content-Type") ?? "", /^text\/csv/);
        assert.match(await exported.text(), /Refunds \(minor units\)/);
        assert.match(
          csv({
            title: "fixture",
            columns: ["Test"],
            rows: [["=1+1"], ["normal"]],
          }),
          /'=1\+1/u,
        );
        const platformStats = await report("/platform/reports", platform);
        assert.ok(
          platformStats.rows.some((row) => row[0] === "Active hospitals"),
        );
        assert.equal((await reports("/platform/reports")).status, 403);
        assert.equal((await platform("/tenant/reports/revenue")).status, 403);

        const sample = await AppointmentRecord.findOne({ hospitalId }).lean();
        assert.ok(sample);
        await new AppointmentRecord({
          hospitalId,
          patientId: sample.patientId,
          patientNumber: sample.patientNumber,
          doctorId: sample.doctorId,
          doctorName: sample.doctorName,
          departmentId: sample.departmentId,
          departmentName: sample.departmentName,
          durationMinutes: 15,
          startsAt: new Date(now.getTime() + 3_600_000),
          status: "CONFIRMED",
          requestKey: "reporting-fixture",
          requestDigest: "reporting-fixture",
        }).save();
        await Subscription.updateOne(
          { hospitalId },
          {
            $set: {
              status: "ACTIVE",
              planCode: "essential",
              startsAt: new Date(now.getTime() - 86_400_000),
              endsAt: new Date(now.getTime() + 86_400_000),
            },
          },
          { upsert: true },
        );
        await new PlatformAudit({
          event: "HOSPITAL_SUSPENDED",
          outcome: "SUCCESS",
          targetId: hospitalId,
          requestId: "fixture-suspension",
          occurredAt: now,
        }).save();
        await new HospitalAudit({
          hospitalId,
          event: "STAFF_UPDATED",
          outcome: "SUCCESS",
          requestId: "fixture-administration",
          occurredAt: now,
        }).save();
        assert.equal(
          await runHospitalJob(hospitalId, now, async () => {
            throw new Error("Fixture transient failure");
          }),
          "retry",
        );
        assert.equal(await runHospitalJob(hospitalId, now), "skipped");
        const next = new Date(now.getTime() + 120_000);
        assert.deepEqual(
          (
            await Promise.all([
              runHospitalJob(hospitalId, next),
              runHospitalJob(hospitalId, next),
            ])
          ).sort(),
          ["completed", "skipped"],
        );
        const first = notificationPage.parse(
          await (await reports("/tenant/notifications")).json(),
        );
        for (const kind of [
          "APPOINTMENT_REMINDER",
          "SUBSCRIPTION_EXPIRY",
          "ADMINISTRATIVE",
        ])
          assert.ok(
            first.items.some((item) => item.kind === kind),
            kind,
          );
        const firstCount = await Notification.countDocuments({
          hospitalId,
          recipientId: exporter.user._id,
        });
        assert.equal(
          await runHospitalJob(hospitalId, new Date(next.getTime() + 60_000)),
          "completed",
        );
        assert.equal(
          await Notification.countDocuments({
            hospitalId,
            recipientId: exporter.user._id,
          }),
          firstCount,
        );
        const alert = first.items.find(
          (item) => item.kind === "APPOINTMENT_REMINDER",
        );
        assert.ok(alert);
        assert.equal(
          (
            await other(
              "/tenant/notifications/" + alert.id + "/read",
              "PATCH",
              {},
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await view(
              "/tenant/notifications/" + alert.id + "/read",
              "PATCH",
              {},
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await reports(
              "/tenant/notifications/" + alert.id + "/read",
              "PATCH",
              {},
            )
          ).status,
          204,
        );
        const read = notificationPage.parse(
          await (await reports("/tenant/notifications")).json(),
        );
        assert.ok(read.items.find((item) => item.id === alert.id)?.readAt);
        const global = notificationPage.parse(
          await (await platform("/platform/notifications")).json(),
        );
        assert.ok(
          global.items.some((item) => item.kind === "HOSPITAL_SUSPENDED"),
        );
        assert.ok(
          global.items.some((item) => item.kind === "SUBSCRIPTION_EXPIRY"),
        );
        const doctorLab = await LabOrder.findOne({
          hospitalId,
          stage: "FINALIZED",
        })
          .select("requesterId")
          .lean();
        assert.ok(doctorLab);
        assert.ok(
          await Notification.exists({
            hospitalId,
            membershipId: doctorLab.requesterId,
            kind: "LAB_FINALIZED",
          }),
        );
        assert.ok(await Notification.exists({ hospitalId, kind: "LOW_STOCK" }));
        await RolePermission.deleteOne({
          hospitalId,
          roleId: exporter.role._id,
          permission: "appointments.manage",
        });
        const revoked = notificationPage.parse(
          await (await reports("/tenant/notifications")).json(),
        );
        assert.ok(!revoked.items.some((item) => item.id === alert.id));
      },
    );

    await suite.test(
      "limits repeated login attempts with MongoDB-backed counters",
      async () => {
        for (let index = 0; index < 8; index++) {
          assert.equal(
            (
              await send("/auth/login", "POST", {
                email: "limited@demo.example",
                password: "wrong",
              })
            ).status,
            401,
          );
        }
        assert.equal(
          (
            await send("/auth/login", "POST", {
              email: "limited@demo.example",
              password: "wrong",
            })
          ).status,
          429,
        );
      },
    );
  },
);
