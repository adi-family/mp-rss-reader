// Ambient stubs so frontend's `tsc -b` can resolve `AppType` from `backend/src/app.ts`
// without pulling `@types/bun` or `@types/node` into the browser tsconfig.

declare module "bun:sqlite" {
  export class Database {
    constructor(filename?: string, options?: unknown);
    exec(sql: string): void;
    close(): void;
    query<T = unknown, P extends unknown[] = unknown[]>(sql: string): {
      all(...params: P): T[];
      get(...params: P): T | null;
      run(...params: P): { changes: number; lastInsertRowid: number | bigint };
    };
    transaction<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R;
  }
}

declare module "node:fs" {
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
}

declare module "node:path" {
  export function dirname(p: string): string;
  export function join(...paths: string[]): string;
}

declare const process: { env: Record<string, string | undefined> };

interface ImportMeta {
  readonly dir: string;
}
