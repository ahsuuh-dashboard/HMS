import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  workforceDelegablePermissions,
  workforceOwnerRole,
  type AdminRole,
  type AdminStaff,
} from "@medaxis/validation";
import { fieldClass } from "@/components/ui/fields";
import { ConfirmationDialog } from "@/components/ui/overlays";
import {
  Pager,
  QueryState,
  Section,
  TextInput,
} from "@/features/pharmacy/shared";
import { State, useCursor } from "@/features/scheduling/shared";
import * as api from "./admin-api";
import { InvitationButton } from "./platform";
import {
  ActionFeedback,
  AdminForm,
  Choice,
  Field,
  SecondaryButton,
  SettingsForm,
  choices,
  field,
  useAdminAction,
} from "./shared";

export function Departments({ access }: { access: api.Access }) {
  const cursor = useCursor();
  const [editing, setEditing] = useState("");
  const result = useQuery({
    queryKey: [...api.key(access), "departments", cursor.after],
    queryFn: ({ signal }) => api.departments(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Departments">
      <AdminForm
        access={access}
        label="Add department"
        success="Department added."
        reset
        onCommit={(form) => api.department(access, field(form, "name"))}
      >
        <TextInput label="Department name" name="name" max={120} />
      </AdminForm>
      <QueryState
        pending={result.isPending}
        error={result.error}
        empty={result.data?.items.length === 0}
        retry={() => void result.refetch()}
      />
      <ul className="divide-y divide-border">
        {result.data?.items.map((row) => (
          <li key={row._id} className="grid gap-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="min-w-0 break-words font-medium">{row.name}</h3>
              <SecondaryButton
                aria-expanded={editing === row._id}
                onClick={() => setEditing(editing === row._id ? "" : row._id)}
              >
                {editing === row._id ? "Close editor" : "Rename department"}
              </SecondaryButton>
            </div>
            {editing === row._id && (
              <AdminForm
                access={access}
                label="Save department name"
                success="Department renamed."
                onCommit={(form) =>
                  api.department(access, field(form, "name"), row._id)
                }
              >
                <TextInput
                  label="New department name"
                  name="name"
                  max={120}
                  value={row.name}
                />
              </AdminForm>
            )}
          </li>
        ))}
      </ul>
      <Pager cursor={cursor} next={result.data?.nextCursor} />
    </Section>
  );
}
function canDelegate(access: api.Access, role: AdminRole) {
  return (
    role.name.toLowerCase() !== workforceOwnerRole.toLowerCase() &&
    role.permissions.every(
      (permission) =>
        access.permissions.includes(permission) &&
        workforceDelegablePermissions.some((allowed) => allowed === permission),
    )
  );
}
function RoleForm({
  access,
  role,
}: {
  access: api.Access;
  role?: AdminRole | undefined;
}) {
  return (
    <AdminForm
      access={access}
      label={role ? "Save permissions" : "Create role"}
      success={role ? "Role permissions saved." : "Role created."}
      reset={!role}
      onCommit={(form) =>
        api.role(
          access,
          {
            ...(role ? {} : { name: field(form, "name") }),
            permissions: form.getAll("permission"),
          },
          role?._id,
        )
      }
    >
      {!role && <TextInput label="Role name" name="name" max={120} />}
      <fieldset className="grid gap-2 sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">
          Delegable permissions
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {workforceDelegablePermissions
            .filter((item) => access.permissions.includes(item))
            .map((permission) => (
              <label
                key={permission}
                className="flex min-w-0 items-start gap-2 break-all text-sm"
              >
                <input
                  className="mt-0.5 size-4 shrink-0"
                  name="permission"
                  value={permission}
                  type="checkbox"
                  defaultChecked={role?.permissions.includes(permission)}
                />
                {permission}
              </label>
            ))}
        </div>
      </fieldset>
    </AdminForm>
  );
}
export function Roles({ access }: { access: api.Access }) {
  const cursor = useCursor();
  const [editing, setEditing] = useState("");
  const result = useQuery({
    queryKey: [...api.key(access), "roles", cursor.after],
    queryFn: ({ signal }) => api.roles(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Roles and permissions">
      <RoleForm access={access} />
      <QueryState
        pending={result.isPending}
        error={result.error}
        empty={result.data?.items.length === 0}
        retry={() => void result.refetch()}
      />
      <ul className="divide-y divide-border">
        {result.data?.items.map((row) => (
          <li key={row._id} className="grid gap-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 break-words">
                <h3 className="font-medium">{row.name}</h3>
                <p className="text-sm text-muted-foreground">
                  {row.permissions.length} permissions
                </p>
              </div>
              {canDelegate(access, row) && (
                <SecondaryButton
                  aria-expanded={editing === row._id}
                  onClick={() => setEditing(editing === row._id ? "" : row._id)}
                >
                  {editing === row._id
                    ? "Close permissions"
                    : "Edit permissions"}
                </SecondaryButton>
              )}
            </div>
            {editing === row._id && <RoleForm access={access} role={row} />}
          </li>
        ))}
      </ul>
      <Pager cursor={cursor} next={result.data?.nextCursor} />
    </Section>
  );
}
function DepartmentChoice({
  access,
  editing,
}: {
  access: api.Access;
  editing?: boolean;
}) {
  const cursor = useCursor();
  const result = useQuery({
    queryKey: [...api.key(access), "departments", cursor.after],
    queryFn: ({ signal }) => api.departments(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <div className="grid gap-2">
      <Choice
        key={cursor.after}
        label="Department assignment"
        name="departmentId"
        empty={editing ? "Keep current assignment" : "No department"}
        options={[
          ...(editing ? [{ value: "none", label: "Remove assignment" }] : []),
          ...(result.data?.items.map((row) => ({
            value: row._id,
            label: row.name,
          })) ?? []),
        ]}
      />
      <QueryState
        pending={result.isPending}
        error={result.error}
        retry={() => void result.refetch()}
      />
      <Pager cursor={cursor} next={result.data?.nextCursor} />
    </div>
  );
}
function RoleChoice({
  access,
  editing,
}: {
  access: api.Access;
  editing?: boolean;
}) {
  const cursor = useCursor();
  const result = useQuery({
    queryKey: [...api.key(access), "roles", cursor.after],
    queryFn: ({ signal }) => api.roles(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  const values =
    result.data?.items
      .filter((row) => canDelegate(access, row))
      .map((row) => ({ value: row._id, label: row.name })) ?? [];
  return (
    <div className="grid gap-2">
      <Field label="Staff role">
        <select
          key={cursor.after}
          name="roleId"
          className={fieldClass}
          required={!editing}
          defaultValue=""
        >
          <option value="">
            {editing ? "Keep current role" : "Choose a role"}
          </option>
          {values.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      <QueryState
        pending={result.isPending}
        error={result.error}
        retry={() => void result.refetch()}
      />
      {result.isSuccess && !values.length && (
        <p className="text-sm text-muted-foreground">
          No assignable roles on this page.
        </p>
      )}
      <Pager cursor={cursor} next={result.data?.nextCursor} />
    </div>
  );
}
function StaffForm({
  access,
  row,
}: {
  access: api.Access;
  row?: AdminStaff | undefined;
}) {
  return (
    <AdminForm
      access={access}
      label={row ? "Save staff profile" : "Create staff invitation"}
      success={
        row
          ? "Staff profile saved."
          : "Invitation created. Delivery confirmation is separate."
      }
      reset={!row}
      onCommit={(form) => {
        const roleId = field(form, "roleId");
        const department = field(form, "departmentId");
        const profile = {
          displayName: field(form, "displayName"),
          jobTitle: field(form, "jobTitle"),
          kind: field(form, "kind"),
          ...(roleId ? { roleId } : {}),
          ...(department
            ? { departmentId: department === "none" ? null : department }
            : {}),
        };
        return row
          ? api.staffChange(access, row._id, profile)
          : api.invite(access, { ...profile, email: field(form, "email") });
      }}
    >
      <TextInput
        label="Staff display name"
        name="displayName"
        max={120}
        value={row?.displayName}
      />
      <TextInput
        label="Job title"
        name="jobTitle"
        max={120}
        value={row?.jobTitle}
      />
      {!row && <TextInput label="Staff email" name="email" max={254} />}
      <Choice
        label="Staff kind"
        name="kind"
        options={choices(["STAFF", "DOCTOR"])}
        current={row?.kind ?? "STAFF"}
      />
      {access.permissions.includes("roles.manage") &&
        row?.membershipId !== access.membershipId && (
          <RoleChoice access={access} editing={!!row} />
        )}
      {access.permissions.includes("departments.manage") && (
        <DepartmentChoice access={access} editing={!!row} />
      )}
    </AdminForm>
  );
}
export function Staff({ access }: { access: api.Access }) {
  const cursor = useCursor();
  const result = useQuery({
    queryKey: [...api.key(access), "staff", cursor.after],
    queryFn: ({ signal }) => api.staff(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Staff directory">
      {access.permissions.includes("roles.manage") && (
        <StaffForm access={access} />
      )}
      <QueryState
        pending={result.isPending}
        error={result.error}
        empty={result.data?.items.length === 0}
        retry={() => void result.refetch()}
      />
      <ul className="divide-y divide-border">
        {result.data?.items.map((row) => (
          <StaffRow key={row._id} access={access} row={row} />
        ))}
      </ul>
      <Pager cursor={cursor} next={result.data?.nextCursor} />
    </Section>
  );
}
function StaffRow({ access, row }: { access: api.Access; row: AdminStaff }) {
  const [editing, setEditing] = useState(false);
  const action = useAdminAction(access);
  const status = row.membership?.status;
  const next = status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
  const title =
    next === "ACTIVE" ? "Reactivate staff access" : "Suspend staff access";
  return (
    <li className="grid gap-3 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 break-words">
          <h3 className="font-medium">{row.displayName}</h3>
          <p className="text-sm text-muted-foreground">
            {row.jobTitle} · {row.email}
          </p>
          {status && <State status={status} />}
        </div>
        {status && (
          <SecondaryButton
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Close staff editor" : "Edit staff profile"}
          </SecondaryButton>
        )}
      </div>
      {editing && <StaffForm access={access} row={row} />}
      {status === "INVITED" && (
        <InvitationButton
          access={access}
          onClick={() => api.staffInvitation(access, row._id)}
        />
      )}
      {(status === "ACTIVE" || status === "SUSPENDED") &&
        row.membershipId !== access.membershipId && (
          <div>
            <ConfirmationDialog
              trigger={
                <SecondaryButton disabled={action.busy}>
                  {title}
                </SecondaryButton>
              }
              title={title + "?"}
              description="This changes access for the selected hospital membership."
              confirmLabel={title}
              onConfirm={() =>
                void action.run(
                  () => api.staffChange(access, row._id, { status: next }),
                  "Staff access updated.",
                )
              }
            />
          </div>
        )}
      <ActionFeedback action={action} />
    </li>
  );
}
export function HospitalSettings({ access }: { access: api.Access }) {
  const result = useQuery({
    queryKey: [...api.key(access), "settings"],
    queryFn: ({ signal }) => api.settings(access, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Hospital settings">
      <QueryState
        pending={result.isPending}
        error={result.error}
        retry={() => void result.refetch()}
      />
      {result.data && (
        <SettingsForm
          access={access}
          settings={result.data}
          commit={(data) => api.saveSettings(access, data)}
        />
      )}
    </Section>
  );
}
export function Preferences({ access }: { access: api.Access }) {
  const result = useQuery({
    queryKey: [...api.key(access), "preferences"],
    queryFn: ({ signal }) => api.preferences(access, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Membership preferences">
      <QueryState
        pending={result.isPending}
        error={result.error}
        retry={() => void result.refetch()}
      />
      {result.data &&
        (access.permissions.includes("workspace.preferences.manage") ? (
          <AdminForm
            access={access}
            label="Save preferred name"
            success="Membership preferences saved."
            onCommit={(form) =>
              api.savePreferences(access, field(form, "preferredName"))
            }
          >
            <TextInput
              label="Preferred name"
              name="preferredName"
              max={120}
              value={result.data.preferredName ?? ""}
            />
          </AdminForm>
        ) : (
          <p>Preferred name {result.data.preferredName ?? "is unset"}</p>
        ))}
    </Section>
  );
}
