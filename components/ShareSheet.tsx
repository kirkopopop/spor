"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { hasSharing } from "@/lib/access";
import { travellerOf } from "@/lib/places";
import { Fold } from "./Fold";
import { LinkIcon } from "./icons";
import { CopyRef } from "./CopyRef";
import {
  activeTripLink, endTripLink, listInvites, makeTripLink, removeFromTrip, revokeInvite, setTraveller, setTripRole, setViewersSeeMoney, shareTrip, usePeople, type Invite, type TripLink,
} from "@/lib/store";
import { roleOn, ROLE_HINT, ROLE_LABEL } from "@/lib/access";
import type { Role, Trip } from "@/lib/types";
import { dayMonth } from "@/lib/format";
import { field, primaryButton } from "./Forms";

type Shared = Exclude<Role, "owner">;
const select = "min-h-9 rounded-lg bg-soft px-2 text-[14px] text-ink-2 outline-none";
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Who a trip is shared with. The owner sends an invite link or adds an email, says who is
 * which traveller, changes access or removes people; everyone else sees who's on it and can leave.
 */
export function ShareSheet({ trip }: { trip: Trip }) {
  const { me } = usePeople();
  const router = useRouter();
  const mine = roleOn(trip, me);
  const owner = mine === "owner";
  const members = trip.members ?? [];
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Shared>(hasSharing(trip) ? "contributor" : "editor");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [link, setLink] = useState<TripLink>();
  const [url, setUrl] = useState<string>(); // shown to copy where the phone can't share it
  const [removing, setRemoving] = useState<string>();
  const ready = hasSharing(trip);
  const roles: Shared[] = ready ? ["editor", "contributor", "viewer"] : ["editor", "viewer"];
  const nameOf = (m: { userId: string; name: string }) => travellerOf(trip, m.userId) ?? m.name;
  const [confirmLeave, setConfirmLeave] = useState(false);

  const loadInvites = useCallback(async () => {
    if (!owner) return;
    try {
      setInvites(await listInvites(trip.id));
      if (ready) setLink(await activeTripLink(trip.id));
    } catch {
      // Offline: the pending list just stays as it was.
    }
  }, [owner, ready, trip.id]);
  useEffect(() => {
    // Pending invites live on the server only; fetch them when the sheet opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadInvites();
  }, [loadInvites]);

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setNotice(undefined);
    try {
      await action();
      if (done) setNotice({ text: done });
      await loadInvites();
      return true;
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : "Something went wrong. Try again.", error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendLink() {
    let made: string | undefined;
    if (!(await run(async () => (made = await makeTripLink(trip.id, role)))) || !made) return;
    // The phone's own share sheet (WhatsApp, Messages…); elsewhere the link is shown to copy.
    if (navigator.share) {
      try {
        return await navigator.share({ title: trip.name, text: `Join ${trip.name} in tur`, url: made });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // closed without sending
      }
    }
    setUrl(made);
  }

  async function share(e: React.FormEvent) {
    e.preventDefault();
    const mail = email.trim().toLowerCase();
    if (!EMAIL.test(mail)) return;
    let result: "added" | "invited" | undefined;
    const ok = await run(async () => {
      result = await shareTrip(trip.id, mail, role);
    });
    if (ok) {
      setEmail("");
      setNotice({
        text:
          result === "added"
            ? `Shared with ${mail}. It's on their trips list now.`
            : `${mail} doesn't use tur yet. The trip will be waiting when they sign up with this email. Let them know.`,
      });
    }
  }

  const byEmail = (
    <form onSubmit={share} className="flex flex-col gap-2.5">
      <label>
        <span className="sr-only">Email</span>
        <input type="email" inputMode="email" autoComplete="off" placeholder="Their email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
      </label>
      <button type="submit" disabled={busy || !EMAIL.test(email.trim())} className={ready ? "press h-12 w-full rounded-xl bg-soft text-[16px] font-semibold disabled:opacity-40" : primaryButton}>
        Invite
      </button>
    </form>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="pr-12">
        <h3 className="text-[22px] font-bold tracking-[-0.02em]">Share {trip.name}</h3>
        <p className="mt-1 text-[15px] text-muted">
          {owner
            ? "They see this trip in their own tur. Your flights and places stay private."
            : `${ROLE_HINT[(mine ?? "viewer") as Shared]} Only its owner can share it.`}
        </p>
      </div>

      <ul className="divide-y divide-divider overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-card)]">
        {members.map((m) => (
          <li key={m.userId} className="px-4 py-2.5">
            <div className="flex min-h-9 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-soft text-[15px] font-semibold text-ink-2">
                {(nameOf(m) || "?")[0].toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px]">
                  {nameOf(m) || "Someone"}
                  {m.userId === me && <span className="text-muted"> (you)</span>}
                </span>
                {m.traveller === "" && <span className="block text-[13px] text-muted">Not travelling</span>}
              </span>
              {!(owner && m.role !== "owner") && <span className="shrink-0 text-[14px] text-muted">{m.role ? ROLE_LABEL[m.role] : ""}</span>}
            </div>
            {owner && m.role !== "owner" && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Access for ${nameOf(m)}`}
                  value={m.role}
                  disabled={busy}
                  onChange={(e) => run(() => setTripRole(trip.id, m.userId, e.target.value as Shared))}
                  className={select}
                >
                  {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
                {ready && (
                  <select
                    aria-label={`Which traveller ${m.name} is`}
                    value={m.traveller === "" ? "" : (travellerOf(trip, m.userId) ?? "?")}
                    disabled={busy}
                    onChange={(e) => run(() => setTraveller(trip.id, m.userId, e.target.value))}
                    className={select}
                  >
                    {!travellerOf(trip, m.userId) && m.traveller !== "" && <option value="?" disabled>Which traveller?</option>}
                    {trip.people.filter((p) => !members.some((x) => x !== m && travellerOf(trip, x.userId) === p)).map((p) => <option key={p}>{p}</option>)}
                    <option value="">Not travelling</option>
                  </select>
                )}
                <button
                  disabled={busy}
                  onClick={() => {
                    if (removing !== m.userId) return setRemoving(m.userId);
                    setRemoving(undefined);
                    void run(() => removeFromTrip(trip.id, m.userId), `${nameOf(m) || "They"} can no longer see this trip.`);
                  }}
                  aria-label={`Remove ${nameOf(m)}`}
                  className={`hit ml-auto text-[14px] text-danger ${removing === m.userId ? "font-semibold" : ""}`}
                >
                  {removing === m.userId ? "Remove?" : "Remove"}
                </button>
              </div>
            )}
          </li>
        ))}
        {owner &&
          invites.map((i) => (
            <li key={i.email} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed border-line text-[15px] text-muted">@</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px]">{i.email}</span>
                <span className="block text-[13px] text-muted">Waiting to sign up · {ROLE_LABEL[i.role]}</span>
              </span>
              <button disabled={busy} onClick={() => run(() => revokeInvite(trip.id, i.email), "Invite cancelled.")} className="shrink-0 text-[14px] text-danger">
                Cancel
              </button>
            </li>
          ))}
      </ul>

      {owner && (
        <section aria-label="Invite" className="flex flex-col gap-2.5">
          <div role="radiogroup" aria-label="What they can do" className="grid gap-0.5 rounded-xl bg-soft p-0.5" style={{ gridTemplateColumns: `repeat(${roles.length}, minmax(0, 1fr))` }}>
            {roles.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                onClick={() => (setRole(r), setUrl(undefined))}
                className={`min-h-10 rounded-[10px] text-[14px] transition-colors ${role === r ? "bg-raised font-semibold text-ink shadow-[var(--shadow-card)]" : "text-ink-2"}`}
              >
                {ROLE_LABEL[r]}
              </button>
            ))}
          </div>
          <p className="px-1 text-[14px] text-muted">{ROLE_HINT[role]}</p>
          {ready ? (
            <>
              <button type="button" disabled={busy} onClick={sendLink} className={`flex items-center justify-center gap-2 ${primaryButton}`}>
                <LinkIcon size={18} />
                Share a link
              </button>
              {url && <CopyRef value={url} label="link" />}
              {link && (
                <p className="flex items-center justify-between gap-3 px-1 text-[14px] text-muted">
                  <span>Link works until {dayMonth(link.expiresAt.slice(0, 10))}</span>
                  <button type="button" disabled={busy} onClick={() => (setUrl(undefined), run(() => endTripLink(trip.id), "The link no longer works."))} className="hit text-danger">
                    Turn off
                  </button>
                </p>
              )}
              <Fold label="Invite by email instead">{byEmail}</Fold>
            </>
          ) : (
            byEmail
          )}
        </section>
      )}

      {owner && ready && members.some((m) => m.role === "viewer") && (
        <label className="flex min-h-12 items-center justify-between gap-3 text-[15px]">
          People who view see the money
          <input
            type="checkbox"
            role="switch"
            checked={!!trip.viewersSeeMoney}
            disabled={busy}
            onChange={(e) => run(() => setViewersSeeMoney(trip.id, e.target.checked))}
            className="size-6 accent-(--color-accent)"
          />
        </label>
      )}

      {notice && (
        <p role={notice.error ? "alert" : "status"} className={`text-[14px] ${notice.error ? "text-danger" : "text-ink-2"}`}>
          {notice.text}
        </p>
      )}

      {!owner &&
        me &&
        (confirmLeave ? (
          <button
            disabled={busy}
            onClick={async () => {
              if (await run(() => removeFromTrip(trip.id, me))) router.replace("/trips");
            }}
            className="press h-12 rounded-xl bg-danger text-[15px] font-semibold text-on-fill"
          >
            Leave {trip.name}?
          </button>
        ) : (
          <button onClick={() => setConfirmLeave(true)} className="h-11 text-[15px] text-danger">
            Leave trip
          </button>
        ))}
    </div>
  );
}
