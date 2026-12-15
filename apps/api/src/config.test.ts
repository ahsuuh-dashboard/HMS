import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "./config.js";

test("allows development liveness without MongoDB", () => {
  assert.equal(loadConfig({}).API_PORT, 3001);
  assert.equal(loadConfig({}).MONGODB_URI, undefined);
});

test("requires a MongoDB URI in production and rejects invalid configuration", () => {
  assert.throws(() => loadConfig({ NODE_ENV: "production" }), /MONGODB_URI/);
  assert.throws(() => loadConfig({ API_PORT: "70000" }), /API_PORT/);
  assert.throws(
    () => loadConfig({ MONGODB_URI: "https://example.test" }),
    /MONGODB_URI/,
  );
  const uri = "mongodb://127.0.0.1:27017/medaxis";
  assert.equal(
    loadConfig({
      NODE_ENV: "production",
      MONGODB_URI: uri,
      PUBLIC_ORIGIN: "https://medaxis.example",
    }).MONGODB_URI,
    uri,
  );
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: "production",
        MONGODB_URI: uri,
        PUBLIC_ORIGIN: "http://medaxis.example",
      }),
    /PUBLIC_ORIGIN/,
  );
  assert.throws(
    () => loadConfig({ SMTP_URL: "smtps://mail.example" }),
    /SMTP_URL/,
  );
});
