import type { Request, RequestHandler, Response, Router } from "express";
import { z, type ZodType } from "zod";
import { objectIdSchema, vitalsInput } from "@medaxis/validation";
import { Types } from "mongoose";
import { requirePlatform, requireTenant } from "../auth/authorization.js";
import { Hospital, Subscription } from "../auth/models.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import type { TenantOperation } from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import { Patient } from "../patients/models.js";
import { AppointmentRecord } from "../scheduling/models.js";
import { Department, StaffProfile } from "../workforce/models.js";
import * as care from "./service.js";
type Protect = (
  handler: (
    req: Request,
    res: Response,
    auth: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, input: unknown) => T;
const page = z.strictObject({ after: objectIdSchema.optional() });
const assignment = z.strictObject({
  membershipId: objectIdSchema,
  active: z.boolean(),
});

export function registerCareRoutes(
  router: Router,
  protect: Protect,
  validate: Validate,
) {
  const base = "/tenant/care";
  const id = (req: Request) =>
    new Types.ObjectId(validate(objectIdSchema, req.params.id));
  const after = (req: Request) => validate(page, req.query).after;
  function scoped(
    permission: string,
    handler: (
      req: Request,
      res: Response,
      access: TenantOperation,
    ) => Promise<void>,
    mutation = false,
  ) {
    return protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, permission);
      if (req.get("X-MedAxis-Membership") !== String(tenant.membershipId))
        throw new HttpError(
          409,
          "WORKSPACE_CONTEXT_CHANGED",
          "The active hospital changed. Review your account and retry.",
        );
      await handler(req, res, {
        tenant,
        auth,
        permission,
        requestId: String(res.getHeader("X-Request-Id")),
      });
    }, mutation);
  }
  router.get(
    base + "/queue",
    scoped("vitals.view", async (req, res, access) => {
      res.json(await care.queue(access, after(req)));
    }),
  );
  router.get(
    base + "/visits/:id/vitals",
    scoped("vitals.view", async (req, res, access) => {
      res.json(await care.observations(access, id(req), after(req)));
    }),
  );
  router.post(
    base + "/visits/:id/vitals",
    scoped(
      "vitals.create",
      async (req, res, access) => {
        res
          .status(201)
          .json(
            await care.record(access, id(req), validate(vitalsInput, req.body)),
          );
      },
      true,
    ),
  );
  router.get(
    base + "/doctor/visits/:id/vitals",
    scoped("medical_records.view", async (req, res, access) => {
      res.json(await care.observations(access, id(req), after(req), true));
    }),
  );
  router.get(
    base + "/doctor/visits/:id/nurses",
    scoped("medical_records.create", async (req, res, access) => {
      res.json(await care.nurses(access, id(req), after(req)));
    }),
  );
  router.get(
    base + "/doctor/visits/:id/assignments",
    scoped("medical_records.create", async (req, res, access) => {
      res.json(await care.nurses(access, id(req), after(req), true));
    }),
  );
  router.put(
    base + "/doctor/visits/:id/assignments",
    scoped(
      "medical_records.create",
      async (req, res, access) => {
        const body = validate(assignment, req.body);
        await care.assign(
          access,
          id(req),
          new Types.ObjectId(body.membershipId),
          body.active,
        );
        res.sendStatus(204);
      },
      true,
    ),
  );

  router.get(
    "/platform/overview",
    protect(async (_req, res, auth) => {
      await requirePlatform(auth, "platform.reports.view");
      const [active, suspended, subscriptions] = await Promise.all([
        Hospital.countDocuments({ status: "ACTIVE" }),
        Hospital.countDocuments({ status: "SUSPENDED" }),
        Subscription.countDocuments({
          status: "ACTIVE",
          startsAt: { $lte: new Date() },
          $or: [
            { endsAt: { $exists: false } },
            { endsAt: null },
            { endsAt: { $gt: new Date() } },
          ],
        }),
      ]);
      res.json({
        metrics: [
          { label: "Active hospitals", count: active },
          { label: "Suspended hospitals", count: suspended },
          { label: "Active subscriptions", count: subscriptions },
        ],
      });
    }),
  );
  router.get(
    "/tenant/overview",
    scoped("workspace.view", async (_req, res, { tenant }) => {
      const hospitalId = tenant.hospitalId;
      const counts = [
        tenant.permissions.includes("staff.manage") &&
          ([
            "Staff profiles",
            StaffProfile.countDocuments({ hospitalId }).exec(),
          ] as const),
        tenant.permissions.includes("departments.manage") &&
          ([
            "Departments",
            Department.countDocuments({ hospitalId }).exec(),
          ] as const),
        tenant.permissions.includes("patients.view") &&
          ([
            "Active patients",
            Patient.countDocuments({ hospitalId, status: "ACTIVE" }).exec(),
          ] as const),
        tenant.permissions.includes("appointments.view") &&
          ([
            "Checked-in appointments",
            AppointmentRecord.countDocuments({
              hospitalId,
              status: "CHECKED_IN",
            }).exec(),
          ] as const),
      ].filter((item) => item !== false);
      res.json({
        metrics: await Promise.all(
          counts.map(async ([label, count]) => ({ label, count: await count })),
        ),
      });
    }),
  );
}
