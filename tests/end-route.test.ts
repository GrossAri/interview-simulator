import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake } from "./fake-supabase";

// Tests for POST /api/interviews/[id]/end (F3.3, I7): End interview -> ended_early, idempotent, owner only.

vi.mock("@/lib/supabase/server", async () => ({ createClient: async () => (await import("./fake-supabase")).fakeSupabase() }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fakeSupabase } = await import("./fake-supabase");
  return { createAdminClient: () => fakeSupabase() };
});
vi.mock("@/lib/auth", () => ({ getAccount: vi.fn() }));

const { getAccount } = await import("@/lib/auth");
const { POST } = await import("@/app/api/interviews/[id]/end/route");

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const INTERVIEW = "33333333-3333-4333-8333-333333333333";

function signIn(id: string | null, noticeAccepted = true) {
  vi.mocked(getAccount).mockResolvedValue(
    (id ? { id, noticeAcceptedAt: noticeAccepted ? "2026-12-16T00:00:00Z" : null } : null) as never,
  );
}
async function post(id = INTERVIEW) {
  const res = await POST(new Request(`http://localhost/api/interviews/${id}/end`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  } as Parameters<typeof POST>[1]);
  return { status: res.status, body: await res.json() };
}
const interview = () => fake.db.interviews[0];

beforeEach(() => {
  fake.reset({
    interviews: [{ id: INTERVIEW, owner_id: OWNER, target_role: null, length: "short", status: "in_progress", deleted_by_user_at: null }],
  });
  signIn(OWNER);
});

describe("End interview", () => {
  it("401 signed out or notice not accepted", async () => {
    signIn(null);
    expect((await post()).status).toBe(401);
    signIn(OWNER, false);
    expect((await post()).status).toBe(401);
    expect(interview().status).toBe("in_progress");
  });

  it("404 for another user's or a deleted interview, nothing changes", async () => {
    signIn(OTHER_USER);
    expect((await post()).status).toBe(404);
    signIn(OWNER);
    interview().deleted_by_user_at = "2026-12-17T00:00:00Z";
    expect((await post()).status).toBe(404);
    expect(interview().status).toBe("in_progress");
  });

  it("in progress -> ended_early with an end time", async () => {
    const { status, body } = await post();
    expect(status).toBe(200);
    expect(body).toEqual({ ended: true, status: "ended_early" });
    expect(interview()).toMatchObject({ status: "ended_early" });
    expect(interview().ended_at).toBeTruthy();
  });

  it("twice is fine and keeps the first end time", async () => {
    await post();
    const first = interview().ended_at;
    const { status, body } = await post();
    expect(status).toBe(200);
    expect(body.status).toBe("ended_early");
    expect(interview().ended_at).toBe(first);
  });

  it("a completed interview stays completed", async () => {
    interview().status = "completed";
    interview().ended_at = "2026-12-17T10:00:00Z";
    const { body } = await post();
    expect(body.status).toBe("completed");
    expect(interview()).toMatchObject({ status: "completed", ended_at: "2026-12-17T10:00:00Z" });
  });
});
