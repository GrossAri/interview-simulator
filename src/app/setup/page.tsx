import SignedInShell from "../SignedInShell";
import SetupForm from "./SetupForm";

// Setup (S1–S4): type, optional target role, length, microphone check. The daily cap is added in F5 (A3).
export default function Setup() {
  return (
    <SignedInShell>
      <h1 className="text-2xl font-semibold">Set up your interview</h1>
      <SetupForm />
    </SignedInShell>
  );
}
