"use client";

import { useSyncExternalStore } from "react";
import { hasSupabase } from "./supabase/env";
import { supabase } from "./supabase/client";

// Whether this account has connected Claude (an OAuth grant to the tur connector).
// Checked once per visit and remembered on the device, so "Plan with Claude" knows offline too.
const KEY = "tur:claude-connected";
let value: boolean | undefined;
let checked = false;
const listeners = new Set<() => void>();

function read(): boolean | undefined {
  if (value !== undefined) return value;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved !== null) value = saved === "1";
  } catch {
    // Private mode: unknown until checked.
  }
  return value;
}

/** Sets what's known (also after Settings connects or revokes). */
export function setClaudeConnected(next: boolean) {
  value = next;
  try {
    localStorage.setItem(KEY, next ? "1" : "0");
  } catch {
    // Kept for this visit.
  }
  listeners.forEach((l) => l());
}

async function check() {
  if (checked || !hasSupabase) return;
  checked = true;
  try {
    const { data, error } = await supabase().auth.oauth.listGrants();
    if (!error) setClaudeConnected(((data as unknown[]) ?? []).length > 0);
  } catch {
    checked = false; // offline: try again next time
  }
}

/** true / false once known; undefined while unknown (treat as connected, so nothing flickers). */
export function useClaudeConnected() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      void check();
      return () => listeners.delete(l);
    },
    read,
    () => undefined,
  );
}
