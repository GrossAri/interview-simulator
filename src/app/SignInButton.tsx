"use client";

import { createClient } from "@/lib/supabase/client";

export default function SignInButton() {
  async function signIn() {
    await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  }
  return (
    <button onClick={signIn} className="rounded-md bg-black px-5 py-3 text-white hover:bg-zinc-800">
      Sign in with Google
    </button>
  );
}
