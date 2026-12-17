import { Suspense } from "react";
import SignInButton from "./SignInButton";

const STEPS = [
  ["Set up", "Pick a length, add the role you want, and check your microphone."],
  ["Answer by voice", "The interviewer speaks each question and may ask a follow-up. Take your time; pauses are fine."],
  ["Read your report", "Your 3 top fixes, a note and quote for every answer, filler words, pace and time to start."],
] as const;

// Sign-in screen: the only page that works signed out (A1).
export default function SignIn({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto flex max-w-2xl flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">AI Interview Simulator</h1>
      <p className="text-lg text-zinc-600 dark:text-zinc-300">
        Practice a behavioral interview out loud. An AI interviewer asks the questions and follows up on your answers,
        then you get a report on what to fix first.
      </p>
      <SignInButton />
      <ol className="mt-4 grid w-full gap-3 text-left sm:grid-cols-3">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-700">
            <p className="text-sm text-zinc-500 dark:text-zinc-300">Step {i + 1}</p>
            <p className="font-medium">{title}</p>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">{text}</p>
          </li>
        ))}
      </ol>
      {/* The URL is request data, so it is read behind a Suspense boundary (cacheComponents). */}
      <Suspense>
        <SignInError searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SignInError({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { error } = await searchParams;
  return error ? <p className="text-red-600 dark:text-red-300">Sign-in failed. Please try again.</p> : null;
}
