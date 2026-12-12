// Marketplace hive entrypoint (`bun run backend/index.ts`).
// Ensures backend dependencies are installed on first start, then boots the Hono server in `src/index.ts`.

import { existsSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dir;
if (!existsSync(join(dir, "node_modules", "hono"))) {
  console.log("rss-reader backend: installing dependencies on first start...");
  const install = Bun.spawnSync(["bun", "install", "--frozen-lockfile"], {
    cwd: dir,
    stdout: "inherit",
    stderr: "inherit",
  });

  if (install.exitCode !== 0) {
    const fallback = Bun.spawnSync(["bun", "install"], {
      cwd: dir,
      stdout: "inherit",
      stderr: "inherit",
    });

    if (fallback.exitCode !== 0) {
      throw new Error(`bun install failed in ${dir} with exit code ${fallback.exitCode}`);
    }
  }
}

await import("./src/index.ts");
