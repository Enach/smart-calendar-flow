/**
 * PAC-44 — the booking page's stable e2e hooks (`e2e/TESTIDS-REQUIRED.md` §1).
 *
 * The ids are a contract with the suite in `Enach/clockwise-like`: their exact
 * spelling is asserted here as a literal, never built from the same helper the
 * page uses, so a rename shows up as a failing test rather than as a silently
 * renamed selector.
 *
 * The parameterised ones (`booking-day-<YYYY-MM-DD>`, `booking-slot-<HH:MM>`)
 * are checked for the value they interpolate, against a day found by its own
 * accessible name and a time read from the fake server's answer — not against
 * the page's own formatting.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { dayButton, dayButtons, findPageTitle, queryTimeButtons } from "@/test/bookingPage";
import PublicBooking from "./PublicBooking";
import { ApiHttpError, ApiRateLimitedError } from "@/api/client";
import { schedulingLinksApi, type PublicSlotsAnswer, type PublicSlotsParams } from "@/api/schedulingLinks";
import type { BookingConfirmation, PublicLinkInfo } from "@/api/types";

const SLUG = "intro";
/** Fixed "now", so the offered days below are always in the future. */
const NOW = "2030-03-01T09:00:00Z";

const TOKYO_LINK: PublicLinkInfo = {
  slug: SLUG,
  title: "Intro call",
  durations: [30],
  hosts: [{ email: "host@co.com", name: "Host" }],
  min_notice_minutes: 0,
  usage_type: "reusable",
  coverage: { total: 1, checked: 1 },
  // Asia/Tokyo is UTC+09:00 all year: the slots below land on a known wall
  // clock, and on the afternoon side of noon, so 12/24-hour differ.
  time_zone: "Asia/Tokyo",
  booking_horizon_days: 60,
};

/** 2030-03-05 in Tokyo: 13:30 and 17:00 local (04:30 and 08:00 UTC). */
const DAY = "2030-03-05";
const SLOTS = [
  { start: "2030-03-05T04:30:00Z", end: "2030-03-05T05:00:00Z", wall: "13:30" },
  { start: "2030-03-05T08:00:00Z", end: "2030-03-05T08:30:00Z", wall: "17:00" },
];

const booked: BookingConfirmation = {
  id: "b1",
  link_slug: SLUG,
  title: "Intro call",
  start: SLOTS[0]!.start,
  end: SLOTS[0]!.end,
  duration_minutes: 30,
  hosts: [{ email: "host@co.com", name: "Host" }],
  booker_name: "Booker",
  booker_email: "booker@co.com",
};

/**
 * A server that offers exactly `DAY`, with `slots` on it. `slots: []` is the
 * "the day has no times" answer, which is what `booking-slot-list` has to be
 * distinguishable from "not loaded yet".
 */
function serve(slots: typeof SLOTS | [] = SLOTS) {
  const calls: PublicSlotsParams[] = [];
  vi.spyOn(schedulingLinksApi, "getPublicLink").mockResolvedValue(TOKYO_LINK);
  vi.spyOn(schedulingLinksApi, "getPublicSlots").mockImplementation(async (_slug, p): Promise<PublicSlotsAnswer> => {
    calls.push(p);
    const base = {
      time_zone: "Asia/Tokyo",
      display_time_zone: p.displayTimeZone || "Asia/Tokyo",
      range_from: p.date ?? p.from,
      range_to: p.date ?? p.to,
    };
    if (p.date) {
      return { ...base, available_dates: [], slots: slots.map(({ start, end }) => ({ start, end })) };
    }
    return { ...base, slots: [], available_dates: [DAY] };
  });
  return calls;
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/book/${SLUG}`]}>
        <Routes>
          <Route path="/book/:slug" element={<PublicBooking />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The grid's button for `key`, found by its own accessible name (never by its test id). */
function dayCellByName(key: string): HTMLElement {
  const [y, m, d] = key.split("-").map(Number);
  const month = new Date(Date.UTC(y!, m! - 1, d!)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return dayButton(new RegExp(`${month} ${d}(st|nd|rd|th)?,? ${y}`));
}

async function openDay() {
  await findPageTitle("Intro call");
  const cell = await waitFor(() => {
    const c = dayCellByName(DAY);
    expect(c).not.toBeDisabled();
    return c;
  });
  fireEvent.click(cell);
  return cell;
}

describe("PAC-44 booking page test ids", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("booking-day-<YYYY-MM-DD>: every day of the grid carries its own date key", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve();
    renderPage();
    await findPageTitle("Intro call");

    const days = dayButtons();
    expect(days.length).toBeGreaterThanOrEqual(28);
    for (const day of days) {
      expect(day.getAttribute("data-testid")).toMatch(/^booking-day-\d{4}-\d{2}-\d{2}$/);
    }
    // Unique: the suite addresses one day by one id.
    const ids = days.map((d) => d.getAttribute("data-testid"));
    expect(new Set(ids).size).toBe(ids.length);

    // The id's date is the day the cell actually is, read from its name.
    expect(dayCellByName(DAY)).toHaveAttribute("data-testid", `booking-day-${DAY}`);
    expect(dayCellByName("2030-03-12")).toHaveAttribute("data-testid", "booking-day-2030-03-12");
  });

  it("booking-day-<...>: the day picked by its id is the day the page asks the server for", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    const calls = serve();
    renderPage();
    await findPageTitle("Intro call");
    const cell = await waitFor(() => {
      const c = screen.getByTestId(`booking-day-${DAY}`);
      expect(c).not.toBeDisabled();
      return c;
    });
    fireEvent.click(cell);

    await waitFor(() => expect(calls.some((c) => c.date === DAY)).toBe(true));
  });

  it("the grid keeps its month navigation when the page supplies its own day button", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve();
    renderPage();
    await findPageTitle("Intro call");

    // Merging `components` must not drop the shared Calendar's Chevron.
    expect(screen.getByRole("button", { name: /previous month/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /next month/i })).toBeInTheDocument();
  });

  it("booking-slot-<HH:MM>: each slot carries its 24-hour wall clock in the displayed zone", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve();
    renderPage();
    await openDay();

    await waitFor(() => expect(queryTimeButtons(/, \d{1,2}:\d{2}\s[AP]M, /).length).toBe(SLOTS.length));
    for (const slot of SLOTS) {
      const button = screen.getByTestId(`booking-slot-${slot.wall}`);
      expect(button.tagName).toBe("BUTTON");
      // 17:00, not the shown "5:00 PM": the id is locale- and 12/24-independent.
      expect(button.textContent).not.toContain(slot.wall.replace(/^0/, ""));
    }
    expect(screen.getByTestId("booking-slot-17:00").textContent).toMatch(/5:00/);
  });

  it("booking-slot-list: marks the loaded answer when the day has times", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve();
    renderPage();
    await openDay();

    const list = await screen.findByTestId("booking-slot-list");
    expect(list).toContainElement(screen.getByTestId("booking-slot-13:30"));
    expect(list).toContainElement(screen.getByTestId("booking-slot-17:00"));
  });

  it("booking-slot-list: marks the loaded answer when the day has no times", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve([]);
    renderPage();
    await openDay();

    const list = await screen.findByTestId("booking-slot-list");
    expect(list.textContent).toMatch(/no time available/i);
    expect(screen.queryByTestId("booking-slot-13:30")).not.toBeInTheDocument();
  });

  it("booking-slot-list: absent before the day's answer arrives", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    vi.spyOn(schedulingLinksApi, "getPublicLink").mockResolvedValue(TOKYO_LINK);
    vi.spyOn(schedulingLinksApi, "getPublicSlots").mockImplementation(async (_slug, p): Promise<PublicSlotsAnswer> => {
      const base = {
        time_zone: "Asia/Tokyo",
        display_time_zone: "Asia/Tokyo",
        range_from: p.date ?? p.from,
        range_to: p.date ?? p.to,
      };
      // The day read never answers: the "finding times" state.
      if (p.date) return await new Promise<PublicSlotsAnswer>(() => {});
      return { ...base, slots: [], available_dates: [DAY] };
    });
    renderPage();
    await openDay();

    await screen.findByText(/finding times/i);
    expect(screen.queryByTestId("booking-slot-list")).not.toBeInTheDocument();
  });

  it("booking-confirmation: on the confirmation card, not on the copy", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve();
    vi.spyOn(schedulingLinksApi, "bookSlot").mockResolvedValue(booked);
    renderPage();
    await openDay();
    fireEvent.click(await screen.findByTestId("booking-slot-13:30"));

    fireEvent.change(await screen.findByLabelText("Name", { exact: true }), { target: { value: "Booker" } });
    fireEvent.change(screen.getByLabelText("Email", { exact: true }), { target: { value: "booker@co.com" } });
    fireEvent.click(screen.getByRole("button", { name: /confirm booking/i }));

    const card = await screen.findByTestId("booking-confirmation");
    // The success assertion no longer needs the copy "You are confirmed!".
    expect(card).toContainElement(screen.getByRole("heading", { name: /you are confirmed/i }));
    expect(screen.queryByTestId("booking-error")).not.toBeInTheDocument();
  });

  it("booking-error: carries the refusal of a 409, with no confirmation", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve();
    vi.spyOn(schedulingLinksApi, "bookSlot").mockRejectedValue(
      new ApiHttpError(409, { error: "slot is no longer available" }),
    );
    renderPage();
    await openDay();
    fireEvent.click(await screen.findByTestId("booking-slot-13:30"));

    fireEvent.change(await screen.findByLabelText("Name", { exact: true }), { target: { value: "Booker" } });
    fireEvent.change(screen.getByLabelText("Email", { exact: true }), { target: { value: "booker@co.com" } });
    fireEvent.click(screen.getByRole("button", { name: /confirm booking/i }));

    // A 409 sends the booker back to the slots, so the id has to be there too.
    const error = await screen.findByTestId("booking-error");
    expect(error).toHaveAttribute("role", "alert");
    expect(error.textContent).toMatch(/slot is no longer available/i);
    expect(screen.queryByTestId("booking-confirmation")).not.toBeInTheDocument();
  });

  it("booking-error: the details step's copy carries a refusal that keeps the chosen slot", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    serve();
    // A 429 refused before anything was written: the slot and the typed
    // details stay, so the message is shown on the details step — the other
    // of the two mutually exclusive `booking-error` elements.
    vi.spyOn(schedulingLinksApi, "bookSlot").mockRejectedValue(
      new ApiRateLimitedError({ error: "rate limit exceeded" }, "0"),
    );
    renderPage();
    await openDay();
    fireEvent.click(await screen.findByTestId("booking-slot-13:30"));

    fireEvent.change(await screen.findByLabelText("Name", { exact: true }), { target: { value: "Booker" } });
    fireEvent.change(screen.getByLabelText("Email", { exact: true }), { target: { value: "booker@co.com" } });
    fireEvent.click(screen.getByRole("button", { name: /confirm booking/i }));

    // One element at a time: the two copies of this message live in branches
    // that never render together.
    const error = await screen.findByTestId("booking-error");
    expect(error).toHaveAttribute("role", "alert");
    expect(screen.getAllByTestId("booking-error")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /confirm booking/i })).toBeInTheDocument();
  });
});
