// Typed Hono application root. Exported as `AppType` for `frontend/src/lib/api.ts`'s `hc<AppType>("/api")`.

import { Hono } from "hono";
import { rssRoutes } from "./routes/rss";

const app = new Hono().route("/", rssRoutes);

export type AppType = typeof app;
export default app;
