import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Outlet, Route, Routes } from "react-router";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { healthSchema } from "@medaxis/validation";
import { apiRequest } from "@/lib/api";
import "@fontsource-variable/inter";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1 } },
});

const DesignSystemPreview = import.meta.env.DEV
  ? lazy(async () => {
      const { DesignSystemPreview } =
        await import("@/features/design-system/design-system-preview");
      return { default: DesignSystemPreview };
    })
  : () => null;
const SuperAdmin = import.meta.env.DEV
  ? lazy(() => import("@/features/super-admin/super-admin"))
  : () => null;
const AuthPages = lazy(() => import("@/features/auth/auth-pages"));
const PublicCare = lazy(() => import("@/features/public-care/public-care"));
const Patients = lazy(() => import("@/features/patients/patients"));
const Scheduling = lazy(() => import("@/features/scheduling/scheduling"));
const Clinical = lazy(() => import("@/features/clinical/clinical"));
const Laboratory = lazy(() => import("@/features/laboratory/laboratory"));
const Pharmacy = lazy(() => import("@/features/pharmacy/pharmacy"));
const Billing = lazy(() => import("@/features/billing/billing"));
const Workspaces = lazy(() => import("@/features/workspace/workspaces"));
const Reporting = lazy(() => import("@/features/reporting/reporting"));
const Administration = lazy(
  () => import("@/features/administration/administration"),
);
const HospitalAdmin = import.meta.env.DEV
  ? lazy(() => import("@/features/hospital-admin/hospital-admin"))
  : () => null;

function Foundation() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => apiRequest("/health", healthSchema, { signal }),
  });

  return (
    <div className="rounded-[var(--radius)] border border-border bg-card p-6">
      <h1 className="text-2xl font-semibold">MedAxis</h1>
      <p className="mt-4 text-sm text-muted-foreground" role="status">
        {health.isPending && "Checking API connection…"}
        {health.isError && "API connection unavailable."}
        {health.isSuccess && "API connected."}
      </p>
      <button
        type="button"
        onClick={() => void health.refetch()}
        disabled={health.isFetching}
        className="mt-4 rounded-[var(--radius)] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
      >
        Check connection
      </button>
    </div>
  );
}

function FoundationLayout() {
  return (
    <>
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <Link to="/" className="font-semibold text-primary">
            MedAxis
          </Link>
          <nav aria-label="Primary navigation" className="flex flex-wrap gap-4">
            <Link
              to="/auth/sign-in"
              className="rounded-sm text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Sign in
            </Link>
            {import.meta.env.DEV && (
              <>
                <Link
                  to="/hospital"
                  className="rounded-sm text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Hospital Admin demo
                </Link>
                <Link
                  to="/platform"
                  className="rounded-sm text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Super Admin demo
                </Link>
                <Link
                  to="/design-system"
                  className="rounded-sm text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Design system preview
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-8">
        <Outlet />
      </main>
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root element.");

const appRoot = createRoot(root);
import.meta.hot?.dispose(() => appRoot.unmount());
appRoot.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route
            path="/reports"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading reports…
                  </p>
                }
              >
                <Reporting />
              </Suspense>
            }
          />
          <Route
            path="/notifications"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading notifications…
                  </p>
                }
              >
                <Reporting />
              </Suspense>
            }
          />
          <Route
            path="/workspace/:role?"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading workspaces…
                  </p>
                }
              >
                <Workspaces />
              </Suspense>
            }
          />
          <Route
            path="/admin/platform/*"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading administration…
                  </p>
                }
              >
                <Administration />
              </Suspense>
            }
          />
          <Route
            path="/admin/hospital/*"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading administration…
                  </p>
                }
              >
                <Administration />
              </Suspense>
            }
          />
          <Route
            path="/billing/*"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading billing…
                  </p>
                }
              >
                <Billing />
              </Suspense>
            }
          />
          <Route
            path="/pharmacy"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading pharmacy…
                  </p>
                }
              >
                <Pharmacy />
              </Suspense>
            }
          />
          <Route
            path="/laboratory"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading laboratory…
                  </p>
                }
              >
                <Laboratory />
              </Suspense>
            }
          />
          <Route
            path="/clinical/*"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading clinical workspace…
                  </p>
                }
              >
                <Clinical />
              </Suspense>
            }
          />
          <Route
            path="/scheduling/*"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading scheduling workspace…
                  </p>
                }
              >
                <Scheduling />
              </Suspense>
            }
          />
          <Route
            path="/patients/*"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6 text-sm">
                    Loading patient workspace…
                  </p>
                }
              >
                <Patients />
              </Suspense>
            }
          />
          <Route
            path="/auth/*"
            element={
              <Suspense
                fallback={
                  <p
                    role="status"
                    className="p-6 text-sm text-muted-foreground"
                  >
                    Loading account pages…
                  </p>
                }
              >
                <AuthPages />
              </Suspense>
            }
          />
          {import.meta.env.DEV && (
            <>
              <Route
                path="/hospital/*"
                element={
                  <Suspense
                    fallback={
                      <p
                        role="status"
                        className="p-6 text-sm text-muted-foreground"
                      >
                        Loading hospital workspace…
                      </p>
                    }
                  >
                    <HospitalAdmin />
                  </Suspense>
                }
              />
              <Route
                path="/platform/*"
                element={
                  <Suspense
                    fallback={
                      <p
                        role="status"
                        className="p-6 text-sm text-muted-foreground"
                      >
                        Loading Super Admin…
                      </p>
                    }
                  >
                    <SuperAdmin />
                  </Suspense>
                }
              />
              <Route
                path="/design-system"
                element={
                  <Suspense
                    fallback={
                      <p
                        role="status"
                        className="p-6 text-sm text-muted-foreground"
                      >
                        Loading design system…
                      </p>
                    }
                  >
                    <DesignSystemPreview />
                  </Suspense>
                }
              />
            </>
          )}
          <Route element={<FoundationLayout />}>
            <Route path="/system-status" element={<Foundation />} />
            <Route
              path="*"
              element={
                <h1 className="text-2xl font-semibold">Page not found</h1>
              }
            />
          </Route>
          <Route
            path="/"
            element={
              <Suspense
                fallback={
                  <p role="status" className="p-6">
                    Loading services…
                  </p>
                }
              >
                <PublicCare />
              </Suspense>
            }
          />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
