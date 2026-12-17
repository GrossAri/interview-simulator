import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake } from "./fake-supabase";

// Tests for POST /api/turns/[turnId]/response-time (F3.3, I4): owner only, validated, saved once.

vi.mock("@/lib/supabase/server", async () => ({ createClient: async () => (await import("./fake-supabase")).fakeSupabase() }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fakeSupabase } = await import("./fake-supabase");
  return { createAdminClient: () => fakeSupabase() };
});
vi.mock("@/lib/auth", () => ({ getAccount: vi.fn() }));

const { getAccount } = await import("@/lib/auth");
const { POST } = await import("@/app/api/turns/[turnId]/response-time/route");

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const INTERVIEW = "33333333-3333-4333-8333-333333333333";
const TURN1 = "44444444-4444-4444-8444-444444444441";
const TURN2 = "44444444-4444-4444-8444-444444444442";

function signIn(id: string | null) {
  vi.mocked(getAccount).mockResolvedValue((id ? { id, noticeAcceptedAt: "2026-12-16T00:00:00Z" } : null) as never);
}
async function post(body: unknown, turnId = TURN2) {
  const req = new Request(`http://localhost/api/turns/${turnId}/response-time`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const res = await POST(req, { params: Promise.resolve({ turnId }) } as Parameters<typeof POST>[1]);
  return res.status;
}
const turn2 = () => fake.db.turns[1];

beforeEach(() => {
  fake.reset({
    interviews: [{ id: INTERVIEW, owner_id: OWNER, target_role: null, length: "short", status: "in_progress", deleted_by_user_at: null }],
    turns: [
      { id: TURN1, interview_id: INTERVIEW, position: 1, response_ms: null },
      { id: TURN2, interview_id: INTERVIEW, position: 2, response_ms: null },
    ],
  });
  signIn(OWNER);
});

describe("response time (I4)", () => {
  it("401 signed out", async () => {
    signIn(null);
    expect(await post({ response_ms: 3200 })).toBe(401);
  });

  it("404 for another user's turn or a bad id, nothing saved", async () => {
    signIn(OTHER_USER);
    expect(await post({ response_ms: 3200 })).toBe(404);
    signIn(OWNER);
    expect(await post({ response_ms: 3200 }, "not-a-uuid")).toBe(404);
    expect(turn2().response_ms).toBeNull();
  });

  it("400 for the first question, a missing or invalid value", async () => {
    expect(await post({ response_ms: 3200 }, TURN1)).toBe(400);
    for (const bad of [{}, { response_ms: -1 }, { response_ms: 1.5 }, { response_ms: "3200" }, { response_ms: 600_001 }, "nope"]) {
      expect(await post(bad)).toBe(400);
    }
    expect(turn2().response_ms).toBeNull();
  });

  it("saves the value once; a second one is 409 and does not overwrite", async () => {
    expect(await post({ response_ms: 3200 })).toBe(200);
    expect(turn2().response_ms).toBe(3200);
    expect(await post({ response_ms: 9999 })).toBe(409);
    expect(turn2().response_ms).toBe(3200);
  });
});
