import type { Express } from "express";
import mongoose from "mongoose";
import { loadConfig } from "./config.js";
import { createRuntimeApp, initializeDatabase } from "./runtime.js";

export function configureVercelApp(
  app: Express,
  environment: NodeJS.ProcessEnv,
) {
  const config = loadConfig({
    ...environment,
    NODE_ENV: "production",
    TRUST_PROXY_HOPS: environment.TRUST_PROXY_HOPS ?? "1",
  });
  let initialization: Promise<void> | undefined;
  let initialized = false;
  let retryAfter = 0;

  app.disable("x-powered-by");
  app.use(async (req, _res, next) => {
    if (req.path !== "/api/v1/health" && !initialized) {
      if (!initialization && Date.now() >= retryAfter) {
        initialization = initializeDatabase(config)
          .then(() => {
            initialized = true;
          })
          .catch(() => {
            retryAfter = Date.now() + 5000;
            console.error("Vercel API database initialization failed");
          })
          .finally(() => {
            initialization = undefined;
          });
      }
      await initialization;
    }
    next();
  });
  app.use(
    createRuntimeApp(
      config,
      () => initialized && mongoose.connection.readyState === 1,
    ),
  );
  return app;
}
