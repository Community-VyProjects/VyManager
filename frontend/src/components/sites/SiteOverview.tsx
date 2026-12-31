"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { PaneLoadFailed, PaneLoading } from "@/components/layout/PageStates";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useSiteOverview } from "@/hooks/useSiteOverview";
import { formatBitRate } from "@/lib/bit-rate";
import {
  latestRate,
  minutesSilent,
  namedProblem,
  overviewView,
  readingOf,
  shortUptime,
  shownInterface,
  sparkline,
  type Level,
  type OverviewRow,
  type Problem,
  type ProblemKind,
  type SiteRouter,
} from "@/lib/site-overview";
import { pickedWan, rememberWan } from "@/lib/site-overview-choices";
import { DOWNLOAD_COLOR, UPLOAD_COLOR } from "@/lib/traffic-colors";
import { cn } from "@/lib/utils";
import { hostPortText } from "./sites-form";

const LEVEL_TEXT: Record<Level, string> = {
  bad: "text-destructive dark:text-red-400",
  warn: "text-amber-700 dark:text-amber-400",
};
const LEVEL_FILL: Record<Level, string> = { bad: "bg-destructive", warn: "bg-amber-500" };

const PART_SEPARATOR = " · ";
const NONE = <span className="text-muted-foreground">—</span>;

/**
 * The columns follow the room the list has, which beside the two side panels is much less than the
 * window: everything in a line when it fits, the status under the name when it does not, and one
 * block per router on a phone.
 */
const ROW = cn(
  "grid grid-cols-3 gap-x-4 gap-y-2 px-5 py-3",
  "@3xl:grid-cols-[minmax(0,1fr)_3rem_3rem_3rem_13rem_6.5rem_1rem] @3xl:items-center @3xl:gap-y-0.5",
  "@6xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_4rem_4rem_4rem_14.5rem_8rem_1rem] @6xl:gap-x-6",
);
const NAME_CELL = "col-span-3 min-w-0 @3xl:col-span-1 @3xl:col-start-1 @3xl:row-start-1";
const STATUS_CELL = "col-span-3 min-w-0 @3xl:col-span-1 @3xl:col-start-1 @3xl:row-start-2 @6xl:col-start-2 @6xl:row-start-1";
const SPANNED = "@3xl:row-span-2 @3xl:row-start-1 @6xl:row-span-1";
const CPU_CELL = cn(SPANNED, "@3xl:col-start-2 @6xl:col-start-3");
const MEMORY_CELL = cn(SPANNED, "@3xl:col-start-3 @6xl:col-start-4");
const DISK_CELL = cn(SPANNED, "@3xl:col-start-4 @6xl:col-start-5");
const WAN_CELL = cn(SPANNED, "col-span-3 min-w-0 @3xl:col-span-1 @3xl:col-start-5 @6xl:col-start-6");
const VRRP_CELL = cn(SPANNED, "col-span-3 min-w-0 @3xl:col-span-1 @3xl:col-start-6 @6xl:col-start-7");
const OPEN_CELL = cn(SPANNED, "hidden @3xl:block @3xl:col-start-7 @6xl:col-start-8");

interface SiteOverviewProps {
  siteId: string;
  /** The instance being connected to. */
  connectingId: string | null;
  /** Why the last connect failed, and for which instance. */
  connectError: { instanceId: string; message: string } | null;
  /** A reload or a connect is running: no other router is opened meanwhile. */
  busy: boolean;
  onOpen: (instanceId: string) => void;
}

/** Every router of a site, live, the ones in trouble first. Mount it per site. */
export function SiteOverview({ siteId, connectingId, connectError, busy, onOpen }: SiteOverviewProps) {
  const t = useTranslations("siteOverview");
  const tc = useTranslations("common");
  const { overview, stream, now, retry } = useSiteOverview(siteId);
  const [wanted, setWanted] = useState<ProblemKind | null>(null);
  const [unfolded, setUnfolded] = useState(false);

  if (!overview) {
    return stream === "failed" ? <PaneLoadFailed message={t("openFailed")} onRetry={retry} /> : <PaneLoading />;
  }

  if (overview.routers.length === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">{t("nothingReadable")}</p>;
  }

  const view = overviewView(overview.routers, wanted);
  const row = (one: OverviewRow) => (
    <RouterRow
      key={one.router.id}
      row={one}
      filter={view.filter}
      serverNow={now + overview.clockOffset}
      connecting={connectingId === one.router.id}
      connectError={connectError?.instanceId === one.router.id ? connectError.message : null}
      busy={busy}
      onOpen={onOpen}
    />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <p>{t("online", { online: view.online, total: view.total })}</p>
        <p className="flex items-center gap-2 text-xs" role="status">
          <span className={cn("h-1.5 w-1.5 rounded-full", stream === "live" ? "bg-green-500" : "animate-pulse bg-amber-500")} />
          {stream === "live" ? t("stream.live") : t("stream.reconnecting")}
        </p>
      </div>

      {view.counts.length > 0 && (
        <div role="group" aria-label={t("filters")} className="flex gap-2 overflow-x-auto p-0.5">
          <FilterChip pressed={view.filter === null} onClick={() => setWanted(null)} label={t("all")} count={overview.routers.length} />
          {view.counts.map(({ kind, level, count }) => (
            <FilterChip
              key={kind}
              pressed={view.filter === kind}
              onClick={() => setWanted(view.filter === kind ? null : kind)}
              label={t(`kinds.${kind}`)}
              count={count}
              level={level}
            />
          ))}
        </div>
      )}

      <div className="@container overflow-hidden rounded-lg border border-border bg-card">
        <div aria-hidden className={cn(ROW, "hidden border-b border-border py-2.5 text-xs text-muted-foreground @3xl:grid")}>
          <span className="@3xl:col-start-1">{t("columns.router")}</span>
          <span className="hidden @6xl:col-start-2 @6xl:block">{tc("status")}</span>
          <span className="@3xl:col-start-2 @6xl:col-start-3">{t("columns.cpu")}</span>
          <span className="@3xl:col-start-3 @6xl:col-start-4">{t("columns.memory")}</span>
          <span className="@3xl:col-start-4 @6xl:col-start-5">{t("columns.disk")}</span>
          <span className="@3xl:col-start-5 @6xl:col-start-6">{t("columns.wan")}</span>
          <span className="@3xl:col-start-6 @6xl:col-start-7">{t("columns.vrrp")}</span>
        </div>
        <ul className="divide-y divide-border">
          {/* One list, so a router that crosses the fold keeps its row, with the focus and an open menu. */}
          {[...view.rows.map(row), view.folded.length > 0 && (
            <li key="fold">
              <button
                type="button"
                onClick={() => setUnfolded(!unfolded)}
                aria-expanded={unfolded}
                className="flex w-full items-center gap-2 px-5 py-3 text-left text-sm text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
              >
                <ChevronDown className={cn("h-4 w-4 transition-transform", unfolded && "rotate-180")} />
                {t(unfolded ? "hideHealthy" : "showHealthy", { count: view.folded.length })}
              </button>
            </li>
          ), ...(unfolded ? view.folded.map(row) : [])]}
        </ul>
      </div>
    </div>
  );
}

function FilterChip({ label, count, level, pressed, onClick }: {
  label: string;
  count: number;
  level?: Level;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors",
        pressed ? "border-primary bg-accent text-accent-foreground" : "border-border text-muted-foreground hover:bg-accent/50",
      )}
    >
      {level && <span className={cn("h-2 w-2 rounded-full", LEVEL_FILL[level])} />}
      {label}
      <span className="font-semibold tabular-nums text-foreground">{count}</span>
    </button>
  );
}

function RouterRow({ row, filter, serverNow, connecting, connectError, busy, onOpen }: {
  row: OverviewRow;
  filter: ProblemKind | null;
  serverNow: number;
  connecting: boolean;
  connectError: string | null;
  busy: boolean;
  onOpen: (instanceId: string) => void;
}) {
  const t = useTranslations("siteOverview");
  const { router, problems } = row;
  const inactive = router.state === "inactive";
  // What a router last said is not its state now.
  const live = router.state === "online";
  const levelOf = (kind: ProblemKind) => problems.find((p) => p.kind === kind)?.level;
  const uptime = live ? shortUptime(router.system?.uptime ?? null) : null;
  const facts = [
    hostPortText(router.host, router.port),
    router.system?.version,
    uptime && t("uptime", { value: uptime }),
  ].filter(Boolean);

  return (
    <li className={cn("group relative", ROW, !inactive && "transition-colors hover:bg-accent/40", inactive && "opacity-60")}>
      <div className={cn(NAME_CELL, "flex items-center gap-3")}>
        <span
          aria-hidden
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            problems.length > 0 ? LEVEL_FILL[problems[0].level]
              : live ? "bg-green-500"
              : cn("bg-muted-foreground", !inactive && "animate-pulse"),
          )}
        />
        <div className="min-w-0">
          {/* The button covers the row; what else can be pressed in it lies above. */}
          <button
            type="button"
            onClick={() => onOpen(router.id)}
            disabled={busy || inactive}
            title={router.name}
            aria-label={t("open", { name: router.name })}
            className="block max-w-full truncate text-left text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
          >
            {router.name}
          </button>
          <p className="truncate text-xs text-muted-foreground" title={facts.join(PART_SEPARATOR)}>{facts.join(PART_SEPARATOR)}</p>
        </div>
      </div>

      <div className={cn(STATUS_CELL, "pl-5 text-xs @6xl:pl-0 @6xl:text-sm")}>
        {connecting
          ? <p role="status" className="text-muted-foreground">{t("status.connecting")}</p>
          : <StatusText router={router} problems={problems} filter={filter} serverNow={serverNow} />}
        {connectError && <FormErrorLine message={connectError} />}
      </div>

      <Meter className={CPU_CELL} label={t("columns.cpu")} percent={live ? router.system?.cpu : null} level={levelOf("cpu")} />
      <Meter className={MEMORY_CELL} label={t("columns.memory")} percent={live ? router.system?.memory : null} level={levelOf("memory")} />
      <Meter className={DISK_CELL} label={t("columns.disk")} percent={live ? router.system?.disk : null} level={levelOf("disk")} />

      <div className={cn(WAN_CELL, "text-xs")}>{live && router.counters ? <WanTraffic router={router} /> : <span className="hidden @3xl:inline">{NONE}</span>}</div>

      <div className={cn(VRRP_CELL, "space-y-0.5 text-xs")}>
        {live && router.vrrp && router.vrrp.length > 0 && <p className="text-muted-foreground @3xl:sr-only">{t("columns.vrrp")}</p>}
        {live && router.vrrp && router.vrrp.length > 0
          ? router.vrrp.map((group) => {
              const problem = problems.find((p) => p.kind === "vrrp");
              const level = problem?.vrrp.group === group.name ? problem.level : null;
              const { state } = group;
              return (
                <p key={group.name} className="flex gap-2">
                  <span className="min-w-0 truncate text-muted-foreground" title={group.name}>{group.name}</span>
                  <span className={cn("shrink-0", level ? LEVEL_TEXT[level] : state === "MASTER" ? "font-medium" : "text-muted-foreground")}>
                    {state === "MASTER" || state === "BACKUP" || state === "FAULT" ? t(`vrrpStates.${state}`) : state ?? t("vrrpStates.stopped")}
                  </span>
                </p>
              );
            })
          : <span className="hidden @3xl:inline">{NONE}</span>}
      </div>

      <div className={OPEN_CELL}>
        {connecting
          ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          : !inactive && <ChevronRight className="h-4 w-4 text-muted-foreground/60 transition-colors group-hover:text-foreground" />}
      </div>
    </li>
  );
}

function StatusText({ router, problems, filter, serverNow }: {
  router: SiteRouter;
  problems: Problem[];
  filter: ProblemKind | null;
  serverNow: number;
}) {
  const t = useTranslations("siteOverview");
  const problem = namedProblem(problems, filter);
  if (!problem) {
    if (router.state === "connecting") return <p className="text-muted-foreground">{t("status.connecting")}</p>;
    if (router.state === "inactive") return <p className="text-muted-foreground">{t("status.inactive")}</p>;
    const reading = readingOf(router);
    if (reading === "waiting") return <p className="text-muted-foreground">{t("status.reading")}</p>;
    if (reading === "partly") return <p className="text-muted-foreground">{t("problems.partly")}</p>;
    // Healthy is said only of a router whose readings the user may see.
    return <p className="text-muted-foreground">{router.shows.includes("system") ? t("status.healthy") : t("status.unseen")}</p>;
  }
  const text = () => {
    switch (problem.kind) {
      case "down": {
        const minutes = minutesSilent(router, serverNow);
        return minutes === null ? t("problems.down") : t("problems.downFor", { minutes });
      }
      case "noData":
        return "partly" in problem ? t("problems.partly") : t("problems.noData");
      case "vrrp":
        return "missing" in problem.vrrp
          ? t(`problems.${problem.vrrp.reason}`, { group: problem.vrrp.group, missing: problem.vrrp.missing })
          : t(`problems.${problem.vrrp.reason}`, { group: problem.vrrp.group });
      default:
        return t(`problems.${problem.kind}`, { percent: Math.round(problem.percent) });
    }
  };
  return (
    <p className={LEVEL_TEXT[problem.level]}>
      {text()}
      {problems.length > 1 && <span className="ml-1.5 whitespace-nowrap text-xs text-muted-foreground">{t("more", { count: problems.length - 1 })}</span>}
    </p>
  );
}

function Meter({ label, percent, level, className }: { label: string; percent: number | null | undefined; level?: Level; className: string }) {
  const known = percent !== null && percent !== undefined;
  return (
    <div className={cn(className, "min-w-0 text-xs", !known && "hidden @3xl:block")}>
      <p className="flex justify-between gap-1">
        <span className="text-muted-foreground @3xl:sr-only">{label}</span>
        {known ? <span className={cn("tabular-nums", level && cn("font-semibold", LEVEL_TEXT[level]))}>{`${Math.round(percent)}%`}</span> : NONE}
      </p>
      {known && (
        <div aria-hidden className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className={cn("h-full rounded-full", level ? LEVEL_FILL[level] : "bg-muted-foreground/70")}
            style={{ width: `${Math.min(Math.max(percent, 1), 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

const GRAPH = { width: 104, height: 30 };
const DEFAULT_ROUTE = "default";

/** The WAN interface's rates and graph, with the interface as a pick: a router may have a WAN its default route does not name. */
function WanTraffic({ router }: { router: SiteRouter }) {
  const t = useTranslations("siteOverview");
  const [picked, setPicked] = useState(() => pickedWan(router.id));
  const shown = shownInterface(router, picked);
  const points = shown === null ? [] : router.rates[shown] ?? [];
  const latest = latestRate(router, shown);
  const lines = sparkline(points, GRAPH.width, GRAPH.height);

  const pick = (value: string) => {
    // Interface names hold no space, so the default's own value cannot be one of them.
    const next = value === `${DEFAULT_ROUTE} ` ? null : value;
    rememberWan(router.id, next);
    setPicked(next);
  };

  return (
    <div className="flex items-center gap-3">
      <svg
        aria-hidden
        viewBox={`0 0 ${GRAPH.width} ${GRAPH.height}`}
        preserveAspectRatio="none"
        className="h-[30px] w-[104px] shrink-0"
      >
        {lines && (
          <>
            <polygon points={`${lines.rx} ${GRAPH.width},${GRAPH.height} ${lines.rx.split(",")[0]},${GRAPH.height}`} fill={DOWNLOAD_COLOR} opacity={0.16} />
            <polyline points={lines.rx} fill="none" stroke={DOWNLOAD_COLOR} strokeWidth={1.5} strokeLinejoin="round" />
            <polyline points={lines.tx} fill="none" stroke={UPLOAD_COLOR} strokeWidth={1.25} strokeLinejoin="round" />
          </>
        )}
      </svg>
      <div className="min-w-0 text-xs tabular-nums">
        <p className="flex items-center gap-1 whitespace-nowrap">
          <ArrowDown aria-hidden className="h-3 w-3" style={{ color: DOWNLOAD_COLOR }} />
          <span className="sr-only">{t("download", { rate: formatBitRate(latest?.rx) })}</span>
          <span aria-hidden>{formatBitRate(latest?.rx)}</span>
        </p>
        <p className="flex items-center gap-1 whitespace-nowrap">
          <ArrowUp aria-hidden className="h-3 w-3" style={{ color: UPLOAD_COLOR }} />
          <span className="sr-only">{t("upload", { rate: formatBitRate(latest?.tx) })}</span>
          <span aria-hidden>{formatBitRate(latest?.tx)}</span>
        </p>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("wanInterface", { name: router.name })}
            className="relative z-10 flex max-w-24 items-center gap-0.5 rounded text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="truncate font-mono">{shown ?? t("noWan")}</span>
            <ChevronDown className="h-3 w-3 shrink-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
            <DropdownMenuRadioGroup value={picked !== null && shown === picked ? picked : `${DEFAULT_ROUTE} `} onValueChange={pick}>
              <DropdownMenuRadioItem value={`${DEFAULT_ROUTE} `}>
                {router.defaultInterface ? t("defaultRoute", { name: router.defaultInterface }) : t("defaultRouteNone")}
              </DropdownMenuRadioItem>
              {router.counters?.interfaces.map(({ name }) => (
                <DropdownMenuRadioItem key={name} value={name} className="font-mono">{name}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
