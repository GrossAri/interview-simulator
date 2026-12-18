import { Suspense } from "react";
import Logo from "./components/Logo";
import SignInButton from "./SignInButton";

// Home page: what the product is and why to try it, then sign-in. The only page that works signed out (A1).
// Everything said here is true of the app today (free, 3 a day, behavioral, voice, private recordings);
// the sample report below is labeled as a sample.

const STEPS = [
  {
    n: "01",
    title: "Tell it the job",
    text: "Type the role, or paste the real job posting. Check your microphone. That's the whole setup.",
  },
  {
    n: "02",
    title: "Talk, like on a call",
    text: "The interviewer asks out loud and listens. Take your time: a pause never cuts you off. It follows up on what you actually said.",
  },
  {
    n: "03",
    title: "See exactly what to fix",
    text: "In about a minute: your top 3 fixes, a note and a real quote for every answer, and your recording with every filler and pause marked.",
  },
];

const MEASURES = [
  ["Filler words", "Every um, uh, like and you know, counted per minute and marked in your recording."],
  ["Rambling", "Where an answer wandered, quoted back to you."],
  ["STAR structure", "Whether each story had a situation, task, action and result."],
  ["Time to start", "How long you took to begin after the question."],
  ["Answer length", "Too short to convince, or too long to hold attention."],
  ["Pace, pauses and voice", "Words per minute, long silences, and whether your voice stayed flat."],
];

const FAQ = [
  ["Is it free?", "Yes. You can do 3 interviews a day."],
  ["What kind of interview is it?", "Behavioral: the “tell me about a time when…” questions almost every job asks."],
  ["How long does it take?", "Short is 3 questions (about 10 minutes). Standard is 5 (about 20)."],
  ["Do I need a camera?", "No. Your camera is shown only to you, like a mirror. It is never recorded or uploaded."],
  ["Who can hear my answers?", "Only you. Recordings are private to your account, and you can delete an interview at any time."],
];

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center gap-6 px-6 py-6">
        <span className="flex items-center gap-2.5 font-semibold text-ink">
          <Logo size={30} /> Interview Simulator
        </span>
        <nav className="ml-auto hidden gap-6 text-sm text-ink/60 sm:flex">
          <a href="#how" className="hover:text-ink">
            How it works
          </a>
          <a href="#report" className="hover:text-ink">
            The report
          </a>
          <a href="#faq" className="hover:text-ink">
            FAQ
          </a>
        </nav>
      </header>

      {/* Hero */}
      <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-6 pt-10 pb-24 lg:grid-cols-[1.15fr_1fr]">
        <div>
          <p className="eyebrow">Behavioral interview practice, out loud</p>
          <h1 className="mt-5 font-display text-5xl leading-[1.02] font-semibold tracking-tight text-ink sm:text-7xl">
            Hear how you <span className="marker">really</span> answer.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink/70">
            Reading lists of questions doesn&apos;t prepare you to say the answers. Do a real mock interview by voice
            with an AI interviewer that listens and follows up, then replay it with every “um”, pause and ramble marked.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-5">
            <SignInButton />
            <span className="text-sm text-ink/55">Free · 3 interviews a day · no camera needed</span>
          </div>
          {/* The URL is request data, so it is read behind a Suspense boundary (cacheComponents). */}
          <Suspense>
            <SignInError searchParams={searchParams} />
          </Suspense>
        </div>

        <CallStill />
      </section>

      {/* The problem, in one line */}
      <section className="border-y border-ink/10 bg-sheet/40">
        <p className="mx-auto max-w-4xl px-6 py-14 text-center font-display text-3xl leading-snug text-ink sm:text-4xl">
          You know your stories. The interview is about <span className="text-amber italic">telling</span> them: clearly,
          in two minutes, with someone listening.
        </p>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-10 px-6 py-24">
        <p className="eyebrow">How it works</p>
        <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight text-ink">Fifteen minutes, start to report.</h2>
        <ol className="mt-12 grid gap-12 md:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="border-t-2 border-amber pt-5">
              <p className="font-mono text-sm text-amber">{s.n}</p>
              <p className="mt-2 text-xl font-semibold text-ink">{s.title}</p>
              <p className="mt-2 leading-relaxed text-ink/65">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Sample report */}
      <section id="report" className="scroll-mt-10 bg-sheet/40 py-24">
        <div className="mx-auto grid w-full max-w-6xl gap-14 px-6 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <p className="eyebrow">The report</p>
            <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight text-ink">
              Not a score. A replay with the problems marked.
            </h2>
            <p className="mt-5 leading-relaxed text-ink/70">
              Play any answer back and watch the transcript follow along. Fillers glow amber, long pauses show where you
              stalled, and rambling is underlined, so you hear the habit instead of being told about it.
            </p>
            <dl className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2">
              {MEASURES.map(([t, d]) => (
                <div key={t}>
                  <dt className="font-semibold text-ink">{t}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-ink/60">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
          <SampleReport />
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto w-full max-w-3xl scroll-mt-10 px-6 py-24">
        <p className="eyebrow">Questions</p>
        <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight text-ink">Before you start</h2>
        <dl className="mt-10 divide-y divide-ink/10">
          {FAQ.map(([q, a]) => (
            <div key={q} className="py-5">
              <dt className="font-semibold text-ink">{q}</dt>
              <dd className="mt-1.5 text-ink/65">{a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Last call to action */}
      <section className="bg-amber text-paper">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-6 py-16 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-display text-4xl leading-tight font-semibold tracking-tight">
            Your next interview is out loud.
            <br />
            Practice it that way.
          </p>
          <SignInButton />
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap justify-between gap-2 px-6 py-8 text-xs text-ink/45">
        <span>Interview Simulator</span>
        <span>A Lander College MCON 368 project by Ari Gross and Avi Maltz</span>
      </footer>
    </main>
  );
}

// A still of the interview screen: the interviewer on the call, and the conversation on the side.
function CallStill() {
  return (
    <div className="overflow-hidden rounded-sm bg-[#0d1117] shadow-[0_30px_80px_-30px_rgb(0_0_0/0.8)]" aria-hidden>
      <div className="flex items-center gap-1.5 border-b border-white/5 px-4 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-[#c2513f]" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber" />
        <span className="h-2.5 w-2.5 rounded-full bg-sage" />
        <span className="ml-3 font-mono text-[10px] tracking-widest text-white/40 uppercase">Question 2 of 3 · follow-up</span>
      </div>
      <div className="grid grid-cols-[1.1fr_1fr]">
        <div className="relative flex aspect-square items-center justify-center">
          <span className="absolute h-36 w-36 rounded-full border border-navy/30" />
          <span className="absolute h-48 w-48 rounded-full border border-navy/15" />
          <span className="flex h-24 w-24 items-center justify-center rounded-full bg-navy font-display text-3xl text-paper">
            AI
          </span>
          <span className="absolute top-3 right-3 flex h-16 w-20 items-center justify-center rounded-sm bg-white/5 text-[10px] text-white/50 ring-1 ring-sage/50">
            You
          </span>
        </div>
        <div className="flex flex-col gap-2.5 border-l border-white/5 p-4 text-[12.5px] leading-snug">
          <p className="rounded-sm bg-white/5 p-2.5 text-white/80">Tell me about a time you had to meet a tight deadline.</p>
          <p className="self-end rounded-sm bg-sage/15 p-2.5 text-white/80">
            At my internship we had two days to ship a fix for a client, so I…
          </p>
          <p className="rounded-sm bg-white/5 p-2.5 text-white/80">You said two days. What did you cut to make that work?</p>
          <p className="mt-auto flex items-center gap-1.5 font-mono text-[10px] text-white/40">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#c2513f]" /> You are answering
          </p>
        </div>
      </div>
    </div>
  );
}

// A sample (labeled) of the report's answer player and highlighted transcript.
function SampleReport() {
  const ticks = [8, 21, 23, 47, 66, 71];
  return (
    <div className="rounded-sm bg-paper p-6 shadow-[0_30px_80px_-40px_rgb(0_0_0/0.9)]" aria-label="Sample report">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] tracking-widest text-ink/40 uppercase">Sample · Answer 2</span>
        <span className="pill border-amber text-amber">4 fillers · rambling</span>
      </div>
      <p className="mt-3 font-semibold text-ink">Tell me about a time you disagreed with a teammate.</p>

      <div className="mt-5 flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-sm bg-ink text-xs text-paper">▶</span>
        <div className="relative h-8 flex-1 rounded-sm bg-ink/[0.07]">
          <div className="absolute inset-y-0 left-0 w-[38%] bg-navy/20" />
          <div className="absolute inset-y-0 left-[30%] w-[7%] bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(143_179_214/0.35)_4px_6px)]" />
          <div className="absolute bottom-0 left-[55%] h-1.5 w-[28%] bg-[#f08a78]" />
          {ticks.map((t) => (
            <div key={t} className="absolute top-1 bottom-2 w-[3px] rounded-full bg-amber" style={{ left: `${t}%` }} />
          ))}
          <div className="absolute inset-y-0 left-[38%] w-0.5 bg-ink" />
        </div>
        <span className="font-mono text-[11px] text-ink/45">0:41 / 1:48</span>
      </div>

      <p className="mt-5 leading-8 text-ink">
        <span className="rounded-sm bg-amber/25 px-0.5 text-amber">Um</span>, so my teammate wanted to rewrite the whole
        thing, and I <span className="rounded-sm bg-amber/25 px-0.5 text-amber">kind of</span> thought we should just fix the
        bug. <span className="mx-1 rounded-sm bg-navy/15 px-1.5 py-0.5 font-mono text-[11px] text-navy">pause 3.4 s</span> We{" "}
        <span className="rounded-sm bg-navy px-0.5 text-paper">talked</span> it through and{" "}
        <span className="underline decoration-[#f08a78] decoration-wavy decoration-1 underline-offset-4">
          there was also the other project that week, and the deadline, and{" "}
          <span className="rounded-sm bg-amber/25 px-0.5 text-amber">like</span>, a lot going on
        </span>
        …
      </p>

      <div className="mt-6 border-t border-ink/10 pt-4">
        <p className="font-mono text-[10px] tracking-widest text-ink/40 uppercase">Fix first</p>
        <p className="mt-1.5 font-semibold text-ink">Say what you decided, then why.</p>
        <p className="mt-1 text-sm text-ink/60">
          You described the disagreement but never said how it ended. Lead with the outcome and one reason.
        </p>
      </div>
    </div>
  );
}

async function SignInError({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { error } = await searchParams;
  return error ? <p className="mt-4 text-[#f08a78]">Sign-in failed. Please try again.</p> : null;
}
