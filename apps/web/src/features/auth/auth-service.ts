import { authenticatedSessionSchema } from "@medaxis/validation";
import { apiRequest } from "@/lib/api";

export const sessionKey = ["authenticated-session"] as const;
const acknowledgement = { parse: () => undefined };

export function loadSession(signal: AbortSignal) {
  return apiRequest("/auth/session", authenticatedSessionSchema, { signal });
}

function post(body?: object, csrf?: string) {
  const headers = new Headers({ "X-MedAxis-Request": "1" });
  if (body) headers.set("Content-Type", "application/json");
  if (csrf) headers.set("X-CSRF-Token", csrf);
  return {
    method: "POST",
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  };
}

export function signIn(email: string, password: string) {
  return apiRequest(
    "/auth/login",
    authenticatedSessionSchema,
    post({ email, password }),
  );
}

export function selectHospital(membershipId: string, csrf: string) {
  return apiRequest(
    "/auth/membership",
    authenticatedSessionSchema,
    post({ membershipId }, csrf),
  );
}

export function rotateSession(csrf: string) {
  return apiRequest(
    "/auth/rotate",
    authenticatedSessionSchema,
    post(undefined, csrf),
  );
}

export function signOut(csrf: string) {
  return apiRequest("/auth/logout", acknowledgement, post(undefined, csrf));
}

export function requestReset(email: string) {
  return apiRequest("/auth/password-reset", acknowledgement, post({ email }));
}

export function resetPassword(token: string, password: string) {
  return apiRequest(
    "/auth/password-reset/complete",
    acknowledgement,
    post({ token, password }),
  );
}

export function acceptInvitation(token: string, password: string) {
  return apiRequest(
    "/auth/invitations/accept",
    acknowledgement,
    post({ token, password }),
  );
}

export function acceptStaffInvitation(token: string, password: string) {
  return apiRequest(
    "/auth/staff-invitations/accept",
    acknowledgement,
    post({ token, password }),
  );
}
