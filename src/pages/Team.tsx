import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  AlertTriangle,
  CheckCircle2,
  CalendarDays,
  Info,
  ChevronsUpDown,
  Mail,
  UserPlus,
  Shield,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { toast } from "@/hooks/useToast";
import { isSavedButNotRead } from "@/api/savedButNotRead";
import {
  managerApi,
  managerKeys,
  cadenceLabel,
  computeDaysOverdue,
  validateMemberInput,
  type Cadence,
  type MemberAnalytics,
  type OneOnOneGap,
  type TeamMember,
  normalizeRemoteMember,
} from "@/api/manager";
import { failedManagerTeam, loadingManagerTeam, managerTeamFromRoster } from "@/business/managerTeam";
import type { ScanPreview } from "@/contracts/managerTeam";
import { TeamValidationError, teamsApi, validateTeamEmail, validateTeamName } from "@/api/teams";
import { apiErrorMessage, isAnswerLost, isApiHttpError, isBudgetExpired } from "@/api/client";
import { keepDialogOpenForOpenCombobox } from "@/lib/comboboxEscape";
import { ProtectedHoursTab } from "@/components/team/ProtectedHoursTab";
import { FindATimeTab } from "@/components/team/FindATimeTab";
import { AnalyticsTab } from "@/components/team/AnalyticsTab";
import { ContactEmailAutocomplete } from "@/components/team/ContactEmailAutocomplete";
import type { Attendee } from "@/api/types";
import { localISODate } from "@/lib/localDate";
import { UI_LOCALE } from "@/lib/locale";
import { useTimeFormat } from "@/contexts/TimeFormatContext";
import { DATE_TIME, formatDateTime } from "@/lib/timeFormat";
import { ADD_TO_TEAM_NOTICE, ADDED_PERSON_LABEL, MANAGER_ADDED_HINT, MANAGER_ANALYTICS_ADDED_HINT } from "@/components/team/teamTexts";
import { ApiErrorText } from "@/components/ApiErrorNotice";
import { effectOf } from "@/api/effects";

const inputCls =
  "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground transition placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

const CADENCE_OPTIONS: Array<{ value: Cadence; label: string }> = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Monthly" },
  { value: "custom", label: "Custom" },
  { value: "none", label: "None" },
];

type TabKey = "team" | "protected" | "find" | "analytics";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "team", label: "Team" },
  { key: "protected", label: "Protected hours" },
  { key: "find", label: "Find a time" },
  { key: "analytics", label: "Analytics" },
];

function initials(name: string): string {
  return name.split(/\s+/).map((p) => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}
function fmtMin(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
function fmtDateShort(iso?: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(UI_LOCALE, { month: "short", day: "numeric" });
}

// ============================================================================
// Page
// ============================================================================

export default function Team() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [profile, setProfile] = useState(() => managerApi.getProfile());

  const tab = (params.get("tab") as TabKey) || "team";
  const setTab = (t: TabKey) => {
    const np = new URLSearchParams(params);
    np.set("tab", t);
    setParams(np, { replace: true });
  };

  // Formal teams
  // Formal teams — every team the user belongs to stays visible; a failed
  // refetch keeps the cached list and surfaces a retryable error.
  const teamsQ = useQuery({
    queryKey: ["formal-teams"],
    queryFn: () => teamsApi.remote.list(),
    placeholderData: (prev) => prev,
  });
  const teams = useMemo(() => teamsQ.data ?? [], [teamsQ.data]);
  const [activeTeamId, setActiveTeamIdState] = useState<string | null>(() => teamsApi.activeTeamId());
  useEffect(() => {
    if (activeTeamId && teams.some((t) => t.id === activeTeamId)) return;
    const id = teamsApi.activeTeamId();
    setActiveTeamIdState(id ?? teams[0]?.id ?? null);
  }, [teams, activeTeamId]);

  const activeTeam = activeTeamId ? teams.find((t) => t.id === activeTeamId) ?? null : null;
  const switchTeam = (id: string) => {
    // Switching only changes the active team; the full list is untouched.
    teamsApi.setActiveTeam(id);
    setActiveTeamIdState(id);
  };
  const teamsError = teamsQ.error;


  const [createTeamOpen, setCreateTeamOpen] = useState(false);

  // Render manager-mode-off state on Tab 1 only
  if (!profile.is_manager && tab === "team") {
    return (
      <div className="min-h-screen bg-[#F7F8F4]">
        <Navbar />
        <PageHeader
          tab={tab}
          setTab={setTab}
          teams={teams}
          activeTeam={activeTeam}
          onSwitchTeam={switchTeam}
          onCreateTeam={() => setCreateTeamOpen(true)}
        />
        <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="rounded-2xl border border-border bg-card p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-ai/10 text-ai">
              <Users className="h-6 w-6" />
            </div>
            <h1 className="font-serif text-2xl tracking-tight text-foreground">
              Manager mode is off
            </h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Enable Manager mode to track 1:1 cadence and per-member focus.
              You can still use Protected Hours, Find a Time, and Analytics with a Paceday team.
            </p>
            <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
              <Button
                onClick={async () => {
                  // PAC-122 SF-049: success only once the server stored it.
                  try {
                    const next = await managerApi.remote.setProfile({ is_manager: true, onboarding_profile_selected: true });
                    setProfile(next);
                    toast.success("Manager mode enabled. Select a team, then scan to preview candidates.");
                  } catch (e) {
                    toast.error(apiErrorMessage(e, effectOf("manager.setProfile")));
                  }
                }}
                className="bg-primary text-white hover:bg-primary/90"
              >
                Enable Manager mode
              </Button>
              <Button variant="outline" onClick={() => navigate("/settings")}>
                Open Settings
              </Button>
            </div>
          </div>
        </main>
        <CreateTeamDialog
          open={createTeamOpen}
          onOpenChange={setCreateTeamOpen}
          onCreated={(t) => {
            qc.invalidateQueries({ queryKey: ["formal-teams"] });
            setActiveTeamIdState(t.id);
            setTab("protected");
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8F4]">
      <Navbar />
      <PageHeader
        tab={tab}
        setTab={setTab}
        teams={teams}
        activeTeam={activeTeam}
        onSwitchTeam={switchTeam}
        onCreateTeam={() => setCreateTeamOpen(true)}
      />

      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {teamsError && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-foreground"
          >
            <span className="flex-1">
              Couldn't refresh your teams: <ApiErrorText error={teamsError} effect="read" />
              {teams.length > 0 ? " Showing the last loaded list." : ""}
            </span>
            <Button size="sm" variant="outline" onClick={() => teamsQ.refetch()}>
              Retry
            </Button>
          </div>
        )}

        {tab === "team" && (
          <RequireFormalTeam team={activeTeam} onCreateTeam={() => setCreateTeamOpen(true)}>
            {(team) => <TeamTab activeTeam={team} />}
          </RequireFormalTeam>
        )}
        {tab === "protected" && (
          <RequireFormalTeam team={activeTeam} onCreateTeam={() => setCreateTeamOpen(true)}>
            {(t) => <ProtectedHoursTab team={t} onChanged={() => qc.invalidateQueries({ queryKey: ["formal-teams"] })} />}
          </RequireFormalTeam>
        )}
        {tab === "find" && (
          <RequireFormalTeam team={activeTeam} onCreateTeam={() => setCreateTeamOpen(true)}>
            {(t) => <FindATimeTab team={t} />}
          </RequireFormalTeam>
        )}
        {tab === "analytics" && (
          <AnalyticsTab activeTeam={activeTeam} onCreateTeam={() => setCreateTeamOpen(true)} />
        )}
      </main>

      <CreateTeamDialog
        open={createTeamOpen}
        onOpenChange={setCreateTeamOpen}
        onCreated={(t) => {
          qc.invalidateQueries({ queryKey: ["formal-teams"] });
          setActiveTeamIdState(t.id);
          setTab("protected");
        }}
      />
    </div>
  );
}

function ErrorBanner({ message, failure, onRetry, busy }: { message: string; failure?: unknown; onRetry: () => void; busy?: boolean }) {
  return (
    <div className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/8 px-4 py-3">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
      <p className="min-w-0 flex-1 text-sm text-foreground">
        {failure !== undefined && failure !== null ? <ApiErrorText error={failure} effect="read" /> : message}
      </p>
      <Button size="sm" variant="outline" onClick={onRetry} disabled={busy} className="gap-1.5">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
        Retry
      </Button>
    </div>
  );
}

// ============================================================================
// Header + Tab bar
// ============================================================================

function PageHeader({
  tab,
  setTab,
  teams,
  activeTeam,
  onSwitchTeam,
  onCreateTeam,
}: {
  tab: TabKey;
  setTab: (t: TabKey) => void;
  teams: ReturnType<typeof teamsApi.list>;
  activeTeam: ReturnType<typeof teamsApi.list>[number] | null;
  onSwitchTeam: (id: string) => void;
  onCreateTeam: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-border bg-[#F7F8F4]">
      <div className="mx-auto w-full max-w-5xl px-4 pt-6 sm:px-6 sm:pt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-serif text-3xl tracking-tight text-foreground">My Team</h1>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              {/* The trigger shows the *current* team, so the e2e suite cannot
                  find it by the name it wants to switch to (TESTIDS §3). */}
              <button
                data-testid="team-switcher"
                className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-sm text-foreground hover:bg-muted"
              >
                <span className="font-medium">
                  {activeTeam ? activeTeam.name : "No team selected"}
                </span>
                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 p-1">
              {teams.length === 0 && (
                <div className="px-3 py-2 text-xs text-muted-foreground">
                  No Paceday teams yet.
                </div>
              )}
              {teams.map((t) => (
                <button
                  key={t.id}
                  data-testid={`team-option-${t.id}`}
                  onClick={() => {
                    onSwitchTeam(t.id);
                    setOpen(false);
                  }}
                  className={
                    "flex w-full items-center justify-between rounded-md px-3 py-2 text-sm hover:bg-muted " +
                    (t.id === activeTeam?.id ? "bg-muted/60 text-foreground" : "text-foreground")
                  }
                >
                  <span className="truncate">{t.name}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {t.members.length} member{t.members.length === 1 ? "" : "s"}
                  </span>
                </button>
              ))}
              <div className="my-1 border-t border-border" />
              <button
                onClick={() => {
                  setOpen(false);
                  onCreateTeam();
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10"
              >
                <Plus className="h-3.5 w-3.5" />
                New team
              </button>
            </PopoverContent>
          </Popover>
        </div>

        {/* Tab bar */}
        <div className="mt-4 -mb-px flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={
                "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition " +
                (tab === t.key
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground")
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function RequireFormalTeam({
  team,
  onCreateTeam,
  children,
}: {
  team: ReturnType<typeof teamsApi.list>[number] | null;
  onCreateTeam: () => void;
  children: (t: NonNullable<typeof team>) => ReactElement;
}) {
  if (!team) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-ai/10 text-ai">
          <Users className="h-6 w-6" />
        </div>
        <h3 className="font-serif text-lg text-foreground">Create a team to access this feature</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Paceday teams unlock Protected Hours, Find a Time, and team-wide analytics.
        </p>
        <Button
          onClick={onCreateTeam}
          className="mt-5 bg-primary text-white hover:bg-primary/90"
        >
          Create team
        </Button>
      </div>
    );
  }
  return children(team);
}

// ============================================================================
// Tab 1 — Team (T-44 content)
// ============================================================================

export function TeamTab({
  activeTeam,
}: {
  activeTeam: ReturnType<typeof teamsApi.list>[number];
}) {
  const tf = useTimeFormat();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [weekOffset, setWeekOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [autoBannerDismissed, setAutoBannerDismissed] = useState(false);
  const [scanPreview, setScanPreview] = useState<ScanPreview | null>(null);
  const [selectedCandidates, setSelectedCandidates] = useState<string[]>([]);
  // PAC-122 SF-059: no read returns the last scan time, so only a scan
  // answered in this session (its `scanned_at`) is shown, and only for the
  // team it scanned.
  const [lastScanByTeam, setLastScanByTeam] = useState<Record<string, string>>({});
  const lastScanAt = lastScanByTeam[activeTeam.id] ?? null;

  const teamQ = useQuery({
    queryKey: managerKeys.team(activeTeam.id),
    queryFn: () => managerApi.remote.listTeam(activeTeam.id),
  });
  const teamState = useMemo(() => {
    if (teamQ.isLoading) return loadingManagerTeam(activeTeam.id);
    if (teamQ.isError) return failedManagerTeam(activeTeam.id, teamQ.error);
    return managerTeamFromRoster(activeTeam.id, teamQ.data!, normalizeRemoteMember);
  }, [activeTeam.id, teamQ.data, teamQ.error, teamQ.isError, teamQ.isLoading]);
  const team: TeamMember[] = teamState.members;

  const week = useMemo(() => localISODate(weekStart(weekOffset)), [weekOffset]);

  const gapsQ = useQuery({
    queryKey: managerKeys.gaps(activeTeam.id),
    queryFn: () => managerApi.remote.gaps(activeTeam.id),
  });

  const analyticsQ = useQuery({
    queryKey: managerKeys.analytics(week, activeTeam.id),
    queryFn: () => managerApi.remote.analytics(week, activeTeam.id),
  });
  const analyticsByEmail = useMemo(() => {
    const map = new Map<string, MemberAnalytics>();
    for (const a of analyticsQ.data ?? []) map.set(a.email.toLowerCase(), a);
    return map;
  }, [analyticsQ.data]);

  const scheduleMut = useMutation({
    mutationFn: (email: string) => managerApi.remote.schedulePrefillUrl(email, undefined, activeTeam.id),
    onSuccess: (url) => {
      if (/^https?:\/\//i.test(url)) window.location.assign(url);
      else navigate(url);
    },
    onError: (e) => toast.error(apiErrorMessage(e, effectOf("manager.schedulePrefillUrl"))),
  });

  const detectMut = useMutation({
    mutationFn: () => managerApi.remote.detect(activeTeam.id),
    onError: (e) => toast.error(apiErrorMessage(e, effectOf("manager.detect"))),
    onSuccess: (preview) => {
      setLastScanByTeam((m) => ({ ...m, [preview.team_id]: preview.scanned_at }));
      setScanPreview(preview);
      setSelectedCandidates(preview.candidates.filter((candidate) => !candidate.already_assigned).map((candidate) => candidate.email));
    },
  });

  const confirmDetectMut = useMutation({
    mutationFn: () => managerApi.remote.confirmDetect(activeTeam.id, selectedCandidates),
    onError: (e) => toast.error(apiErrorMessage(e, effectOf("manager.confirmDetect"))),
    onSuccess: (result) => {
      setScanPreview(null);
      setSelectedCandidates([]);
      qc.invalidateQueries({ queryKey: managerKeys.team(activeTeam.id) });
      qc.invalidateQueries({ queryKey: managerKeys.gaps(activeTeam.id) });
      toast.success(result.assigned + " team member" + (result.assigned === 1 ? "" : "s") + " added.");
    },
  });

  const removeMut = useMutation({
    mutationFn: (email: string) => managerApi.remote.removeMember(email, activeTeam.id),
    onError: (e) => toast.error(apiErrorMessage(e, effectOf("manager.removeMember"))),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: managerKeys.team(activeTeam.id) });
      qc.invalidateQueries({ queryKey: managerKeys.gaps(activeTeam.id) });
      qc.invalidateQueries({ queryKey: ["formal-teams"] });
    },
  });

  const updateMut = useMutation({
    mutationFn: (input: { email: string; patch: Partial<TeamMember> }) =>
      managerApi.remote.updateMember(input.email, input.patch, activeTeam.id),
    onError: (e) => {
      // PAC-122 SF-024: the change is saved; only the re-read failed.
      if (isSavedButNotRead(e)) {
        toast.info("Saved. The team list could not be refreshed yet.");
        qc.invalidateQueries({ queryKey: managerKeys.team(activeTeam.id) });
        qc.invalidateQueries({ queryKey: managerKeys.gaps(activeTeam.id) });
        return;
      }
      toast.error(apiErrorMessage(e, effectOf("manager.updateMember")));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: managerKeys.team(activeTeam.id) });
      qc.invalidateQueries({ queryKey: managerKeys.gaps(activeTeam.id) });
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return team;
    return team.filter((m) => m.display_name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q));
  }, [team, search]);

  const allAuto = team.length > 0 && team.every((m) => m.source === "auto");

  const goSchedule = (email: string) => scheduleMut.mutate(email);

  return (
    <>
      {teamState.status === "degraded" && (
        <div role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="manager-degraded-banner">
          Some calendar analytics are unavailable. All {team.length} team members remain visible.
        </div>
      )}

      {teamState.status === "inconsistent" && (
        <ErrorBanner message="The server returned a different team. Nothing was displayed; retry this team." onRetry={() => teamQ.refetch()} busy={teamQ.isFetching} />
      )}

      {teamQ.isError && (
        <ErrorBanner
          message={apiErrorMessage(teamQ.error)}
          failure={teamQ.error}
          onRetry={() => teamQ.refetch()}
          busy={teamQ.isFetching}
        />
      )}

      {teamQ.isLoading && (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-border bg-card" />
          ))}
        </div>
      )}

      {teamState.status === "empty" && (
        <DetectionPrompt
          isDetecting={detectMut.isPending}
          onScan={() => detectMut.mutate()}
          onAddManually={() => setAddOpen(true)}
        />
      )}

      {team.length > 0 && allAuto && !autoBannerDismissed && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm text-foreground">
          <Info className="mt-0.5 h-4 w-4 text-[#2F8B70]" />
          <p className="flex-1">Team auto-detected from your recurring 1:1s. You can add or remove people below.</p>
          <button onClick={() => setAutoBannerDismissed(true)} className="text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {team.length > 0 && (
        <GapsSection
          gaps={gapsQ.data ?? []}
          isLoading={gapsQ.isLoading}
          error={gapsQ.isError ? apiErrorMessage(gapsQ.error) : null}
          failure={gapsQ.isError ? gapsQ.error : null}
          onRetry={() => gapsQ.refetch()}
          busy={gapsQ.isFetching}
          schedulingEmail={scheduleMut.isPending ? (scheduleMut.variables as string) : null}
          onSchedule={goSchedule}
        />
      )}

      {team.length > 0 && (
        <section className="mt-6 rounded-2xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-foreground">{activeTeam.name} members</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{team.length}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-1 rounded-full border border-border bg-background px-1 py-1 sm:flex">
                <button onClick={() => setWeekOffset((w) => w - 1)} className="rounded-full p-1 text-muted-foreground hover:bg-muted" aria-label="Previous week">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 text-xs font-medium text-foreground">
                  Week of {fmtDateShort(weekStart(weekOffset).toISOString())}
                </span>
                <button onClick={() => setWeekOffset((w) => w + 1)} className="rounded-full p-1 text-muted-foreground hover:bg-muted" aria-label="Next week">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="relative hidden sm:block">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Search team members"
                  placeholder="Search"
                  className="h-9 w-44 rounded-full border border-border bg-background pl-7 pr-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <Button variant="outline" size="sm" onClick={() => setAddOpen(true)} className="gap-1.5">
                <Plus className="h-3.5 w-3.5" /> Add person
              </Button>
            </div>
          </div>

          {/* PAC-122 SF-085: a failed analytics read is shown once, with a retry. */}
          {analyticsQ.isError && (
            <div className="px-5 pt-4" data-testid="manager-analytics-error">
              <ErrorBanner
                message="Could not load this week's focus figures."
                failure={analyticsQ.error}
                onRetry={() => void analyticsQ.refetch()}
                busy={analyticsQ.isFetching}
              />
            </div>
          )}
          <ul className="divide-y divide-border">
            {filtered.map((m) => (
              <MemberRow
                key={m.email}
                member={m}
                analytics={analyticsByEmail.get(m.email.toLowerCase()) ?? null}
                analyticsLoading={analyticsQ.isLoading}
                analyticsFailed={analyticsQ.isError}
                expanded={expanded === m.email}
                onToggle={() => setExpanded(expanded === m.email ? null : m.email)}
                onCadenceChange={(cadence, custom) =>
                  updateMut.mutate({ email: m.email, patch: { cadence, custom_cadence_days: custom } })
                }
                onRemove={() => setRemoveTarget(m)}
                onSchedule={() => goSchedule(m.email)}
              />
            ))}
            {filtered.length === 0 && (
              <li className="px-5 py-8 text-center text-sm text-muted-foreground">No members match your search.</li>
            )}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            <span>{lastScanAt ? `Last scan: ${formatDateTime(lastScanAt, tf, DATE_TIME.short)}` : null}</span>
            <button
              onClick={() => detectMut.mutate()}
              disabled={detectMut.isPending}
              className="inline-flex items-center gap-1.5 text-primary hover:underline disabled:opacity-60"
            >
              {detectMut.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              Re-scan calendar for team members
            </button>
          </div>
        </section>
      )}

      <ScanPreviewDialog
        preview={scanPreview}
        selected={selectedCandidates}
        confirming={confirmDetectMut.isPending}
        onSelectedChange={setSelectedCandidates}
        onClose={() => { setScanPreview(null); setSelectedCandidates([]); }}
        onConfirm={() => confirmDetectMut.mutate()}
      />

      <AddPersonDialog
        open={addOpen}
        teamId={activeTeam.id}
        onOpenChange={setAddOpen}
        onAdded={() => {
          qc.invalidateQueries({ queryKey: managerKeys.team(activeTeam.id) });
          qc.invalidateQueries({ queryKey: managerKeys.gaps(activeTeam.id) });
          qc.invalidateQueries({ queryKey: ["formal-teams"] });
        }}
      />

      <AlertDialog open={!!removeTarget} onOpenChange={(o) => !o && setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removeTarget?.display_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              They will be removed from {activeTeam.name}. Their 1:1 history stays in your calendar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (removeTarget) {
                  removeMut.mutate(removeTarget.email);
                  setRemoveTarget(null);
                }
              }}
              className="bg-[#EF4444] text-white hover:bg-[#EF4444]/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function weekStart(offset: number) {
  const d = new Date();
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff + offset * 7);
  d.setHours(0, 0, 0, 0);
  return d;
}

// ============================================================================
// Sub-components: detection, gaps, member row, analytics panel
// ============================================================================

export function ScanPreviewDialog({
  preview, selected, confirming, onSelectedChange, onClose, onConfirm,
}: {
  preview: ScanPreview | null; selected: string[]; confirming: boolean;
  onSelectedChange: (emails: string[]) => void; onClose: () => void; onConfirm: () => void;
}) {
  const selectedSet = new Set(selected);
  return (
    <Dialog open={preview !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Choose people to add</DialogTitle>
          <DialogDescription>{preview ? preview.detected + " detected, " + preview.eligible + " eligible, " + preview.skipped + " skipped. Nothing is added until you confirm." : ""}</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {preview?.candidates.map((candidate) => (
            <label key={candidate.email} className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm">
              <input type="checkbox" checked={candidate.already_assigned || selectedSet.has(candidate.email)} disabled={candidate.already_assigned || confirming}
                onChange={(event) => onSelectedChange(event.target.checked ? [...selected, candidate.email] : selected.filter((email) => email !== candidate.email))} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-foreground">{candidate.display_name || candidate.email}</span>
                <span className="block truncate text-xs text-muted-foreground">{candidate.email}</span>
              </span>
              {candidate.already_assigned && <span className="text-xs text-muted-foreground">Already added</span>}
            </label>
          ))}
          {preview?.candidates.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No candidates found.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={confirming}>Cancel</Button>
          <Button onClick={onConfirm} disabled={confirming || selected.length === 0} className="bg-primary text-white hover:bg-primary/90">
            {confirming ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Add {selected.length} selected
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DetectionPrompt({
  isDetecting,
  onScan,
  onAddManually,
}: {
  isDetecting: boolean;
  onScan: () => void;
  onAddManually: () => void;
}) {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-ai/10 text-ai">
        <Users className="h-6 w-6" />
      </div>
      <h3 className="font-serif text-lg text-foreground">No team members yet</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Paceday will auto-detect your team from recurring 1:1s. Trigger a scan or add people manually.
      </p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
        {/* Fixed size: the pending label must not resize the card. */}
        <Button
          onClick={onScan}
          disabled={isDetecting}
          className="h-10 w-full justify-center overflow-hidden bg-primary text-white hover:bg-primary/90 sm:w-[200px]"
        >
          {isDetecting ? (
            <span className="flex items-center gap-1.5 truncate">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              Scanning calendar…
            </span>
          ) : (
            "Scan calendar now"
          )}
        </Button>

        <Button variant="outline" onClick={onAddManually}>
          Add manually
        </Button>
      </div>
    </div>
  );
}

function GapsSection({
  gaps,
  isLoading,
  error,
  failure,
  onRetry,
  busy,
  schedulingEmail,
  onSchedule,
}: {
  gaps: OneOnOneGap[];
  isLoading: boolean;
  error: string | null;
  /** PAC-83: the API failure behind `error`, for the e2e contract's api-error tags. */
  failure?: unknown;
  onRetry: () => void;
  busy: boolean;
  schedulingEmail: string | null;
  onSchedule: (email: string) => void;
}) {
  const overdue = gaps.filter((g) => g.days_overdue > 0);
  const [open, setOpen] = useState(overdue.length > 0);

  if (error && gaps.length === 0) {
    return <ErrorBanner message={error} failure={failure} onRetry={onRetry} busy={busy} />;
  }

  if (isLoading && gaps.length === 0) {
    return <div className="mb-4 h-14 animate-pulse rounded-xl border border-border bg-card" />;
  }

  if (gaps.length === 0) {
    return (
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-success/30 bg-success/5 px-4 py-3 text-sm text-[#2F8B70]">
        <CheckCircle2 className="h-4 w-4" />
        All 1:1s on track
      </div>
    );
  }


  return (
    <section
      className={
        "mb-4 overflow-hidden rounded-xl border " +
        (overdue.length > 0 ? "border-[#E9B949]/40 bg-[#E9B949]/8" : "border-border bg-card")
      }
    >
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-3 text-left">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AlertTriangle className="h-4 w-4 text-[#8A6A14]" />
          Upcoming 1:1 gaps
          <span className="rounded-full bg-background/60 px-1.5 py-0.5 text-[10px] text-foreground">{gaps.length}</span>
        </span>
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </button>
      {open && (
        <ul className="divide-y divide-border bg-card/60">
          {gaps.map((g) => (
            <li key={g.email} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-foreground">
                {initials(g.display_name)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground">{g.display_name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  Last 1:1: {g.last_one_on_one ? fmtDateShort(g.last_one_on_one) : "no 1:1 recorded"}
                </div>
              </div>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">{cadenceLabel(g.cadence)}</span>
              <span
                className={
                  "rounded-full px-2 py-0.5 text-[10px] font-medium " +
                  (g.days_overdue > 0
                    ? "bg-[#EF4444]/12 text-[#B91C1C]"
                    : g.days_overdue >= -7
                      ? "bg-[#E9B949]/15 text-[#8A6A14]"
                      : "bg-success/15 text-[#2F8B70]")
                }
              >
                {g.days_overdue > 0
                  ? `${g.days_overdue}d overdue`
                  : g.days_overdue === 0
                    ? "Due today"
                    : g.days_overdue >= -7
                      ? "Due this week"
                      : "On track"}
              </span>
              <Button
                size="sm"
                onClick={() => onSchedule(g.email)}
                disabled={schedulingEmail === g.email}
                className="bg-primary text-white hover:bg-primary/90"
              >
                {schedulingEmail === g.email ? "Opening…" : "Schedule"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MemberRow({
  member,
  analytics,
  analyticsLoading,
  analyticsFailed,
  expanded,
  onToggle,
  onCadenceChange,
  onRemove,
  onSchedule,
}: {
  member: TeamMember;
  analytics: MemberAnalytics | null;
  analyticsLoading: boolean;
  /** PAC-122 SF-085: the analytics read failed (its error is shown above the list). */
  analyticsFailed: boolean;
  expanded: boolean;
  onToggle: () => void;
  onCadenceChange: (c: Cadence, custom?: number) => void;
  onRemove: () => void;
  onSchedule: () => void;
}) {
  // PAC-129 (contract §9.8): a person added to the team without Paceday
  // access is read-only here: no cadence, no 1:1, no account signal.
  const added = member.source === "added";
  const overdue = computeDaysOverdue(member);
  const status = (() => {
    if (overdue == null) return { kind: "none" as const, label: "No cadence set" };
    if (overdue > 0) return { kind: "over" as const, label: "Overdue" };
    if (overdue >= -7) return { kind: "due" as const, label: "Due soon" };
    return { kind: "ok" as const, label: "On track" };
  })();

  const lastWeek = analytics?.weeks[analytics.weeks.length - 1];
  const prevWeek = analytics?.weeks[analytics.weeks.length - 2];
  const focusMin = lastWeek?.focus_minutes ?? 0;
  // PAC-122 SF-060: each week's own flag decides whether it was measured.
  const weekMeasured = lastWeek?.data_available === true;
  const trendPct =
    prevWeek?.data_available && prevWeek.focus_minutes > 0
      ? Math.round(((focusMin - prevWeek.focus_minutes) / prevWeek.focus_minutes) * 100)
      : 0;

  return (
    <li className="px-5 py-4" data-testid={`manager-member-row-${member.email}`}>
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex min-w-0 items-center gap-3 md:w-[30%]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground">
            {initials(member.display_name)}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-foreground">{member.display_name}</span>
              {/* PAC-130 (spec D-1, D-8): the server's flag means "visible on
                  Paceday" to the viewer, never "has an account"; the client
                  never infers it. */}
              {member.is_paceday_user && !added && (
                <PacedayBadge />
              )}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">{member.email}</div>
            {added ? (
              <div className="mt-0.5">
                <span
                  className="inline-block rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground"
                  data-testid="manager-added-label"
                >
                  {ADDED_PERSON_LABEL}
                </span>
              </div>
            ) : (
            <div className="mt-0.5">
              <span
                className={
                  "inline-block rounded px-1.5 py-0.5 text-[9px] font-medium " +
                  (member.source === "auto" ? "bg-muted text-muted-foreground" : "border border-primary/40 text-primary")
                }
              >
                {member.source === "auto"
                  ? "Auto-detected"
                  : member.source === "formal"
                    ? "Formal team member"
                    : "Added manually"}
              </span>
            </div>
            )}
          </div>
        </div>

        {added ? (
          <p className="min-w-0 text-[11px] text-muted-foreground md:w-[35%]" data-testid="manager-added-hint">
            {MANAGER_ADDED_HINT}
          </p>
        ) : (
        <div className="flex min-w-0 flex-col gap-1.5 md:w-[35%]">
          <div className="flex items-center gap-2">
            <label htmlFor={`cadence-${member.email}`} className="text-[11px] text-muted-foreground">
              1:1 cadence:
            </label>
            <select
              id={`cadence-${member.email}`}
              value={member.cadence}
              onChange={(e) => onCadenceChange(e.target.value as Cadence, member.custom_cadence_days)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              {CADENCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {member.cadence === "custom" && (
              <span className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  aria-label={`Days between 1:1s with ${member.display_name}`}
                  value={member.custom_cadence_days ?? 7}
                  onChange={(e) => onCadenceChange("custom", Number(e.target.value))}
                  className="h-8 w-14 rounded-md border border-input bg-background px-2 text-xs"
                />
                <span className="text-[11px] text-muted-foreground">days</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-muted-foreground">
              Last 1:1: {member.last_one_on_one ? fmtDateShort(member.last_one_on_one) : "no 1:1 recorded"}
            </span>
            <span
              className={
                "rounded-full px-2 py-0.5 text-[10px] font-medium " +
                (status.kind === "over"
                  ? "bg-[#EF4444]/12 text-[#B91C1C]"
                  : status.kind === "due"
                    ? "bg-[#E9B949]/15 text-[#8A6A14]"
                    : status.kind === "ok"
                      ? "bg-success/15 text-[#2F8B70]"
                      : "bg-muted text-muted-foreground")
              }
            >
              {status.label}
            </span>
          </div>
        </div>
        )}

        <div className="flex items-center justify-between gap-3 md:w-[35%] md:justify-end">
          <div className="text-right">
            {added ? (
              <p className="max-w-[16rem] text-[11px] text-muted-foreground" data-testid="manager-analytics-added-hint">
                {MANAGER_ANALYTICS_ADDED_HINT}
              </p>
            ) : analyticsFailed && !analytics ? (
              <div className="text-xs text-muted-foreground">Figures not loaded</div>
            ) : analyticsLoading && !analytics ? (
              <div className="h-7 w-20 animate-pulse rounded bg-muted" />
            ) : member.data_available && analytics && lastWeek && !weekMeasured ? (
              <div className="text-xs text-muted-foreground">Not measured this week</div>
            ) : member.data_available && analytics && weekMeasured ? (
              <>
                <div className="flex items-baseline justify-end gap-1.5">
                  <span className="text-2xl font-semibold text-primary" data-testid={`manager-member-focus-${member.email}`}>
                    {fmtMin(focusMin)}
                  </span>
                  <TrendArrow pct={trendPct} />
                </div>
                <div className="text-[10px] text-muted-foreground">focus this week</div>
              </>
            ) : (
              <div className="text-xs text-muted-foreground">Data unavailable</div>
            )}
          </div>

          <div className="flex items-center gap-1">
            {!added && (
              <button onClick={onSchedule} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" title="Schedule 1:1">
                <CalendarDays className="h-3.5 w-3.5" />
              </button>
            )}
            <button onClick={onRemove} className="rounded-full p-1.5 text-muted-foreground hover:bg-[#EF4444]/10 hover:text-[#EF4444]" title="Remove">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            {!added && (
              <button onClick={onToggle} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={expanded ? "Collapse" : "Expand"}>
                {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {expanded && analytics && !added && <InlineAnalytics data={analytics} />}
    </li>
  );
}

const PACEDAY_BADGE_MEANING = "Visible on Paceday: a Paceday member of one of your teams, or of your organisation";

/**
 * PAC-130 (spec D-1): "On Paceday" means visible on Paceday to the viewer.
 * The meaning is a focusable tooltip plus an sr-only description (the
 * CoverageBadge pattern), so keyboard, touch and screen-reader users get it.
 * The description sits beside the badge, so the badge's text stays "On Paceday".
 */
function PacedayBadge() {
  const id = useId();
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            aria-describedby={id}
            className="rounded bg-primary/12 px-1.5 py-0.5 text-[9px] font-semibold text-primary"
            data-testid="manager-paceday-badge"
          >
            On Paceday
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-xs">
          {PACEDAY_BADGE_MEANING}
        </TooltipContent>
      </Tooltip>
      <span id={id} className="sr-only">
        {PACEDAY_BADGE_MEANING}
      </span>
    </TooltipProvider>
  );
}

function TrendArrow({ pct }: { pct: number }) {
  if (pct > 5)
    return (
      <span className="inline-flex items-center text-[11px] font-medium text-[#22C55E]">
        <ArrowUpRight className="h-3.5 w-3.5" />
        {pct}%
      </span>
    );
  if (pct < -5)
    return (
      <span className="inline-flex items-center text-[11px] font-medium text-[#EF4444]">
        <ArrowDownRight className="h-3.5 w-3.5" />
        {pct}%
      </span>
    );
  return (
    <span className="inline-flex items-center text-[11px] text-muted-foreground">
      <Minus className="h-3 w-3" />
    </span>
  );
}

function InlineAnalytics({ data }: { data: MemberAnalytics }) {
  if (data.weeks.length === 0) return null;
  const maxMin = Math.max(...data.weeks.map((w) => w.meeting_minutes + w.focus_minutes + w.free_minutes), 1);

  return (
    <div className="mt-4 rounded-xl border border-border bg-background/60 p-4">
      {!data.is_paceday_user && (
        // PAC-130 (contract §5): exact text; it must never say or imply that
        // the person has no Paceday account.
        <p className="mb-2 text-[11px] italic text-muted-foreground" data-testid="manager-estimate-note">
          Meeting time estimated from your calendar. Focus time is shown only for Paceday members of your teams who share it.
        </p>
      )}
      <div className="flex h-32 items-end gap-1.5">
        {data.weeks.map((w) => {
          const totalH = (w.meeting_minutes + w.focus_minutes + w.free_minutes) / maxMin;
          const mtgH = w.meeting_minutes / maxMin;
          const focH = w.focus_minutes / maxMin;
          const freH = w.free_minutes / maxMin;
          return (
            <div
              key={w.week_start}
              className="group relative flex flex-1 flex-col-reverse"
              title={`Week of ${fmtDateShort(w.week_start)} — Focus: ${fmtMin(w.focus_minutes)}, Meetings: ${fmtMin(w.meeting_minutes)}`}
              style={{ height: `${totalH * 100}%` }}
            >
              <div style={{ height: `${(mtgH / totalH) * 100}%`, backgroundColor: "#E9B949" }} />
              <div style={{ height: `${(focH / totalH) * 100}%`, backgroundColor: "#5B7FFF" }} />
              <div style={{ height: `${(freH / totalH) * 100}%`, backgroundColor: "#EDEEE9" }} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// Add member + Create team dialogs
// ============================================================================

export function AddPersonDialog({
  open,
  teamId,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  teamId: string;
  onOpenChange: (v: boolean) => void;
  onAdded: () => void;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [cadence, setCadence] = useState<Cadence>("biweekly");
  const [customDays, setCustomDays] = useState(14);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameSource = useRef<"empty" | "auto" | "manual">("empty");

  const handleEmailChange = useCallback((value: string) => {
    setEmail(value);
    if (nameSource.current === "auto") {
      setName("");
      nameSource.current = "empty";
    }
  }, []);

  const handleContactResolved = useCallback((contact: Attendee) => {
    if (!contact.name || nameSource.current === "manual") return;
    setName(contact.name);
    nameSource.current = "auto";
  }, []);

  const reset = () => {
    setEmail("");
    setName("");
    setCadence("biweekly");
    setCustomDays(14);
    setNote(null);
    setError(null);
    nameSource.current = "empty";
  };

  const addMut = useMutation({
    mutationFn: () =>
      managerApi.remote.addMember({
        email: email.trim(),
        display_name: name.trim() || undefined,
        cadence,
        custom_cadence_days: cadence === "custom" ? customDays : undefined,
      }, teamId),
    // Form values are intentionally preserved on error.
    onError: (e) => {
      // PAC-122 SF-024: the person is added; only the re-read failed. Never a
      // retry that would add them again.
      if (isSavedButNotRead(e)) {
        onAdded();
        toast.success(`${name || email} added. The team list could not be refreshed yet.`);
        reset();
        onOpenChange(false);
        return;
      }
      setError(apiErrorMessage(e, effectOf("manager.addMember")));
    },
    onSuccess: ({ alreadyAuto }) => {
      onAdded();
      if (alreadyAuto) {
        setNote("This person is already in your team (auto-detected). Settings have been updated.");
        return;
      }
      toast.success(`${name || email} added to your team.`);
      reset();
      onOpenChange(false);
    },
  });

  const submit = () => {
    const invalid = validateMemberInput({
      email,
      cadence,
      custom_cadence_days: cadence === "custom" ? customDays : undefined,
    });
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    addMut.mutate();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="sm:max-w-md" onEscapeKeyDown={keepDialogOpenForOpenCombobox}>
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">Add a team member</DialogTitle>
          <DialogDescription>
            Add someone you have recurring 1:1s with. We will track their cadence and focus trends.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <label className="block text-xs font-medium text-foreground">
            Email <span className="text-[#EF4444]">*</span>
            <ContactEmailAutocomplete
              value={email}
              onValueChange={handleEmailChange}
              onContactResolved={handleContactResolved}
              inputClassName={inputCls + " mt-1"}
            />
          </label>
          <label className="block text-xs font-medium text-foreground">
            Display name <span className="text-muted-foreground">(optional)</span>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                const value = e.target.value;
                setName(value);
                nameSource.current = value.trim() ? "manual" : "empty";
              }}
              className={inputCls + " mt-1"}
              placeholder="Alex Carter"
            />
          </label>
          <label className="block text-xs font-medium text-foreground">
            1:1 cadence
            <select value={cadence} onChange={(e) => setCadence(e.target.value as Cadence)} className={inputCls + " mt-1"}>
              {CADENCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {cadence === "custom" && (
            <label className="block text-xs font-medium text-foreground">
              Every (days)
              <input type="number" min={1} value={customDays} onChange={(e) => setCustomDays(Number(e.target.value))} className={inputCls + " mt-1"} />
            </label>
          )}
          {note && <div className="rounded-lg bg-[#E9B949]/10 px-3 py-2 text-xs text-[#8A6A14]">{note}</div>}
          {error && (
            <div className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
              {error}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={addMut.isPending} className="bg-primary text-white hover:bg-primary/90">
            {addMut.isPending ? "Adding…" : "Add person"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type CreatedTeam = ReturnType<typeof teamsApi.list>[number];

interface CreateTeamResult {
  /** Null when the team was created but could not be read back (PAC-122 SF-024). */
  team: CreatedTeam | null;
  teamName: string;
  /** The server added the person (201 or 200). */
  added: string[];
  /** The server refused the add (a 4xx), or it was never sent. */
  rejected: { email: string; message: string }[];
  /** No usable answer (network, timeout, 5xx): the person may or may not have been added. */
  unknown: string[];
}

/** A definite refusal: a 4xx answer, or a check that stopped the request before it left. */
function addDefinitelyRefused(e: unknown): boolean {
  if (e instanceof TeamValidationError) return true;
  return isApiHttpError(e) && e.status >= 400 && e.status < 500 && !isAnswerLost(e) && !isBudgetExpired(e);
}

export function CreateTeamDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (t: CreatedTeam) => void;
}) {
  const qcCreate = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitees, setInvitees] = useState<string[]>([]);
  const [inviteError, setInviteError] = useState<string | null>(null);
  // Set only when some invites were refused or have an unknown outcome: the
  // team exists, and the dialog stays open to say which addresses.
  const [result, setResult] = useState<CreateTeamResult | null>(null);
  // Set synchronously on submit: a second Enter can arrive before the
  // mutation's pending state has rendered.
  const inFlight = useRef(false);

  const reset = () => {
    setName("");
    setError(null);
    setInviteEmail("");
    setInvitees([]);
    setInviteError(null);
    setResult(null);
  };

  const noopResolved = useCallback(() => {}, []);

  /** Adds the typed address to the list; returns the new list, or null if it is invalid. */
  const addInvitee = (): string[] | null => {
    const invalid = validateTeamEmail(inviteEmail);
    if (invalid) {
      setInviteError(invalid);
      return null;
    }
    const norm = inviteEmail.trim().toLowerCase();
    const next = invitees.includes(norm) ? invitees : [...invitees, norm];
    setInvitees(next);
    setInviteEmail("");
    setInviteError(null);
    return next;
  };

  const createMut = useMutation({
    mutationFn: async (emails: string[]): Promise<CreateTeamResult> => {
      // PAC-122 SF-024: a team created but not read back still carries its
      // id, so the people typed are still added to it.
      let team: CreatedTeam | null = null;
      let teamId: string;
      try {
        team = await teamsApi.remote.createTeam(name);
        teamId = team.id;
      } catch (e) {
        if (!isSavedButNotRead(e) || !e.savedId) throw e;
        teamId = e.savedId;
      }
      const out: CreateTeamResult = { team, teamName: team?.name ?? name.trim(), added: [], rejected: [], unknown: [] };
      // PAC-129 (AC-33): each person is ADDED (no invitation, no email), one
      // at a time, through the same path as the team's "Add to team".
      for (const email of emails) {
        try {
          await teamsApi.remote.addPerson(teamId, email);
          out.added.push(email);
        } catch (e) {
          if (addDefinitelyRefused(e)) {
            out.rejected.push({ email, message: apiErrorMessage(e, effectOf("teams.addPerson")) });
          } else {
            out.unknown.push(email);
          }
        }
      }
      return out;
    },
    onError: (e, emails) => {
      // PAC-122 SF-024: reached only when the create succeeded but the error
      // carries no team id (`savedId`); with an id, mutationFn already added
      // the people and answered a result. The dialog closes, so nothing can
      // create the team a second time; the people given were not added.
      if (isSavedButNotRead(e)) {
        const notAdded = emails.length;
        toast.info(
          `Team "${name.trim()}" was created, but it could not be loaded yet.` +
            (notAdded > 0
              ? ` ${notAdded === 1 ? "1 person was" : `${notAdded} people were`} not added: add them from the team once it appears.`
              : ""),
        );
        void qcCreate.invalidateQueries({ queryKey: ["formal-teams"] });
        reset();
        onOpenChange(false);
        return;
      }
      // Keep the typed name and invitees on error: the team was not created.
      setError(apiErrorMessage(e, effectOf("teams.createTeam")));
    },
    onSettled: () => {
      inFlight.current = false;
    },
    onSuccess: (r) => {
      if (!r.team) void qcCreate.invalidateQueries({ queryKey: ["formal-teams"] });
      if (r.rejected.length > 0 || r.unknown.length > 0) {
        setError(null);
        setResult(r);
        return;
      }
      const added = r.added.length > 0 ? ` ${r.added.length} added.` : "";
      if (r.team) toast.success(`Team "${r.team.name}" created.${added}`);
      else toast.info(`Team "${r.teamName}" was created, but it could not be loaded yet.${added}`);
      reset();
      onOpenChange(false);
      if (r.team) onCreated(r.team);
    },
  });
  const busy = createMut.isPending;

  const finish = () => {
    const team = result?.team;
    reset();
    onOpenChange(false);
    if (team) onCreated(team);
  };

  const submit = () => {
    if (inFlight.current) return;
    const invalid = validateTeamName(name);
    if (invalid) {
      setError(invalid);
      return;
    }
    // An address typed but not added yet is part of the request.
    let emails = invitees;
    if (inviteEmail.trim()) {
      const next = addInvitee();
      if (!next) return;
      emails = next;
    }
    setError(null);
    inFlight.current = true;
    createMut.mutate(emails);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // While the team is created and its people added, no close path (X,
        // Escape, outside click, Cancel) may drop the outcome.
        if (!o && (busy || inFlight.current)) return;
        if (!o && result) {
          finish();
          return;
        }
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="sm:max-w-md" closeDisabled={busy} onEscapeKeyDown={keepDialogOpenForOpenCombobox}>
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">Create a Paceday team</DialogTitle>
          <DialogDescription>
            Coordinate protected hours, find meeting times, and see team analytics together.
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="space-y-3" data-testid="create-team-add-result">
            <p className="text-sm text-foreground">
              Team &ldquo;{result.teamName}&rdquo; was created
              {result.team ? "" : ", but it could not be loaded yet"}. {result.added.length} added.
            </p>
            {/* Per address, honestly (contract §9.5): added, refused with the reason, or unknown. */}
            {result.added.length > 0 && (
              <ul className="space-y-1 text-xs text-foreground" aria-label="People added">
                {result.added.map((email) => (
                  <li key={email} data-testid="create-team-add-outcome">
                    <span className="font-medium">{email}</span>: added
                  </li>
                ))}
              </ul>
            )}
            {result.rejected.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
                {result.rejected.map((f) => (
                  <li key={f.email} data-testid="create-team-add-outcome">
                    <span className="font-medium">{f.email}</span>: refused: {f.message}
                  </li>
                ))}
              </ul>
            )}
            {result.unknown.length > 0 && (
              <div className="rounded-lg bg-muted px-3 py-2 text-xs text-foreground" data-testid="create-team-add-unknown">
                <ul className="space-y-1">
                  {result.unknown.map((email) => (
                    <li key={email} data-testid="create-team-add-outcome">
                      <span className="font-medium">{email}</span>: unknown
                    </li>
                  ))}
                </ul>
                <p className="mt-1">No answer came back for these; check the team page.</p>
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">
              You can add people again with Add to team on the team page.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs font-medium text-foreground">
              Team name <span className="text-[#EF4444]">*</span>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                className={inputCls + " mt-1"}
                placeholder="Platform team"
              />
            </label>
            <div className="text-xs font-medium text-foreground">
              Add people <span className="text-muted-foreground">(optional)</span>
              <div className="mt-1 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <ContactEmailAutocomplete
                    label="Add by email"
                    value={inviteEmail}
                    onValueChange={(v) => {
                      setInviteEmail(v);
                      setInviteError(null);
                    }}
                    onContactResolved={noopResolved}
                    exclude={invitees}
                    onSubmit={() => {
                      addInvitee();
                    }}
                    inputClassName={inputCls}
                  />
                </div>
                <Button type="button" variant="outline" onClick={() => addInvitee()} disabled={busy} className="h-10 shrink-0">
                  Add
                </Button>
              </div>
            </div>
            {inviteError && (
              <div className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
                {inviteError}
              </div>
            )}
            {invitees.length > 0 && (
              <ul aria-label="People to add" className="flex flex-wrap gap-1.5">
                {invitees.map((email) => (
                  <li
                    key={email}
                    className="inline-flex items-center gap-1 rounded-full bg-muted py-1 pl-2.5 pr-1 text-xs text-foreground"
                  >
                    {email}
                    <button
                      type="button"
                      aria-label={`Remove ${email}`}
                      disabled={busy}
                      onClick={() => setInvitees((list) => list.filter((x) => x !== email))}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error && (
              <div className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
                {error}
              </div>
            )}
            {(invitees.length > 0 || inviteEmail.trim()) && (
              <p className="text-[11px] text-muted-foreground" data-testid="create-team-add-notice">
                {ADD_TO_TEAM_NOTICE}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              You will be the team owner. People are added once the team is created, without Paceday access.
            </p>
          </div>
        )}
        <DialogFooter>
          {result ? (
            <Button onClick={finish} className="bg-primary text-white hover:bg-primary/90">
              Done
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={submit} disabled={busy} className="bg-primary text-white hover:bg-primary/90">
                {busy
                  ? "Creating…"
                  : invitees.length > 0 || inviteEmail.trim()
                    ? "Create and add"
                    : "Create team"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
