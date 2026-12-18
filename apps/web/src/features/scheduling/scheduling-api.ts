import {
  appointmentHistorySchema,
  appointmentPageSchema,
  appointmentSchema,
  availabilitySchema,
  doctorCandidatePageSchema,
  doctorPageSchema,
  doctorSchema,
  patientPageSchema,
  publicBookingPage,
  publicBookingReceipt,
  type Booking,
} from "@medaxis/validation";
import { apiRequest } from "@/lib/api";
import type { PatientAccess } from "@/features/patients/patient-api";
type Parse<T> = { parse(input: unknown): T };
export type ScheduleAccess = PatientAccess;
export const scheduleKey = (access: ScheduleAccess) =>
  ["scheduling", access.tenant.hospitalId, access.tenant.membershipId] as const;
function get<T>(
  access: ScheduleAccess,
  path: `/tenant/${string}`,
  schema: Parse<T>,
  signal: AbortSignal,
) {
  return apiRequest(path, schema, {
    signal,
    headers: { "X-MedAxis-Membership": access.tenant.membershipId },
  });
}
function submit<T>(
  access: ScheduleAccess,
  path: `/tenant/${string}`,
  schema: Parse<T>,
  method: string,
  data: object,
  key?: string,
) {
  return apiRequest(path, schema, {
    method,
    body: JSON.stringify(data),
    headers: {
      "X-MedAxis-Membership": access.tenant.membershipId,
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
  });
}
const qs = (values: Record<string, string>) => {
  const entries = Object.entries(values).filter(([, value]) => value);
  return entries.length ? "?" + new URLSearchParams(entries) : "";
};
export const fetchBookingRequests = (
  access: ScheduleAccess,
  after: string,
  signal: AbortSignal,
) =>
  get(
    access,
    `/tenant/booking-requests${qs({ after })}`,
    publicBookingPage,
    signal,
  );
export const closeBookingRequest = (
  access: ScheduleAccess,
  reference: string,
) =>
  submit(
    access,
    `/tenant/booking-requests/${reference}/close`,
    publicBookingReceipt,
    "POST",
    {},
  );
export const fetchDoctors = (
  access: ScheduleAccess,
  after: string,
  signal: AbortSignal,
) => get(access, `/tenant/doctors${qs({ after })}`, doctorPageSchema, signal);
export const fetchCandidates = (
  access: ScheduleAccess,
  after: string,
  signal: AbortSignal,
) =>
  get(
    access,
    `/tenant/doctors/candidates${qs({ after })}`,
    doctorCandidatePageSchema,
    signal,
  );
export const fetchDoctor = (
  access: ScheduleAccess,
  id: string,
  signal: AbortSignal,
) => get(access, `/tenant/doctors/${id}`, doctorSchema, signal);
export const fetchAvailable = (
  access: ScheduleAccess,
  doctorId: string,
  departmentId: string,
  date: string,
  durationMinutes: string,
  appointmentId: string,
  signal: AbortSignal,
) =>
  get(
    access,
    `/tenant/doctors/${doctorId}/availability${qs({ departmentId, date, durationMinutes, appointmentId })}`,
    availabilitySchema,
    signal,
  );
export const fetchAppointments = (
  access: ScheduleAccess,
  filters: { after: string; status: string; date: string },
  signal: AbortSignal,
) =>
  get(
    access,
    `/tenant/appointments${qs(filters)}`,
    appointmentPageSchema,
    signal,
  );
export const fetchAppointment = (
  access: ScheduleAccess,
  id: string,
  signal: AbortSignal,
) => get(access, `/tenant/appointments/${id}`, appointmentSchema, signal);
export const fetchAppointmentHistory = (
  access: ScheduleAccess,
  id: string,
  after: string,
  signal: AbortSignal,
) =>
  get(
    access,
    `/tenant/appointments/${id}/history${qs({ after })}`,
    appointmentHistorySchema,
    signal,
  );
export const fetchBookingPatients = (
  access: ScheduleAccess,
  q: string,
  signal: AbortSignal,
) =>
  get(
    access,
    `/tenant/patients${qs({ q, status: "ACTIVE" })}`,
    patientPageSchema,
    signal,
  );
export const saveDoctor = (
  access: ScheduleAccess,
  id: string | undefined,
  data: object,
) =>
  submit(
    access,
    `/tenant/doctors${id ? "/" + id : ""}`,
    doctorSchema,
    id ? "PATCH" : "POST",
    data,
  );
export const saveHours = (access: ScheduleAccess, id: string, data: object) =>
  submit(
    access,
    `/tenant/doctors/${id}/availability`,
    doctorSchema,
    "PUT",
    data,
  );
export const book = (access: ScheduleAccess, input: Booking, key: string) =>
  submit(access, "/tenant/appointments", appointmentSchema, "POST", input, key);
export const reschedule = (
  access: ScheduleAccess,
  id: string,
  input: Omit<Booking, "patientId"> & { version: number },
) =>
  submit(
    access,
    `/tenant/appointments/${id}/reschedule`,
    appointmentSchema,
    "POST",
    input,
  );
export const changeStatus = (
  access: ScheduleAccess,
  id: string,
  status: string,
  version: number,
) =>
  submit(
    access,
    `/tenant/appointments/${id}/transitions`,
    appointmentSchema,
    "POST",
    { status, version },
  );
