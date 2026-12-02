/**
 * PAC-44 — the team switcher's stable e2e hooks
 * (`e2e/TESTIDS-REQUIRED.md` §3).
 *
 * `e2e/lib/ui.ts switchTeam()` cannot find the trigger by the team it wants:
 * the trigger shows the *current* team. `team-switcher` and
 * `team-option-<teamId>` remove that guess. The roster row ids the same
 * section asks for (`manager-member-row-<email>`,
 * `manager-member-focus-<email>`) already shipped with PAC-130.
 *
 * The ids are a contract with the e2e suite: each is asserted as a literal.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useToast", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/Navbar", () => ({ Navbar: () => null }));

import Team from "./Team";
import { teamsApi, type FormalTeam } from "@/api/teams";

const ALPHA_ID = "11111111-1111-4111-8111-111111111111";
const BETA_ID = "22222222-2222-4222-8222-222222222222";

function team(id: string, name: string): FormalTeam {
  return {
    id,
    name,
    created_at: "2026-01-01T00:00:00Z",
    owner_email: "owner@co.com",
    members: [{ email: "owner@co.com", display_name: "Owner", kind: "paceday", role: "owner", invitation: null }],
    no_meeting_zones: [],
  };
}

const TEAMS = [team(ALPHA_ID, "Alpha"), team(BETA_ID, "Beta")];

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/app/team?tab=team"]}>
        <Team />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PAC-44 team switcher test ids", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(teamsApi.remote, "list").mockResolvedValue(TEAMS);
  });
  afterEach(() => vi.restoreAllMocks());

  it("team-switcher: the popover trigger, showing the current team", async () => {
    renderPage();

    const trigger = await screen.findByTestId("team-switcher");
    expect(trigger.tagName).toBe("BUTTON");
    // Why the id exists: the trigger names the current team, never the target.
    await waitFor(() => expect(trigger).toHaveTextContent("Alpha"));
    expect(trigger).not.toHaveTextContent("Beta");
  });

  it("team-option-<teamId>: one option per team, each carrying its own id", async () => {
    renderPage();

    fireEvent.click(await screen.findByTestId("team-switcher"));

    const alpha = await screen.findByTestId(`team-option-${ALPHA_ID}`);
    const beta = screen.getByTestId(`team-option-${BETA_ID}`);
    // The interpolated id belongs to the team the option names.
    expect(alpha).toHaveTextContent("Alpha");
    expect(beta).toHaveTextContent("Beta");
    expect(screen.queryByTestId("team-option-undefined")).not.toBeInTheDocument();
  });

  it("team-option-<teamId>: pressing one switches to that team", async () => {
    const setActive = vi.spyOn(teamsApi, "setActiveTeam");
    renderPage();

    fireEvent.click(await screen.findByTestId("team-switcher"));
    fireEvent.click(await screen.findByTestId(`team-option-${BETA_ID}`));

    expect(setActive).toHaveBeenCalledWith(BETA_ID);
    await waitFor(() => expect(screen.getByTestId("team-switcher")).toHaveTextContent("Beta"));
  });
});
