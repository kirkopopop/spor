import type { Metadata } from "next";
import { JoinScreen } from "@/components/JoinScreen";

// The link is the key: it must not travel on in a referrer or end up in a search index.
export const metadata: Metadata = { title: "Join a trip", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function JoinPage() {
  return <JoinScreen />;
}
