import { describe, expect, it, vi } from "vitest";

// Failure cases: after the AI helper's one retry fails too, the interview is saved as failed and the user is told
// plainly. Only an interview still in progress changes (a completed one is never turned into failed).
const updates: { patch: Record<string, unknown>; filters: [string, unknown][] }[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const u = { patch: {} as Record<string, unknown>, filters: [] as [string, unknown][] };
      const chain = {
        update(patch: Record<string, unknown>) {
          u.patch = patch;
          updates.push(u);
          return chain;
        },
        eq(col: string, val: unknown) {
          u.filters.push([col, val]);
          return chain;
        },
        then(resolve: (v: { error: null }) => void) {
          resolve({ error: null });
        },
      };
      return chain;
    },
  }),
}));
const { failInterview } = await import("@/lib/lifecycle");

describe("failInterview", () => {
  it("saves failed (only if in progress) and says so in plain words", async () => {
    const res = await failInterview("i-1", "Your answer could not be transcribed");
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.code).toBe("interview_failed");
    expect(body.error).toMatch(/^Your answer could not be transcribed \(the AI service failed twice\)/);
    expect(body.error).toMatch(/does not count toward your daily limit/);
    expect(updates[0].patch.status).toBe("failed");
    expect(updates[0].filters).toEqual([
      ["id", "i-1"],
      ["status", "in_progress"],
    ]);
  });
});
