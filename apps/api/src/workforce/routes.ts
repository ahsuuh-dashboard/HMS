import type { Request, RequestHandler, Response, Router } from "express";
import { Types } from "mongoose";
import type { ZodType } from "zod";
import { objectIdSchema } from "@medaxis/validation";
import { requireTenant, type TenantContext } from "../auth/authorization.js";
import { authRateLimit } from "../auth/rate-limit.js";
import type { AuthOptions } from "../auth/routes.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import { HttpError } from "../http-error.js";
import { HospitalSettings } from "../hospitals/models.js";
import { settingsSchema } from "../hospitals/contracts.js";
import { auditTenant, writeTenant } from "../auth/tenant-operation.js";
import {
  departmentInput,
  roleInput,
  rolePermissions,
  rosterQuery,
  staffAcceptInput,
  staffInviteInput,
  staffPatchInput,
} from "./contracts.js";
import {
  acceptStaff,
  departments,
  invite,
  patchStaff,
  reissue,
  roles,
  saveDepartment,
  saveRole,
  staff,
} from "./service.js";

type Protect = (
  handler: (
    req: Request,
    res: Response,
    session: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, value: unknown) => T;

export function registerWorkforceRoutes(
  router: Router,
  options: AuthOptions,
  protect: Protect,
  validate: Validate,
) {
  const target = (req: Request) =>
    new Types.ObjectId(validate(objectIdSchema, req.params.id));
  const trace = (res: Response) => String(res.getHeader("X-Request-Id"));
  const checkContext = (
    req: Request,
    tenant: TenantContext,
    required = false,
  ) => {
    const expected = req.get("X-MedAxis-Membership");
    if (
      (required || expected !== undefined) &&
      expected !== String(tenant.membershipId)
    )
      throw new HttpError(
        409,
        "WORKFORCE_CONTEXT_CHANGED",
        "The active hospital changed. Review your account and retry.",
      );
  };
  const sendInvitation = (email: string, token: string, requestId: string) => {
    const link = new URL("/auth/accept-staff-invitation", options.origin);
    link.hash = new URLSearchParams({ token }).toString();
    void Promise.resolve()
      .then(() => options.deliverStaffInvitation?.(email, link.href))
      .catch(() => {
        console.error("Staff invitation delivery failed", { requestId });
      });
  };
  const read = (
    permission: string,
    lookup: (
      tenant: TenantContext,
      query: ReturnType<typeof rosterQuery.parse>,
    ) => Promise<unknown>,
  ) =>
    protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, permission);
      checkContext(req, tenant);
      res.json(await lookup(tenant, validate(rosterQuery, req.query)));
    });
  type Scope = {
    tenant: TenantContext;
    auth: AuthenticatedSession;
    permission: string;
    requestId: string;
  };
  const mutate = (
    permission: string,
    handler: (req: Request, res: Response, scope: Scope) => Promise<void>,
    requireMembership = true,
  ) =>
    protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, permission);
      checkContext(req, tenant, requireMembership);
      await handler(req, res, {
        tenant,
        auth,
        permission,
        requestId: trace(res),
      });
    }, true);
  function requireDelivery() {
    if (!options.deliverStaffInvitation)
      throw new HttpError(
        503,
        "INVITATION_UNAVAILABLE",
        "Staff invitation delivery is unavailable.",
      );
  }
  router.get(
    "/tenant/settings",
    protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, "settings.manage");
      checkContext(req, tenant, true);
      const settings = await HospitalSettings.findOne({
        hospitalId: tenant.hospitalId,
      })
        .select("timeZone locale currency -_id")
        .lean();
      res.json(
        settings ?? { timeZone: "UTC", locale: "en-US", currency: "USD" },
      );
    }),
  );
  router.put(
    "/tenant/settings",
    mutate(
      "settings.manage",
      async (req, res, scope) => {
        const settings = validate(settingsSchema, req.body);
        const { hospitalId } = scope.tenant;
        await writeTenant(scope, async (session) => {
          await HospitalSettings.updateOne(
            { hospitalId },
            { $set: settings },
            { upsert: true, session },
          );
          await auditTenant(
            scope,
            hospitalId,
            "HOSPITAL_SETTINGS_UPDATED",
            session,
          );
        });
        res.json(settings);
      },
      true,
    ),
  );
  router.get("/tenant/departments", read("departments.manage", departments));
  router.post(
    "/tenant/departments",
    mutate("departments.manage", async (req, res, scope) => {
      res
        .status(201)
        .json(
          await saveDepartment(scope, validate(departmentInput, req.body).name),
        );
    }),
  );
  router.patch(
    "/tenant/departments/:id",
    mutate("departments.manage", async (req, res, scope) => {
      res.json(
        await saveDepartment(
          scope,
          validate(departmentInput, req.body).name,
          target(req),
        ),
      );
    }),
  );
  router.get("/tenant/roles", read("roles.manage", roles));
  router.post(
    "/tenant/roles",
    mutate("roles.manage", async (req, res, scope) => {
      const { name, permissions } = validate(roleInput, req.body);
      res.status(201).json(await saveRole(scope, permissions, name));
    }),
  );
  router.put(
    "/tenant/roles/:id/permissions",
    mutate("roles.manage", async (req, res, scope) => {
      const { permissions } = validate(rolePermissions, req.body);
      res.json(await saveRole(scope, permissions, undefined, target(req)));
    }),
  );
  router.get("/tenant/staff", read("staff.manage", staff));
  router.post(
    "/tenant/staff/invitations",
    mutate("staff.manage", async (req, res, scope) => {
      requireDelivery();
      const created = await invite(scope, validate(staffInviteInput, req.body));
      sendInvitation(created.email, created.token, scope.requestId);
      res.status(201).json({ id: created.id, status: "INVITED" });
    }),
  );
  router.post(
    "/tenant/staff/:id/invitation",
    mutate("staff.manage", async (req, res, scope) => {
      requireDelivery();
      const item = await reissue(scope, target(req));
      sendInvitation(item.email, item.token, scope.requestId);
      res.sendStatus(202);
    }),
  );
  router.patch(
    "/tenant/staff/:id",
    mutate("staff.manage", async (req, res, scope) => {
      res.json(
        await patchStaff(
          scope,
          target(req),
          validate(staffPatchInput, req.body),
        ),
      );
    }),
  );
  router.post(
    "/auth/staff-invitations/accept",
    authRateLimit("staff-invitation-accept", 12),
    async (req, res) => {
      const { token, password } = validate(staffAcceptInput, req.body);
      await acceptStaff(token, password, trace(res));
      res.sendStatus(204);
    },
  );
}
