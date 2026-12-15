import { Activity, ChevronRight, Menu } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { SecondaryButton } from "@/components/ui/buttons";
import { DetailDrawer } from "@/components/ui/overlays";
import { cn } from "@/lib/utils";

export type SidebarLink = { label: string; href: string; icon: LucideIcon };

export function AppSidebar({
  links,
  activeHref,
  onNavigate,
  className,
  homeHref = "/",
}: {
  links: readonly SidebarLink[];
  activeHref: string;
  onNavigate?: (href: string) => void;
  className?: string;
  homeHref?: string;
}) {
  return (
    <aside className={cn("bg-[#12263e] text-white", className)}>
      <div className="sticky top-0 p-4 lg:max-h-screen lg:overflow-y-auto xl:p-5">
        <Link
          to={homeHref}
          className="flex w-fit items-center gap-2.5 rounded-md pl-1 text-lg font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-200"
        >
          <span className="grid size-8 place-items-center rounded-lg bg-[#0b766d]">
            <Activity aria-hidden="true" className="size-5" />
          </span>
          MedAxis
        </Link>
        <nav aria-label="Workspace navigation" className="mt-8 space-y-1">
          {links.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              to={href}
              reloadDocument={href.startsWith("#")}
              aria-current={
                activeHref === href
                  ? href.startsWith("#")
                    ? "location"
                    : "page"
                  : undefined
              }
              onClick={() => onNavigate?.(href)}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-[#d1dfed] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-200",
                activeHref === href &&
                  "bg-[#21425a] text-white ring-1 ring-inset ring-[#3c6475]",
              )}
            >
              <Icon aria-hidden="true" className="size-[17px] shrink-0" />
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </aside>
  );
}

export function AppHeader({
  title,
  links,
  activeHref,
  onNavigate,
  children,
  homeHref = "/",
}: {
  title: string;
  links: readonly SidebarLink[];
  activeHref: string;
  onNavigate?: (href: string) => void;
  children?: ReactNode;
  homeHref?: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex min-h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 xl:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <div className="lg:hidden">
            <DetailDrawer
              open={menuOpen}
              onOpenChange={setMenuOpen}
              side="left"
              title="Navigation"
              description="Jump to another section."
              trigger={
                <SecondaryButton
                  aria-label="Open navigation"
                  className="size-10 px-0"
                >
                  <Menu aria-hidden="true" className="size-5" />
                </SecondaryButton>
              }
            >
              <AppSidebar
                links={links}
                activeHref={activeHref}
                homeHref={homeHref}
                onNavigate={(href) => {
                  onNavigate?.(href);
                  setMenuOpen(false);
                }}
              />
            </DetailDrawer>
          </div>
          <p className="truncate text-sm font-semibold">{title}</p>
        </div>
        {children}
      </div>
    </header>
  );
}

export function Breadcrumbs({
  items,
}: {
  items: readonly { label: string; to?: string }[];
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
        {items.map(({ label, to }, index) => (
          <li className="flex items-center gap-2" key={label}>
            {index > 0 && (
              <ChevronRight aria-hidden="true" className="size-3.5" />
            )}
            {to ? (
              <Link
                to={to}
                className="rounded-sm hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {label}
              </Link>
            ) : (
              <span
                aria-current={index === items.length - 1 ? "page" : undefined}
                className="text-foreground"
              >
                {label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[clamp(1.65rem,3vw,2rem)] leading-tight font-semibold tracking-tight">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {actions}
    </div>
  );
}
