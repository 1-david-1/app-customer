/**
 * Kleine In-Memory-Attrappe für den Supabase-Client in Tests.
 * Unterstützt genau das, was GreenDesk nutzt: select/insert/update/delete mit eq, neq, lt, lte, gte, in, is,
 * order, limit, single, maybeSingle, plus erzeugte Spalten und Eindeutigkeit (Fehlercode 23505).
 * `calls` protokolliert jede ausgeführte Operation als "insert:email_outbox" usw.
 */
export type Row = Record<string, any>;
type Op = "select" | "insert" | "update" | "delete";
type Result = { data: any; error: { message: string; code?: string } | null };

export type FakeDbOptions = {
  failOn?: string | string[];
  /** true → Datei-Uploads in den Storage schlagen fehl. */
  failStorage?: boolean;
  tables?: Record<string, Row[]>;
  now?: () => Date;
};

const UNIQUES: Record<string, string[]> = {
  customers: ["company_id", "email_key"],
  inquiries: ["company_id", "reference"],
  companies: ["slug"],
};

export function fakeDb(opts: FakeDbOptions = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(opts.tables ?? {})) tables[name] = rows.map((r) => ({ ...r }));
  const calls: string[] = [];
  const uploads: { bucket: string; path: string; contentType?: string; size: number }[] = [];
  let seq = 0;
  const failing = new Set([opts.failOn ?? []].flat());
  const now = () => (opts.now ? opts.now() : new Date()).toISOString();

  const rowsOf = (t: string) => (tables[t] ??= []);

  function withDefaults(table: string, row: Row): Row {
    const out: Row = { ...row };
    out.id ??= `${table}-${++seq}`;
    out.created_at ??= now();
    if (table === "email_outbox") {
      out.status ??= "pending";
      out.attempts ??= 0;
      out.next_attempt_at ??= now();
    }
    if (table === "inquiries") {
      out.status ??= "new";
      out.review_state ??= "ok";
      out.archived_at ??= null;
      out.deleted_at ??= null;
      out.first_response_at ??= null;
      out.duplicate_of ??= null;
    }
    if (table === "customers" && typeof out.email === "string") out.email_key = out.email.toLowerCase();
    return out;
  }

  class Builder implements PromiseLike<Result> {
    private op: Op = "select";
    private payload: Row[] = [];
    private patch: Row = {};
    private filters: ((r: Row) => boolean)[] = [];
    private returning = false;
    private orderBy: { col: string; asc: boolean } | null = null;
    private max = Infinity;
    private mode: "many" | "single" | "maybe" = "many";

    constructor(private table: string) {}

    select(_cols?: string) {
      if (this.op === "select") this.returning = true;
      else this.returning = true;
      return this;
    }
    insert(r: Row | Row[]) {
      this.op = "insert";
      this.payload = [r].flat();
      return this;
    }
    update(p: Row) {
      this.op = "update";
      this.patch = p;
      return this;
    }
    delete() {
      this.op = "delete";
      return this;
    }
    eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
    neq(c: string, v: any) { this.filters.push((r) => r[c] !== v); return this; }
    lt(c: string, v: any) { this.filters.push((r) => r[c] < v); return this; }
    lte(c: string, v: any) { this.filters.push((r) => r[c] <= v); return this; }
    gte(c: string, v: any) { this.filters.push((r) => r[c] >= v); return this; }
    gt(c: string, v: any) { this.filters.push((r) => r[c] > v); return this; }
    like(c: string, pattern: string) {
      const re = new RegExp("^" + pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$");
      this.filters.push((r) => re.test(String(r[c] ?? "")));
      return this;
    }
    in(c: string, vs: any[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
    is(c: string, v: null) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
    not(c: string, _op: "is", v: null) { this.filters.push((r) => (r[c] ?? null) !== v); return this; }
    order(col: string, o?: { ascending?: boolean }) { this.orderBy = { col, asc: o?.ascending !== false }; return this; }
    limit(n: number) { this.max = n; return this; }
    single() { this.mode = "single"; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }

    then<A = Result, B = never>(
      onfulfilled?: ((v: Result) => A | PromiseLike<A>) | null,
      onrejected?: ((e: unknown) => B | PromiseLike<B>) | null,
    ): PromiseLike<A | B> {
      return Promise.resolve(this.run()).then(onfulfilled, onrejected);
    }

    private shape(rows: Row[]): Result {
      let out = rows.map((r) => ({ ...r }));
      if (this.orderBy) {
        const { col, asc } = this.orderBy;
        out.sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1));
      }
      out = out.slice(0, this.max);
      if (this.mode === "single") {
        return out.length === 1
          ? { data: out[0], error: null }
          : { data: null, error: { message: `single(): ${out.length} Zeilen`, code: "PGRST116" } };
      }
      if (this.mode === "maybe") return { data: out[0] ?? null, error: null };
      return { data: out, error: null };
    }

    private run(): Result {
      calls.push(`${this.op}:${this.table}`);
      if (failing.has(this.table)) return { data: null, error: { message: `Fehler in ${this.table} (Attrappe)` } };
      const list = rowsOf(this.table);
      const matches = () => list.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "select") return this.shape(matches());
      if (this.op === "insert") {
        const inserted: Row[] = [];
        for (const p of this.payload) {
          const row = withDefaults(this.table, p);
          const keys = UNIQUES[this.table];
          if (keys && list.some((r) => keys.every((k) => r[k] === row[k]))) {
            return { data: null, error: { message: `Eindeutigkeit verletzt in ${this.table}`, code: "23505" } };
          }
          list.push(row);
          inserted.push(row);
        }
        return this.returning ? this.shape(inserted) : { data: null, error: null };
      }
      if (this.op === "update") {
        const hit = matches();
        for (const r of hit) Object.assign(r, this.patch);
        return this.returning ? this.shape(hit) : { data: null, error: null };
      }
      const hit = matches();
      tables[this.table] = list.filter((r) => !hit.includes(r));
      return this.returning ? this.shape(hit) : { data: null, error: null };
    }
  }

  return {
    from: (table: string) => new Builder(table),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: Uint8Array, o?: { contentType?: string }) => {
          calls.push(`upload:${bucket}`);
          if (opts.failStorage) return { data: null, error: { message: "Storage-Fehler (Attrappe)" } };
          uploads.push({ bucket, path, contentType: o?.contentType, size: body.length });
          return { data: { path }, error: null };
        },
      }),
    },
    tables,
    calls,
    uploads,
  };
}

export type FakeDb = ReturnType<typeof fakeDb>;
