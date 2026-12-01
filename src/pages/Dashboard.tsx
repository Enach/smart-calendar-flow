import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react";
import { useLocation } from "react-router-dom";
import { schedulePrefill, schedulePrefillNotice } from "@/lib/schedulePrefill";

import { Navbar } from "@/components/Navbar";
import { NLPBar } from "@/components/NLPBar";
import { NLPConfirmModal } from "@/components/NLPConfirmModal";
import { ScheduleSuggestModal } from "@/components/ScheduleSuggestModal";
import { ConnectionStatus } from "@/components/ConnectionStatus";
import { TodayAgenda } from "@/components/TodayAgenda";
import { FocusStats } from "@/components/FocusStats";
import { QuickActions } from "@/components/QuickActions";
import { EventDrawer } from "@/components/EventDrawer";
import { ServerStatusBanner } from "@/components/ServerStatusBanner";
import { useAuth } from "@/contexts/useAuth";
import { QuickCreatePopover } from "@/components/QuickCreatePopover";
import { LoadingOverlay } from "@/components/ui/spinner";
import { InlineError } from "@/components/ui/inline-error";
import { useDebouncedFlag } from "@/hooks/useDebouncedFlag";

import { useSettings } from "@/hooks/useSettings";
import { useCalendarEvents } from "@/hooks/useCalendarEvents";
import { useCalendarConnect } from "@/hooks/useCalendarConnect";
import { api, apiErrorMessage } from "@/api/client";
import { toast } from "@/hooks/useToast";
import { focusRunNotice } from "@/business/focusRunNotice";
import type { AINotConfigured, CalendarEvent, ParseResult } from "@/api/types";
import { UI_LOCALE } from "@/lib/locale";
import { eventChipColors } from "@/lib/eventChip";
import { focusBlockKey } from "@/lib/localDate";
import { useTimeFormat } from "@/contexts/TimeFormatContext";
import { calendarSlotLabelFormat, formatTime } from "@/lib/timeFormat";
import { effectOf } from "@/api/effects";

type CalView = "timeGridDay" | "timeGridWeek" | "dayGridMonth";
const VIEW_STORAGE_KEY = "calendar.view";

function startOfWeek(d: Date) {
  const x = new Date(d);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  x.setHours(0, 0, 0, 0);
  return x;
}
function pad(n: number) {
  return n < 10 ? `0${n}` : `${n}`;
}
function dateOnly(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function loadInitialView(): CalView {
  if (typeof window === "undefined") return "timeGridWeek";
  const v = window.localStorage.getItem(VIEW_STORAGE_KEY);
  if (v === "timeGridDay" || v === "timeGridWeek" || v === "dayGridMonth") return v;
  return "timeGridWeek";
}

export default function Dashboard() {
  const tf = useTimeFormat();
  const calRef = useRef<FullCalendar | null>(null);
  const qc = useQueryClient();
  const { isDemo } = useAuth();

  /** Reminds the user that demo writes never reach a backend. */
  const demoWriteToast = useCallback(() => {
    if (isDemo) toast.info("Changes are local — connect the backend to save them.");
  }, [isDemo]);

  // Read prefill query params (?title=&attendees=&duration=) from links like
  // the Manager dashboard's "Schedule" buttons, and the attendees team Find a
  // time passes in navigation state (PAC-129 AC-36). We surface a toast and
  // prefill the NLP bar — the user confirms the suggested slot from there.
  const arrival = useLocation();
  const arrivalRef = useRef(arrival);
  useEffect(() => {
    const prefill = schedulePrefill(arrivalRef.current.search, arrivalRef.current.state);
    if (prefill) {
      setNlpInitial(prefill.text);
      toast.info(schedulePrefillNotice(prefill.source));
      window.history.replaceState({}, "", "/app");
    }
  }, []);


  const [view, setView] = useState<CalView>(() => loadInitialView());
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [titleLabel, setTitleLabel] = useState<string>("");
  const [rangeStart, setRangeStart] = useState<Date>(() => startOfWeek(new Date()));
  const [rangeEnd, setRangeEnd] = useState<Date>(() => {
    const d = startOfWeek(new Date());
    d.setDate(d.getDate() + 7);
    return d;
  });

  const weekISO = useMemo(() => dateOnly(startOfWeek(currentDate)), [currentDate]);

  const { data: settings, isLoading: settingsLoading } = useSettings();
  const {
    data: eventsRaw,
    isLoading: eventsLoading,
    isFetching: eventsFetching,
    isError: eventsError,
    error: eventsErrorObj,
    refetch: refetchEvents,
  } = useCalendarEvents(rangeStart.toISOString(), rangeEnd.toISOString());
  // A signed-in user with no calendar connected gets a 401 from the events
  // endpoint. That is a setup step, not an expired session: say so, and keep
  // the (empty) week on screen. Same query key as ConnectionStatus.
  const { data: authStatus } = useQuery({ queryKey: ["auth"], queryFn: () => api.authStatus() });
  const calendarNotConnected = !isDemo && authStatus?.connected === false;
  // PAC-71: the banner starts a connect (a signed-in POST), never a sign-in.
  const { connect: connectCalendar, connecting: connectingCalendar } = useCalendarConnect();
  const events = useMemo(() => (Array.isArray(eventsRaw) ? eventsRaw : []), [eventsRaw]);
  // Debounce the calendar overlay so very fast responses don't cause flicker.
  const showEventsOverlay = useDebouncedFlag(
    (eventsLoading || (eventsFetching && events.length === 0)) && !eventsError,
  );

  const [nlpInitial, setNlpInitial] = useState<string>("");
  const [nlpLoading, setNlpLoading] = useState(false);
  const [nlpError, setNlpError] = useState<string | null>(null);
  const [nlpFailure, setNlpFailure] = useState<unknown>(null);
  const [nlpNotConfigured, setNlpNotConfigured] = useState<AINotConfigured | null>(null);
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [popoverEvent, setPopoverEvent] = useState<CalendarEvent | null>(null);
  const [quickCreate, setQuickCreate] = useState<{
    anchor: { x: number; y: number };
    start: Date;
    end: Date;
  } | null>(null);
  const [quickCreateSaving, setQuickCreateSaving] = useState(false);
  const [showSuggest, setShowSuggest] = useState(false);

  // Persist view selection
  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {
      /* ignore */
    }
  }, [view]);

  const changeView = useCallback((next: CalView) => {
    setView(next);
    calRef.current?.getApi().changeView(next);
  }, []);

  // Keyboard shortcuts: d / w / m
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) return;
      }
      if (e.key === "d") changeView("timeGridDay");
      else if (e.key === "w") changeView("timeGridWeek");
      else if (e.key === "m") changeView("dayGridMonth");
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [changeView]);

  const handleNLP = useCallback(async (text: string) => {
    setNlpLoading(true);
    setNlpError(null);
    setNlpFailure(null);
    setNlpNotConfigured(null);
    try {
      const res = await api.nlpParse(text);
      if (res.not_configured) {
        // NEW-llm-bring-your-own AC-21: AI is off for this user; nothing was sent.
        setNlpNotConfigured(res.not_configured);
      } else if (res.intent === "schedule_meeting") {
        if (!res.suggested_slots?.length) {
          // PAC-133 AC-43: the parse answer's error, whatever set it (the model,
          // or the server's suggestion failure; the server keeps the model's
          // error first), replaces the generic "no slots" text.
          setNlpError(res.error || "No available slots found for that request.");
        } else {
          setParseResult(res);
        }
      } else if (res.intent === "schedule_focus") {
        toast.success("Scheduling focus time…");
        const run = await api.runFocus(weekISO);
        qc.invalidateQueries({ queryKey: ["events"] });
        qc.invalidateQueries({ queryKey: ["focusBlocks"] });
        // PAC-122 SF-050: what the run did, failed days included, never a
        // blanket "Focus time scheduled".
        const notice = focusRunNotice(run);
        toast[notice.kind](notice.message);
        demoWriteToast();
      } else {
        setNlpError(res.error || "Sorry, I couldn't understand that request.");
      }
    } catch (e) {
      setNlpFailure(e);
    } finally {
      setNlpLoading(false);
    }
  }, [qc, weekISO, demoWriteToast]);

  const handleConfirm = useCallback(async (slotIndex: number) => {
    if (!parseResult) return;
    setConfirming(true);
    try {
      const ev = await api.nlpConfirm(parseResult, slotIndex);
      toast.success(`Scheduled "${ev.title}"`);
      demoWriteToast();
      setParseResult(null);
      setNlpInitial("");
      qc.invalidateQueries({ queryKey: ["events"] });
    } catch (e) {
      toast.error(apiErrorMessage(e, effectOf("api.nlpConfirm")));
    } finally {
      setConfirming(false);
    }
  }, [parseResult, qc, demoWriteToast]);

  // Quick-create from a calendar selection
  const handleQuickCreateSave = useCallback(
    async (title: string, end: Date) => {
      if (!quickCreate) return;
      setQuickCreateSaving(true);
      try {
        const ev = await api.scheduleCreate({
          title,
          start: quickCreate.start.toISOString(),
          end: end.toISOString(),
          attendees: [],
        });
        toast.success(`Created "${ev.title}"`);
        demoWriteToast();
        qc.invalidateQueries({ queryKey: ["events"] });
        setQuickCreate(null);
      } catch (e) {
        toast.error(apiErrorMessage(e, effectOf("api.scheduleCreate")));
      } finally {
        setQuickCreateSaving(false);
      }
    },
    [quickCreate, qc, demoWriteToast],
  );

  const handleQuickCreateMore = useCallback(
    (title: string, end: Date) => {
      if (!quickCreate) return;
      const day = quickCreate.start.toLocaleDateString(UI_LOCALE, { weekday: "long" });
      const time = formatTime(quickCreate.start, tf);
      const durationMin = Math.max(
        15,
        Math.round((end.getTime() - quickCreate.start.getTime()) / 60000),
      );
      const subject = title.trim() || "meeting";
      setNlpInitial(`Schedule a ${durationMin} min ${subject} on ${day} at ${time}`);
      setQuickCreate(null);
    },
    [quickCreate],
  );

  // Drag-to-reschedule + resize-to-extend handlers
  const handleEventChange = useCallback(
    async (
      info: {
        event: { id: string; title: string; start: Date | null; end: Date | null; allDay?: boolean };
        revert: () => void;
      },
      kind: "drop" | "resize",
    ) => {
      const { event, revert } = info;
      if (!event.start || (!event.end && !event.allDay)) {
        revert();
        return;
      }
      // An all-day event is written back as bare local calendar dates with an
      // exclusive end, so it stays all-day (PAC-29, D-8, API-043). FullCalendar
      // gives local midnights; toISOString() would shift them a day east of UTC.
      const localDate = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      let start: string;
      let end: string;
      if (event.allDay) {
        const endDate = event.end ?? new Date(event.start.getFullYear(), event.start.getMonth(), event.start.getDate() + 1);
        start = localDate(event.start);
        end = localDate(endDate);
      } else {
        start = event.start.toISOString();
        end = (event.end as Date).toISOString();
      }
      try {
        await api.updateEvent(event.id, { start, end }, "none");
        qc.invalidateQueries({ queryKey: ["events"] });
        qc.invalidateQueries({ queryKey: ["focusBlocks"] });
        toast.success(
          kind === "drop"
            ? `Moved "${event.title}"`
            : `Resized "${event.title}"`,
        );
        demoWriteToast();
      } catch (e) {
        revert();
        toast.error(apiErrorMessage(e, effectOf("api.updateEvent")));
      }
    },
    [qc, demoWriteToast],
  );

  const fcEvents = useMemo(
    () =>
      events.map((e) => {
        const isFocus =
          e.is_focus_block ||
          (settings && e.title?.toLowerCase().includes((settings.focus_label || "focus").toLowerCase()));
        const isPersonal = !!e.is_personal_block || /personal time/i.test(e.title ?? "");
        const color = isFocus
          ? settings?.focus_color || e.color || "#7C3AED"
          : isPersonal
            ? "#6B7280"
            : e.color || "#3B82F6";
        const cleanTitle = (e.title ?? "").replace(/^(🎯|🏠)\s*/, "");
        const displayTitle = isFocus ? `🎯 ${cleanTitle}` : isPersonal ? `🏠 ${cleanTitle}` : cleanTitle;
        const durationMin =
          (new Date(e.end).getTime() - new Date(e.start).getTime()) / 60000;
        return {
          id: e.id,
          title: displayTitle,
          start: e.start,
          end: e.end,
          ...eventChipColors(color),
          editable: !isFocus && !isPersonal,
          extendedProps: {
            raw: e,
            isFocus,
            isPersonal,
            accent: color,
            durationMin,
            cleanTitle,
          },
        };
      }),
    [events, settings],
  );

  // The visible range read, and nothing in it. The e2e suite needs this state
  // distinguishable from "not loaded yet" (TESTIDS §4); FullCalendar renders
  // the same empty grid either way, so the marker is the only difference.
  // Announced to screen readers for the same reason a sighted user can tell:
  // the grid is blank on purpose.
  const calendarEmpty =
    !eventsLoading && !eventsError && !calendarNotConnected && fcEvents.length === 0;

  // Navigation helpers wired to FullCalendar's API so they work in any view
  const goPrev = () => calRef.current?.getApi().prev();
  const goNext = () => calRef.current?.getApi().next();
  const goToday = () => calRef.current?.getApi().today();

  // True only when "today" falls inside the currently visible range.
  const todayInRange = useMemo(() => {
    const now = new Date();
    return now >= rangeStart && now < rangeEnd;
  }, [rangeStart, rangeEnd]);

  return (
    <div className="min-h-screen bg-background">
      <ServerStatusBanner />
      <Navbar
        weekLabel={titleLabel}
        onPrevWeek={goPrev}
        onNextWeek={goNext}
        onToday={goToday}
        todayInRange={todayInRange}
      />

      <main className="mx-auto w-full max-w-[1600px] space-y-4 p-4 sm:p-6">
        <NLPBar
          initialValue={nlpInitial}
          loading={nlpLoading}
          error={nlpError}
          failure={nlpFailure}
          notConfigured={nlpNotConfigured}
          onSubmit={handleNLP}
        />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
          {/* Calendar */}
          <section className="overflow-hidden rounded-2xl border border-border bg-card">
            {/* Calendar toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 sm:px-5">
              <div className="flex items-center gap-3">
                <div
                  role="group"
                  aria-label="Calendar navigation"
                  className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5"
                >
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous"
                    title="Previous"
                    className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next"
                    title="Next"
                    className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                {!todayInRange && (
                  <button
                    type="button"
                    onClick={goToday}
                    title="Jump to today"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted"
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    Today
                  </button>
                )}
                <h2 className="font-serif text-xl leading-none tracking-tight text-foreground sm:text-[22px]">
                  {titleLabel || "Calendar"}
                </h2>
              </div>
              <div
                role="group"
                aria-label="Calendar view"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-1"
              >
                {([
                  { key: "timeGridDay", label: "Day", hint: "d" },
                  { key: "timeGridWeek", label: "Week", hint: "w" },
                  { key: "dayGridMonth", label: "Month", hint: "m" },
                ] as { key: CalView; label: string; hint: string }[]).map((opt) => {
                  const active = view === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => changeView(opt.key)}
                      aria-pressed={active}
                      title={`${opt.label} (${opt.hint})`}
                      className={
                        "rounded-md px-3 py-1 text-xs font-medium transition " +
                        (active
                          ? "bg-foreground text-background shadow-sm"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground")
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="relative p-3 sm:p-4">
            <LoadingOverlay
              show={showEventsOverlay}
              label="Loading events…"
            />
            {eventsError && events.length === 0 && !calendarNotConnected ? (
              <InlineError
                title="Couldn't load your calendar"
                message={apiErrorMessage(eventsErrorObj)}
                error={eventsErrorObj}
                effect="read"
                onRetry={() => refetchEvents()}
                retrying={eventsFetching}
                className="my-8"
              />
            ) : (
              <>
                {calendarNotConnected && (
                  <div className="mb-3 flex flex-col gap-3 rounded-lg border border-border bg-background/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-medium text-foreground">Connect your calendar to see your week</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Your meetings and focus blocks will appear here once it's connected.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void connectCalendar("google")}
                      disabled={connectingCalendar}
                      className="shrink-0 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
                    >
                      Connect calendar
                    </button>
                  </div>
                )}
                {calendarEmpty && (
                  <p data-testid="calendar-empty" role="status" className="sr-only">
                    Nothing on your calendar for this period.
                  </p>
                )}
                {eventsError && events.length > 0 && !calendarNotConnected && (
                  <InlineError
                    compact
                    title="Calendar may be out of date"
                    message={apiErrorMessage(eventsErrorObj)}
                    error={eventsErrorObj}
                    effect="read"
                    onRetry={() => refetchEvents()}
                    retrying={eventsFetching}
                    className="mb-3"
                  />
                )}
                <FullCalendar
                  ref={calRef}
                  plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
                  initialView={view}
                  initialDate={currentDate}
                  headerToolbar={false}
                  firstDay={1}
                  allDaySlot={false}
                  nowIndicator
                  slotDuration="00:30:00"
                  slotMinTime="07:00:00"
                  slotMaxTime="21:00:00"
                  slotLabelFormat={calendarSlotLabelFormat(tf)}
                  expandRows
                  height="auto"
                  contentHeight={680}
                  slotEventOverlap={false}
                  eventMinHeight={22}
                  eventShortHeight={30}
                  eventContent={(arg) => {
                    const ext = arg.event.extendedProps as {
                      durationMin?: number;
                      cleanTitle?: string;
                      isFocus?: boolean;
                      isPersonal?: boolean;
                    };
                    const isShort = (ext.durationMin ?? 60) <= 30;
                    const startStr = arg.event.start
                      ? formatTime(arg.event.start, tf)
                      : "";
                    // FullCalendar gives an event no role and no id of its own
                    // in the DOM, so the e2e suite had to find events by their
                    // title text — which the 🎯/🏠 prefixes decorate (TESTIDS
                    // §4). The focus id is nested inside the event id rather
                    // than replacing it, so an event is addressable both ways.
                    return (
                      <div className="pd-event" data-testid={`calendar-event-${arg.event.id}`}>
                        <div
                          className="pd-event-title"
                          title={arg.event.title}
                          data-testid={
                            ext.isFocus && arg.event.start
                              ? `focus-block-${focusBlockKey(arg.event.start)}`
                              : undefined
                          }
                        >
                          {arg.event.title}
                        </div>
                        {!isShort && (
                          <div className="pd-event-time">{startStr}</div>
                        )}
                      </div>
                    );
                  }}
                  eventDidMount={(info) => {
                    // Native browser tooltip — guarantees full title is always reachable.
                    info.el.setAttribute("title", info.event.title);
                  }}
                  views={{
                    timeGridDay: {
                      titleFormat: { weekday: "long", month: "long", day: "numeric", year: "numeric" },
                    },
                    timeGridWeek: {},
                    dayGridMonth: {
                      dayMaxEvents: 3,
                      moreLinkClick: "day",
                    },
                  }}
                  businessHours={
                    settings
                      ? {
                          daysOfWeek: [1, 2, 3, 4, 5],
                          startTime: settings.work_start,
                          endTime: settings.work_end,
                        }
                      : undefined
                  }
                  events={fcEvents}
                  editable
                  eventStartEditable
                  eventDurationEditable
                  eventResizableFromStart
                  dragRevertDuration={150}
                  snapDuration="00:15:00"
                  eventDrop={(arg) => handleEventChange(arg, "drop")}
                  eventResize={(arg) => handleEventChange(arg, "resize")}
                  selectable
                  selectMirror
                  select={(arg) => {
                    const j = arg.jsEvent;
                    const anchor = j
                      ? { x: j.clientX, y: j.clientY }
                      : { x: window.innerWidth / 2, y: window.innerHeight / 3 };
                    setQuickCreate({ anchor, start: arg.start, end: arg.end });
                    arg.view.calendar.unselect();
                  }}
                  eventClick={(arg) => {
                    const raw = arg.event.extendedProps.raw as CalendarEvent | undefined;
                    if (raw) setPopoverEvent(raw);
                  }}
                  datesSet={(arg) => {
                    setRangeStart(arg.start);
                    setRangeEnd(arg.end);
                    setCurrentDate(arg.view.currentStart);
                    setTitleLabel(arg.view.title);
                    const t = arg.view.type as CalView;
                    if (t === "timeGridDay" || t === "timeGridWeek" || t === "dayGridMonth") {
                      if (t !== view) setView(t);
                    }
                  }}
                />
              </>
            )}
            </div>
          </section>

          {/* Sidebar */}
          <aside className="space-y-4">
            <ConnectionStatus />
            <TodayAgenda
              events={events}
              loading={eventsLoading}
              error={eventsError && !calendarNotConnected}
              notConnected={calendarNotConnected}
              errorMessage={apiErrorMessage(eventsErrorObj)}
              failure={eventsErrorObj}
              onRetry={() => refetchEvents()}
              retrying={eventsFetching}
              todayShown={todayInRange}
              onGoToday={goToday}
            />
            {settings && (
              <FocusStats
                weekISO={weekISO}
                dailyTargetMinutes={settings.focus_daily_target_minutes}
                focusColor={settings.focus_color}
              />
            )}
            <QuickActions weekISO={weekISO} onScheduleMeeting={() => setShowSuggest(true)} />
          </aside>
        </div>
      </main>

      {parseResult && (
        <NLPConfirmModal
          parseResult={parseResult}
          loading={confirming}
          onClose={() => setParseResult(null)}
          onConfirm={handleConfirm}
        />
      )}
      {popoverEvent && (
        <EventDrawer
          event={popoverEvent}
          events={events}
          // PAC-122 SF-057: no invented working hours when settings failed.
          workStart={settings?.work_start}
          workEnd={settings?.work_end}
          hoursLoading={settingsLoading}
          onClose={() => setPopoverEvent(null)}
        />
      )}
      {quickCreate && (
        <QuickCreatePopover
          anchor={quickCreate.anchor}
          start={quickCreate.start}
          end={quickCreate.end}
          saving={quickCreateSaving}
          onClose={() => !quickCreateSaving && setQuickCreate(null)}
          onSave={handleQuickCreateSave}
          onMoreOptions={handleQuickCreateMore}
        />
      )}
      {showSuggest && (
        <ScheduleSuggestModal
          defaultRangeStart={rangeStart.toISOString()}
          defaultRangeEnd={rangeEnd.toISOString()}
          onClose={() => setShowSuggest(false)}
        />
      )}
    </div>
  );
}
