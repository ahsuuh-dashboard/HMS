import { once } from "node:events";
import mongoose from "mongoose";
import { loadConfig } from "./config.js";
import { createRuntimeApp, initializeDatabase } from "./runtime.js";
import { startNotifications } from "./reporting/worker.js";

async function start() {
  const config = loadConfig(process.env);
  await initializeDatabase(config);
  const server = createRuntimeApp(config).listen(
    config.API_PORT,
    config.API_HOST,
  );
  await once(server, "listening");
  console.info("API listening on " + config.API_HOST + ":" + config.API_PORT);

  const stopNotifications = startNotifications(
    () => mongoose.connection.readyState === 1,
  );
  function shutdown() {
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    server.close(() => {
      void stopNotifications()
        .then(() => mongoose.disconnect())
        .then(
          () => clearTimeout(deadline),
          () => process.exit(1),
        );
    });
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void start().catch(async (error: unknown) => {
  console.error(
    error instanceof Error && !("code" in error)
      ? error.message
      : "API startup failed.",
  );
  process.exitCode = 1;
  await mongoose.disconnect();
});
