import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { Types } from "mongoose";
import {
  loginSchema,
  membershipPreferencesSchema,
  objectIdSchema,
  resetCompleteSchema,
  resetRequestSchema,
  selectMembershipSchema,
  type AuthenticatedSessionResponse,
} from "@medaxis/validation";
import type { ZodType } from "zod";
import { HttpError } from "../http-error.js";
import { registerHospitalRoutes } from "../hospitals/routes.js";
import { registerWorkforceRoutes } from "../workforce/routes.js";
import { registerPatientRoutes } from "../patients/routes.js";
import { registerSchedulingRoutes } from "../scheduling/routes.js";
import type { PublicBookingConfig } from "../scheduling/public-booking.js";
import { registerLabRoutes } from "../laboratory/routes.js";
import { registerReportingRoutes } from "../reporting/routes.js";
import { registerCareRoutes } from "../care/routes.js";
import { registerBillingRoutes } from "../billing/routes.js";
import { registerPharmacyRoutes } from "../pharmacy/routes.js";
import { registerClinicalRoutes } from "../clinical/routes.js";
import type { AttachmentServices } from "../clinical/attachments.js";
import { auditAuthentication, auditHospital, auditPlatform } from "./audit.js";
import {
  getPlatformPermissions,
  listMemberships,
  requirePlatform,
  requireTenant,
  resolveTenant,
} from "./authorization.js";
import { csrfFor, hashPassword, mintToken, verifyPassword } from "./crypto.js";
import { Membership, User } from "./models.js";
import {
  beginPasswordReset,
  completePasswordReset,
  type ResetDelivery,
} from "./password-reset.js";
import { authRateLimit } from "./rate-limit.js";
import {
  checkCsrf,
  clearSessionCookie,
  createSession,
  requireSession,
  requirePasskey,
  revokeBrowserSession,
  revokeSession,
  rotateSession,
  setSessionCookie,
  type AccountPrincipal,
  type AuthenticatedSession,
} from "./sessions.js";
import {
  beginPasskey,
  beginPasskeyInput,
  finishPasskey,
  finishPasskeyInput,
} from "./passkeys.js";

export type AuthOptions = {
  origin: string;
  publicBooking?: PublicBookingConfig;
  secureCookies: boolean;
  available: () => boolean;
  deliverReset?: ResetDelivery;
  deliverInvitation?: ResetDelivery;
  deliverStaffInvitation?: ResetDelivery;
  clinicalAttachments?: AttachmentServices;
  requirePrivilegedPasskey?: boolean;
};

function validate<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new HttpError(422, "INVALID_INPUT", "Check the submitted fields.");
  return result.data;
}

function requestId(res: Response) {
  return String(res.getHeader("X-Request-Id"));
}

async function describeSession(
  account: AccountPrincipal,
  session: {
    token: string;
    expiresAt: Date;
    passkeyVerifiedAt?: Date | undefined;
  },
  membershipId?: Types.ObjectId,
  passkeyEnabled = false,
): Promise<AuthenticatedSessionResponse> {
  const [activeTenant, memberships, platformPermissions] = await Promise.all([
    resolveTenant(account, membershipId),
    listMemberships(account),
    getPlatformPermissions(account),
  ]);
  return {
    account: {
      id: String(account._id),
      name: account.name,
      email: account.email,
      accountType: account.accountType,
    },
    tenant: activeTenant
      ? {
          hospitalId: String(activeTenant.hospitalId),
          membershipId: String(activeTenant.membershipId),
          hospitalName: activeTenant.name,
        }
      : null,
    memberships,
    permissions: activeTenant
      ? [...activeTenant.permissions]
      : platformPermissions,
    csrfToken: csrfFor(session.token),
    expiresAt: session.expiresAt.toISOString(),
    ...(passkeyEnabled
      ? {
          passkey: {
            verifiedAt: session.passkeyVerifiedAt?.toISOString() ?? null,
          },
        }
      : {}),
  };
}

export function createAuthRouter(options: AuthOptions) {
  const router = Router();
  const dummyPasswordHash = hashPassword(mintToken());
  // A native module failure is handled by the route's error handler when awaited.
  void dummyPasswordHash.catch(() => undefined);
  router.use(
    ["/auth", "/tenant", "/platform", "/public/booking"],
    (req, _res, next) => {
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        (req.get("Origin") !== options.origin ||
          req.get("X-MedAxis-Request") !== "1")
      ) {
        throw new HttpError(
          403,
          "ORIGIN_INVALID",
          "The request origin could not be verified.",
        );
      }
      if (!options.available())
        throw new HttpError(
          503,
          "AUTH_UNAVAILABLE",
          "Account services are unavailable.",
        );
      next();
    },
  );

  function authenticated(
    handler: (
      req: Request,
      res: Response,
      session: AuthenticatedSession,
    ) => Promise<void>,
    mutation = false,
  ): RequestHandler {
    return async (req, res) => {
      const session = await requireSession(req, options.secureCookies);
      if (options.requirePrivilegedPasskey) session.requirePasskey = true;
      if (mutation) checkCsrf(req, session);
      const privilegedMutation =
        mutation &&
        /^\/(?:tenant|platform)\//.test(req.path) &&
        !/^\/tenant\/(?:notifications\/|memberships\/[^/]+\/preferences\/?$)/.test(
          req.path,
        );
      if (privilegedMutation || /\/export\.csv\/?$/.test(req.path))
        requirePasskey(session, true);
      await handler(req, res, session);
    };
  }

  router.post(
    "/auth/login",
    authRateLimit("login-ip", 30),
    authRateLimit("login-account", 8, true),
    async (req, res) => {
      const { email, password } = validate(loginSchema, req.body);
      const dummy = await dummyPasswordHash;
      const account = await User.findOne({ email, status: "ACTIVE" })
        .select("+passwordHash name email accountType credentialVersion")
        .lean();
      const valid = await verifyPassword(
        account?.passwordHash ?? dummy,
        password,
      );
      if (!account || !valid) {
        await auditAuthentication({
          event: "LOGIN",
          outcome: "DENIED",
          requestId: requestId(res),
        });
        throw new HttpError(
          401,
          "INVALID_CREDENTIALS",
          "Email or password is incorrect.",
        );
      }
      await auditAuthentication({
        event: "LOGIN",
        outcome: "SUCCESS",
        actorId: account._id,
        requestId: requestId(res),
      });
      await revokeBrowserSession(req, options.secureCookies);
      const session = await createSession(account);
      const body = await describeSession(
        account,
        session,
        undefined,
        options.requirePrivilegedPasskey,
      );
      setSessionCookie(res, options.secureCookies, session);
      res.json(body);
    },
  );

  router.get(
    "/auth/session",
    authenticated(async (_req, res, session) => {
      res.json(
        await describeSession(
          session.account,
          {
            token: session.token,
            expiresAt: session.record.expiresAt,
            passkeyVerifiedAt: session.record.passkeyVerifiedAt,
          },
          session.record.membershipId,
          options.requirePrivilegedPasskey,
        ),
      );
    }),
  );
  router.post(
    "/auth/passkey/begin",
    authRateLimit("passkey-begin", 20),
    authenticated(async (req, res, auth) => {
      if (!options.requirePrivilegedPasskey)
        throw new HttpError(
          404,
          "NOT_FOUND",
          "Passkey service is unavailable.",
        );
      res.json(
        await beginPasskey(
          auth,
          validate(beginPasskeyInput, req.body),
          options.origin,
        ),
      );
    }, true),
  );
  router.post(
    "/auth/passkey/finish",
    authRateLimit("passkey-finish", 20),
    authenticated(async (req, res, auth) => {
      if (!options.requirePrivilegedPasskey)
        throw new HttpError(
          404,
          "NOT_FOUND",
          "Passkey service is unavailable.",
        );
      const replacement = await finishPasskey(
        auth,
        validate(finishPasskeyInput, req.body),
        options.origin,
        requestId(res),
      );
      const body = await describeSession(
        auth.account,
        replacement,
        auth.record.membershipId,
        true,
      );
      setSessionCookie(res, options.secureCookies, replacement);
      res.json(body);
    }, true),
  );

  router.post(
    "/auth/membership",
    authenticated(async (req, res, session) => {
      const membershipId = new Types.ObjectId(
        validate(selectMembershipSchema, req.body).membershipId,
      );
      const context = await resolveTenant(session.account, membershipId);
      await auditAuthentication({
        event: "MEMBERSHIP_SELECTED",
        outcome: context ? "SUCCESS" : "DENIED",
        actorId: session.account._id,
        requestId: requestId(res),
      });
      if (!context)
        throw new HttpError(
          403,
          "MEMBERSHIP_INVALID",
          "This hospital membership is unavailable.",
        );
      const replacement = await rotateSession(session, context.membershipId);
      const body = await describeSession(
        session.account,
        { ...replacement, passkeyVerifiedAt: session.record.passkeyVerifiedAt },
        context.membershipId,
        options.requirePrivilegedPasskey,
      );
      setSessionCookie(res, options.secureCookies, replacement);
      res.json(body);
    }, true),
  );

  router.post(
    "/auth/rotate",
    authenticated(async (_req, res, session) => {
      const context = await resolveTenant(
        session.account,
        session.record.membershipId,
      );
      const replacement = await rotateSession(session, context?.membershipId);
      await auditAuthentication({
        event: "SESSION_ROTATED",
        outcome: "SUCCESS",
        actorId: session.account._id,
        requestId: requestId(res),
      });
      const body = await describeSession(
        session.account,
        { ...replacement, passkeyVerifiedAt: session.record.passkeyVerifiedAt },
        context?.membershipId,
        options.requirePrivilegedPasskey,
      );
      setSessionCookie(res, options.secureCookies, replacement);
      res.json(body);
    }, true),
  );

  router.post("/auth/logout", async (req, res) => {
    const session = await requireSession(req, options.secureCookies).catch(
      (error: unknown) => {
        if (error instanceof HttpError && error.status === 401) return null;
        throw error;
      },
    );
    if (session) {
      checkCsrf(req, session);
      await revokeSession(session);
      await auditAuthentication({
        event: "LOGOUT",
        outcome: "SUCCESS",
        actorId: session.account._id,
        requestId: requestId(res),
      });
    } else {
      await revokeBrowserSession(req, options.secureCookies);
    }
    clearSessionCookie(res, options.secureCookies);
    res.sendStatus(204);
  });

  router.post(
    "/auth/password-reset",
    authRateLimit("reset-start", 8),
    async (req, res) => {
      const { email } = validate(resetRequestSchema, req.body);
      if (!options.deliverReset)
        throw new HttpError(
          503,
          "RESET_UNAVAILABLE",
          "Password reset delivery is unavailable.",
        );
      const reset = await beginPasswordReset(email, requestId(res));
      res.sendStatus(202);
      if (reset) {
        const link = new URL("/auth/reset", options.origin);
        link.hash = new URLSearchParams({ token: reset.token }).toString();
        const id = requestId(res);
        void options.deliverReset(reset.email, link.href).catch(() => {
          console.error("Password reset delivery failed", { requestId: id });
        });
      }
    },
  );

  router.post(
    "/auth/password-reset/complete",
    authRateLimit("reset-complete", 12),
    async (req, res) => {
      const { token, password } = validate(resetCompleteSchema, req.body);
      await completePasswordReset(token, password, requestId(res));
      clearSessionCookie(res, options.secureCookies);
      res.sendStatus(204);
    },
  );

  router.get(
    "/tenant/context",
    authenticated(async (_req, res, session) => {
      const context = await requireTenant(session, "workspace.view");
      res.json({
        hospitalId: String(context.hospitalId),
        hospitalName: context.name,
        membershipId: String(context.membershipId),
        permissions: context.permissions,
      });
    }),
  );

  router.get(
    "/platform/context",
    authenticated(async (_req, res, session) => {
      const permissions = await requirePlatform(
        session,
        "platform.reports.view",
      );
      await auditPlatform({
        event: "PLATFORM_CONTEXT_VIEWED",
        outcome: "SUCCESS",
        actorId: session.account._id,
        requestId: requestId(res),
      });
      res.json({ accountType: session.account.accountType, permissions });
    }),
  );

  router.get(
    "/tenant/memberships/:id/preferences",
    authenticated(async (req, res, session) => {
      const context = await requireTenant(
        session,
        "workspace.preferences.view",
      );
      const id = new Types.ObjectId(validate(objectIdSchema, req.params.id));
      const record = await Membership.findOne({
        _id: id,
        hospitalId: context.hospitalId,
        userId: context.userId,
        status: "ACTIVE",
      })
        .select("preferredName")
        .lean();
      if (!record)
        throw new HttpError(
          404,
          "NOT_FOUND",
          "Membership preferences were not found.",
        );
      res.json({ preferredName: record.preferredName ?? null });
    }),
  );

  router.patch(
    "/tenant/memberships/:id/preferences",
    authenticated(async (req, res, session) => {
      const context = await requireTenant(
        session,
        "workspace.preferences.manage",
      );
      const id = new Types.ObjectId(validate(objectIdSchema, req.params.id));
      const update = validate(membershipPreferencesSchema, req.body);
      const record = await Membership.findOneAndUpdate(
        {
          _id: id,
          hospitalId: context.hospitalId,
          userId: context.userId,
          status: "ACTIVE",
        },
        { $set: { preferredName: update.preferredName } },
        { returnDocument: "after", runValidators: true },
      )
        .select("preferredName")
        .lean();
      if (!record)
        throw new HttpError(
          404,
          "NOT_FOUND",
          "Membership preferences were not found.",
        );
      await auditHospital(context, {
        event: "MEMBERSHIP_PREFERENCES_UPDATED",
        outcome: "SUCCESS",
        actorId: context.userId,
        targetId: record._id,
        requestId: requestId(res),
      });
      res.json({ preferredName: record.preferredName });
    }, true),
  );
  registerHospitalRoutes(router, options, authenticated, validate);
  registerWorkforceRoutes(router, options, authenticated, validate);
  registerPatientRoutes(router, authenticated, validate);
  registerSchedulingRoutes(
    router,
    authenticated,
    validate,
    options.publicBooking,
  );
  registerClinicalRoutes(router, options, authenticated, validate);
  registerLabRoutes(router, authenticated, validate);
  registerPharmacyRoutes(router, authenticated, validate);
  registerBillingRoutes(router, authenticated, validate);
  registerCareRoutes(router, authenticated, validate);
  registerReportingRoutes(router, authenticated, validate);
  return router;
}
