import {
  Activity,
  ArrowUpRight,
  Building2,
  CircleCheck,
  CirclePause,
  HeartPulse,
  Plus,
  UsersRound,
} from "lucide-react";
import { Link } from "react-router";
import {
  createHospitalPath,
  LinkButton,
  linkFocus,
  Panel,
  PlatformPageHeader,
  platformPath,
} from "./common";
import { formatDate, registrationTrend } from "./demo-data";
import { RecentHospitals } from "./hospitals";
import { usePlatformDemo } from "./platform-demo";

const numbers = new Intl.NumberFormat("en-US");

export function Overview() {
  const { hospitals, audit, settings } = usePlatformDemo();
  const counts = hospitals.reduce(
    (totals, hospital) => ({
      active: totals.active + Number(hospital.status === "Active"),
      suspended: totals.suspended + Number(hospital.status === "Suspended"),
      users: totals.users + hospital.users,
      patients: totals.patients + hospital.patients,
    }),
    { active: 0, suspended: 0, users: 0, patients: 0 },
  );
  const metrics = [
    {
      label: "Total hospitals",
      value: hospitals.length,
      icon: Building2,
      tone: "bg-[#e8eff8] text-[#2a537f]",
    },
    {
      label: "Active hospitals",
      value: counts.active,
      icon: CircleCheck,
      tone: "bg-accent text-accent-foreground",
    },
    {
      label: "Suspended hospitals",
      value: counts.suspended,
      icon: CirclePause,
      tone: "bg-[#fff3df] text-[#805010]",
    },
    {
      label: "Registered users",
      value: counts.users,
      icon: UsersRound,
      tone: "bg-[#e8eff8] text-[#2a537f]",
    },
    {
      label: "Patients across hospitals",
      value: counts.patients,
      icon: HeartPulse,
      tone: "bg-accent text-accent-foreground",
    },
  ];
  const trend = registrationTrend(hospitals);
  const step = Math.max(
    1,
    Math.ceil(Math.max(...trend.map((month) => month.count)) / 4),
  );
  const scale = step * 4;
  const recent = [...hospitals]
    .sort((a, b) => b.registeredAt.localeCompare(a.registeredAt))
    .slice(0, 4);

  return (
    <>
      <PlatformPageHeader
        title="Overview"
        description="Monitor hospital onboarding and activity across the platform."
        actions={
          <LinkButton to={createHospitalPath}>
            <Plus aria-hidden="true" className="size-4" /> Create hospital
          </LinkButton>
        }
      />
      <dl
        aria-label="Platform metrics"
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 xl:gap-4"
      >
        {metrics.map(({ label, value, icon: Icon, tone }) => (
          <div
            key={label}
            className="min-w-0 rounded-[var(--radius)] border border-border bg-card p-3.5 shadow-sm sm:p-4"
          >
            <div
              className={
                "mb-3 grid size-8 place-items-center rounded-md " + tone
              }
            >
              <Icon aria-hidden="true" className="size-4" />
            </div>
            <dt className="text-xs leading-5 font-medium text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-2xl leading-none font-semibold tracking-tight tabular-nums">
              {numbers.format(value)}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel
          title="New hospital registrations"
          subtitle="Monthly registrations over six months"
        >
          <div className="px-4 pt-2 pb-4 sm:px-5">
            <div className="relative grid h-48 grid-cols-[1rem_minmax(0,1fr)] gap-2">
              <div
                aria-hidden="true"
                className="flex flex-col justify-between pb-7 text-right text-[11px] text-muted-foreground"
              >
                {[scale, step * 3, step * 2, step, 0].map((value) => (
                  <span key={value}>{value}</span>
                ))}
              </div>
              <div className="relative min-w-0">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-2 bottom-8 flex flex-col justify-between"
                >
                  {Array.from({ length: 5 }, (_, index) => (
                    <span key={index} className="border-b border-border" />
                  ))}
                </div>
                <ul
                  aria-label="Monthly registration counts"
                  className="relative grid h-full grid-cols-6 gap-1 sm:gap-2"
                >
                  {trend.map(({ key, label, count }) => (
                    <li
                      key={key}
                      className="flex min-w-0 flex-col items-center"
                      aria-label={label + ": " + count + " registrations"}
                    >
                      <div
                        aria-hidden="true"
                        className="flex min-h-0 w-full flex-1 items-end justify-center pt-2 pb-1"
                      >
                        <span
                          title={label + ": " + count}
                          className="relative block w-2/3 max-w-11 rounded-t-md bg-[#138b80]"
                          style={{ height: (count / scale) * 100 + "%" }}
                        >
                          {count > 0 && (
                            <span className="absolute -top-[1.1rem] left-1/2 -translate-x-1/2 text-xs font-semibold text-accent-foreground">
                              {count}
                            </span>
                          )}
                        </span>
                      </div>
                      <span
                        aria-hidden="true"
                        className="flex h-7 items-center text-xs text-muted-foreground"
                      >
                        {label}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </Panel>
        <Panel
          title="Recent platform activity"
          actions={
            <Link
              to={platformPath + "/audit"}
              className={
                linkFocus +
                " inline-flex items-center gap-1 text-sm font-semibold"
              }
            >
              Audit log <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          }
        >
          <ol className="divide-y divide-border border-t border-border px-4 sm:px-5">
            {audit.slice(0, 4).map((entry) => (
              <li key={entry.id} className="flex min-w-0 gap-3 py-3.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                  <Activity aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{entry.action}</p>
                  <p
                    className="mt-0.5 truncate text-xs leading-5 text-muted-foreground"
                    title={entry.target}
                  >
                    {entry.target}
                  </p>
                </div>
                <time
                  dateTime={entry.time}
                  className="shrink-0 text-xs leading-5 text-muted-foreground"
                >
                  {formatDate(entry.time, settings.timeZone)}
                </time>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
      <RecentHospitals hospitals={recent} />
    </>
  );
}
