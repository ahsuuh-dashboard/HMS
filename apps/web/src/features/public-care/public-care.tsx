import { useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardPlus,
  HeartPulse,
  Microscope,
  PersonStanding,
  Stethoscope,
} from "lucide-react";
import { Link } from "react-router";
import { publicBookingInput, publicService } from "@medaxis/validation";
import { ApiError } from "@/lib/api";
import {
  loadBookingSite,
  serviceName,
  submitBookingRequest,
  type Service,
} from "./booking-api";

const services = {
  "primary-care": {
    icon: HeartPulse,
    description:
      "Routine checkups, preventive care, and follow-up for common health concerns.",
  },
  "specialist-consultation": {
    icon: Stethoscope,
    description:
      "Discuss a specific health concern and review your care options with a specialist.",
  },
  diagnostics: {
    icon: Microscope,
    description:
      "Ask about tests, how to prepare, and how your care team will share the results.",
  },
  rehabilitation: {
    icon: PersonStanding,
    description:
      "Discuss therapy options for recovery, movement, and everyday function.",
  },
} satisfies Record<Service, { icon: typeof HeartPulse; description: string }>;

const wrap = "mx-auto w-full max-w-7xl px-5 sm:px-8";
const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";
const action =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-white hover:bg-[#065e57] disabled:opacity-60 " +
  focus;
const field =
  "mt-2 w-full rounded-lg border border-[#a4b8b6] bg-white px-3 py-3 text-sm text-foreground " +
  focus;

export default function PublicCare() {
  const site = useQuery({
    queryKey: ["public-booking-site"],
    queryFn: ({ signal }) => loadBookingSite(signal),
    retry: false,
  });
  const [service, setService] = useState<Service | "">("");
  const [receipt, setReceipt] = useState("");
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const submitting = useRef(false);
  const enabled = site.data?.services ?? [];
  const hospital = site.data?.hospitalName;
  const catalog = site.data?.services ?? publicService.options;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    setProblem("");
    const form = new FormData(event.currentTarget);
    const input = publicBookingInput.safeParse(Object.fromEntries(form));
    if (!input.success) {
      const labels = {
        name: "full name",
        service: "service",
        email: "email address",
        phone: "phone number",
      };
      const invalid = [
        ...new Set(input.error.issues.map(({ path }) => path[0])),
      ].filter(
        (key): key is keyof typeof labels =>
          typeof key === "string" && Object.hasOwn(labels, key),
      );
      setProblem(
        "Check your " +
          (invalid.map((key) => labels[key]).join(", ") || "request details") +
          ".",
      );
      return;
    }
    const body = JSON.stringify(input.data);
    if (attempt.current?.body !== body)
      attempt.current = { body, key: crypto.randomUUID() };
    submitting.current = true;
    setSending(true);
    try {
      const result = await submitBookingRequest(
        input.data,
        attempt.current.key,
      );
      setReceipt(result.reference);
      attempt.current = null;
    } catch (error) {
      setProblem(
        error instanceof ApiError
          ? error.message
          : "We could not verify delivery. Retry with the same details.",
      );
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#faf9f5] text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-white focus:p-3"
      >
        Skip to content
      </a>
      <header className="border-b border-[#dce7e4] bg-white">
        <div
          className={
            wrap +
            " flex flex-wrap items-center justify-between gap-x-6 gap-y-4 py-4"
          }
        >
          <Link
            to="/"
            className={"flex items-center gap-3 rounded-lg " + focus}
          >
            <span className="grid size-10 place-items-center rounded-lg bg-primary text-white">
              <Activity aria-hidden="true" size={22} />
            </span>
            <span className="text-xl font-bold tracking-tight">MedAxis</span>
          </Link>
          <nav
            aria-label="Main navigation"
            className="flex flex-wrap items-center gap-x-5 gap-y-4 text-sm font-semibold"
          >
            <a className={"hover:underline " + focus} href="#services">
              Services
            </a>
            <a className={"hover:underline " + focus} href="#care-team">
              Care team
            </a>
            <Link className={"hover:underline " + focus} to="/auth/sign-in">
              Staff sign in
            </Link>
            <a href="#booking" className={action}>
              Request a session
            </a>
          </nav>
        </div>
      </header>
      <main id="main-content">
        <section className="bg-[#e9f3ef]">
          <div
            className={
              wrap +
              " grid items-center gap-8 py-10 md:grid-cols-[0.95fr_1.05fr] md:gap-12 md:py-16"
            }
          >
            <div>
              {hospital && (
                <p className="mb-4 text-sm font-bold text-[#086359]">
                  {hospital}
                </p>
              )}
              <h1 className="max-w-2xl text-4xl leading-[1.06] font-semibold tracking-tight sm:text-5xl lg:text-6xl">
                Find care and plan your next visit
              </h1>
              <p className="mt-5 max-w-lg text-base leading-relaxed text-[#425967] sm:text-lg">
                Explore healthcare services and request a session. Share your
                email and phone number so the scheduling team can contact you
                about availability.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-5">
                <a href="#booking" className={action}>
                  <CalendarDays size={18} aria-hidden="true" /> Request a
                  session
                </a>
                <a
                  href="#services"
                  className={
                    "inline-flex items-center gap-2 text-sm font-bold text-[#065e57] hover:underline " +
                    focus
                  }
                >
                  Explore services <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
            </div>
            <img
              src="/care/clinic-2.jpg"
              alt="Physician listening to a patient during a consultation"
              width="1200"
              height="900"
              fetchPriority="high"
              className="aspect-[4/3] w-full rounded-2xl object-cover"
            />
          </div>
        </section>
        <section
          id="services"
          className={wrap + " scroll-mt-6 py-14 md:py-20"}
          aria-labelledby="services-title"
        >
          <h2
            id="services-title"
            className="text-3xl font-semibold tracking-tight sm:text-4xl"
          >
            Healthcare services
          </h2>
          <p className="mt-3 max-w-xl text-[#425967]">
            {hospital
              ? "Choose a service to start your request."
              : "Explore examples of services that participating hospitals may offer."}
          </p>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {catalog.map((value) => {
              const { icon: Icon, description } = services[value];
              return (
                <article
                  key={value}
                  className="flex flex-col items-start rounded-xl border border-[#d9e4e0] bg-white p-6"
                >
                  <span className="grid size-12 place-items-center rounded-lg bg-[#e4f2ed] text-[#086359]">
                    <Icon aria-hidden="true" size={24} />
                  </span>
                  <h3 className="mt-5 text-lg font-bold">
                    {serviceName[value]}
                  </h3>
                  <p className="mt-2 mb-5 text-sm leading-relaxed text-[#425967]">
                    {description}
                  </p>
                  {hospital && (
                    <a
                      href="#booking"
                      onClick={() => setService(value)}
                      className={
                        "mt-auto inline-flex items-center gap-2 text-sm font-bold text-[#065e57] hover:underline " +
                        focus
                      }
                      aria-label={"Request " + serviceName[value]}
                    >
                      Request session{" "}
                      <ArrowRight aria-hidden="true" size={16} />
                    </a>
                  )}
                </article>
              );
            })}
          </div>
        </section>
        <section
          id="care-team"
          className="scroll-mt-6 border-y border-[#dce7e4] bg-white"
          aria-labelledby="team-title"
        >
          <div
            className={
              wrap +
              " grid items-center gap-8 py-12 md:grid-cols-2 md:gap-14 md:py-16"
            }
          >
            <figure>
              <img
                src="/care/clinic-1.jpg"
                width="1200"
                height="900"
                alt="Healthcare professionals collaborating in a hospital"
                loading="lazy"
                className="aspect-[4/3] w-full rounded-2xl object-cover"
              />
              <figcaption className="mt-2 text-xs text-[#425967]">
                Illustrative healthcare photography
              </figcaption>
            </figure>
            <div>
              <h2
                id="team-title"
                className="text-3xl font-semibold tracking-tight sm:text-4xl"
              >
                Who you may see
              </h2>
              <ul className="mt-6 grid gap-5 text-[#425967]">
                <li>
                  <strong className="block text-foreground">
                    Primary care clinicians
                  </strong>{" "}
                  Help with routine visits, preventive care, and next steps.
                </li>
                <li>
                  <strong className="block text-foreground">
                    Specialists and diagnostic teams
                  </strong>{" "}
                  Evaluate specific concerns and explain any tests or follow-up
                  you may need.
                </li>
                <li>
                  <strong className="block text-foreground">
                    Rehabilitation professionals
                  </strong>{" "}
                  Work with you on movement, recovery, and practical goals.
                </li>
              </ul>
            </div>
          </div>
        </section>
        <section
          id="booking"
          className="scroll-mt-6 bg-[#112a3b] text-white"
          aria-labelledby="booking-title"
        >
          <div
            className={
              wrap +
              " grid items-start gap-8 py-12 md:grid-cols-[0.85fr_1.15fr] md:gap-14 md:py-16"
            }
          >
            <div>
              <ClipboardPlus
                aria-hidden="true"
                className="mb-5 size-8 text-[#a9dfd2]"
              />
              <h2
                id="booking-title"
                className="text-3xl font-semibold tracking-tight sm:text-4xl"
              >
                Request a session
              </h2>
              <p className="mt-4 max-w-md leading-relaxed text-[#d5e7e9]">
                The scheduling team will use the details you provide to follow
                up by phone or email. Your appointment is confirmed once the
                team arranges a time with you.
              </p>
            </div>
            <div className="rounded-2xl bg-white p-5 text-foreground sm:p-8">
              {receipt ? (
                <div role="status">
                  <CheckCircle2
                    aria-hidden="true"
                    className="mb-3 text-primary"
                  />
                  <h3 className="text-lg font-bold">Request received</h3>
                  <p className="mt-2 text-sm">
                    Keep your reference number for follow-up.
                  </p>
                  <p className="mt-3 break-all font-mono text-sm">{receipt}</p>
                  <button
                    type="button"
                    className={action + " mt-5"}
                    onClick={() => {
                      setService("");
                      setReceipt("");
                    }}
                  >
                    Start another request
                  </button>
                </div>
              ) : (
                <>
                  {!hospital && (
                    <div
                      role="status"
                      className="mb-5 rounded-lg bg-[#e9f3ef] p-4 text-sm text-[#214e4b]"
                    >
                      {site.isPending
                        ? "Checking booking availability…"
                        : "Online requests are currently unavailable."}
                      {site.isError && (
                        <button
                          type="button"
                          className={"ml-2 font-bold underline " + focus}
                          onClick={() => void site.refetch()}
                        >
                          Check again
                        </button>
                      )}
                    </div>
                  )}
                  <form onSubmit={(event) => void send(event)}>
                    <fieldset
                      disabled={!hospital || sending}
                      className="grid gap-4 disabled:opacity-60 sm:grid-cols-2"
                    >
                      <div className="text-sm font-semibold sm:col-span-2">
                        <label htmlFor="booking-service">Service</label>
                        <select
                          id="booking-service"
                          required
                          name="service"
                          className={field}
                          value={service}
                          onChange={(event) =>
                            setService(
                              publicService.safeParse(event.target.value)
                                .data ?? "",
                            )
                          }
                        >
                          <option value="">Choose a service</option>
                          {enabled.map((value) => (
                            <option key={value} value={value}>
                              {serviceName[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <label className="text-sm font-semibold sm:col-span-2">
                        Full name
                        <input
                          name="name"
                          required
                          minLength={2}
                          maxLength={100}
                          autoComplete="name"
                          className={field}
                        />
                      </label>
                      <label className="text-sm font-semibold">
                        Email address
                        <input
                          name="email"
                          type="email"
                          required
                          maxLength={254}
                          autoComplete="email"
                          className={field}
                        />
                      </label>
                      <label className="text-sm font-semibold">
                        Phone number
                        <input
                          name="phone"
                          type="tel"
                          required
                          minLength={7}
                          maxLength={31}
                          autoComplete="tel"
                          className={field}
                        />
                      </label>
                      <button
                        type="submit"
                        className={
                          action + " sm:col-span-2 sm:justify-self-start"
                        }
                      >
                        {sending ? "Sending request…" : "Send request"}{" "}
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </fieldset>
                    {problem && (
                      <p role="alert" className="mt-4 text-sm text-destructive">
                        {problem}
                      </p>
                    )}
                  </form>
                </>
              )}
            </div>
          </div>
        </section>
      </main>
      <footer
        className={
          wrap +
          " flex flex-wrap justify-between gap-4 py-6 text-sm text-[#425967]"
        }
      >
        <span className="font-bold text-foreground">
          MedAxis{hospital ? " · " + hospital : ""}
        </span>
        <Link to="/auth/sign-in" className={"hover:underline " + focus}>
          Staff sign in
        </Link>
      </footer>
    </div>
  );
}
