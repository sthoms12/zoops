import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChevronRight, Clock3, Mail, PauseCircle, Radio } from "lucide-react";
import { fmtRelative } from "@/lib/utils";
import { toast } from "sonner";

interface Automation {
  id: string;
  title: string;
  schedule_summary: string | null;
  delivery_method: string | null;
  active: number;
}

interface CalendarData {
  automations: Automation[];
  source: {
    source_updated_at: string | null;
    freshness: "fresh" | "stale" | "unknown";
  } | null;
}

type Cadence = "Daily" | "Weekly" | "Monthly" | "Other";

const cadenceOrder: Cadence[] = ["Daily", "Weekly", "Monthly", "Other"];

function cadenceFor(schedule: string | null): Cadence {
  const value = (schedule ?? "").toUpperCase();
  if (value.includes("DAILY") || value.includes("FREQ=DAILY")) return "Daily";
  if (value.includes("WEEKLY") || value.includes("FREQ=WEEKLY")) return "Weekly";
  if (value.includes("MONTHLY") || value.includes("FREQ=MONTHLY")) return "Monthly";
  return "Other";
}

function ScheduleRow({ automation }: { automation: Automation }) {
  return (
    <Link
      to={`/automations/${automation.id}`}
      className="group grid gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.025] md:grid-cols-[minmax(0,1fr)_minmax(180px,0.7fr)_120px_auto] md:items-center"
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">{automation.title}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground md:hidden">
          <Clock3 size={11} /> {automation.schedule_summary || "Schedule unavailable"}
        </p>
      </div>
      <p className="hidden items-center gap-1.5 text-xs text-muted-foreground md:flex">
        <Clock3 size={11} className="shrink-0" />
        <span className="truncate">{automation.schedule_summary || "Schedule unavailable"}</span>
      </p>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Mail size={11} className="shrink-0" /> {automation.delivery_method || "No delivery"}
      </p>
      <div className="flex items-center justify-between gap-3 md:justify-end">
        <span className={`inline-flex items-center gap-1 text-[11px] ${automation.active ? "text-emerald-400" : "text-zinc-500"}`}>
          {automation.active ? <Radio size={11} /> : <PauseCircle size={11} />}
          {automation.active ? "Cached active" : "Cached paused"}
        </span>
        <ChevronRight size={13} className="text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
      </div>
    </Link>
  );
}

export default function AutomationCalendarPage() {
  const [data, setData] = useState<CalendarData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    load();
    const interval = setInterval(() => load(true), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  async function load(quiet = false) {
    if (!quiet) setLoading(true);
    try {
      const res = await fetch("/api/automations/calendar");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData(await res.json());
    } catch (error: any) {
      if (!quiet) toast.error(`Failed to load schedule catalog: ${error.message}`);
    } finally {
      if (!quiet) setLoading(false);
    }
  }

  const groups = useMemo(() => {
    const result = new Map<Cadence, Automation[]>();
    for (const cadence of cadenceOrder) result.set(cadence, []);
    for (const automation of data?.automations ?? []) {
      result.get(cadenceFor(automation.schedule_summary))?.push(automation);
    }
    for (const rows of result.values()) rows.sort((a, b) => a.title.localeCompare(b.title));
    return result;
  }, [data]);

  const activeCount = data?.automations.filter(automation => automation.active).length ?? 0;

  return (
    <div className="max-w-5xl space-y-6 p-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Cached reference</p>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <CalendarDays size={18} /> Schedule Catalog
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {loading ? "Loading…" : `${data?.automations.length ?? 0} automations · ${activeCount} cached active`}
          </p>
        </div>
        <Link to="/automations" className="text-xs text-muted-foreground transition-colors hover:text-foreground">
          Open automation inventory <ChevronRight size={12} className="inline" />
        </Link>
      </header>

      {!loading && data && (
        <section className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">Schedules are descriptive</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Future run dates are not projected from cached data.</p>
          </div>
          <p className="shrink-0 text-xs text-muted-foreground">
            Synchronized {fmtRelative(data.source?.source_updated_at)}
          </p>
        </section>
      )}

      {loading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, index) => <div key={index} className="h-28 animate-pulse rounded-lg border border-border bg-card" />)}
        </div>
      ) : !data || data.automations.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center">
          <p className="text-sm text-muted-foreground">No automation schedules are cached.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {cadenceOrder.map(cadence => {
            const rows = groups.get(cadence) ?? [];
            if (rows.length === 0) return null;
            return (
              <section key={cadence}>
                <div className="mb-2 flex items-center justify-between px-1">
                  <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{cadence}</h2>
                  <span className="text-[11px] tabular-nums text-zinc-600">{rows.length}</span>
                </div>
                <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                  {rows.map(automation => <ScheduleRow key={automation.id} automation={automation} />)}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
