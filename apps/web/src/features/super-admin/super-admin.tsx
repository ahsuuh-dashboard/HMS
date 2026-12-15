import {
  Building2,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  Layers3,
  Settings,
  UsersRound,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Route, Routes, useLocation } from "react-router";
import { AppHeader, AppSidebar } from "@/components/layout/app-layout";
import {
  hospitalDirectoryPath,
  LinkButton,
  Panel,
  PlatformPageHeader,
  platformPath,
} from "./common";
import { HospitalDetails, HospitalDirectory } from "./hospitals";
import { Overview } from "./overview";
import { PlatformDemoProvider, usePlatformDemo } from "./platform-demo";
import { CreateHospital, PlatformSettingsPage } from "./platform-forms";
import {
  PlatformAuditLog,
  PlatformUsers,
  SubscriptionPlans,
} from "./platform-records";

const links = [
  { label: "Overview", href: platformPath, icon: LayoutDashboard },
  { label: "Hospitals", href: hospitalDirectoryPath, icon: Building2 },
  { label: "Subscription plans", href: platformPath + "/plans", icon: Layers3 },
  { label: "Platform users", href: platformPath + "/users", icon: UsersRound },
  {
    label: "Global audit logs",
    href: platformPath + "/audit",
    icon: ClipboardList,
  },
  {
    label: "Platform settings",
    href: platformPath + "/settings",
    icon: Settings,
  },
];

function Workspace() {
  const { pathname } = useLocation();
  const { settings } = usePlatformDemo();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const activeHref = pathname.startsWith(hospitalDirectoryPath + "/")
    ? hospitalDirectoryPath
    : pathname.replace(/\/$/, "") || platformPath;

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="grid min-h-screen lg:grid-cols-[14rem_minmax(0,1fr)]">
      <a
        href="#platform-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-30 focus:rounded-md focus:bg-card focus:p-3 focus:outline-2 focus:outline-ring"
      >
        Skip to main content
      </a>
      <AppSidebar
        links={links}
        activeHref={activeHref}
        homeHref={platformPath}
        className="hidden lg:block"
      />
      <div className="min-w-0">
        <AppHeader
          title={settings.name + " · Super Admin"}
          links={links}
          activeHref={activeHref}
          homeHref={platformPath}
        >
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#bde4d6] bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
            <FlaskConical aria-hidden="true" className="size-3.5" /> Synthetic
            demo
          </span>
        </AppHeader>
        <main
          ref={main}
          id="platform-content"
          tabIndex={-1}
          className="mx-auto grid max-w-[1440px] gap-5 px-4 py-6 focus:outline-none sm:px-6 xl:px-8"
        >
          <Routes>
            <Route index element={<Overview />} />
            <Route path="hospitals" element={<HospitalDirectory />} />
            <Route path="hospitals/new" element={<CreateHospital />} />
            <Route path="hospitals/:id" element={<HospitalDetails />} />
            <Route path="plans" element={<SubscriptionPlans />} />
            <Route path="users" element={<PlatformUsers />} />
            <Route path="audit" element={<PlatformAuditLog />} />
            <Route path="settings" element={<PlatformSettingsPage />} />
            <Route
              path="*"
              element={
                <>
                  <PlatformPageHeader
                    title="Page not found"
                    description="This page is unavailable in the platform demo."
                  />
                  <Panel title="Return to the workspace">
                    <div className="px-5 pb-5">
                      <LinkButton to={platformPath} secondary>
                        Platform overview
                      </LinkButton>
                    </div>
                  </Panel>
                </>
              }
            />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export default function SuperAdmin() {
  return (
    <PlatformDemoProvider>
      <Workspace />
    </PlatformDemoProvider>
  );
}
