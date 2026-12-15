import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  createDoctorInput,
  doctorInput,
  doctorScheduleInput,
  objectIdSchema,
  type Doctor,
} from "@medaxis/validation";
import { PageHeader } from "@/components/layout/app-layout";
import {
  LinkButton,
  Panel,
  linkFocus,
} from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { EmptyState, LoadingSkeleton } from "@/components/ui/feedback";
import { fieldClass, FormField, SelectField } from "@/components/ui/fields";
import {
  fetchCandidates,
  fetchDoctor,
  fetchDoctors,
  saveDoctor,
  saveHours,
  scheduleKey,
  type ScheduleAccess,
} from "./scheduling-api";
import { message, Pages, Problem, State, useCursor } from "./shared";

const root = "/scheduling/doctors";
const week = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const dayOptions = week.map((label, day) => ({ value: String(day), label }));
const hhmm = (minute: number) =>
  String(Math.floor(minute / 60)).padStart(2, "0") +
  ":" +
  String(minute % 60).padStart(2, "0");
const times = Array.from({ length: 97 }, (_, i) => ({
  value: String(i * 15),
  label: hhmm(i * 15),
}));
export function DoctorList({ access }: { access: ScheduleAccess }) {
  const cursor = useCursor();
  const query = useQuery({
    queryKey: [...scheduleKey(access), "doctors", cursor.after],
    queryFn: ({ signal }) => fetchDoctors(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      <PageHeader
        title="Doctors"
        description="Review specialists, department assignments, and working schedules."
        actions={
          access.permissions.includes("doctors.manage") && (
            <LinkButton to={root + "/new"}>Add doctor profile</LinkButton>
          )
        }
      />
      <Panel title="Doctor directory">
        {query.isPending ? (
          <LoadingSkeleton label="Loading doctors" />
        ) : query.isError ? (
          <Problem error={query.error} retry={() => void query.refetch()} />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            title="No doctor profiles"
            description="Create a profile for a doctor in the workforce roster."
          />
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {query.data.items.map((doctor) => (
              <li
                key={doctor.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <Link
                    to={root + "/" + doctor.id}
                    className={
                      linkFocus + " font-semibold [overflow-wrap:anywhere]"
                    }
                  >
                    {doctor.name}
                  </Link>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {doctor.specialization} ·{" "}
                    {doctor.departmentName ?? "Unassigned"}
                  </p>
                </div>
                <State status={doctor.employeeStatus} />
              </li>
            ))}
          </ul>
        )}
        {query.data && <Pages cursor={cursor} next={query.data.nextCursor} />}
      </Panel>
    </>
  );
}

export function DoctorForm({
  access,
  current,
}: {
  access: ScheduleAccess;
  current?: Doctor;
}) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const cursor = useCursor();
  const [staffId, setStaff] = useState("");
  const [specialization, setSpecialization] = useState(
    current?.specialization ?? "",
  );
  const [qualifications, setQualifications] = useState(
    current?.qualifications.join("\n") ?? "",
  );
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const candidates = useQuery({
    queryKey: [...scheduleKey(access), "doctor-candidates", cursor.after],
    queryFn: ({ signal }) => fetchCandidates(access, cursor.after, signal),
    enabled: !current,
    gcTime: 0,
    retry: false,
  });
  async function save() {
    if (pending) return;
    const data = {
      specialization,
      qualifications: qualifications
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    };
    const checked = current
      ? doctorInput.safeParse(data)
      : createDoctorInput.safeParse({ ...data, staffId });
    if (!checked.success) {
      setFailure(
        "Select a doctor employee and enter a specialization and at least one qualification.",
      );
      return;
    }
    setPending(true);
    setFailure("");
    try {
      const result = await saveDoctor(access, current?.id, checked.data);
      await cache.invalidateQueries({ queryKey: scheduleKey(access) });
      void navigate(root + "/" + result.id, {
        replace: true,
        state: { notice: "Doctor profile saved." },
      });
    } catch (error) {
      setFailure(message(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <PageHeader
        title={current ? "Edit doctor profile" : "Add doctor profile"}
        description="Doctor department and employment status come from the staff record."
      />
      <Panel title="Professional details">
        <form
          className="grid gap-4 px-4 pb-5"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {!current && (
            <>
              <SelectField
                label="Doctor employee"
                required
                value={staffId}
                onChange={(event) => setStaff(event.target.value)}
                options={[
                  { value: "", label: "Select a doctor from staff" },
                  ...(candidates.data?.items ?? []).map(({ id, name }) => ({
                    value: id,
                    label: name,
                  })),
                ]}
              />
              {candidates.data &&
                (cursor.page > 1 || candidates.data.nextCursor) && (
                  <Pages cursor={cursor} next={candidates.data.nextCursor} />
                )}
              {candidates.isError && (
                <Problem
                  error={candidates.error}
                  retry={() => void candidates.refetch()}
                />
              )}
            </>
          )}
          <FormField label="Specialization" required>
            {(attrs) => (
              <input
                {...attrs}
                className={fieldClass}
                maxLength={120}
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="Qualifications"
            hint="Enter one qualification per line."
            required
          >
            {(attrs) => (
              <textarea
                {...attrs}
                className={fieldClass}
                rows={4}
                maxLength={1500}
                value={qualifications}
                onChange={(e) => setQualifications(e.target.value)}
              />
            )}
          </FormField>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <div className="flex gap-2">
            <PrimaryButton loading={pending} type="submit">
              Save profile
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

function HoursEditor({
  access,
  doctor,
}: {
  access: ScheduleAccess;
  doctor: Doctor;
}) {
  const cache = useQueryClient();
  const serial = useRef(0);
  const [rows, setRows] = useState(() =>
    doctor.hours.map((rule, index) => ({ ...rule, key: "existing-" + index })),
  );
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  function edit(
    key: string,
    field: "weekday" | "startMinute" | "endMinute",
    value: string,
  ) {
    setRows((all) =>
      all.map((row) =>
        row.key === key ? { ...row, [field]: Number(value) } : row,
      ),
    );
    setNotice("");
  }
  async function save() {
    if (pending) return;
    const checked = doctorScheduleInput.safeParse({
      hours: rows.map(({ weekday, startMinute, endMinute }) => ({
        weekday,
        startMinute,
        endMinute,
      })),
    });
    if (!checked.success) {
      setFailure(
        checked.error.issues[0]?.message ?? "Check the working hours.",
      );
      return;
    }
    setPending(true);
    setFailure("");
    setNotice("");
    try {
      await saveHours(access, doctor.id, checked.data);
      await cache.invalidateQueries({ queryKey: scheduleKey(access) });
      setNotice("Working hours saved.");
    } catch (error) {
      setFailure(message(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <Panel
      title="Edit working hours"
      subtitle="Times follow the hospital’s configured time zone."
    >
      <form
        className="grid gap-3 px-4 pb-5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {rows.map((row, index) => (
          <fieldset
            key={row.key}
            className="grid items-end gap-3 rounded-md border border-border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
          >
            <legend className="px-1 text-xs text-muted-foreground">
              Interval {index + 1}
            </legend>
            <SelectField
              label="Day"
              value={String(row.weekday)}
              options={dayOptions}
              onChange={(e) => edit(row.key, "weekday", e.target.value)}
            />
            <SelectField
              label="Start"
              value={String(row.startMinute)}
              options={times.slice(0, -1)}
              onChange={(e) => edit(row.key, "startMinute", e.target.value)}
            />
            <SelectField
              label="End"
              value={String(row.endMinute)}
              options={times.slice(1)}
              onChange={(e) => edit(row.key, "endMinute", e.target.value)}
            />
            <SecondaryButton
              onClick={() =>
                setRows((all) => all.filter(({ key }) => key !== row.key))
              }
            >
              Remove
            </SecondaryButton>
          </fieldset>
        ))}
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No working intervals are configured.
          </p>
        )}
        {failure && (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-primary">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <PrimaryButton loading={pending} type="submit">
            Save working hours
          </PrimaryButton>
          <SecondaryButton
            disabled={rows.length >= 28}
            onClick={() => {
              const key = "new-" + ++serial.current;
              setRows((all) => [
                ...all,
                { key, weekday: 1, startMinute: 540, endMinute: 1020 },
              ]);
              setNotice("");
            }}
          >
            Add interval
          </SecondaryButton>
        </div>
      </form>
    </Panel>
  );
}
export function DoctorRecord({
  access,
  edit = false,
}: {
  access: ScheduleAccess;
  edit?: boolean;
}) {
  const { id } = useParams();
  const parsed = objectIdSchema.safeParse(id);
  const query = useQuery({
    queryKey: [...scheduleKey(access), "doctor", id],
    queryFn: ({ signal }) => fetchDoctor(access, parsed.data ?? "", signal),
    enabled: parsed.success,
    gcTime: 0,
    retry: false,
  });
  if (!parsed.success)
    return (
      <EmptyState
        title="Doctor unavailable"
        description="Check the doctor profile address."
      />
    );
  if (query.isPending) return <LoadingSkeleton label="Loading doctor" />;
  if (query.isError)
    return <Problem error={query.error} retry={() => void query.refetch()} />;
  const row = query.data;
  const canManage = access.permissions.includes("doctors.manage");
  if (edit && canManage)
    return <DoctorForm key={row.id} access={access} current={row} />;
  return (
    <>
      <PageHeader
        title={row.name}
        description={row.specialization}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <State status={row.employeeStatus} />
            {canManage && (
              <LinkButton to={root + "/" + row.id + "/edit"} secondary>
                Edit doctor profile
              </LinkButton>
            )}
          </div>
        }
      />
      <Panel
        title="Doctor profile"
        subtitle={row.departmentName ?? "Department unassigned"}
      >
        <ul className="list-inside list-disc space-y-1 px-4 pb-5 text-sm">
          {row.qualifications.map((value, index) => (
            <li key={value + index}>{value}</li>
          ))}
        </ul>
      </Panel>
      {canManage ? (
        <HoursEditor key={row.id} access={access} doctor={row} />
      ) : (
        <Panel title="Working hours" subtitle="Hospital local time">
          {row.hours.length ? (
            <ul className="space-y-2 px-4 pb-5 text-sm">
              {row.hours.map((rule) => (
                <li key={rule.weekday + "-" + rule.startMinute}>
                  {week[rule.weekday]} · {hhmm(rule.startMinute)}–
                  {hhmm(rule.endMinute)}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No working hours"
              description="The hospital has not configured a working schedule for this doctor."
            />
          )}
        </Panel>
      )}
    </>
  );
}
