import { randomUUID } from "node:crypto";
import express from "express";
import type { ErrorRequestHandler } from "express";
import type {
  ApiErrorResponse,
  HealthResponse,
  ReadinessResponse,
} from "@medaxis/types";
import { HttpError } from "./http-error.js";
import { createAuthRouter, type AuthOptions } from "./auth/routes.js";

const handleError: ErrorRequestHandler<
  Record<string, string>,
  ApiErrorResponse
> = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = res.getHeader("X-Request-Id") as string;
  if (error instanceof HttpError) {
    res
      .status(error.status)
      .json({ code: error.code, message: error.message, requestId });
    return;
  }
  const invalidJson =
    error instanceof SyntaxError &&
    "type" in error &&
    error.type === "entity.parse.failed";
  if (invalidJson) {
    res
      .status(400)
      .json({ code: "INVALID_JSON", message: "Invalid JSON body", requestId });
    return;
  }
  if (
    error instanceof Error &&
    "type" in error &&
    error.type === "entity.too.large"
  ) {
    res.status(413).json({
      code: "PAYLOAD_TOO_LARGE",
      message: "Request body too large",
      requestId,
    });
    return;
  }

  console.error("Unhandled API error", { requestId });
  res.status(500).json({
    code: "INTERNAL_ERROR",
    message: "Unexpected server error",
    requestId,
  });
};

export function createApp(
  checkDatabase: () => Promise<boolean>,
  auth?: AuthOptions,
  trustProxyHops = 0,
) {
  const app = express();
  if (trustProxyHops) app.set("trust proxy", trustProxyHops);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "X-Request-Id": randomUUID(),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; frame-ancestors 'none'; sandbox",
    });
    if (req.secure && auth?.origin.startsWith("https://"))
      res.set("Strict-Transport-Security", "max-age=31536000");
    next();
  });
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/v1/health", (_req, res: express.Response<HealthResponse>) => {
    res.json({ status: "ok" });
  });
  app.get(
    "/api/v1/ready",
    async (_req, res: express.Response<ReadinessResponse>) => {
      const ready = await checkDatabase();
      res
        .status(ready ? 200 : 503)
        .json({ status: ready ? "ready" : "unavailable" });
    },
  );
  if (auth) app.use("/api/v1", createAuthRouter(auth));
  app.use((_req, res: express.Response<ApiErrorResponse>) => {
    res.status(404).json({
      code: "NOT_FOUND",
      message: "Route not found",
      requestId: res.getHeader("X-Request-Id") as string,
    });
  });
  app.use(handleError);
  return app;
}
