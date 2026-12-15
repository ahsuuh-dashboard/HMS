import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  appointmentStatus,
  bookInput,
  objectIdSchema,
  rescheduleInput,
  type Appointment,
} from "@medaxis/validation";
import { PageHeader } from "@/components/layout/app-layout";
import {
  LinkButton,
  Panel,
  linkFocus,
} from "@/components/layout/workspace-content";
import { PrimaryButton } from "@/components/ui/buttons";
import { EmptyState, LoadingSkeleton } from "@/components/ui/feedback";
import {
  DatePicker,
  FilterDropdown,
  SearchInput,
  SelectField,
} from "@/components/ui/fields";
import { ConfirmationDialog } from "@/components/ui/overlays";
import {
  book,
  changeStatus,
  fetchAppointment,
  fetchAppointmentHistory,
  fetchAppointments,
  fetchAvailable,
  fetchDoctor,
  fetchBookingPatients,
  fetchDoctors,
  reschedule,
  scheduleKey,
  type ScheduleAccess,
} from "./scheduling-api";
import {
  message,
  Pages,
  Problem,
  State,
  statusText,
  today,
  useCursor,
  utcDate,
} from "./shared";

const root = "/scheduling/appointments";
const statusOptions = [
  { value: "", label: "All statuses" },
  ...appointmentStatus.options.map((value) => ({
    value,
    label: statusText(value),
  })),
];
const choices = (values: { value: string; label: string }[], label: string) => [
  { value: "", label },
  ...values,
];
const durations = [15, 30, 45, 60, 75, 90, 105, 120].map((minutes) => ({
  value: String(minutes),
  label: minutes + " minutes",
}));

export function AppointmentList({ access }: { access: ScheduleAccess }) {
  const cursor = useCursor();
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const query = useQuery({
    queryKey: [
      ...scheduleKey(access),
      "appointment-list",
      cursor.after,
      date,
      status,
    ],
    queryFn: ({ signal }) =>
      fetchAppointments(access, { date, status, after: cursor.after }, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      <PageHeader
        title="Appointments"
        description="Review and manage the hospital’s bookings."
        actions={
          ["appointments.create", "patients.view", "doctors.view"].every(
            (key) => access.permissions.includes(key),
          ) && <LinkButton to={root + "/new"}>Book appointment</LinkButton>
        }
      />
      <Panel title="Appointment directory">
        <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
          <DatePicker
            label="Appointment date (UTC)"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              cursor.reset();
            }}
          />
          <div className="self-end">
            <FilterDropdown
              label="Appointment status"
              options={statusOptions}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                cursor.reset();
              }}
            />
          </div>
        </div>
        {query.isPending ? (
          <LoadingSkeleton label="Loading appointments" />
        ) : query.isError ? (
          <Problem error={query.error} retry={() => void query.refetch()} />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            title="No matching appointments"
            description="Change the date or status filter."
          />
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {query.data.items.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <Link
                    className={
                      linkFocus + " font-semibold [overflow-wrap:anywhere]"
                    }
                    to={root + "/" + row.id}
                  >
                    {row.patientNumber} · {row.doctorName}
                  </Link>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {utcDate(row.startsAt)} · {row.departmentName}
                  </p>
                </div>
                <State status={row.status} />
              </li>
            ))}
          </ul>
        )}
        {query.data && <Pages cursor={cursor} next={query.data.nextCursor} />}
      </Panel>
    </>
  );
}

export function BookingForm({
  access,
  current,
}: {
  access: ScheduleAccess;
  current?: Appointment;
}) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [patientSearch, setPatientSearch] = useState("");
  const [q, setQ] = useState("");
  const [patientId, setPatientId] = useState(current?.patientId ?? "");
  const [doctorId, setDoctorId] = useState(current?.doctorId ?? "");
  const [date, setDate] = useState(current?.startsAt.slice(0, 10) ?? today());
  const [duration, setDuration] = useState(
    String(current?.durationMinutes ?? 30),
  );
  const [slot, setSlot] = useState("");
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);
  const attempt = useRef<{ payload: string; key: string }>(null);
  const doctorCursor = useCursor();
  const doctorList = useQuery({
    queryKey: [...scheduleKey(access), "doctor-picker", doctorCursor.after],
    queryFn: ({ signal }) => fetchDoctors(access, doctorCursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  const selectedDoctor = useQuery({
    queryKey: [...scheduleKey(access), "doctor-picker-current", doctorId],
    queryFn: ({ signal }) => fetchDoctor(access, doctorId, signal),
    enabled: Boolean(doctorId),
    gcTime: 0,
    retry: false,
  });
  const patientList = useQuery({
    queryKey: [...scheduleKey(access), "patient-picker", q],
    queryFn: ({ signal }) => fetchBookingPatients(access, q, signal),
    enabled: !current && Boolean(q),
    gcTime: 0,
    retry: false,
  });
  const departmentId = selectedDoctor.data?.departmentId ?? "";
  const slots = useQuery({
    queryKey: [
      ...scheduleKey(access),
      "availability",
      doctorId,
      departmentId,
      date,
      duration,
      current?.id,
    ],
    queryFn: ({ signal }) =>
      fetchAvailable(
        access,
        doctorId,
        departmentId,
        date,
        duration,
        current?.id ?? "",
        signal,
      ),
    enabled: Boolean(
      doctorId &&
      departmentId &&
      date &&
      selectedDoctor.data?.employeeStatus === "ACTIVE",
    ),
    gcTime: 0,
    retry: false,
  });
  const validDoctors = (doctorList.data?.items ?? []).filter(
    (row) => row.departmentId && row.employeeStatus === "ACTIVE",
  );
  if (selectedDoctor.data && !validDoctors.some((row) => row.id === doctorId))
    validDoctors.unshift(selectedDoctor.data);
  async function save() {
    if (pending) return;
    const fields = {
      doctorId,
      departmentId,
      startsAt: slot,
      durationMinutes: Number(duration),
    };
    const raw = current
      ? rescheduleInput.safeParse({ ...fields, version: current.version })
      : bookInput.safeParse({ ...fields, patientId });
    if (!raw.success) {
      setFailure("Select an active patient, doctor and available time.");
      return;
    }
    setPending(true);
    setFailure("");
    try {
      const payload = JSON.stringify(raw.data);
      if (attempt.current?.payload !== payload)
        attempt.current = { payload, key: crypto.randomUUID() };
      const saved =
        "version" in raw.data && current
          ? await reschedule(access, current.id, raw.data)
          : "patientId" in raw.data
            ? await book(access, raw.data, attempt.current.key)
            : null;
      if (saved) {
        await cache.invalidateQueries({ queryKey: scheduleKey(access) });
        void navigate(root + "/" + saved.id, {
          state: {
            notice: current
              ? "Appointment rescheduled."
              : "Appointment booked.",
          },
          replace: true,
        });
      }
    } catch (error) {
      setFailure(message(error));
      await slots.refetch();
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <PageHeader
        title={current ? "Reschedule appointment" : "Book appointment"}
        description="Choose a time from the doctor’s working schedule. Available times are shown in UTC."
      />
      <Panel title="Appointment details">
        {!current && (
          <form
            className="grid gap-2 px-4 pb-3 sm:grid-cols-[minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              setQ(patientSearch.trim());
              setPatientId("");
            }}
          >
            <SearchInput
              label="Find patient"
              placeholder="Patient name or number"
              value={patientSearch}
              onChange={(e) => setPatientSearch(e.target.value)}
              maxLength={120}
            />
            <PrimaryButton type="submit" disabled={!patientSearch.trim()}>
              Find patient
            </PrimaryButton>
          </form>
        )}
        <form
          className="grid gap-4 px-4 pb-5"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {current ? (
            <p className="text-sm font-semibold">
              Patient {current.patientNumber}
            </p>
          ) : (
            <SelectField
              label="Patient"
              required
              value={patientId}
              onChange={(event) => setPatientId(event.target.value)}
              options={choices(
                (patientList.data?.items ?? []).map((row) => ({
                  value: row.id,
                  label: row.fullName + " · " + row.patientNumber,
                })),
                "Select a patient",
              )}
            />
          )}
          {patientList.isFetching && (
            <p role="status" className="text-sm">
              Finding patients…
            </p>
          )}
          {patientList.isError && (
            <Problem
              error={patientList.error}
              retry={() => void patientList.refetch()}
            />
          )}
          {patientList.data?.items.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No active patients match that search.
            </p>
          )}
          {patientList.data?.nextCursor && (
            <p className="text-sm text-muted-foreground">
              Refine your search or use the patient number to find a specific
              record.
            </p>
          )}
          <SelectField
            label="Doctor"
            required
            value={doctorId}
            onChange={(event) => {
              setDoctorId(event.target.value);
              setSlot("");
            }}
            options={choices(
              validDoctors.map((row) => ({
                value: row.id,
                label:
                  row.name +
                  (row.departmentName ? " · " + row.departmentName : ""),
              })),
              "Select a doctor",
            )}
          />
          {doctorList.data &&
            (doctorCursor.page > 1 || doctorList.data.nextCursor) && (
              <Pages cursor={doctorCursor} next={doctorList.data.nextCursor} />
            )}
          {selectedDoctor.data && (
            <p className="text-sm text-muted-foreground">
              Department {selectedDoctor.data.departmentName ?? "Unassigned"}
            </p>
          )}
          {doctorList.isError && (
            <Problem
              error={doctorList.error}
              retry={() => void doctorList.refetch()}
            />
          )}
          {selectedDoctor.isError && (
            <Problem
              error={selectedDoctor.error}
              retry={() => void selectedDoctor.refetch()}
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <DatePicker
              label="Booking date (UTC)"
              required
              min={today()}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setSlot("");
              }}
            />
            <SelectField
              label="Duration"
              value={duration}
              onChange={(e) => {
                setDuration(e.target.value);
                setSlot("");
              }}
              options={durations}
            />
          </div>
          <SelectField
            label="Available start time"
            required
            value={slot}
            onChange={(e) => setSlot(e.target.value)}
            options={choices(
              (slots.data?.starts ?? []).map((value) => ({
                value,
                label: utcDate(value),
              })),
              "Select a time",
            )}
          />
          {slots.isFetching && (
            <p role="status" className="text-sm">
              Checking availability…
            </p>
          )}
          {slots.isError && (
            <Problem error={slots.error} retry={() => void slots.refetch()} />
          )}
          {slots.data && (
            <p className="text-sm text-muted-foreground">
              {slots.data.starts.length
                ? "Working schedule time zone " + slots.data.timeZone
                : "No open times for that date and duration."}
            </p>
          )}
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <div className="flex gap-2">
            <PrimaryButton
              type="submit"
              loading={pending}
              disabled={!patientId || !slots.data?.starts.includes(slot)}
            >
              {current ? "Save new time" : "Confirm booking"}
            </PrimaryButton>
            <LinkButton to={current ? root + "/" + current.id : root} secondary>
              Cancel
            </LinkButton>
          </div>
        </form>
      </Panel>
    </>
  );
}

const actions: Record<Appointment["status"], string[]> = {
  SCHEDULED: ["CONFIRMED", "CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CHECKED_IN: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};
function Timeline({ access, id }: { access: ScheduleAccess; id: string }) {
  const cursor = useCursor();
  const query = useQuery({
    queryKey: [...scheduleKey(access), "appointment-history", id, cursor.after],
    queryFn: ({ signal }) =>
      fetchAppointmentHistory(access, id, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Panel title="Appointment history">
      {query.isPending ? (
        <LoadingSkeleton label="Loading appointment history" />
      ) : query.isError ? (
        <Problem error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          <ol className="divide-y divide-border border-t border-border">
            {query.data.items.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-semibold">
                    {statusText(row.event)} · {statusText(row.status)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Appointment {utcDate(row.startsAt)}
                  </p>
                </div>
                <time
                  dateTime={row.occurredAt}
                  className="text-xs text-muted-foreground"
                >
                  {utcDate(row.occurredAt)}
                </time>
              </li>
            ))}
          </ol>
          <Pages cursor={cursor} next={query.data.nextCursor} />
        </>
      )}
    </Panel>
  );
}
export function AppointmentRecordPage({
  access,
  edit = false,
}: {
  access: ScheduleAccess;
  edit?: boolean;
}) {
  const { id } = useParams();
  const cache = useQueryClient();
  const [failure, setFailure] = useState("");
  const [messageText, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const parsed = objectIdSchema.safeParse(id);
  const query = useQuery({
    queryKey: [...scheduleKey(access), "appointment", id],
    queryFn: ({ signal }) =>
      fetchAppointment(access, parsed.data ?? "", signal),
    enabled: parsed.success,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: !edit,
  });
  if (!parsed.success)
    return (
      <EmptyState
        title="Appointment unavailable"
        description="Check the appointment address."
      />
    );
  if (query.isPending) return <LoadingSkeleton label="Loading appointment" />;
  if (query.isError)
    return <Problem error={query.error} retry={() => void query.refetch()} />;
  const row = query.data;
  const canManage = access.permissions.includes("appointments.manage");
  const canReschedule =
    canManage &&
    access.permissions.includes("doctors.view") &&
    ["SCHEDULED", "CONFIRMED"].includes(row.status);
  if (edit)
    return canReschedule ? (
      <BookingForm key={row.id} access={access} current={row} />
    ) : (
      <EmptyState
        title="Rescheduling unavailable"
        description="Review the appointment status and your permissions."
      />
    );
  async function transition(status: string) {
    setPending(true);
    setFailure("");
    setMessage("");
    try {
      await changeStatus(access, row.id, status, row.version);
      await cache.invalidateQueries({ queryKey: scheduleKey(access) });
      setMessage("Appointment status updated.");
    } catch (error) {
      setFailure(message(error));
      await query.refetch();
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Appointment details"
        description={row.patientNumber + " · " + row.doctorName}
        actions={
          canReschedule && (
            <LinkButton to={root + "/" + row.id + "/reschedule"} secondary>
              Reschedule
            </LinkButton>
          )
        }
      />
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      {messageText && (
        <p role="status" className="text-sm text-primary">
          {messageText}
        </p>
      )}
      <Panel
        title={utcDate(row.startsAt)}
        subtitle={row.departmentName + " · " + row.durationMinutes + " minutes"}
        actions={<State status={row.status} />}
      >
        {canManage && (
          <div className="flex flex-wrap gap-2 px-4 pb-4">
            {actions[row.status]
              .filter(
                (status) =>
                  status !== "NO_SHOW" ||
                  new Date(row.startsAt).getTime() <= Date.now(),
              )
              .map((status) => (
                <ConfirmationDialog
                  key={status}
                  title={
                    "Change status to " + statusText(status).toLowerCase() + "?"
                  }
                  description="This action is recorded in the appointment history."
                  confirmLabel="Update status"
                  onConfirm={() => void transition(status)}
                  trigger={
                    <PrimaryButton disabled={pending}>
                      {statusText(status)}
                    </PrimaryButton>
                  }
                />
              ))}
          </div>
        )}
      </Panel>
      <Timeline access={access} id={row.id} />
    </>
  );
}
