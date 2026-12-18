import { Suspense } from "react";
import Logo from "./components/Logo";
import SignInButton from "./SignInButton";

const STEPS = [
  ["01", "Set up in a minute", "Add the role you want, paste the job posting if you have one, and check your microphone."],
  ["02", "Talk it through", "An AI interviewer asks behavioral questions out loud and follows up on what you actually said."],
  ["03", "Get a real report", "Your top 3 fixes, a note and quote on every answer, filler words, pace, pauses and STAR structure."],
] as const;

const MEASURES = ["STAR structure", "Filler words", "Time to start", "Answer length", "Pace & pauses", "Voice variation"];

// Sign-in screen: the only page that works signed out (A1).
export default function SignIn({ searchParams }: PageProps<"/">) {
  return (
    <main className="relative flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center gap-2.5 px-6 py-6 font-semibold text-white">
        <Logo size={32} /> Interview Simulator
      </header>

      <section className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-6 pb-16 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="pill border-indigo-400/30 bg-indigo-400/10 text-indigo-200">Behavioral interview practice · by voice</p>
          <h1 className="mt-5 text-4xl leading-tight font-bold tracking-tight text-white sm:text-6xl">
            Practice the interview <span className="gradient-text">out loud</span>, before it counts.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-slate-300">
            A realistic mock interview on a call with an AI interviewer that listens, follows up, and never cuts you off
            while you think. Then a clear report on what to fix first.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <SignInButton />
            <span className="text-sm text-slate-400">Free · 3 interviews a day · your recordings stay private</span>
          </div>
          {/* The URL is request data, so it is read behind a Suspense boundary (cacheComponents). */}
          <Suspense>
            <SignInError searchParams={searchParams} />
          </Suspense>
          <ul className="mt-10 flex flex-wrap gap-2">
            {MEASURES.map((m) => (
              <li key={m} className="pill border-white/10 bg-white/5 text-slate-300">
                {m}
              </li>
            ))}
          </ul>
        </div>

        {/* A still of the call screen */}
        <div className="card relative overflow-hidden p-4" aria-hidden>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-gradient-to-br from-slate-800 to-slate-950">
              <div className="relative flex items-center justify-center">
                <span className="absolute h-24 w-24 animate-ping rounded-full bg-sky-400/20" />
                <span className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-2xl font-semibold text-white">
                  AI
                </span>
              </div>
            </div>
            <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-gradient-to-br from-slate-800 to-slate-950">
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-700 text-xl font-semibold text-white">
                You
              </span>
            </div>
          </div>
          <div className="mt-3 space-y-2 rounded-xl bg-slate-950/60 p-4 text-sm">
            <p>
              <span className="font-semibold text-sky-300">Interviewer</span>{" "}
              <span className="text-slate-300">Tell me about a time you had to meet a tight deadline.</span>
            </p>
            <p>
              <span className="font-semibold text-violet-300">You</span>{" "}
              <span className="text-slate-300">At my internship we had two days to ship a fix for a client…</span>
            </p>
            <p>
              <span className="font-semibold text-sky-300">Interviewer</span>{" "}
              <span className="text-slate-300">You said two days. What did you cut to make that work?</span>
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-6xl gap-4 px-6 pb-16 sm:grid-cols-3">
        {STEPS.map(([n, title, text]) => (
          <div key={n} className="card card-pad">
            <p className="font-mono text-sm text-indigo-300">{n}</p>
            <p className="mt-2 text-lg font-semibold text-white">{title}</p>
            <p className="mt-1 text-sm text-slate-400">{text}</p>
          </div>
        ))}
      </section>
    </main>
  );
}

async function SignInError({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { error } = await searchParams;
  return error ? <p className="mt-4 text-rose-300">Sign-in failed. Please try again.</p> : null;
}
