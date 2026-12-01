/**
 * PAC-44 — the Links page and its create drawer (`e2e/TESTIDS-REQUIRED.md` §2
 * and §8).
 *
 * §2 is marked resolved in that file (since smart-calendar-flow#91 every input
 * has a real `<label htmlFor>` and every toggle `aria-pressed`, so the suite
 * runs on roles there). The ids are added anyway, as PAC-44 asks: they cost
 * nothing, and the role-based selectors keep working beside them — which this
 * file pins, so the "acceptable alternative" is not quietly lost.
 *
 * The ids are a contract with the e2e suite: each is asserted as a literal.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/components/Navbar", () => ({ Navbar: () => null }));

import LinksPage from "./Links";
import { jsonResponse, requestPath } from "@/test/pac40Fixtures";

const fetchMock = vi.fn<typeof fetch>();

const LIVE = {
  id: "5b0f7a52-8c1e-4d7a-9a51-3f0e2b6c4d10",
  owner_id: "u1",
  slug: "intro-call",
  title: "Intro call",
  duration_options: [30],
  days_of_week: [1, 2, 3],
  window_start_time: "09:00",
  window_end_time: "17:00",
  buffer_before: 0,
  buffer_after: 0,
  min_notice_minutes: 0,
  usage_type: "reusable",
  uses_count: 1,
  active: true,
  hosts: [{ user_id: "u1", email: "owner@co.com", is_owner: true, status: "accepted" }],
  created_at: "2026-01-01T00:00:00Z",
  is_owner: true,
};

/** A server with `owned` links and nothing else of interest. */
function server(owned: unknown[] = [LIVE]) {
  fetchMock.mockImplementation(async (input, init) => {
    const path = requestPath(input);
    const method = init?.method ?? "GET";
    if (path === "/api/scheduling-links/archive") {
      return jsonResponse({ links: [], booker_erasure: { enabled: false, retention_days: 90 } });
    }
    if (path === "/api/scheduling-links/" && method === "GET") return jsonResponse({ owned, shared: [] });
    if (path === "/api/scheduling-links/host-invites") return jsonResponse([]);
    if (path === "/api/auth/me") return jsonResponse({ id: "u1", email: "owner@co.com", name: "Owner" });
    if (path === "/api/conference/providers") return jsonResponse({ providers: [] });
    if (path === "/api/contacts/team") return jsonResponse([]);
    return jsonResponse({ error: "unexpected" }, 500);
  });
}

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/app/links"]}>
        <LinksPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Opens the create drawer through its own test id. */
async function openCreateDrawer() {
  fireEvent.click(await screen.findByTestId("link-create-open"));
  return screen.findByRole("dialog");
}

describe("PAC-44 Links page test ids", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => vi.unstubAllGlobals());

  it("link-create-open: opens the create drawer, and is there with no link at all", async () => {
    server([]);
    renderPage();

    const open = await screen.findByTestId("link-create-open");
    expect(open).toHaveAccessibleName(/new link/i);
    fireEvent.click(open);
    expect(await screen.findByRole("heading", { name: /new scheduling link/i })).toBeInTheDocument();
  });

  it("link-public-url: each row's own copyable public URL, scoped by link-row-<slug>", async () => {
    // Two links, so the row id has to carry each one's own slug (§8) and the
    // URL inside it has to be that row's, not the first row's.
    const other = { ...LIVE, id: "other-id", slug: "deep-dive", title: "Deep dive" };
    server([LIVE, other]);
    renderPage();

    const intro = await screen.findByTestId("link-row-intro-call");
    const deep = screen.getByTestId("link-row-deep-dive");
    expect(intro).not.toBe(deep);
    expect(within(intro).getByTestId("link-public-url").textContent).toContain("intro-call");
    expect(within(deep).getByTestId("link-public-url").textContent).toContain("deep-dive");
    expect(within(intro).getByTestId("link-public-url").textContent).not.toContain("deep-dive");
  });

  it("link-title-input, link-window-start, link-window-end: the create form's fields", async () => {
    server();
    renderPage();
    const drawer = await openCreateDrawer();

    const title = within(drawer).getByTestId("link-title-input");
    const start = within(drawer).getByTestId("link-window-start");
    const end = within(drawer).getByTestId("link-window-end");

    // The same elements the labels reach: the §2 "acceptable alternative" stands.
    expect(title).toBe(within(drawer).getByLabelText("Title"));
    expect(start).toBe(within(drawer).getByLabelText("Start"));
    expect(end).toBe(within(drawer).getByLabelText("End"));

    fireEvent.change(title, { target: { value: "Coffee chat" } });
    expect(title).toHaveValue("Coffee chat");
    expect(start).toHaveAttribute("type", "time");
    expect(end).toHaveAttribute("type", "time");
  });

  it("link-duration-<minutes>: one id per duration toggle, carrying its own minutes", async () => {
    server();
    renderPage();
    const drawer = await openCreateDrawer();

    for (const minutes of [15, 30, 45, 60]) {
      const toggle = within(drawer).getByTestId(`link-duration-${minutes}`);
      // The interpolated value is this toggle's own minutes, not a neighbour's.
      expect(toggle).toHaveTextContent(`${minutes} min`);
      expect(toggle).toHaveAttribute("aria-pressed");
    }
    // 30 is the default; pressing another toggle flips that toggle's state.
    expect(within(drawer).getByTestId("link-duration-30")).toHaveAttribute("aria-pressed", "true");
    expect(within(drawer).getByTestId("link-duration-45")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(drawer).getByTestId("link-duration-45"));
    expect(within(drawer).getByTestId("link-duration-45")).toHaveAttribute("aria-pressed", "true");
  });

  it("link-usage-type-<type>: one id per usage-type toggle, carrying its own type", async () => {
    server();
    renderPage();
    const drawer = await openCreateDrawer();

    expect(within(drawer).getByTestId("link-usage-type-reusable")).toHaveAttribute("aria-pressed", "true");
    for (const type of ["single_use", "recurring"] as const) {
      const toggle = within(drawer).getByTestId(`link-usage-type-${type}`);
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(toggle);
      expect(within(drawer).getByTestId(`link-usage-type-${type}`)).toHaveAttribute("aria-pressed", "true");
      expect(within(drawer).getByTestId("link-usage-type-reusable")).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("link-create-submit: sends the create the suite filled in through the ids", async () => {
    server();
    const created: unknown[] = [];
    fetchMock.mockImplementation(async (input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? "GET";
      if (path === "/api/scheduling-links/" && method === "POST") {
        created.push(JSON.parse(String(init?.body)));
        return jsonResponse({ link: { ...LIVE, title: "Coffee chat", slug: "coffee-chat" } }, 201);
      }
      if (path === "/api/scheduling-links/archive") {
        return jsonResponse({ links: [], booker_erasure: { enabled: false, retention_days: 90 } });
      }
      if (path === "/api/scheduling-links/" && method === "GET") return jsonResponse({ owned: [LIVE], shared: [] });
      if (path === "/api/scheduling-links/host-invites") return jsonResponse([]);
      if (path === "/api/auth/me") return jsonResponse({ id: "u1", email: "owner@co.com", name: "Owner" });
      if (path === "/api/conference/providers") return jsonResponse({ providers: [] });
      if (path === "/api/contacts/team") return jsonResponse([]);
      return jsonResponse({ error: "unexpected" }, 500);
    });
    renderPage();
    const drawer = await openCreateDrawer();

    fireEvent.change(within(drawer).getByTestId("link-title-input"), { target: { value: "Coffee chat" } });
    fireEvent.click(within(drawer).getByTestId("link-duration-45"));
    fireEvent.change(within(drawer).getByTestId("link-window-start"), { target: { value: "10:00" } });
    fireEvent.change(within(drawer).getByTestId("link-window-end"), { target: { value: "16:00" } });
    fireEvent.click(within(drawer).getByTestId("link-usage-type-single_use"));

    const submit = within(drawer).getByTestId("link-create-submit");
    expect(submit).toHaveAccessibleName(/create link/i);
    fireEvent.click(submit);

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({
      title: "Coffee chat",
      window_start_time: "10:00",
      window_end_time: "16:00",
      usage_type: "single_use",
    });
    expect((created[0] as { duration_options: number[] }).duration_options).toContain(45);
  });
});
