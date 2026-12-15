import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, Route, Routes, useNavigate } from "react-router";
import {
  loginSchema,
  resetCompleteSchema,
  resetRequestSchema,
} from "@medaxis/validation";
import { Activity } from "lucide-react";
import { LinkButton, linkFocus } from "@/components/layout/workspace-content";
import PasskeyPanel from "./passkey-panel";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { ErrorState, LoadingSkeleton } from "@/components/ui/feedback";
import { fieldClass, FormField, SelectField } from "@/components/ui/fields";
import { ApiError } from "@/lib/api";
import {
  loadSession,
  requestReset,
  resetPassword,
  acceptInvitation,
  acceptStaffInvitation,
  rotateSession,
  selectHospital,
  sessionKey,
  signIn,
  signOut,
} from "./auth-service";

const signInPath = "/auth/sign-in";
const accountPath = "/auth/account";

function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto grid w-full max-w-lg gap-5 px-4 py-10 sm:py-16">
      <Link
        to="/"
        className={
          linkFocus +
          " flex w-fit items-center gap-2 text-base font-semibold text-foreground"
        }
      >
        <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
          <Activity aria-hidden="true" className="size-5" />
        </span>
        MedAxis
      </Link>
      <section className="min-w-0 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm sm:p-7">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {description}
        </p>
        <div className="mt-5">{children}</div>
      </section>
    </main>
  );
}

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "The request failed. Try again.";
}

function FormError({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

function SignIn() {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [validation, setValidation] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input = loginSchema.safeParse({
      email: data.get("email"),
      password: data.get("password"),
    });
    if (!input.success) {
      setValidation("Enter a valid email address and password.");
      return;
    }
    setValidation("");
    setPending(true);
    try {
      const session = await signIn(input.data.email, input.data.password);
      await cache.cancelQueries();
      cache.clear();
      cache.setQueryData(sessionKey, session);
      void navigate(accountPath, { replace: true });
    } catch (error) {
      setValidation(errorText(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <AuthCard
      title="Sign in"
      description="Use your MedAxis account to select your hospital or access platform administration."
    >
      <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
        <FormField label="Email" required>
          {(attributes) => (
            <input
              {...attributes}
              name="email"
              type="email"
              autoComplete="username"
              maxLength={254}
              className={fieldClass}
            />
          )}
        </FormField>
        <FormField label="Password" required>
          {(attributes) => (
            <input
              {...attributes}
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              className={fieldClass}
            />
          )}
        </FormField>
        <FormError error={validation} />
        <PrimaryButton type="submit" loading={pending}>
          Sign in
        </PrimaryButton>
        <Link
          to="/auth/forgot-password"
          className={linkFocus + " w-fit text-sm font-medium"}
        >
          Forgot password?
        </Link>
      </form>
    </AuthCard>
  );
}

function PasswordRequest() {
  const [validation, setValidation] = useState("");
  const action = useMutation({ mutationFn: requestReset });
  return (
    <AuthCard
      title="Request a password reset"
      description="Enter the email address associated with your account."
    >
      {action.isSuccess ? (
        <p role="status" className="text-sm leading-6">
          If an eligible account uses that address, a reset email will be sent.
        </p>
      ) : (
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const input = resetRequestSchema.safeParse({
              email: data.get("email"),
            });
            setValidation(input.success ? "" : "Enter a valid email address.");
            if (input.success) action.mutate(input.data.email);
          }}
        >
          <FormField label="Account email" required>
            {(attributes) => (
              <input
                {...attributes}
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                className={fieldClass}
              />
            )}
          </FormField>
          <FormError
            error={validation || (action.error ? errorText(action.error) : "")}
          />
          <PrimaryButton type="submit" loading={action.isPending}>
            Send reset link
          </PrimaryButton>
        </form>
      )}
      <Link
        to={signInPath}
        className={linkFocus + " mt-4 inline-block text-sm font-medium"}
      >
        Back to sign in
      </Link>
    </AuthCard>
  );
}

function PasswordReset({
  invitation = false,
  staffInvitation = false,
}: {
  invitation?: boolean;
  staffInvitation?: boolean;
}) {
  const [token] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get("token"),
  );
  const [validation, setValidation] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const cache = useQueryClient();
  useEffect(() => {
    if (window.location.hash)
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const schema = staffInvitation
      ? resetCompleteSchema.extend({ password: loginSchema.shape.password })
      : resetCompleteSchema;
    const input = schema.safeParse({
      token,
      password: data.get("password"),
    });
    if (!input.success) {
      setValidation(
        staffInvitation
          ? "Use a valid invitation link and enter your password."
          : "Use a valid link and a password of at least 12 characters.",
      );
      return;
    }
    setValidation("");
    setPending(true);
    try {
      await (
        staffInvitation
          ? acceptStaffInvitation
          : invitation
            ? acceptInvitation
            : resetPassword
      )(input.data.token, input.data.password);
      await cache.cancelQueries();
      cache.clear();
      setDone(true);
    } catch (error) {
      setValidation(errorText(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <AuthCard
      title={
        staffInvitation
          ? "Accept staff invitation"
          : invitation
            ? "Accept hospital invitation"
            : "Choose a new password"
      }
      description={
        staffInvitation
          ? "Enter your current MedAxis password, or choose a password of at least 12 characters for a new account."
          : invitation
            ? "Set your administrator password. Invitations expire after 24 hours."
            : "Reset links expire 30 minutes after they are issued."
      }
    >
      {done ? (
        <p role="status" className="text-sm leading-6">
          {staffInvitation
            ? "Hospital membership activated. Sign in to continue."
            : invitation
              ? "Account activated. Sign in with your new password."
              : "Password updated. Sign in with your new password."}
        </p>
      ) : token ? (
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <FormField
            label={staffInvitation ? "Password" : "New password"}
            hint={staffInvitation ? undefined : "Use at least 12 characters."}
            required
          >
            {(attributes) => (
              <input
                {...attributes}
                name="password"
                type="password"
                autoComplete={staffInvitation ? undefined : "new-password"}
                maxLength={128}
                minLength={staffInvitation ? undefined : 12}
                className={fieldClass}
              />
            )}
          </FormField>
          <FormError error={validation} />
          <PrimaryButton type="submit" loading={pending}>
            {staffInvitation
              ? "Accept invitation"
              : invitation
                ? "Activate account"
                : "Update password"}
          </PrimaryButton>
        </form>
      ) : (
        <p role="alert" className="text-sm text-destructive">
          {invitation
            ? "Open the link from your invitation email."
            : "Open the link from your reset email."}
        </p>
      )}
      <Link
        to={done || invitation ? signInPath : "/auth/forgot-password"}
        className={linkFocus + " mt-4 inline-block text-sm font-medium"}
      >
        {done || invitation ? "Sign in" : "Request a new link"}
      </Link>
    </AuthCard>
  );
}

function Account() {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    retry: false,
  });
  const [membership, setMembership] = useState("");
  const action = useMutation({
    mutationFn: async (type: "select" | "rotate" | "logout") => {
      const csrf = session.data?.csrfToken;
      if (!csrf) throw new Error("Session required");
      if (type === "logout") {
        await signOut(csrf);
        return null;
      }
      if (type === "select") return selectHospital(membership, csrf);
      return rotateSession(csrf);
    },
    onSuccess: async (updated) => {
      await cache.cancelQueries();
      cache.clear();
      if (updated) {
        cache.setQueryData(sessionKey, updated);
        setMembership("");
      } else {
        void navigate(signInPath, { replace: true });
      }
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 401) {
        await cache.cancelQueries();
        cache.clear();
        void navigate(signInPath, { replace: true });
      }
    },
  });

  if (session.error instanceof ApiError && session.error.status === 401)
    return <Navigate to={signInPath} replace />;
  if (!session.data) {
    return (
      <AuthCard
        title="Your account"
        description="Review your current sign-in and hospital access."
      >
        {session.isPending ? (
          <LoadingSkeleton label="Loading account" />
        ) : (
          <ErrorState
            title="Account information unavailable"
            description={errorText(session.error)}
            action={
              <SecondaryButton onClick={() => void session.refetch()}>
                Retry
              </SecondaryButton>
            }
          />
        )}
      </AuthCard>
    );
  }

  const current = session.data;
  return (
    <AuthCard
      title={current.account.name}
      description={
        current.account.accountType === "PLATFORM_ADMIN"
          ? "Platform account"
          : "Hospital account"
      }
    >
      <div className="grid gap-4">
        {current.passkey && <PasskeyPanel session={current} />}
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {current.account.email}
        </p>
        {current.account.accountType === "HOSPITAL_USER" && (
          <>
            <div className="rounded-md bg-muted p-3 text-sm">
              {current.tenant
                ? "Active hospital: " + current.tenant.hospitalName
                : "Select an active hospital to continue."}
            </div>
            {current.memberships.length > 0 ? (
              <form
                className="grid gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (membership) action.mutate("select");
                }}
              >
                <SelectField
                  label="Hospital membership"
                  value={membership}
                  onChange={(event) => setMembership(event.target.value)}
                  options={[
                    { value: "", label: "Select a hospital" },
                    ...current.memberships.map((item) => ({
                      value: item.membershipId,
                      label: item.hospitalName,
                    })),
                  ]}
                />
                <PrimaryButton
                  type="submit"
                  disabled={!membership || action.isPending}
                >
                  Select hospital
                </PrimaryButton>
              </form>
            ) : (
              <p className="text-sm text-muted-foreground">
                No active hospital memberships are available for this account.
              </p>
            )}
          </>
        )}
        <FormError error={action.error ? errorText(action.error) : ""} />
        {(current.tenant ||
          current.account.accountType === "PLATFORM_ADMIN") && (
          <LinkButton to="/workspace">Open role workspaces</LinkButton>
        )}
        {(current.tenant ||
          current.permissions.includes("platform.reports.view")) && (
          <LinkButton to="/notifications">Open notifications</LinkButton>
        )}
        {(current.permissions.includes("reports.view") ||
          current.permissions.includes("platform.reports.view")) && (
          <LinkButton to="/reports">Open reports</LinkButton>
        )}
        {current.account.accountType === "PLATFORM_ADMIN" &&
          current.permissions.includes("platform.hospitals.view") && (
            <LinkButton to="/admin/platform">
              Open platform administration
            </LinkButton>
          )}
        {current.tenant &&
          current.permissions.some((permission) =>
            [
              "staff.manage",
              "departments.manage",
              "roles.manage",
              "settings.manage",
              "workspace.preferences.view",
            ].includes(permission),
          ) && (
            <LinkButton to="/admin/hospital">
              Open hospital administration
            </LinkButton>
          )}
        {current.tenant &&
          current.permissions.some((permission) =>
            permission.startsWith("patients."),
          ) && <LinkButton to="/patients">Open patient workspace</LinkButton>}
        {current.tenant &&
          current.permissions.some(
            (permission) =>
              permission === "doctors.view" ||
              permission === "appointments.view",
          ) && (
            <LinkButton to="/scheduling">Open scheduling workspace</LinkButton>
          )}
        {current.tenant &&
          current.permissions.includes("medical_records.view") && (
            <LinkButton to="/clinical">Open clinical workspace</LinkButton>
          )}
        {current.tenant &&
          current.permissions.some((permission) =>
            permission.startsWith("lab."),
          ) && (
            <LinkButton to="/laboratory">Open laboratory workspace</LinkButton>
          )}
        {current.tenant && current.permissions.includes("inventory.view") && (
          <LinkButton to="/pharmacy">Open pharmacy workspace</LinkButton>
        )}
        {current.tenant && current.permissions.includes("billing.view") && (
          <LinkButton to="/billing">Open billing workspace</LinkButton>
        )}
        <div className="flex flex-wrap gap-2">
          <SecondaryButton
            disabled={action.isPending}
            onClick={() => action.mutate("rotate")}
          >
            Rotate session
          </SecondaryButton>
          <SecondaryButton
            disabled={action.isPending}
            onClick={() => action.mutate("logout")}
          >
            Sign out
          </SecondaryButton>
        </div>
      </div>
    </AuthCard>
  );
}

export default function AuthPages() {
  return (
    <Routes>
      <Route path="sign-in" element={<SignIn />} />
      <Route path="forgot-password" element={<PasswordRequest />} />
      <Route path="reset" element={<PasswordReset />} />
      <Route
        path="accept-invitation"
        element={<PasswordReset key="invitation" invitation />}
      />
      <Route
        path="accept-staff-invitation"
        element={
          <PasswordReset key="staff-invitation" invitation staffInvitation />
        }
      />
      <Route path="account" element={<Account />} />
      <Route
        path="*"
        element={
          <AuthCard
            title="Page unavailable"
            description="This address does not match an account page."
          >
            <LinkButton to={signInPath}>Go to sign in</LinkButton>
          </AuthCard>
        }
      />
    </Routes>
  );
}
