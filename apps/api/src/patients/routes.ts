import type { Router, Request, Response, RequestHandler } from "express";
import { Types } from "mongoose";
import { z, type ZodType } from "zod";
import {
  objectIdSchema,
  patientInput,
  patientStatus,
  patientStatusUpdate,
  patientUpdate,
} from "@medaxis/validation";
import { requireTenant, type TenantContext } from "../auth/authorization.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import { HttpError } from "../http-error.js";
import { idempotencySchema } from "../hospitals/contracts.js";
import { change, directory, history, profile, register } from "./service.js";

type Protect = (
  handler: (
    req: Request,
    res: Response,
    session: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, input: unknown) => T;
const page = z.strictObject({
  after: objectIdSchema.optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9]|[1-4][0-9]|50)$/)
    .transform(Number)
    .optional(),
});
const search = page.extend({
  q: z.string().trim().max(120).optional(),
  status: patientStatus.optional(),
});

export function registerPatientRoutes(
  router: Router,
  protect: Protect,
  validate: Validate,
) {
  const root = "/tenant/patients";
  const id = (req: Request) =>
    new Types.ObjectId(validate(objectIdSchema, req.params.id));
  type Access = {
    tenant: TenantContext;
    requestId: string;
    auth: AuthenticatedSession;
    permission: string;
  };
  const scoped = (
    permission: string,
    handler: (req: Request, res: Response, access: Access) => Promise<void>,
    mutation = false,
  ) =>
    protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, permission);
      if (req.get("X-MedAxis-Membership") !== String(tenant.membershipId)) {
        throw new HttpError(
          409,
          "PATIENT_CONTEXT_CHANGED",
          "The active hospital changed. Refresh your account before continuing.",
        );
      }
      await handler(req, res, {
        tenant,
        auth,
        permission,
        requestId: String(res.getHeader("X-Request-Id")),
      });
    }, mutation);
  router.get(
    root,
    scoped("patients.view", async (req, res, access) => {
      res.json(await directory(access.tenant, validate(search, req.query)));
    }),
  );
  router.post(
    root,
    scoped(
      "patients.create",
      async (req, res, access) => {
        const result = await register(
          access,
          validate(patientInput, req.body),
          validate(idempotencySchema, req.get("Idempotency-Key")),
        );
        res.status(result.replay ? 200 : 201).json(result.patient);
      },
      true,
    ),
  );
  router.get(
    root + "/:id",
    scoped("patients.profile.view", async (req, res, access) => {
      res.json(await profile(access, id(req)));
    }),
  );
  router.patch(
    root + "/:id",
    scoped(
      "patients.update",
      async (req, res, access) => {
        const { version, ...data } = validate(patientUpdate, req.body);
        res.json(await change(access, id(req), version, { data }));
      },
      true,
    ),
  );
  router.post(
    root + "/:id/status",
    scoped(
      "patients.status.manage",
      async (req, res, access) => {
        const { version, status } = validate(patientStatusUpdate, req.body);
        res.json(await change(access, id(req), version, { status }));
      },
      true,
    ),
  );
  router.get(
    root + "/:id/history",
    scoped("patients.history.view", async (req, res, access) => {
      res.json(await history(access, id(req), validate(page, req.query)));
    }),
  );
}
