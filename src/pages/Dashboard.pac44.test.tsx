/**
 * PAC-44 — the dashboard calendar's stable e2e hooks
 * (`e2e/TESTIDS-REQUIRED.md` §4).
 *
 * FullCalendar gives an event no role and no id in the DOM, so
 * `tests/calendar.spec.ts` (AC-16), `tests/focus-time.spec.ts` (AC-18) and
 * `tests/seam.spec.ts` (AC-11) had to find events by their title text — which
 * the dashboard decorates with "🎯 " and "🏠 ".
 *
 * FullCalendar does not render in jsdom, so the real component is replaced by
 * one that calls `eventContent` for each event it is given, exactly as it
 * would: the render prop is what carries the ids. The ids are a contract with
 * the e2e suite, so each is asserted as a literal.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

type FcEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  extendedProps: Record<string, unknown>;
};
type FcProps = {
  events?: FcEvent[];
  eventContent?: (arg: { event: { id: string; title: string; start: Date | null; extendedProps: unknown } }) => ReactNode;
};

/**
 * A stand-in for FullCalendar that renders what `eventContent` returns for
 * each event, the way the real component does inside its own event harness.
 */
vi.mock("@fullcalendar/react", () => ({
  default: (props: FcProps) => (
    <div data-testid="fake-fullcalendar">
      {(props.events ?? []).map((e) => (
        <div key={e.id}>
          {props.eventContent?.({
            event: { id: e.id, title: e.title, start: new Date(e.start), extendedProps: e.extendedProps },
          })}
        </div>
      ))}
    </div>
  ),
}));

vi.mock("@/components/Navbar", () => ({ Navbar: () => null }));
vi.mock("@/components/NLPBar", () => ({ NLPBar: () => null }));
vi.mock("@/components/ScheduleSuggestModal", () => ({ ScheduleSuggestModal: () => null }));
vi.mock("@/components/ConnectionStatus", () => ({ ConnectionStatus: () => null }));
vi.mock("@/components/TodayAgenda", () => ({ TodayAgenda: () => null }));
vi.mock("@/components/FocusStats", () => ({ FocusStats: () => null }));
vi.mock("@/components/EventDrawer", () => ({ EventDrawer: () => null }));
vi.mock("@/components/ServerStatusBanner", () => ({ ServerStatusBanner: () => null }));
vi.mock("@/components/QuickCreatePopover", () => ({ QuickCreatePopover: () => null }));
vi.mock("@/contexts/useAuth", () => ({ useAuth: () => ({ isDemo: false }) }));
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({ data: { focus_label: "Focus Time", focus_color: "#7C3AED" }, isLoading: false }),
}));

import Dashboard from "./Dashboard";

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** A local wall clock, so the expected `focus-block-<date>-<HH:MM>` is the grid's. */
function localISO(y: number, m: number, d: number, hh: number, mm: number) {
  return new Date(y, m - 1, d, hh, mm).toISOString();
}

const MEETING = {
  id: "ev-meeting",
  title: "Weekly sync",
  start: localISO(2026, 11, 24, 10, 0),
  end: localISO(2026, 11, 24, 10, 30),
};
const FOCUS = {
  id: "ev-focus",
  title: "Focus Time",
  start: localISO(2026, 11, 24, 14, 15),
  end: localISO(2026, 11, 24, 15, 15),
  is_focus_block: true,
};

function server(events: unknown[], { connected = true, eventsStatus = 200 } = {}) {
  fetchMock.mockImplementation(async (u) => {
    const path = new URL(String(u), window.location.origin).pathname;
    if (path === "/api/auth/status") return json({ connected, provider: "google" });
    if (path === "/api/calendar/events") {
      return eventsStatus === 200
        ? json(events)
        : new Response(JSON.stringify({ error: "boom" }), { status: eventsStatus });
    }
    return json([]);
  });
}

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PAC-44 dashboard calendar test ids", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => vi.unstubAllGlobals());

  it("calendar-event-<id>: every event carries the server's own id", async () => {
    server([MEETING, FOCUS]);
    renderPage();

    const meeting = await screen.findByTestId("calendar-event-ev-meeting");
    const focus = screen.getByTestId("calendar-event-ev-focus");
    // The interpolated id is the event's, and the title text — the selector
    // this replaces — still carries the 🎯 decoration that broke it.
    expect(meeting).toHaveTextContent("Weekly sync");
    expect(focus).toHaveTextContent("🎯 Focus Time");
    expect(screen.queryByTestId("calendar-event-undefined")).not.toBeInTheDocument();
  });

  it("focus-block-<date>-<HH:MM>: on the focus block only, with its own start", async () => {
    server([MEETING, FOCUS]);
    renderPage();

    const expected = `focus-block-2026-11-24-14:15`;
    const block = await screen.findByTestId(expected);
    // Nested inside the event id, so a focus block is addressable both ways.
    expect(screen.getByTestId("calendar-event-ev-focus")).toContainElement(block);
    // A meeting is not a focus block.
    expect(within(screen.getByTestId("calendar-event-ev-meeting")).queryByTestId(/^focus-block-/)).toBeNull();
    expect(screen.queryByTestId("focus-block-2026-11-24-10:00")).not.toBeInTheDocument();
  });

  it("calendar-empty: marks a read week with nothing in it", async () => {
    server([]);
    renderPage();

    const empty = await screen.findByTestId("calendar-empty");
    expect(empty).toHaveAttribute("role", "status");
    expect(empty).toHaveTextContent(/nothing on your calendar/i);
  });

  it("calendar-empty: absent when the week has events", async () => {
    server([MEETING]);
    renderPage();

    await screen.findByTestId("calendar-event-ev-meeting");
    expect(screen.queryByTestId("calendar-empty")).not.toBeInTheDocument();
  });

  it("calendar-empty: absent when the read failed — the whole point of the id", async () => {
    server([], { eventsStatus: 500 });
    renderPage();

    // PAC-83: a failed read is an error, never an empty week.
    await waitFor(() => expect(screen.getByText(/couldn't load your calendar/i)).toBeInTheDocument());
    expect(screen.queryByTestId("calendar-empty")).not.toBeInTheDocument();
  });

  it("calendar-empty: absent when no calendar is connected", async () => {
    server([], { connected: false });
    renderPage();

    await waitFor(() => expect(screen.getByText(/connect your calendar to see your week/i)).toBeInTheDocument());
    expect(screen.queryByTestId("calendar-empty")).not.toBeInTheDocument();
  });
});
