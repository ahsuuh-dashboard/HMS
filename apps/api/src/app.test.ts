import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import {
  apiErrorSchema,
  healthSchema,
  readinessSchema,
} from "@medaxis/validation";
import { createApp } from "./app.js";

test("reports liveness and reflects database readiness through HTTP", async (context) => {
  let ready = false;
  const server = createApp(async () => ready).listen(0, "127.0.0.1");
  context.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port + "/api/v1";

  const health = await fetch(base + "/health");
  assert.equal(health.status, 200);
  assert.deepEqual(healthSchema.parse(await health.json()), { status: "ok" });

  const unavailable = await fetch(base + "/ready");
  assert.equal(unavailable.status, 503);
  assert.equal(
    readinessSchema.parse(await unavailable.json()).status,
    "unavailable",
  );

  ready = true;
  const available = await fetch(base + "/ready");
  assert.equal(available.status, 200);
  assert.equal(readinessSchema.parse(await available.json()).status, "ready");

  const missing = await fetch(base + "/missing");
  assert.equal(missing.status, 404);
  const body = apiErrorSchema.parse(await missing.json());
  assert.equal(body.requestId, missing.headers.get("X-Request-Id"));
  assert.equal(body.code, "NOT_FOUND");
});
