// A small in-memory stand-in for the Supabase query builder, shared by the route tests (F3.3).
// Supports what the routes use: select / eq / is / order / insert / update, then maybeSingle / single or await.
// turns keep the real unique (interview_id, position) rule, so a race gives error code 23505.

export type Row = Record<string, unknown>;
export type Db = { interviews: Row[]; turns: Row[]; ai_calls: Row[] };

export const fake = {
  db: { interviews: [], turns: [], ai_calls: [] } as Db,
  inserts: [] as { table: string; row: Row }[],
  updates: [] as { table: string; patch: Row }[],
  reset(db: Partial<Db>) {
    fake.db = { interviews: [], turns: [], ai_calls: [], ...db };
    fake.inserts = [];
    fake.updates = [];
  },
};

let nextId = 1;
const newId = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(nextId++).padStart(12, "0")}`;

export function fakeSupabase() {
  return {
    from(table: keyof Db) {
      const filters: [string, unknown][] = [];
      let patch: Row | null = null;
      let insert: Row | null = null;
      let order: { col: string; asc: boolean } | null = null;

      const run = (): { data: Row[]; error: { code?: string; message: string } | null } => {
        const rows = fake.db[table];
        if (insert) {
          const row: Row = { id: newId(), ...(insert as Row) };
          if (table === "turns" && rows.some((r) => r.interview_id === row.interview_id && r.position === row.position)) {
            return { data: [], error: { code: "23505", message: "duplicate key" } };
          }
          rows.push(row);
          fake.inserts.push({ table, row });
          return { data: [row], error: null };
        }
        let hits = rows.filter((r) => filters.every(([c, v]) => (r[c] ?? null) === v));
        if (order) {
          const { col, asc } = order;
          hits = [...hits].sort((a, b) => ((a[col] as number) - (b[col] as number)) * (asc ? 1 : -1));
        }
        if (patch) {
          for (const r of hits) Object.assign(r, patch);
          if (hits.length) fake.updates.push({ table, patch });
        }
        return { data: hits, error: null };
      };

      const q = {
        select: () => q,
        eq: (col: string, val: unknown) => (filters.push([col, val]), q),
        is: (col: string, val: unknown) => (filters.push([col, val]), q),
        order: (col: string, opts?: { ascending?: boolean }) => ((order = { col, asc: opts?.ascending ?? true }), q),
        update: (p: Row) => ((patch = p), q),
        insert: (r: Row) => ((insert = r), q),
        maybeSingle: async () => {
          const { data, error } = run();
          return { data: data[0] ?? null, error };
        },
        single: async () => {
          const { data, error } = run();
          if (error) return { data: null, error };
          return data.length === 1 ? { data: data[0], error: null } : { data: null, error: { message: "not one row" } };
        },
        then: (resolve: (v: { data: Row[]; error: unknown }) => unknown) => resolve(run()),
      };
      return q;
    },
  };
}
