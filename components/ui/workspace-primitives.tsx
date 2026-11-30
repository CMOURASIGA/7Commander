import { ReactNode } from "react";

function joinClasses(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function PageIntro({
  eyebrow,
  title,
  description,
  aside,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  aside?: ReactNode;
}) {
  return (
    <section className="page-hero">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-3xl">
          {eyebrow ? (
            <p className="text-xs font-medium tracking-wide text-(--accent)">{eyebrow}</p>
          ) : null}
          <h2 className="mt-1 text-xl font-medium text-(--text-primary)">{title}</h2>
          <p className="mt-1 text-sm leading-5 text-(--text-secondary)">{description}</p>
        </div>
        {aside ? <div className="flex flex-wrap items-center gap-2">{aside}</div> : null}
      </div>
    </section>
  );
}

export function SurfaceCard({
  children,
  className,
  muted = false,
}: {
  children: ReactNode;
  className?: string;
  muted?: boolean;
}) {
  return (
    <article className={joinClasses(muted ? "workspace-card-muted" : "workspace-card", "p-3", className)}>
      {children}
    </article>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="workspace-section-label">{children}</p>;
}

export function StatusPill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "success";
}) {
  return (
    <span
      className={joinClasses(
        "workspace-pill",
        tone === "accent" && "workspace-pill-accent",
        tone === "success" && "workspace-pill-success",
      )}
    >
      {children}
    </span>
  );
}

export function MetricCard({
  label,
  value,
  helper,
}: {
  label: string;
  value: string | number;
  helper?: string;
}) {
  return (
    <SurfaceCard className="p-3">
      <SectionLabel>{label}</SectionLabel>
      <p className="mt-1 text-2xl font-medium tabular-nums text-(--text-primary)">{value}</p>
      {helper ? <p className="mt-1 text-xs text-(--text-secondary)">{helper}</p> : null}
    </SurfaceCard>
  );
}
