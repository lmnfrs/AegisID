export type Deferred<T = void> = {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
};

export function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export type SqlTraceOp = "first" | "run" | "all" | "raw" | "batch";

export type SqlTraceEntry = {
  step: number;
  tMs: number;
  tag: string;
  op: SqlTraceOp;
  sql: string;
  summary: string;
};

export type BarrierHookContext = {
  tag: string;
  op: SqlTraceOp;
  sql: string;
};

export type BarrierHook = {
  tag?: string;
  op?: SqlTraceOp;
  sqlIncludes?: string;
  once?: boolean;
  before?: (ctx: BarrierHookContext) => Promise<void> | void;
  after?: (ctx: BarrierHookContext & { result: unknown }) => Promise<void> | void;
};

export type SqlTraceCollector = {
  startMs: number;
  entries: SqlTraceEntry[];
};

export function createSqlTrace(): SqlTraceCollector {
  return { startMs: Date.now(), entries: [] };
}

type StmtMeta = {
  rawStmt: D1PreparedStatement;
  sql: string;
};

const stmtMetaMap = new WeakMap<object, StmtMeta>();

function matchesHook(hook: BarrierHook, ctx: BarrierHookContext): boolean {
  if (hook.tag !== undefined && hook.tag !== ctx.tag) return false;
  if (hook.op !== undefined && hook.op !== ctx.op) return false;
  if (hook.sqlIncludes !== undefined && !ctx.sql.includes(hook.sqlIncludes)) return false;
  return true;
}

function summarizeResult(op: SqlTraceOp, result: unknown): string {
  if (op === "first") {
    return result === null ? "null" : "row";
  }
  if (op === "run") {
    const r = result as D1Result<unknown>;
    return `changes=${r.meta?.changes ?? 0}`;
  }
  if (op === "all") {
    const r = result as D1Result<unknown>;
    return `rows=${r.results?.length ?? 0}`;
  }
  if (op === "raw") {
    const r = result as unknown[];
    return `rawRows=${r.length}`;
  }
  const arr = result as D1Result<unknown>[];
  return `batch[${arr.length}] changes=[${arr.map((r) => r.meta?.changes ?? 0).join(",")}]`;
}

export function createBarrierDb(
  realDb: D1Database,
  trace: SqlTraceCollector,
  tag: string,
  hooks: BarrierHook[] = [],
): D1Database {
  const activeHooks = [...hooks];

  async function runMatchingBefore(ctx: BarrierHookContext): Promise<BarrierHook[]> {
    const fired: BarrierHook[] = [];
    for (let i = activeHooks.length - 1; i >= 0; i--) {
      const hook = activeHooks[i];
      if (!matchesHook(hook, ctx)) continue;
      if (hook.once) activeHooks.splice(i, 1);
      fired.push(hook);
    }
    fired.reverse();
    for (const hook of fired) {
      if (hook.before) await hook.before(ctx);
    }
    return fired;
  }

  async function runMatchingAfter(fired: BarrierHook[], ctx: BarrierHookContext, result: unknown): Promise<void> {
    for (const hook of fired) {
      if (hook.after) await hook.after({ ...ctx, result });
    }
  }

  function wrapStatement(rawStmt: D1PreparedStatement, sql: string): D1PreparedStatement {
    const wrapped: D1PreparedStatement = {
      bind(...values: unknown[]): D1PreparedStatement {
        const boundRaw = rawStmt.bind(...values);
        return wrapStatement(boundRaw, sql);
      },
      async first<T = unknown>(colName?: string): Promise<T | null> {
        const ctx: BarrierHookContext = { tag, op: "first", sql };
        const fired = await runMatchingBefore(ctx);
        const res = colName !== undefined ? await rawStmt.first<T>(colName) : await rawStmt.first<T>();
        trace.entries.push({
          step: trace.entries.length + 1,
          tMs: Date.now() - trace.startMs,
          tag,
          op: "first",
          sql,
          summary: summarizeResult("first", res),
        });
        await runMatchingAfter(fired, ctx, res);
        return res;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const ctx: BarrierHookContext = { tag, op: "run", sql };
        const fired = await runMatchingBefore(ctx);
        const res = await rawStmt.run<T>();
        trace.entries.push({
          step: trace.entries.length + 1,
          tMs: Date.now() - trace.startMs,
          tag,
          op: "run",
          sql,
          summary: summarizeResult("run", res),
        });
        await runMatchingAfter(fired, ctx, res);
        return res;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const ctx: BarrierHookContext = { tag, op: "all", sql };
        const fired = await runMatchingBefore(ctx);
        const res = await rawStmt.all<T>();
        trace.entries.push({
          step: trace.entries.length + 1,
          tMs: Date.now() - trace.startMs,
          tag,
          op: "all",
          sql,
          summary: summarizeResult("all", res),
        });
        await runMatchingAfter(fired, ctx, res);
        return res;
      },
      async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
        const ctx: BarrierHookContext = { tag, op: "raw", sql };
        const fired = await runMatchingBefore(ctx);
        const res = options !== undefined
          ? await rawStmt.raw<T>(options as { columnNames: true })
          : await rawStmt.raw<T>();
        trace.entries.push({
          step: trace.entries.length + 1,
          tMs: Date.now() - trace.startMs,
          tag,
          op: "raw",
          sql,
          summary: summarizeResult("raw", res),
        });
        await runMatchingAfter(fired, ctx, res);
        return res as T[];
      },
    };
    stmtMetaMap.set(wrapped, { rawStmt, sql });
    return wrapped;
  }

  return {
    prepare(query: string): D1PreparedStatement {
      return wrapStatement(realDb.prepare(query), query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const rawStmts: D1PreparedStatement[] = [];
      const sqlList: string[] = [];
      for (const s of statements) {
        const meta = stmtMetaMap.get(s);
        rawStmts.push(meta ? meta.rawStmt : s);
        sqlList.push(meta ? meta.sql : "<raw>");
      }
      const joinedSql = sqlList.join(" || ");
      const ctx: BarrierHookContext = { tag, op: "batch", sql: joinedSql };
      const fired = await runMatchingBefore(ctx);
      const res = await realDb.batch<T>(rawStmts);
      trace.entries.push({
        step: trace.entries.length + 1,
        tMs: Date.now() - trace.startMs,
        tag,
        op: "batch",
        sql: joinedSql,
        summary: summarizeResult("batch", res),
      });
      await runMatchingAfter(fired, ctx, res);
      return res;
    },
    exec(query: string): Promise<D1ExecResult> {
      return realDb.exec(query);
    },
    withSession(constraintOrBookmark?: string): D1DatabaseSession {
      return realDb.withSession(constraintOrBookmark);
    },
    dump(): Promise<ArrayBuffer> {
      return realDb.dump();
    },
  };
}

export function recordEvidence(entry: Record<string, unknown>): void {
  console.log(`[RACE_EVIDENCE] ${JSON.stringify(entry)}`);
}
