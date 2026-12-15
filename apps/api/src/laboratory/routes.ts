import type { Request, RequestHandler, Response, Router } from "express";
import { z, type ZodType } from "zod";
import {
  labAssign,
  labCollect,
  labOrderInput,
  labQuery,
  labResult,
  labVersion,
  objectIdSchema,
  testInput,
  type LabPermission,
} from "@medaxis/validation";
import { requireTenant } from "../auth/authorization.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import type { TenantOperation } from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import {
  addTest,
  catalog,
  encounters,
  listOrders,
  oid,
  placeOrder,
  report,
  setTestStatus,
  technicians,
  transition,
} from "./service.js";

type Protect = (
  handler: (
    req: Request,
    res: Response,
    auth: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, input: unknown) => T;
const cursor = z.strictObject({ after: objectIdSchema.optional() });
const recordViews = z.enum([
  "lab.coordinate",
  "lab.technician",
  "lab.verify",
  "lab.doctor",
  "lab.patient",
]);
const reportViews = z.enum(["lab.verify", "lab.doctor", "lab.patient"]);
const catalogViews = z.enum(["lab.catalog", "lab.order"]);

export function registerLabRoutes(
  router: Router,
  protect: Protect,
  validate: Validate,
) {
  const root = "/tenant/laboratory";
  const recordId = (req: Request) =>
    oid(validate(objectIdSchema, req.params.id));
  const role =
    <T extends LabPermission>(schema: ZodType<T>) =>
    (req: Request) =>
      validate(schema, req.get("X-MedAxis-Lab-View"));
  const scoped = (
    permission: LabPermission | ((req: Request) => LabPermission),
    handle: (
      req: Request,
      res: Response,
      access: TenantOperation,
    ) => Promise<void>,
    mutation = false,
  ) =>
    protect(async (req, res, auth) => {
      const key = typeof permission === "string" ? permission : permission(req);
      const tenant = await requireTenant(auth, key);
      if (req.get("X-MedAxis-Membership") !== String(tenant.membershipId))
        throw new HttpError(
          409,
          "LAB_CONTEXT_CHANGED",
          "The active hospital changed. Review your account and try again.",
        );
      await handle(req, res, {
        tenant,
        auth,
        permission: key,
        requestId: String(res.getHeader("X-Request-Id")),
      });
    }, mutation);

  router.get(
    root + "/catalog",
    scoped(role(catalogViews), async (req, res, access) => {
      res.json(await catalog(access, validate(cursor, req.query).after));
    }),
  );
  router.post(
    root + "/catalog",
    scoped(
      "lab.catalog",
      async (req, res, access) => {
        res
          .status(201)
          .json(await addTest(access, validate(testInput, req.body)));
      },
      true,
    ),
  );
  router.patch(
    root + "/catalog/:id",
    scoped(
      "lab.catalog",
      async (req, res, access) => {
        const { active } = validate(
          z.strictObject({ active: z.boolean() }),
          req.body,
        );
        res.json(await setTestStatus(access, recordId(req), active));
      },
      true,
    ),
  );
  router.get(
    root + "/technicians",
    scoped("lab.coordinate", async (req, res, access) => {
      res.json(await technicians(access, validate(cursor, req.query).after));
    }),
  );
  router.get(
    root + "/encounters",
    scoped("lab.order", async (req, res, access) => {
      res.json(await encounters(access, validate(cursor, req.query).after));
    }),
  );
  router.get(
    root + "/orders",
    scoped(role(recordViews), async (req, res, access) => {
      res.json(await listOrders(access, validate(labQuery, req.query)));
    }),
  );
  router.post(
    root + "/orders",
    scoped(
      "lab.order",
      async (req, res, access) => {
        res
          .status(201)
          .json(await placeOrder(access, validate(labOrderInput, req.body)));
      },
      true,
    ),
  );
  for (const kind of ["verify", "finalize"] as const) {
    router.post(
      root + "/orders/:id/" + kind,
      scoped(
        "lab.verify",
        async (req, res, access) => {
          res.json(
            await transition(access, recordId(req), {
              kind,
              ...validate(labVersion, req.body),
            }),
          );
        },
        true,
      ),
    );
  }
  router.post(
    root + "/orders/:id/collect",
    scoped(
      "lab.coordinate",
      async (req, res, access) => {
        res.json(
          await transition(access, recordId(req), {
            kind: "collect",
            ...validate(labCollect, req.body),
          }),
        );
      },
      true,
    ),
  );
  router.post(
    root + "/orders/:id/assign",
    scoped(
      "lab.coordinate",
      async (req, res, access) => {
        res.json(
          await transition(access, recordId(req), {
            kind: "assign",
            ...validate(labAssign, req.body),
          }),
        );
      },
      true,
    ),
  );
  router.post(
    root + "/orders/:id/result",
    scoped(
      "lab.technician",
      async (req, res, access) => {
        res.json(
          await transition(access, recordId(req), {
            kind: "result",
            ...validate(labResult, req.body),
          }),
        );
      },
      true,
    ),
  );
  router.get(
    root + "/orders/:id/report.pdf",
    scoped(role(reportViews), async (req, res, access) => {
      const id = recordId(req);
      const bytes = await report(access, id);
      res
        .set("X-Content-Type-Options", "nosniff")
        .attachment("laboratory-" + id + ".pdf")
        .type("application/pdf")
        .send(bytes);
    }),
  );
}
