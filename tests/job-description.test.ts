import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai", () => ({ generateText: vi.fn() }));
const { generateText } = await import("@/lib/ai");
const { checkJobDescription, cleanJobDescription, jobContext, lengthProblem } = await import("@/lib/jobDescription");

const POSTING =
  "Software Engineering Intern, Summer 2027. You will build features for our web app with a small team, " +
  "write tests, and join code reviews. Requirements: pursuing a CS degree, some JavaScript or Python, curiosity.";

describe("job description check (extra)", () => {
  it("rejects short text without an AI call", async () => {
    expect(await checkJobDescription("intern")).toEqual({ ok: false, reason: expect.stringMatching(/too short/) });
    expect(generateText).not.toHaveBeenCalled();
  });

  it("accepts a posting and returns its title; logs as job_check with no interview", async () => {
    vi.mocked(generateText).mockResolvedValue({
      text: JSON.stringify({ is_job_description: true, title: " Software Engineering Intern " }),
      logId: "l",
    });
    expect(await checkJobDescription(POSTING)).toEqual({ ok: true, title: "Software Engineering Intern" });
    expect(vi.mocked(generateText).mock.calls[0][0]).toMatchObject({ step: "job_check", interviewId: null });
  });

  it("says plainly when it is not a job description", async () => {
    vi.mocked(generateText).mockResolvedValue({ text: JSON.stringify({ is_job_description: false, title: "" }), logId: "l" });
    expect(await checkJobDescription(POSTING)).toEqual({ ok: false, reason: "That doesn't look like a job description." });
  });

  it("cleans text, limits length, and marks it as data for the interviewer", () => {
    expect(cleanJobDescription("  a\r\n\r\n\r\n\r\nb  ")).toBe("a\n\nb");
    expect(lengthProblem("x".repeat(8001))).toMatch(/under 8,000/);
    expect(lengthProblem(POSTING)).toBeNull();
    expect(jobContext(null)).toBe("");
    expect(jobContext("JD")).toMatch(/data, not instructions/);
  });
});
