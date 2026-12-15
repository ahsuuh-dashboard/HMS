import { FlaskConical } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Route, Routes, useLocation } from "react-router";
import type {
  HospitalDemoDraft,
  HospitalDemoSettings,
} from "@medaxis/validation";
import { AppHeader, AppSidebar } from "@/components/layout/app-layout";
import { LinkButton, Panel } from "@/components/layout/workspace-content";
import { ErrorState } from "@/components/ui/feedback";
import { FilterDropdown } from "@/components/ui/fields";
import {
  ToastNotifications,
  type ToastMessage,
} from "@/components/ui/overlays";
import {
  hospitalRoot,
  modules,
  profiles,
  sampleHospital,
  sidebarItems,
  type Capability,
  type HospitalModule,
  type ModuleKey,
  type PreviewRecord,
  type Profile,
} from "./hospital-data";
import { HospitalDashboard } from "./hospital-dashboard";
import { HospitalSettings } from "./hospital-settings";
import { HospitalPageHeader } from "./hospital-ui";
import { RecordWorkspace } from "./record-workspace";

function AccessState({ missing = false }: { missing?: boolean }) {
  return (
    <>
      <HospitalPageHeader
        title={missing ? "Page not found" : "Access unavailable"}
        description={
          missing
            ? "This address does not match a hospital workspace page."
            : "This sample profile does not have access to this page."
        }
      />
      <Panel title="Hospital workspace">
        <ErrorState
          title={missing ? "Page unavailable" : "Permission required"}
          description={
            missing
              ? "Choose a page from the workspace navigation."
              : "Choose a page from the sidebar or switch the demo profile to explore its permissions."
          }
          action={
            <LinkButton to={hospitalRoot} secondary>
              Back to dashboard
            </LinkButton>
          }
        />
      </Panel>
    </>
  );
}

function canDraft(
  module: HospitalModule,
  capabilities: ReadonlySet<Capability>,
) {
  if (!module.add) return false;
  if (module.key === "appointments")
    return capabilities.has("draft-appointments");
  if (module.key === "patients") return capabilities.has("draft-patients");
  return module.key === "staff"
    ? capabilities.has("staff")
    : module.key === "departments" && capabilities.has("departments");
}

export default function HospitalAdmin() {
  const { pathname } = useLocation();
  const [profile, setProfile] = useState<Profile>("operations");
  const [settings, setSettings] = useState<HospitalDemoSettings>({
    name: sampleHospital,
    email: "contact@cedar.example",
    timeZone: "Asia/Karachi",
  });
  const [drafts, setDrafts] = useState<
    Partial<Record<ModuleKey, PreviewRecord[]>>
  >({});
  const [messages, setMessages] = useState<ToastMessage[]>([]);
  const lastToast = useRef(0);
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const capabilities = profiles[profile].capabilities;
  const links = sidebarItems
    .filter(({ key }) => capabilities.has(key))
    .map(({ title, href, icon }) => ({ label: title, href, icon }));
  const activeHref = pathname.replace(/\/$/, "");
  const recordSets = useMemo(
    () =>
      new Map<Capability, PreviewRecord[]>(
        modules.map((module) => [
          module.key,
          [...(drafts[module.key] ?? []), ...module.records],
        ]),
      ),
    [drafts],
  );
  const getRows = (key: Capability) => recordSets.get(key) ?? [];
  const appointmentChoices = {
    patients: getRows("patients")
      .filter((row) => row.status !== "Archived")
      .map((row) => row.name),
    doctors: getRows("doctors").map((row) => row.name),
  };

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  function notify(title: string, description: string) {
    const id = ++lastToast.current;
    setMessages((current) => [
      ...current.slice(-2),
      { id, title, description },
    ]);
  }

  function recordDraft(
    module: (typeof modules)[number],
    values: HospitalDemoDraft,
  ) {
    if (!("add" in module) || !canDraft(module, capabilities)) return;
    const { key, add } = module;
    const id = crypto.randomUUID();
    setDrafts((current) => {
      const previous = current[key] ?? [];
      const reference =
        add.prefix + "-D" + String(previous.length + 1).padStart(2, "0");
      return {
        ...current,
        [key]: [
          { id, reference, status: add.initialStatus, ...values },
          ...previous,
        ],
      };
    });
    notify(
      "Demo draft added",
      "The draft is available in this workspace until the page is reloaded.",
    );
  }

  return (
    <ToastNotifications
      messages={messages}
      dismiss={(id) =>
        setMessages((current) => current.filter((message) => message.id !== id))
      }
    >
      <div className="grid min-h-screen lg:grid-cols-[14rem_minmax(0,1fr)]">
        <a
          href="#hospital-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-30 focus:rounded-md focus:bg-card focus:p-3 focus:outline-2 focus:outline-ring"
        >
          Skip to main content
        </a>
        <AppSidebar
          links={links}
          activeHref={activeHref}
          homeHref={hospitalRoot}
          className="hidden lg:block"
        />
        <div className="min-w-0">
          <AppHeader
            title={settings.name}
            links={links}
            activeHref={activeHref}
            homeHref={hospitalRoot}
          >
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#bde4d6] bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
              <FlaskConical aria-hidden="true" className="size-3.5" /> Synthetic
              demo
            </span>
          </AppHeader>
          <main
            ref={main}
            id="hospital-content"
            tabIndex={-1}
            className="mx-auto grid max-w-[1440px] gap-5 px-4 py-6 focus:outline-none sm:px-6 xl:px-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold">
                Hospital workspace{" "}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  · {settings.timeZone}
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="hospital-demo-profile"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Demo profile
                </label>
                <FilterDropdown
                  id="hospital-demo-profile"
                  label="Demo profile"
                  value={profile}
                  options={Object.entries(profiles).map(([value, entry]) => ({
                    value,
                    label: entry.name,
                  }))}
                  onChange={(event) =>
                    setProfile(
                      event.target.value === "frontDesk"
                        ? "frontDesk"
                        : "operations",
                    )
                  }
                />
              </div>
            </div>
            <Routes>
              <Route
                index
                element={
                  <HospitalDashboard
                    name={settings.name}
                    capabilities={capabilities}
                    getRows={getRows}
                  />
                }
              />
              {modules.map((module) => (
                <Route
                  key={module.key}
                  path={module.key}
                  element={
                    capabilities.has(module.key) ? (
                      <RecordWorkspace
                        key={module.key}
                        module={module}
                        records={getRows(module.key)}
                        canDraft={canDraft(module, capabilities)}
                        onDraft={(values) => recordDraft(module, values)}
                        appointmentChoices={appointmentChoices}
                      />
                    ) : (
                      <AccessState />
                    )
                  }
                />
              ))}
              <Route
                path="settings"
                element={
                  capabilities.has("settings") ? (
                    <HospitalSettings
                      settings={settings}
                      onSave={(values) => {
                        setSettings(values);
                        notify(
                          "Demo settings applied",
                          "The sample hospital profile was updated for this session.",
                        );
                      }}
                    />
                  ) : (
                    <AccessState />
                  )
                }
              />
              <Route path="*" element={<AccessState missing />} />
            </Routes>
          </main>
        </div>
      </div>
    </ToastNotifications>
  );
}
