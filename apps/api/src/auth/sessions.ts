import type { Request, Response } from "express";
import type { Types } from "mongoose";
import { HttpError } from "../http-error.js";
import { csrfFor, digest, matchesToken, mintToken } from "./crypto.js";
import { Session, User, accountTypes } from "./models.js";

const lifetimeMs = 8 * 60 * 60 * 1000;
const insecureCookieName = "medaxis_session";
const secureCookieName = "__Host-medaxis_session";

export type AccountPrincipal = {
  _id: Types.ObjectId;
  name: string;
  email: string;
  accountType: (typeof accountTypes)[number];
  credentialVersion: number;
};
export type AuthenticatedSession = {
  token: string;
  requirePasskey?: boolean;
  account: AccountPrincipal;
  record: {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    tokenDigest: string;
    credentialVersion: number;
    membershipId?: Types.ObjectId;
    expiresAt: Date;
    passkeyVerifiedAt?: Date;
  };
};

function cookieName(secure: boolean) {
  return secure ? secureCookieName : insecureCookieName;
}

const cookieOptions = (secure: boolean) => ({
  httpOnly: true,
  secure,
  sameSite: "lax" as const,
  path: "/",
});

function findToken(req: Request, secure: boolean) {
  const name = cookieName(secure) + "=";
  const cookies = req.headers.cookie
    ?.split(";")
    .map((item) => item.trim())
    .filter((item) => item.startsWith(name));
  if (cookies?.length !== 1) return;
  const value = cookies[0]?.slice(name.length);
  if (value && /^[\w-]{43}$/.test(value)) return value;
}

function unauthorized() {
  return new HttpError(401, "SESSION_REQUIRED", "Sign in to continue.");
}

export async function requireSession(
  req: Request,
  secure: boolean,
): Promise<AuthenticatedSession> {
  const token = findToken(req, secure);
  if (!token) throw unauthorized();
  const record = await Session.findOne({
    tokenDigest: digest(token),
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!record) throw unauthorized();
  const account = await User.findOne({
    _id: record.userId,
    status: "ACTIVE",
    credentialVersion: record.credentialVersion,
  })
    .select("name email accountType credentialVersion")
    .lean();
  if (!account) throw unauthorized();
  const {
    _id,
    userId,
    tokenDigest,
    credentialVersion,
    membershipId,
    expiresAt,
    passkeyVerifiedAt,
  } = record;
  return {
    token,
    account,
    record: {
      _id,
      userId,
      tokenDigest,
      credentialVersion,
      expiresAt,
      ...(passkeyVerifiedAt ? { passkeyVerifiedAt } : {}),
      ...(membershipId ? { membershipId } : {}),
    },
  };
}

export function requirePasskey(auth: AuthenticatedSession, recent = false) {
  if (!auth.requirePasskey) return;
  const proof = auth.record.passkeyVerifiedAt;
  if (!proof || (recent && Date.now() - proof.getTime() > 15 * 60_000))
    throw new HttpError(
      403,
      "PASSKEY_REQUIRED",
      "Verify your passkey from the account page before continuing.",
    );
}

export function checkCsrf(req: Request, session: AuthenticatedSession) {
  if (!matchesToken(req.get("X-CSRF-Token"), csrfFor(session.token))) {
    throw new HttpError(403, "CSRF_INVALID", "The security token is invalid.");
  }
}

export async function createSession(account: AccountPrincipal) {
  const token = mintToken();
  const expiresAt = new Date(Date.now() + lifetimeMs);
  await Session.create({
    tokenDigest: digest(token),
    userId: account._id,
    credentialVersion: account.credentialVersion,
    expiresAt,
  });
  return { token, expiresAt };
}

export async function rotateSession(
  session: AuthenticatedSession,
  membershipId?: Types.ObjectId,
) {
  const token = mintToken();
  const result = await Session.updateOne(
    {
      _id: session.record._id,
      tokenDigest: session.record.tokenDigest,
      expiresAt: { $gt: new Date() },
    },
    membershipId
      ? { $set: { tokenDigest: digest(token), membershipId } }
      : { $set: { tokenDigest: digest(token) }, $unset: { membershipId: 1 } },
  );
  if (!result.matchedCount) throw unauthorized();
  return { token, expiresAt: session.record.expiresAt };
}

export async function revokeSession(session: AuthenticatedSession) {
  await Session.deleteOne({
    _id: session.record._id,
    userId: session.account._id,
    credentialVersion: session.record.credentialVersion,
  });
}

export async function revokeBrowserSession(req: Request, secure: boolean) {
  const token = findToken(req, secure);
  if (token) await Session.deleteOne({ tokenDigest: digest(token) });
}

export function setSessionCookie(
  res: Response,
  secure: boolean,
  session: { token: string; expiresAt: Date },
) {
  res.cookie(cookieName(secure), session.token, {
    ...cookieOptions(secure),
    expires: session.expiresAt,
  });
}

export function clearSessionCookie(res: Response, secure: boolean) {
  res.clearCookie(cookieName(secure), cookieOptions(secure));
}
