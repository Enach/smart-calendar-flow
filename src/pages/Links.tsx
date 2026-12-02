import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Pencil, Trash2, Copy, Check, Plus, LogOut, Sparkles, Hourglass, Infinity as InfinityIcon, Repeat, Zap, AlertCircle, RotateCcw, CalendarDays, Archive } from "lucide-react";

import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { HostAvatars } from "@/components/links/HostAvatars";
import { LinkEditDrawer } from "@/components/links/LinkEditDrawer";
import { LinkBookingsDialog } from "@/components/links/LinkBookingsDialog";
import { ArchiveDeleteDialog } from "@/components/links/ArchiveDeleteDialog";
import { schedulingLinkKeys, schedulingLinksApi, publicBookingUrl, publicBookingDisplayUrl } from "@/api/schedulingLinks";
import { apiErrorMessage, isApiHttpError } from "@/api/client";
import { toast } from "@/hooks/useToast";
import type { SchedulingLink } from "@/api/types";
import { ApiErrorText } from "@/components/ApiErrorNotice";
import { effectOf } from "@/api/effects";

function publicUrlFor(slug: string) {
  return publicBookingUrl(slug);
}


function CopyButton({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(publicUrlFor(slug));
          setCopied(true);
          toast.success("Link copied");
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.error("Could not copy");
        }
      }}
      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function DurationBadges({ durations }: { durations: number[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {durations.map((d) => (
        <span
          key={d}
          className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground"
        >
          {d} min
        </span>
      ))}
    </div>
  );
}

function formatNotice(min: number): string {
  if (!min) return "No minimum notice";
  if (min < 60) return `${min} min notice`;
  if (min < 1440) {
    const h = Math.round(min / 60);
    return `${h} hour${h === 1 ? "" : "s"} notice`;
  }
  const d = Math.round(min / 1440);
  return `${d} day${d === 1 ? "" : "s"} notice`;
}

function UsageBadge({ link }: { link: SchedulingLink }) {
  if (link.usage_type === "single_use") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-ai/30 bg-ai/10 px-2 py-0.5 text-[11px] font-medium text-[#5C3DA1]">
        <Zap className="h-3 w-3" /> Single use
      </span>
    );
  }
  if (link.usage_type === "recurring") {
    const left = link.max_uses ? Math.max(0, link.max_uses - link.uses_count) : null;
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-[#3a5cd9]">
        <Repeat className="h-3 w-3" />
        {link.max_uses
          ? `${link.uses_count}/${link.max_uses} used${left === 0 ? " · ended" : ""}`
          : "Recurring"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      <InfinityIcon className="h-3 w-3" /> Reusable
    </span>
  );
}

function LinkCard({
  link,
  onEdit,
  onDelete,
  onLeave,
  onToggleActive,
  onViewBookings,
}: {
  link: SchedulingLink;
  onEdit?: (link: SchedulingLink) => void;
  onDelete?: (link: SchedulingLink) => void;
  onLeave?: (link: SchedulingLink) => void;
  onToggleActive?: (link: SchedulingLink, active: boolean) => void;
  onViewBookings?: (link: SchedulingLink) => void;
}) {

  return (
    <article
      data-testid={`link-row-${link.slug}`}
      className="rounded-xl border border-border bg-card p-5 shadow-sm transition hover:border-foreground/15"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h3 className="font-serif text-lg leading-snug text-foreground">{link.title}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span data-testid="link-public-url" className="truncate font-mono">
                {publicBookingDisplayUrl(link.slug)}
              </span>
              <CopyButton slug={link.slug} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DurationBadges durations={link.durations} />
            <UsageBadge link={link} />
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Hourglass className="h-3 w-3" />
              {formatNotice(link.min_notice_minutes)}
            </span>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <HostAvatars hosts={link.hosts} size="sm" />
            <span className="text-xs text-muted-foreground">
              {link.hosts.length} {link.hosts.length === 1 ? "host" : "hosts"}
              {link.hosts.some((h) => h.status === "pending") && " · awaiting acceptance"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:flex-col sm:items-end">
          {link.is_owner && onToggleActive && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{link.active ? "Active" : "Paused"}</span>
              <Switch
                checked={link.active}
                onCheckedChange={(v) => onToggleActive(link, v)}
                aria-label={`${link.title} active`}
              />
            </div>
          )}
          <div className="flex items-center gap-1">
            {link.is_owner ? (
              <>
                {onViewBookings && (
                  <Button size="sm" variant="ghost" onClick={() => onViewBookings(link)} aria-label={`Bookings for ${link.title}`}>
                    <CalendarDays className="h-3.5 w-3.5" /> Bookings
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => onEdit?.(link)} aria-label={`Edit ${link.title}`}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>

                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onDelete?.(link)}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  aria-label={`Delete ${link.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onLeave?.(link)}
                className="text-muted-foreground"
              >
                <LogOut className="h-3.5 w-3.5" /> Leave
              </Button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function ErrorBanner({ error, onRetry, busy }: { error: unknown; onRetry: () => void; busy?: boolean }) {
  return (
    <div
      role="alert"
      className="mb-4 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
      <p className="min-w-0 flex-1 text-sm text-destructive/90">
        <ApiErrorText error={error} effect="read" />
      </p>
      <Button size="sm" variant="outline" onClick={onRetry} disabled={busy} className="shrink-0">
        <RotateCcw className="h-3.5 w-3.5" /> Retry
      </Button>
    </div>
  );
}

export function InviteBanner({
  onAccept,
  onDecline,
  pendingId,
}: {
  onAccept: (linkId: string) => void;
  onDecline: (linkId: string) => void;
  pendingId?: string | null;
}) {
  const {
    data: invites = [],
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: schedulingLinkKeys.invites,
    queryFn: () => schedulingLinksApi.listInvites(),
    // Keep the last successful list visible if a refetch fails.
    placeholderData: (prev) => prev,
  });

  if (error && !invites.length) {
    return <ErrorBanner error={error} onRetry={() => refetch()} busy={isFetching} />;
  }
  if (!invites.length) return null;


  return (
    <div className="space-y-2">
      {/* PAC-122 SF-088: a failed refresh is shown above the cached invites. */}
      {error && <ErrorBanner error={error} onRetry={() => refetch()} busy={isFetching} />}
      {invites.map((inv) => (
        <div
          key={inv.link_id}
          className="flex flex-col gap-3 rounded-xl border border-[#E9B949]/40 bg-[#E9B949]/15 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm text-[#3a2e0a]">
            <span className="font-semibold">{inv.owner_name}</span> added you to the scheduling link{" "}
            <span className="font-semibold">"{inv.link_title}"</span>. Accept to share your availability.
          </p>
          <div className="flex shrink-0 gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pendingId === inv.link_id}
              onClick={() => onDecline(inv.link_id)}
              className="border-[#3a2e0a]/20 bg-transparent text-[#3a2e0a] hover:bg-[#3a2e0a]/5"
            >
              Decline
            </Button>
            <Button size="sm" disabled={pendingId === inv.link_id} onClick={() => onAccept(inv.link_id)}>
              Accept
            </Button>
          </div>

        </div>
      ))}
    </div>
  );
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card/60 px-8 py-16 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary-muted text-primary">
        <Link2 className="h-7 w-7" />
      </div>
      <h3 className="mt-5 font-serif text-2xl text-foreground">Share your availability — no back-and-forth</h3>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        Create a public booking link. People pick a time that works for everyone, and the meeting lands on your
        calendar.
      </p>
      <Button onClick={onCreate} className="mt-6">
        <Sparkles className="h-4 w-4" /> Create your first link
      </Button>
    </div>
  );
}

export default function LinksPage() {
  const qc = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<SchedulingLink | null>(null);
  const [bookingsLink, setBookingsLink] = useState<SchedulingLink | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SchedulingLink | null>(null);

  // PAC-40 (contract section 2.4): the archive read carries the server's
  // BookerErasurePolicy, which the delete confirmation's copy is built from.
  // Prefetched with the page; while it loads or when it fails, the copy
  // promises no erasure.
  const { data: archive, error: archiveError } = useQuery({
    queryKey: schedulingLinkKeys.archive,
    queryFn: () => schedulingLinksApi.listArchive(),
  });
  const erasurePolicy = archiveError ? undefined : archive?.booker_erasure;

  const {
    data,
    isLoading,
    error: listError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: schedulingLinkKeys.links,
    queryFn: () => schedulingLinksApi.listLinks(),
    // Keep the last successful list on screen when a refetch fails.
    placeholderData: (prev) => prev,
  });

  const owned = useMemo(() => data?.owned ?? [], [data]);
  const shared = useMemo(() => data?.shared ?? [], [data]);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: schedulingLinkKeys.invites });
    qc.invalidateQueries({ queryKey: schedulingLinkKeys.links });
  };

  // PAC-40: a link deleted elsewhere (another tab, a co-owner's session) is
  // 404 on every live path. Say so and refresh, instead of a bare "not found".
  const isGone = (e: unknown) => isApiHttpError(e) && e.status === 404;
  const linkGone = () => {
    toast.info("This link no longer exists. The list has been refreshed.");
    invalidateAll();
    qc.invalidateQueries({ queryKey: schedulingLinkKeys.archive });
  };

  const acceptInvite = useMutation({
    mutationFn: (linkId: string) => schedulingLinksApi.acceptInvite(linkId),
    onSuccess: () => {
      toast.success("Invite accepted");
      invalidateAll();
    },
    onError: (e) => toast.error(apiErrorMessage(e, effectOf("schedulingLinksApi.acceptInvite"))),
  });

  const declineInvite = useMutation({
    mutationFn: (linkId: string) => schedulingLinksApi.declineInvite(linkId),
    onSuccess: () => {
      toast.info("Invite declined");
      invalidateAll();
    },
    onError: (e) => toast.error(apiErrorMessage(e, effectOf("schedulingLinksApi.declineInvite"))),
  });

  const deleteLink = useMutation({
    mutationFn: (id: string) => schedulingLinksApi.deleteLink(id),
    onSuccess: (_void, id) => {
      toast.info("Link deleted. It is in your archive.");
      // Gone from the list at once, whatever the refetch below answers.
      qc.setQueryData<{ owned: SchedulingLink[]; shared: SchedulingLink[] }>(schedulingLinkKeys.links, (prev) =>
        prev ? { owned: prev.owned.filter((l) => l.id !== id), shared: prev.shared.filter((l) => l.id !== id) } : prev,
      );
      invalidateAll();
      qc.invalidateQueries({ queryKey: schedulingLinkKeys.archive });
    },
    onError: (e) => (isGone(e) ? linkGone() : toast.error(apiErrorMessage(e, effectOf("schedulingLinksApi.deleteLink")))),
  });

  const leaveLink = useMutation({
    mutationFn: (id: string) => schedulingLinksApi.leaveLink(id),
    onSuccess: () => {
      toast.info("You left the link");
      invalidateAll();
    },
    onError: (e) => toast.error(apiErrorMessage(e, effectOf("schedulingLinksApi.leaveLink"))),
  });

  const updateLink = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      schedulingLinksApi.updateLink(id, { active }),
    onSuccess: ({ link }) => {
      toast.success(link.active ? "Link activated" : "Link paused");
      invalidateAll();
    },
    onError: (e) => (isGone(e) ? linkGone() : toast.error(apiErrorMessage(e, effectOf("schedulingLinksApi.updateLink")))),
  });

  const pendingInviteId =
    (acceptInvite.isPending ? acceptInvite.variables : undefined) ??
    (declineInvite.isPending ? declineInvite.variables : undefined) ??
    null;


  function openCreate() {
    setEditingLink(null);
    setDrawerOpen(true);
  }
  function openEdit(link: SchedulingLink) {
    setEditingLink(link);
    setDrawerOpen(true);
  }

  function handleDelete(link: SchedulingLink) {
    setDeleteTarget(link);
  }
  function handleLeave(link: SchedulingLink) {
    if (confirm(`Leave "${link.title}"? Your availability will no longer be combined into this link.`)) {
      leaveLink.mutate(link.id);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Scheduling
            </p>
            <h1 className="mt-2 font-serif text-3xl text-foreground sm:text-4xl">Booking links</h1>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              Share a single URL. People book a time that works for you and any co-hosts you add.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/app/links/archive" data-testid="links-archive-link">
                <Archive className="h-4 w-4" aria-hidden="true" /> Deleted links
              </Link>
            </Button>
            {/* The header control is on the page whether or not any link
                exists; the empty state's own button is not (TESTIDS §2). */}
            <Button onClick={openCreate} data-testid="link-create-open">
              <Plus className="h-4 w-4" /> New link
            </Button>
          </div>
        </header>

        <div className="mb-6">
          <InviteBanner
            onAccept={(id) => acceptInvite.mutate(id)}
            onDecline={(id) => declineInvite.mutate(id)}
            pendingId={pendingInviteId}
          />
        </div>

        {listError && (
          <ErrorBanner error={listError} onRetry={() => refetch()} busy={isFetching} />
        )}

        {isLoading ? (

          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="h-32 animate-pulse rounded-xl border border-border bg-card" />
            ))}
          </div>
        ) : owned.length === 0 && shared.length === 0 ? (
          listError ? null : <EmptyState onCreate={openCreate} />
        ) : (

          <div className="space-y-8">
            {owned.length > 0 && (
              <section>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Your links
                </h2>
                <div className="space-y-3">
                  {owned.map((l) => (
                    <LinkCard
                      key={l.id}
                      link={l}
                      onEdit={openEdit}
                      onDelete={handleDelete}
                      onToggleActive={(link, active) => updateLink.mutate({ id: link.id, active })}
                      onViewBookings={setBookingsLink}
                    />
                  ))}
                </div>
              </section>
            )}
            {shared.length > 0 && (
              <section>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Shared with me
                </h2>
                <div className="space-y-3">
                  {shared.map((l) => (
                    <LinkCard key={l.id} link={l} onLeave={handleLeave} />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      <LinkEditDrawer open={drawerOpen} onOpenChange={setDrawerOpen} link={editingLink} />
      <ArchiveDeleteDialog
        link={deleteTarget}
        policy={erasurePolicy}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        onConfirm={(link) => {
          setDeleteTarget(null);
          deleteLink.mutate(link.id);
        }}
      />
      <LinkBookingsDialog
        open={!!bookingsLink}
        onOpenChange={(o) => !o && setBookingsLink(null)}
        link={bookingsLink}
      />
    </div>
  );
}
