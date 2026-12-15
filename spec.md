# AI Interview Simulator — v1 Spec

Dec 8, 2026 · Professor's version (source of truth). Based on the MVP spec by Ari Gross and Avi Maltz.

A signed-in user runs a mock behavioral interview by voice and gets a feedback report afterward. Every interview is saved, so the user can review it later and the team can evaluate and improve the product offline.

## Problem and users

There is no realistic way to practice a behavioral interview alone and find out how you came across. Today's AI voice modes cut you off when you pause to think, feel like a chat, and say nothing about your delivery.

- Primary users: students and new graduates preparing for internship or first-job interviews.
- Secondary users: job seekers changing roles who want to rehearse behavioral questions.

The product is for practice. It does not replace a real interviewer.

## User flow

1. Sign in with Google. On the first visit, read and accept the recording notice.
2. Set up the interview: optional target role, length, microphone check.
3. Interview by voice. The interviewer asks a question, you answer, you click Done answering, and it follows up on what you said.
4. End when the questions run out or you click End interview.
5. Read the report, then rate how useful it was.
6. Come back later and reopen any past interview from History.

## Screens

There are six screens. Mock-ups show layout only; every name and number in them is sample data.

- **Sign-in** has one button. A first-time user must accept the notice before reaching Setup.
- **Setup** shows how many interviews are left today and proves the microphone works before the interview can start.
- **Interview** shows who is talking, the question and the transcript. It has no scores, and the turn ends only on Done answering.
- **Report** leads with the three fixes. Each answer then gets a note with a quote, the four measures, and any flags.
- **History** is the user's own list. Delete only removes an interview from this list.
- **Team view** is for team and instructor accounts only. It includes failed interviews and ones the user deleted.

## Accounts and access

- **A1.** Google sign-in is the only way in. Nothing beyond the landing page works signed out. There is no passcode.
- **A2.** Any Google account may sign in. Classmates and peer reviewers need no invitation.
- **A3.** Each account may start at most 3 interviews per calendar day. At the cap, the Start button is disabled and shows when it resets.
- **A4.** On first sign-in the user must accept a notice that says: your voice and transcript are recorded and saved; the team and the instructor can read and hear them to improve the product; deleting an interview removes it from your History, but the team keeps its copy.
- **A5.** There are three roles. A User sees only their own interviews. Team and Instructor accounts also see every interview (Team view) and are exempt from the daily cap.
- **A6.** Team and Instructor accounts are named in a list of email addresses that can be changed without changing code.

## Setup and interview

- **S1.** The only interview type in v1 is Behavioral.
- **S2.** The user may type a target role, such as "Software intern". The questions fit that role.
- **S3.** The user picks a length: Short (3 questions) or Standard (5 questions).
- **S4.** Before starting, a microphone check shows the user that their voice is being picked up.
- **I1.** One interviewer, balanced and businesslike. It speaks each question aloud and shows it as text.
- **I2.** Answers are by voice only. There is no typed answer. A turn ends only when the user clicks Done answering. A pause never ends it.
- **I3.** After each answer the interviewer asks 1 or 2 follow-ups that refer to something specific the user said.
- **I4.** The interviewer starts speaking within 5 seconds of Done answering.
- **I5.** The screen shows who is talking, the current question, and a live transcript the user can hide. It shows no scores during the interview.
- **I6.** An answer may run 3 minutes. The user is warned at 2:30, and the turn ends at 3:00.
- **I7.** The interview ends when the questions run out or the user clicks End interview. An interview ended early still gets a report on the answers given.

## Feedback report

- **F1.** The report appears within 60 seconds of the interview ending. No feedback is given during the interview.
- **F2.** For each answer, a short note says how well it answered the question and quotes the transcript at least once.
- **F3.** For each answer, the report shows the four measures defined below.
- **F4.** The report ends with the top 3 things to fix. Each one is concrete and points to a specific answer.
- **F5.** The user rates the report from 1 to 5 and may add a comment. The rating is saved.

| Measure | Definition | Flagged when |
| --- | --- | --- |
| Filler words | Count of "um", "uh", "like" (as filler), "you know", "I mean", "sort of", "kind of", "basically" | More than 5 per minute |
| Answer length | Time from the user's first word to Done answering | Under 30 seconds or over 2 minutes |
| Rambling | The answer repeats a point or never reaches a result | The analyzer judges so, and quotes where |
| Time to start | Time from the end of the question to the user's first word | Over 10 seconds |

## History and saved data

- **H1.** History lists the user's interviews, newest first, with date, target role, length and status.
- **H2.** Opening one shows the full transcript, audio playback for each answer, and the report.
- **H3.** The user can delete an interview after confirming. It disappears from that user's History, but nothing is erased: the team and the instructor still see it in Team view, marked as deleted by the user.
- **D1.** Everything in the table below is saved in a database, and the audio in file storage. Nothing lives only in the browser.
- **D2.** A saved interview is enough to rerun the analyzer offline with a new prompt and compare the new report with the old one.

| Record | What is saved |
| --- | --- |
| Account | Google identity, email, name, role, first sign-in date, date the notice was accepted |
| Interview | Owner, target role, length, start and end time, status (completed, ended early, failed), whether the user deleted it |
| Turn | Question or follow-up text, its order, the answer transcript, the answer audio, time to start, answer length |
| Report | Per-answer notes, the four measures, the top 3 fixes |
| Report rating | Score from 1 to 5, comment |
| AI call log | Step (question, follow-up, transcription, report), prompt version, model, input, output, response time, cost, any error |

## Team view

The Team view is how the team evaluates and improves the product after the fact.

- **T1.** Team and Instructor accounts can list every user's interviews, including ones the user deleted, and open any of them: transcript, audio, report, rating and AI call logs.
- **T2.** One button exports all interviews, without audio, as a file for offline evaluation.
- **T3.** A summary shows interviews started, completed and failed; the average report rating; and the average AI cost per interview.

## Failure cases

A failure is always reported as a failure. The product never shows a report, a saved interview or a finished step that did not actually happen.

| Situation | Required behavior |
| --- | --- |
| Microphone blocked or missing | Explain how to enable it. The interview cannot start without a working microphone. |
| Unsupported browser | Say so on the Setup screen, before the interview starts. Supported: current Chrome, Edge and Safari on a laptop or desktop. |
| Nothing was transcribed | Ask the user to repeat the answer. Never move on with an empty answer. |
| AI service error or timeout | Tell the user in plain words and retry once. If it fails again, save the interview as failed with what was captured. A failed interview does not count toward the daily cap. |
| Connection lost or tab closed | Answers already given stay saved. The interview appears in History as ended early. |
| Report cannot be produced | The interview stays saved, and the Report screen offers a Retry button. |

## Privacy and security

- **P1.** A user cannot reach another user's interview, transcript or audio by any link or address.
- **P2.** Audio files are not publicly reachable. They play only for the owner, the team and the instructor.
- **P3.** No API key or other secret appears in the browser or in the repository.
- **P4.** Recordings and transcripts go only to the AI services that process them. They are not shared or used for anything else.
- **P5.** All traffic is over HTTPS.

## Acceptance checks

v1 is done when every check below passes on the live site.

| # | Do this | Passes when | Covers |
| --- | --- | --- | --- |
| 1 | Signed out, open the Setup and History addresses directly | Sign-in page appears and no content is shown | A1 |
| 2 | Sign in with a Google account the site has never seen | The notice appears and must be accepted before Setup | A2, A4 |
| 3 | In the middle of an answer, stay silent for 15 seconds, then keep talking | The turn does not end, and the transcript holds both parts | I2 |
| 4 | Mention a specific name or number in an answer | A follow-up refers to it | I3 |
| 5 | Finish a Short interview | Within 60 seconds the report shows a note with a quote for each answer, the four measures, and exactly 3 fixes | F1–F4 |
| 6 | Say "um" five times in one answer | The filler count for that answer is 4, 5 or 6 | F3 |
| 7 | End the interview after one answer | A report appears for that one answer | I7 |
| 8 | Sign out, sign back in, open the interview from History | Transcript, audio playback and report are all there and unchanged | H1, H2, D1 |
| 9 | Start a fourth interview on the same day | Start is disabled and shows the reset time | A3 |
| 10 | As a second user, open the first user's interview address | No content is shown | P1 |
| 11 | Sign in with a Team account and open Team view | Both users' interviews and their AI call logs are visible, and the export downloads | T1, T2 |
| 12 | Block the microphone and try to start an interview | Instructions for enabling it appear, and the interview does not start | Failure cases |
| 13 | Delete an interview | It is gone from that user's History and still appears in Team view, marked as deleted | H3, T1 |
| 14 | Search the page source and the repository for keys | None found | P3 |

## Not required in v1

- Technical or role-specific interviews
- Feedback on vocal tone and delivery
- More than one interviewer persona
- Feedback during the interview or after each question
- An animated avatar, video, or facial and emotion analysis
- A native mobile app
- Any language other than English
