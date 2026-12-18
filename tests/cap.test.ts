import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const { startOfTodayET } = await import("@/lib/cap");
const { lastActivity, STALE_MS } = await import("@/lib/lifecycle");

// A3: the daily cap's calendar day is New York time (ARCHITECTURE decision c), including the days clocks change.
describe("startOfTodayET", () => {
  it.each([
    ["2026-12-17T20:30:00Z", "2026-12-17T05:00:00.000Z"], // 3:30 PM EST
    ["2026-12-18T04:59:00Z", "2026-12-17T05:00:00.000Z"], // 11:59 PM EST, still the 17th
    ["2026-12-18T05:01:00Z", "2026-12-18T05:00:00.000Z"], // 12:01 AM EST on the 18th
    ["2026-07-04T03:00:00Z", "2026-07-03T04:00:00.000Z"], // summer time, 11 PM EDT on the 3rd
    ["2026-03-08T12:00:00Z", "2026-03-08T05:00:00.000Z"], // clocks go forward that morning
    ["2026-11-01T12:00:00Z", "2026-11-01T04:00:00.000Z"], // clocks go back that morning
  ])("%s -> %s", (now, midnight) => {
    expect(startOfTodayET(new Date(now)).toISOString()).toBe(midnight);
  });
});

// Failure cases: "connection lost or tab closed" -> ended early after 15 minutes without activity.
describe("lastActivity", () => {
  it("is the latest of the start, each turn's creation and each answer", () => {
    const row = {
      started_at: "2026-12-17T20:00:00Z",
      turns: [
        { created_at: "2026-12-17T20:00:05Z", answered_at: "2026-12-17T20:02:00Z" },
        { created_at: "2026-12-17T20:02:04Z", answered_at: null },
      ],
    };
    expect(new Date(lastActivity(row)).toISOString()).toBe("2026-12-17T20:02:04.000Z");
  });

  it("is the start when there are no turns", () => {
    expect(lastActivity({ started_at: "2026-12-17T20:00:00Z", turns: [] })).toBe(Date.parse("2026-12-17T20:00:00Z"));
  });

  it("uses a 15-minute limit", () => {
    expect(STALE_MS).toBe(15 * 60 * 1000);
  });
});
