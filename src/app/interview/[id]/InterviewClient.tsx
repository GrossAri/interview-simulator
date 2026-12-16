"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Question = { turnId: string; position: number; total: number; questionText: string };

// loading: waiting for the question · speaking: audio playing · blocked: the browser blocked autoplay
// yourTurn: question finished · error: something failed, shown as failed (never faked)
type Phase = "loading" | "fetchingAudio" | "speaking" | "blocked" | "yourTurn" | "error";

async function errorFrom(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return body?.error ?? `Request failed (${res.status}).`;
}

export default function InterviewClient({ interviewId }: { interviewId: string }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const audioUrl = useRef<string | null>(null);
  const started = useRef(false);

  const releaseAudio = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = null;
  }, []);

  const play = useCallback(async () => {
    if (!audio.current) return;
    try {
      await audio.current.play();
      setPhase("speaking");
    } catch (e) {
      // Safari and others block sound until the user clicks on this page.
      if (e instanceof DOMException && e.name === "NotAllowedError") setPhase("blocked");
      else {
        setError("The question could not be played aloud.");
        setPhase("error");
      }
    }
  }, []);

  // Fetch the spoken question once, as a blob, and play it from memory. Pointing <audio src> at the
  // route would let the browser make several range requests, each one a separate (logged) TTS call.
  const speak = useCallback(
    async (q: Question) => {
      setPhase("fetchingAudio");
      setError(null);
      releaseAudio();
      const res = await fetch(`/api/turns/${q.turnId}/speech`).catch(() => null);
      if (!res?.ok) {
        setError(res ? await errorFrom(res) : "Connection lost while getting the interviewer's voice.");
        setPhase("error");
        return;
      }
      audioUrl.current = URL.createObjectURL(await res.blob());
      const el = new Audio(audioUrl.current);
      el.onended = () => setPhase("yourTurn");
      audio.current = el;
      await play();
    },
    [play, releaseAudio],
  );

  const load = useCallback(async () => {
    setPhase("loading");
    setError(null);
    const res = await fetch(`/api/interviews/${interviewId}/question`, { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      setError(res ? await errorFrom(res) : "Connection lost while getting the question.");
      setPhase("error");
      return;
    }
    const q: Question = await res.json();
    setQuestion(q);
    await speak(q);
  }, [interviewId, speak]);

  useEffect(() => {
    // The ref keeps React's development double-run from asking twice.
    if (!started.current) {
      started.current = true;
      load();
    }
  }, [load]);

  useEffect(() => releaseAudio, [releaseAudio]);

  const speaker =
    phase === "speaking" ? "Interviewer is speaking" : phase === "yourTurn" ? "Your turn" : "Interviewer";

  return (
    <div className="mt-6 flex flex-col gap-6">
      <div className="flex items-center gap-3" aria-live="polite">
        <span
          className={`h-3 w-3 rounded-full ${phase === "speaking" ? "animate-pulse bg-blue-600" : "bg-zinc-300"}`}
        />
        <span className="font-medium">{speaker}</span>
      </div>

      <section className="rounded-lg border p-6">
        {question ? (
          <>
            <p className="text-sm text-zinc-500">
              Question {question.position} of {question.total}
            </p>
            <p className="mt-2 text-xl">{question.questionText}</p>
          </>
        ) : (
          phase === "loading" && <p className="text-zinc-500">The interviewer is preparing the first question…</p>
        )}
      </section>

      {phase === "blocked" && (
        <div>
          <p className="text-zinc-700">Your browser held back the sound. Click to hear the question.</p>
          <button onClick={play} className="mt-2 rounded-md bg-black px-5 py-2 text-white">
            Play question
          </button>
        </div>
      )}

      {phase === "yourTurn" && (
        <p className="text-zinc-600">Answering by voice arrives in the next update of the interview screen.</p>
      )}

      {phase === "error" && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900">
          <p>{error}</p>
          <button
            onClick={() => (question ? speak(question) : load())}
            className="mt-2 rounded-md border border-red-400 px-4 py-1"
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
