import { notFound } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import SignedInShell from "../SignedInShell";

// Placeholder. Team view, export and summary are built in F7 (T1–T3).
// Only Team and Instructor accounts may open it (A5); everyone else gets a 404.
export default async function Team() {
  const account = await requireAccount();
  if (!account.isStaff) notFound();
  return (
    <SignedInShell>
      <h1 className="text-2xl font-semibold">Team view</h1>
      <p className="mt-2 text-zinc-600">Coming soon.</p>
    </SignedInShell>
  );
}
