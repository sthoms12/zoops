import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, AlertTriangle, ArrowRight, Boxes, CalendarClock, CheckCircle2,
  Clock, Globe2, RefreshCw, Server, XCircle, Zap,
} from "lucide-react";
import { cn, fmtRelative } from "@/lib/utils";
import { toast } from "sonner";

interface AttentionItem {
  id: string;
  severity: "critical" | "warning";
  title: string;
  detail: string;
  to: string;
}

interface DashboardData {
  stats: { automationsCount: number; liveSites: number; discoveredCount: number };
  attention: AttentionItem[];
  inventory: { total: number; healthy: number; failed: number; unchecked: number; development: number; published: number; spaceRoutes: number };
  automationStats: { active: number; overdue: number; cachedOverdue?: number; upcoming: number };
  components: Record<string, string> | null;
  overallStatus: "healthy" | "warning" | "failed";
  recentAutomations: any[];
  latestHealth: any;
  automationSync: any;
  lastScanAt: string | null;
}

const componentLabels: Record<string, string> = {
  host: "Host", services: "Services", automations: "Automations", discovery: "Discovery", application: "Application",
};

function InventoryMetric({ label, value, tone = "default", to }: { label: string; value: number; tone?: string; to: string }) {
  const toneClass: Record<string, string> = { default: "text-foreground", healthy: "text-emerald-400", warning: "text-yellow-400", failed: "text-red-400" };
  return (
    <Link to={to} className="group px-4 py-3 border-r border-border last:border-r-0 hover:bg-white/[0.025] transition-colors min-w-0">
      <p className={cn("text-xl font-semibold tabular-nums", toneClass[tone] ?? toneClass.default)}>{value}</p>
      <p className="text-[11px] text-muted-foreground mt-0.5 truncate group-hover:text-foreground transition-colors">{label}</p>
    </Link>
  );
}

export default function CommandCenter({ onRefresh }: { onRefresh: () => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    loadData();
    const interval = setInterval(() => loadData(true), 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  async function loadData(quiet = false) {
    if (!quiet) { setLoading(true); setLoadError(false); }
    try {
      const res = await fetch("/api/dashboard");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData(await res.json());
    } catch {
      if (!quiet) { setLoadError(true); toast.error("Failed to load dashboard"); }
    } finally {
      if (!quiet) setLoading(false);
    }
  }

  async function triggerScan() {
    setScanning(true);
    try {
      const res = await fetch("/api/discovery/scan", { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = await res.json();
      toast.success(`Discovery scan complete — ${result.count} items found`);
      await loadData(true);
      onRefresh();
    } catch { toast.error("Scan failed"); }
    finally { setScanning(false); }
  }

  if (loading) return (
    <div className="p-6 space-y-4 max-w-6xl">
      <div className="h-12 w-72 rounded bg-card animate-pulse" />
      <div className="h-44 rounded-lg border border-border bg-card animate-pulse" />
      <div className="h-20 rounded-lg border border-border bg-card animate-pulse" />
      <div className="grid md:grid-cols-2 gap-4"><div className="h-56 rounded-lg bg-card animate-pulse" /><div className="h-56 rounded-lg bg-card animate-pulse" /></div>
    </div>
  );

  if (loadError || !data) return (
    <div className="p-6 space-y-3">
      <div className="flex items-center gap-2 text-red-400 text-sm"><AlertTriangle size={16} /> Failed to load dashboard</div>
      <button onClick={() => loadData()} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md bg-secondary border border-border text-muted-foreground hover:text-foreground"><RefreshCw size={12} /> Retry</button>
    </div>
  );

  const { attention, inventory, automationStats, recentAutomations, latestHealth, automationSync, components } = data;
  const status = data.overallStatus ?? latestHealth?.overall_status ?? "unknown";
  const statusTone = status === "healthy" ? "text-emerald-400" : status === "failed" ? "text-red-400" : "text-yellow-400";

  return (
    <div className="p-6 pb-10 space-y-5 max-w-6xl">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs text-muted-foreground mb-1">Zo Computer operations</p>
          <h1 className="text-2xl font-semibold tracking-tight">Command Center</h1>
          <p className="text-xs text-muted-foreground mt-1.5">Inventory scanned {fmtRelative(data.lastScanAt)} · health checked {fmtRelative(latestHealth?.timestamp)}</p>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/health" className={cn("text-xs font-medium flex items-center gap-1.5", statusTone)}>
            <span className={cn("size-1.5 rounded-full", status === "healthy" ? "bg-emerald-400" : status === "failed" ? "bg-red-400" : "bg-yellow-400")} />
            {status.toUpperCase()}
          </Link>
          <button onClick={triggerScan} disabled={scanning} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md bg-secondary hover:bg-secondary/80 text-foreground border border-border transition-colors disabled:opacity-50">
            <RefreshCw size={12} className={scanning ? "animate-spin" : ""} /> {scanning ? "Scanning" : "Scan"}
          </button>
        </div>
      </header>

      <section aria-labelledby="attention-heading" className={cn("rounded-lg border overflow-hidden", attention.length > 0 ? "border-yellow-500/25 bg-yellow-500/[0.035]" : "border-emerald-500/20 bg-emerald-500/[0.025]")}>
        <div className="px-4 py-3 border-b border-inherit flex items-center justify-between">
          <div className="flex items-center gap-2">
            {attention.length > 0 ? <AlertTriangle size={15} className="text-yellow-400" /> : <CheckCircle2 size={15} className="text-emerald-400" />}
            <h2 id="attention-heading" className="text-sm font-medium">{attention.length > 0 ? "Needs attention" : "No active exceptions"}</h2>
          </div>
          <span className="text-xs text-muted-foreground">{attention.length} open</span>
        </div>
        {attention.length === 0 ? (
          <p className="px-4 py-5 text-sm text-muted-foreground">Services, automation data, discovery, and application health are clear.</p>
        ) : (
          <div className="divide-y divide-border/70">
            {attention.map(item => (
              <Link key={item.id} to={item.to} className="group grid grid-cols-[auto_1fr_auto] gap-3 px-4 py-3 hover:bg-white/[0.025] transition-colors">
                {item.severity === "critical" ? <XCircle size={14} className="text-red-400 mt-0.5" /> : <AlertTriangle size={14} className="text-yellow-400 mt-0.5" />}
                <div className="min-w-0">
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{item.detail}</p>
                </div>
                <ArrowRight size={13} className="text-muted-foreground mt-1 group-hover:text-foreground group-hover:translate-x-0.5 transition-all" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Operational inventory" className="border border-border rounded-lg bg-card overflow-hidden">
        <div className="grid grid-cols-2 md:grid-cols-6 [&>*:nth-child(2n)]:border-r-0 md:[&>*:nth-child(2n)]:border-r md:[&>*:last-child]:border-r-0">
          <InventoryMetric label="Healthy" value={inventory.healthy} tone="healthy" to="/services" />
          <InventoryMetric label="Failed" value={inventory.failed} tone={inventory.failed ? "failed" : "default"} to="/services" />
          <InventoryMetric label="Unchecked" value={inventory.unchecked} tone={inventory.unchecked ? "warning" : "default"} to="/services" />
          <InventoryMetric label="Development" value={inventory.development} to="/sites" />
          <InventoryMetric label="Published" value={inventory.published} to="/sites" />
          <InventoryMetric label="Space routes" value={inventory.spaceRoutes} to="/sites" />
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_0.65fr] gap-4">
        <section className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2"><CalendarClock size={14} className="text-muted-foreground" /><h2 className="text-sm font-medium">Upcoming automations</h2></div>
            <Link to="/automations" className="text-xs text-muted-foreground hover:text-foreground">{automationStats.active} active · {automationStats.overdue} confirmed overdue <ArrowRight size={11} className="inline ml-1" /></Link>
          </div>
          <div className="divide-y divide-border">
            {recentAutomations.length === 0 ? (
              <div className="px-4 py-6">
                <p className="text-sm text-muted-foreground">No future runs appear in the current cache.</p>
                <p className="text-xs text-muted-foreground mt-1">Review the overdue schedules or refresh the automation source.</p>
              </div>
            ) : recentAutomations.map((automation: any) => (
              <Link key={automation.id} to={`/automations/${automation.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.025] transition-colors">
                <Zap size={12} className="text-emerald-400 shrink-0" />
                <p className="text-sm font-medium truncate flex-1">{automation.title}</p>
                <span className="text-xs text-muted-foreground flex items-center gap-1"><Clock size={10} /> {fmtRelative(automation.next_run)}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2"><Activity size={14} className="text-muted-foreground" /><h2 className="text-sm font-medium">Component health</h2></div>
            <Link to="/health" className="text-xs text-muted-foreground hover:text-foreground">Details <ArrowRight size={11} className="inline ml-1" /></Link>
          </div>
          <div className="px-4 py-2">
            {components ? Object.entries(components).map(([key, value]) => (
              <div key={key} className="flex items-center justify-between py-2.5 border-b border-border last:border-0">
                <span className="text-sm text-muted-foreground">{componentLabels[key] ?? key}</span>
                <span className={cn("text-xs font-medium capitalize", value === "healthy" ? "text-emerald-400" : value === "failed" ? "text-red-400" : "text-yellow-400")}>{value}</span>
              </div>
            )) : <p className="text-sm text-muted-foreground py-4">No health snapshot available.</p>}
          </div>
        </section>
      </div>

      <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground border-t border-border pt-4">
        <span className="flex items-center gap-1.5"><Server size={12} /> {inventory.total} service records</span>
        <Link to="/discovery" className="flex items-center gap-1.5 hover:text-foreground"><Boxes size={12} /> {data.stats.discoveredCount} discovered items</Link>
        <Link to="/sites" className="flex items-center gap-1.5 hover:text-foreground"><Globe2 size={12} /> {data.stats.liveSites} site surfaces</Link>
        <Link to="/automations" className={cn("flex items-center gap-1.5 hover:text-foreground", automationSync?.freshness === "stale" && "text-yellow-400")}>
          <Zap size={12} /> Automation source {automationSync?.freshness ?? "unknown"} · updated {fmtRelative(automationSync?.source_updated_at)}
        </Link>
      </footer>
    </div>
  );
}
