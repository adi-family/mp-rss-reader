#!/usr/bin/env bun
// Run once by the platform's own command (`template.toml`'s `command`), right after `bun create`
// lands these files. Does what a `bun create` download cannot do on its own:
//
// 1. writes `.adi/hive.yaml`, which needs this dashboard's real hostname ($ADI_DASHBOARD_HOST);
// 2. runs `bun install` in `frontend/` and `backend/` — each is its own Bun package, and since
//    there is no package.json at the repository root, `bun create` does not install either one
//    for us (confirmed on bun 1.3.14: it only auto-installs when the destination gets a root
//    `package.json`).
//
// The platform never substitutes a placeholder itself (see
// ~/.adi/mono/templates/vite-react/template.toml), so this is the one place that happens, and a
// failure here — surfaced with a non-zero exit — is what makes the platform remove the half-built
// directory rather than report success for a dashboard that cannot run.

const dir = process.env.ADI_DASHBOARD_DIR;
const host = process.env.ADI_DASHBOARD_HOST;
if (!dir || !host) {
  console.error("adi-init: ADI_DASHBOARD_DIR and ADI_DASHBOARD_HOST must both be set");
  process.exit(1);
}

// One dashboard is one origin (see ../README.md): both services declare the same `proxy.host`,
// the frontend owns `/` and the backend claims `/api`. Each service's `working_dir` is its own
// package directory, and `run` names the real command directly — never a `package.json` script
// the hive file would have to trust. No port is declared: adi-hive leases one per service and
// injects it as `$PORT`; `vite.config.ts` and `backend/src/index.ts` read it from there.
const hive = `version: "1"

services:
  frontend:
    restart: always
    proxy:
      host: ${host}
    runner:
      type: script
      script:
        run: bun x vite
        working_dir: frontend

  backend:
    restart: always
    proxy:
      host: ${host}
      path: /api
    runner:
      type: script
      script:
        run: bun --watch src/index.ts
        working_dir: backend
`;

await Bun.write(`${dir}/.adi/hive.yaml`, hive);
console.log(`adi-init: wrote ${dir}/.adi/hive.yaml for ${host}`);

for (const sub of ["frontend", "backend"]) {
  console.log(`adi-init: bun install in ${sub}/`);
  const proc = Bun.spawn(["bun", "install"], {
    cwd: `${dir}/${sub}`,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code !== 0) {
    console.error(`adi-init: bun install failed in ${sub}/ (exit ${code})`);
    process.exit(code);
  }
}
