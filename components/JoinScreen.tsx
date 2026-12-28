"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dateRange } from "@/lib/format";
import { refreshPeople } from "@/lib/store";
import { supabase } from "@/lib/supabase/client";
import { hasSupabase } from "@/lib/supabase/env";
import { primaryButton } from "./Forms";
import { Check } from "./icons";
import type { Role } from "@/lib/types";

type Info = { tripId: string; name: string; start: string | null; end: string | null; role: Exclude<Role, "owner">; by: string; joined: boolean; free: string[] };
type State = { at: "loading" | "ended" | "offline" } | { at: "ready"; info: Info; signedIn: boolean; myName?: string };
const CAN: Record<Info["role"], string> = {
  editor: "You'll see the plan and can change it.",
  contributor: "You'll see the plan and can add expenses, notes and photos.",
  viewer: "You'll see the plan, notes and photos.",
};
const SELF = " self"; // a name nobody can have: "I'm travelling, but I'm not listed"

/** An invite link: whose trip it is, then which traveller you are, and you're on it. */
export function JoinScreen() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [state, setState] = useState<State>({ at: "loading" });
  const [pick, setPick] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let live = true;
    (async () => {
      if (!hasSupabase) return live && setState({ at: "ended" });
      const sb = supabase();
      const { data: auth } = await sb.auth.getSession();
      const { data, error } = await sb.rpc("trip_link_info", { p_token: token });
      if (!live) return;
      if (error) return setState({ at: "offline" });
      if (!data) return setState({ at: "ended" });
      const info = data as Info;
      if (info.joined) return router.replace(`/trips/${info.tripId}`);
      const user = auth.session?.user;
      const { data: profile } = user ? await sb.from("profiles").select("display_name").eq("user_id", user.id).maybeSingle() : { data: null };
      if (!live) return;
      const myName = profile?.display_name?.trim().split(/\s+/)[0] as string | undefined;
      const same = info.free.find((n) => n.toLowerCase() === myName?.toLowerCase());
      if (same) setPick(same);
      setState({ at: "ready", info, signedIn: !!user, myName });
    })().catch(() => live && setState({ at: "offline" }));
    return () => {
      live = false;
    };
  }, [token, router]);

  async function join(info: Info, myName?: string) {
    setBusy(true);
    setError(undefined);
    const { error } = await supabase().rpc("join_trip", { p_token: token, p_name: pick === SELF ? (myName ?? "") : pick });
    if (error) {
      setError(error.message.charAt(0).toUpperCase() + error.message.slice(1) + ".");
      return setBusy(false);
    }
    await refreshPeople();
    router.replace(`/trips/${info.tripId}`);
  }

  if (state.at === "loading") return <main className="min-h-dvh bg-bg" aria-busy="true" />;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-bg px-5 py-10">
      <div className="w-full max-w-[400px] rounded-[24px] bg-card p-6 shadow-[var(--shadow-float)]">
        {state.at !== "ready" ? (
          <>
            <h1 className="text-[24px] font-bold tracking-[-0.02em]">{state.at === "ended" ? "This link has ended" : "Couldn't open the link"}</h1>
            <p className="mt-1.5 text-[16px] text-ink-2">{state.at === "ended" ? "Ask whoever sent it for a new one." : "Check your connection and try again."}</p>
            <Link href="/" className="mt-5 inline-flex min-h-11 items-center text-[16px] font-medium text-accent">
              Go to tur
            </Link>
          </>
        ) : (
          <>
            <p className="text-[15px] text-muted">{state.info.by} invited you to</p>
            <h1 className="mt-0.5 text-[28px] leading-tight font-bold tracking-[-0.02em] text-balance">{state.info.name}</h1>
            {state.info.start && state.info.end && <p className="tnum mt-1 text-[16px] text-ink-2">{dateRange(state.info.start, state.info.end)}</p>}
            <p className="mt-3 text-[15px] text-ink-2">{CAN[state.info.role]}</p>
            {!state.signedIn ? (
              <Link href={`/login?next=${encodeURIComponent(`/join/${token}`)}`} className={`mt-5 flex items-center justify-center ${primaryButton}`}>
                Sign in to join
              </Link>
            ) : (
              <>
                <h2 id="who" className="mt-6 text-[15px] font-semibold">Which traveller are you?</h2>
                <ul role="radiogroup" aria-labelledby="who" className="mt-2 divide-y divide-divider">
                  {[
                    ...state.info.free.map((n) => ({ value: n, label: n })),
                    // Only someone who takes part adds a traveller; a viewer is on the list or just looking.
                    ...(state.myName && state.info.role !== "viewer" && !state.info.free.some((n) => n.toLowerCase() === state.myName!.toLowerCase())
                      ? [{ value: SELF, label: `${state.myName}, not on the list yet` }]
                      : []),
                    { value: "", label: "I'm not travelling" },
                  ].map((o) => (
                    <li key={o.value}>
                      <button role="radio" aria-checked={pick === o.value} onClick={() => setPick(o.value)} className="press flex min-h-12 w-full items-center gap-3 text-left text-[16px]">
                        <span className={`flex size-[22px] shrink-0 items-center justify-center rounded-full border-2 ${pick === o.value ? "border-accent bg-accent text-on-fill" : "border-faint"}`}>
                          {pick === o.value && <Check size={12} />}
                        </span>
                        {o.label}
                      </button>
                    </li>
                  ))}
                </ul>
                {error && <p role="alert" className="mt-3 text-[14px] text-danger">{error}</p>}
                <button disabled={busy || pick === undefined} onClick={() => join(state.info, state.myName)} className={`mt-5 ${primaryButton}`}>
                  {busy ? "Joining…" : `Join ${state.info.name}`}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
