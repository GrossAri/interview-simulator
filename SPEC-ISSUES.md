# Problems in the spec

Ari Gross and Avi Maltz · MCON 368 · AI Interview Simulator

The assignment asks for the items in the shared spec (`spec.md`, "v1 Spec, Dec 8") that don't make sense: contradictions, things that are implausible or wrong, and things that read like artifacts of the way an AI writes specs. We wrote the MVP spec this came from, and found most of these while building it. Each item says what the spec says, what is wrong with it, and what our site does.

## Contradictions

**1. "Delete" that deletes nothing (H3, A4).**
H3: the user "can delete an interview… but nothing is erased: the team and the instructor still see it". The notice (A4) says the same. A button labeled Delete that keeps everything is misleading, and it is the kind of rule an AI adds to satisfy "keep data for evaluation" without noticing what it does to the user. It should be called *Hide from History*, or delete should really delete.
*Ours:* we built H3 as written, because acceptance check 13 tests it. The confirm dialog says plainly that the team keeps a copy.

**2. Recordings go "only to the AI services"… and to the team (P4 vs A4, T1).**
P4: "Recordings and transcripts go only to the AI services that process them." A4 and T1: the team and the instructor can read and hear every recording. Both can't be true.
*Ours:* the notice tells the user exactly who can hear them, which is the honest version.

**3. Vocal delivery is "not required"… and is half the report (Not required vs F3).**
"Feedback on vocal tone and delivery" is listed as not required in v1. But three of the four required measures are delivery: filler words, answer length, time to start. The line contradicts the measures table.
*Ours:* we built the four measures and added pace, pauses, pitch variation and loudness as labeled extras.

**4. Answers may run 3 minutes, but anything over 2 is flagged (I6 vs measures table).**
I6 lets an answer run to 3:00 and warns at 2:30. The table flags any answer "over 2 minutes". So the product invites a 2:30 answer and then marks it as too long. The warning should come at the length the report treats as a problem.
*Ours:* we built both as written.

**5. "A pause never ends a turn" vs a hard 3:00 cutoff (I2 vs I6).**
I2 says the turn ends *only* on Done answering. I6 says it ends at 3:00. One of the "only"s is wrong.
*Ours:* 3:00 wins (the answer is saved automatically), and pauses never end a turn.

**6. Retry once, and still finish in 60 seconds (Failure cases vs F1).**
Every AI call must "retry once". The report must appear "within 60 seconds". For a 9-answer interview one analyzer call can take 30–50 seconds, so a retry cannot fit. We found this when our report kept timing out.
*Ours:* the report gets one attempt with the whole time budget. If it fails, the Report screen shows a Retry button, as the "Report cannot be produced" row asks.

## Implausible or wrong

**7. Desktop only, for students (Failure cases vs Problem and users).**
"Supported: current Chrome, Edge and Safari on a laptop or desktop." The primary users are students, who mostly have a phone. Firefox is excluded for no reason: it records audio fine. The class grading criteria even include "usable on a phone."
*Ours:* we support phones, tablets and Firefox. A browser is only refused when it cannot record audio. Live captions are optional.

**8. The interviewer speaks "within 5 seconds" of Done answering (I4).**
Between Done answering and the next question, the audio must be uploaded and transcribed, the follow-up written by an LLM, and turned into speech. For a 2–3 minute answer, speech-to-text alone can take longer than 5 seconds. As a hard requirement it is not achievable with the stack the spec implies.
*Ours:* we measure it and log it per turn (`response_ms`). The screen shows the interviewer "thinking" so the wait is never blank.

**9. Counting fillers deterministically, including "like (as filler)" (measures table).**
Whether "like", "kind of" or "sort of" is a filler depends on meaning ("I'd like to", "what kind of tool"). Speech-to-text models also tend to drop "um" and "uh" unless told not to. Acceptance check 6's "4, 5 or 6" tolerance quietly admits this.
*Ours:* we prompt speech-to-text to keep fillers, and count with rules for those three phrases (with tests).

**10. "Rambling" is two different things (measures table).**
"Repeats a point or never reaches a result." Repetition is about delivery; "never reaches a result" is about structure (the R in STAR). One yes/no flag can't say which.
*Ours:* the analyzer gives the reason and a quote, and we show STAR separately.

**11. "Answer length" measures the click, not the answer (measures table).**
"Time from the user's first word to Done answering" includes however long the user sits silently before clicking. A user who finishes and then reads their notes gets a "long answer" flag.
*Ours:* we built it as written. Word timestamps would allow first word to last word.

**12. "Calendar day" without a time zone (A3).**
"At most 3 interviews per calendar day" and "shows when it resets", but whose day?
*Ours:* we chose midnight in New York (Eastern Time), including daylight-saving days, and show the reset time.

**13. "Tab closed → ended early" can't be known right away (Failure cases).**
A server cannot tell that a tab was closed. Something must decide when an interview is abandoned, and the spec doesn't say what.
*Ours:* an interview with no activity for 15 minutes is marked ended early.

**14. How many follow-ups, and what does "3 questions" mean? (I3, S3).**
"After each answer the interviewer asks 1 or 2 follow-ups." Do follow-up answers get follow-ups too? And is "Short (3 questions)" 3 answers or up to 9?
*Ours:* 3 main questions, each with up to 2 follow-ups, so 3–9 answers.

## AI artifacts

**15. Mock-ups that don't exist (Screens).**
"Mock-ups show layout only; every name and number in them is sample data." The spec has no mock-ups. This is boilerplate carried over from a template.

**16. "Team view" for a team that has no users (Team view, A5, A6).**
A "Team" role, an "Instructor" role and a Team view, without ever saying who the team is. The class asked about it in Slack and nobody knew. Students called it "something AI decided on, and pushed relentlessly" and "AI word-slop" for an admin page. It is developer tooling (logs, export, cost) written up as a product screen, with three roles where an "admin" list would do.
*Ours:* staff = the two of us and the instructor, from an environment variable (`TEAM_EMAILS`).

**17. A choice with one option (S1).**
"The only interview type in v1 is Behavioral." A requirement that exists only to rule out other types is scaffolding for a future version, not a v1 requirement.
*Ours:* no type picker. Setup simply says it's a behavioral interview.

**18. Requirements that are free (P5).**
"All traffic is over HTTPS." Any modern host (Vercel) does this by default. It reads as filler added to look complete.

**19. Marketing inside the requirements (Problem and users).**
"Today's AI voice modes cut you off when you pause to think, feel like a chat, and say nothing about your delivery." That is a pitch, not a requirement, and nothing in the spec checks it.

**20. "Rerun the analyzer offline" (D2).**
The analyzer is an online API call, so "offline" means "later, from saved data". The intent (save enough to rerun with a new prompt) is good; the wording is AI jargon.
*Ours:* every AI call is logged with its prompt version, input, output, time and cost, so a report can be rerun.
