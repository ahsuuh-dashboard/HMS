import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";
import {
  adminHospitalStatus,
  hospitalDraftSchema,
  objectIdSchema,
  planIds,
  type AdminHospital,
} from "@medaxis/validation";
import { LinkButton } from "@/components/layout/workspace-content";
import { ConfirmationDialog } from "@/components/ui/overlays";
import { fieldClass } from "@/components/ui/fields";
import {
  Pager,
  QueryState,
  Section,
  TextInput,
} from "@/features/pharmacy/shared";
import { State, useCursor, utcDate } from "@/features/scheduling/shared";
import * as api from "./admin-api";
import {
  ActionFeedback,
  AdminForm,
  Choice,
  Field,
  SettingsForm,
  choices,
  field,
  SecondaryButton,
  useAdminAction,
} from "./shared";

const root = "/admin/platform";
const profile = hospitalDraftSchema.omit({
  planId: true,
  adminName: true,
  adminEmail: true,
});
const profileFields = [
  ["name", "Hospital name"],
  ["code", "Hospital code"],
  ["contactName", "Contact person"],
  ["email", "Hospital email"],
  ["phone", "Hospital phone"],
  ["address", "Street address"],
  ["city", "City"],
] as const;
function ProfileFields({ hospital }: { hospital?: AdminHospital | undefined }) {
  return (
    <>
      {profileFields.map(([name, label]) => (
        <TextInput
          key={name}
          name={name}
          label={label}
          max={name === "address" ? 200 : 120}
          value={hospital?.[name]}
        />
      ))}
    </>
  );
}
function values(form: FormData) {
  return Object.fromEntries(
    profileFields.map(([name]) => [name, field(form, name)]),
  );
}
export function PlatformDirectory({ access }: { access: api.Access }) {
  const cursor = useCursor();
  const [status, setStatus] = useState("");
  const navigate = useNavigate();
  const result = useQuery({
    queryKey: [...api.key(access), "hospitals", cursor.after, status],
    queryFn: ({ signal }) =>
      api.hospitals(access, cursor.after, status, signal),
    gcTime: 0,
    retry: false,
  });
  const canOnboard = [
    "platform.hospitals.manage",
    "platform.subscriptions.manage",
  ].every((permission) => access.permissions.includes(permission));
  return (
    <>
      {canOnboard && (
        <Section title="Register a hospital">
          <AdminForm
            access={access}
            label="Register hospital"
            success="Hospital registered."
            onCommit={async (form, retry) => {
              const input = hospitalDraftSchema.parse({
                ...values(form),
                planId: form.get("planId"),
                adminName: form.get("adminName"),
                adminEmail: form.get("adminEmail"),
              });
              const row = await api.onboard(access, input, retry);
              void navigate(root + "/hospitals/" + row._id);
            }}
          >
            <ProfileFields />
            <Choice
              label="Subscription plan"
              name="planId"
              options={choices(planIds)}
              current="essential"
            />
            <TextInput
              label="Initial administrator name"
              name="adminName"
              max={120}
            />
            <TextInput
              label="Initial administrator email"
              name="adminEmail"
              max={254}
            />
          </AdminForm>
        </Section>
      )}
      <Section title="Hospital directory">
        <div className="max-w-xs">
          <Field label="Hospital status">
            <select
              className={fieldClass}
              value={status}
              onChange={(event) => {
                cursor.reset();
                setStatus(event.target.value);
              }}
            >
              <option value="">All statuses</option>
              {adminHospitalStatus.options.map((value) => (
                <option key={value} value={value}>
                  {value === "ACTIVE" ? "Active" : "Suspended"}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <QueryState
          pending={result.isPending}
          error={result.error}
          empty={result.data?.items.length === 0}
          retry={() => void result.refetch()}
        />
        <ul className="divide-y divide-border">
          {result.data?.items.map((row) => (
            <li
              key={row._id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="min-w-0 break-words">
                <h3 className="font-medium">{row.name}</h3>
                <p className="text-sm text-muted-foreground">
                  {row.code}
                  {row.city && " · " + row.city}
                </p>
                <State status={row.status} />
              </div>
              <LinkButton secondary to={root + "/hospitals/" + row._id}>
                Open hospital
              </LinkButton>
            </li>
          ))}
        </ul>
        <Pager cursor={cursor} next={result.data?.nextCursor} />
      </Section>
    </>
  );
}
export function HospitalDetail({ access }: { access: api.Access }) {
  const { id } = useParams();
  const key = objectIdSchema.safeParse(id);
  const hospitalId = key.success ? key.data : "";
  const query = useQuery({
    queryKey: [...api.key(access), "hospital", hospitalId],
    queryFn: ({ signal }) => api.hospital(access, hospitalId, signal),
    enabled: !!hospitalId,
    gcTime: 0,
    retry: false,
  });
  if (!hospitalId) return <p role="alert">Hospital identifier unavailable.</p>;
  if (!query.data)
    return (
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    );
  return (
    <HospitalProfile key={hospitalId} access={access} hospital={query.data} />
  );
}
function HospitalProfile({
  access,
  hospital,
}: {
  access: api.Access;
  hospital: AdminHospital;
}) {
  const action = useAdminAction(access);
  const canEdit = access.permissions.includes("platform.hospitals.manage");
  const status = hospital.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
  const verb = status === "ACTIVE" ? "Reactivate" : "Suspend";
  const invite = hospital.invitation;
  return (
    <>
      <Section title={hospital.name}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>
            {hospital.code} · {hospital.city ?? "City unavailable"}
          </p>
          <State status={hospital.status} />
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <ConfirmationDialog
              trigger={
                <SecondaryButton disabled={action.busy}>
                  {verb} hospital
                </SecondaryButton>
              }
              title={verb + " " + hospital.name + "?"}
              description={
                status === "SUSPENDED"
                  ? "Suspension removes active access to this hospital until it is reactivated."
                  : "Reactivation restores access for eligible memberships."
              }
              confirmLabel={verb + " hospital"}
              onConfirm={() =>
                void action.run(
                  () =>
                    api.changeHospital(
                      access,
                      hospital._id,
                      "POST",
                      "/status",
                      { status },
                    ),
                  status === "ACTIVE"
                    ? "Hospital reactivated."
                    : "Hospital suspended.",
                )
              }
            />
          </div>
        )}
        <ActionFeedback action={action} />
      </Section>
      <Section title="Hospital profile">
        {canEdit ? (
          <AdminForm
            access={access}
            label="Save hospital profile"
            success="Hospital profile saved."
            onCommit={(form) =>
              api.changeHospital(
                access,
                hospital._id,
                "PATCH",
                "",
                profile.parse(values(form)),
              )
            }
          >
            <ProfileFields hospital={hospital} />
          </AdminForm>
        ) : (
          <dl className="grid gap-3 sm:grid-cols-2">
            {profileFields.map(([name, label]) => (
              <div key={name}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd>{hospital[name] ?? "—"}</dd>
              </div>
            ))}
          </dl>
        )}
      </Section>
      <Section title="Subscription">
        {hospital.subscription ? (
          <p>
            {hospital.subscription.planCode} · {hospital.subscription.status} ·
            {hospital.subscription.endsAt
              ? "Ends " + utcDate(hospital.subscription.endsAt)
              : "No end date recorded"}
          </p>
        ) : (
          <p>No subscription assigned.</p>
        )}
        {access.permissions.includes("platform.subscriptions.manage") && (
          <AdminForm
            access={access}
            label="Assign plan"
            success="Subscription plan assigned."
            onCommit={(form) =>
              api.changeHospital(access, hospital._id, "PUT", "/subscription", {
                planId: form.get("planId"),
              })
            }
          >
            <Choice
              label="Subscription plan"
              name="planId"
              options={choices(planIds)}
              current={hospital.subscription?.planCode ?? "essential"}
            />
          </AdminForm>
        )}
      </Section>
      <Section title="Hospital settings">
        {canEdit ? (
          <SettingsForm
            access={access}
            settings={hospital.settings}
            commit={(data) =>
              api.changeHospital(access, hospital._id, "PUT", "/settings", data)
            }
          />
        ) : (
          <p>
            {hospital.settings.timeZone} · {hospital.settings.locale} ·{" "}
            {hospital.settings.currency}
          </p>
        )}
      </Section>
      {invite && (
        <Section title="Initial administrator invitation">
          <p>
            {invite.acceptedAt
              ? "Accepted " + utcDate(invite.acceptedAt)
              : "Expires " + utcDate(invite.expiresAt)}
          </p>
          {canEdit && !invite.acceptedAt && (
            <InvitationButton
              access={access}
              onClick={() => api.hospitalInvitation(access, hospital._id)}
            />
          )}
        </Section>
      )}
    </>
  );
}
export function InvitationButton({
  access,
  onClick,
}: {
  access: api.Access;
  onClick: () => Promise<unknown>;
}) {
  const action = useAdminAction(access);
  return (
    <div className="grid justify-items-start gap-2">
      <ConfirmationDialog
        trigger={
          <SecondaryButton disabled={action.busy}>
            Reissue invitation
          </SecondaryButton>
        }
        title="Reissue invitation?"
        description="This replaces the previous invitation link."
        confirmLabel="Reissue invitation"
        onConfirm={() =>
          void action.run(onClick, "Invitation reissue accepted by the server.")
        }
      />
      <ActionFeedback action={action} />
    </div>
  );
}
