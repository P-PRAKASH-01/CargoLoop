import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { connectDatabase } from "./config/db.js";
import { loadEnvironment, validateEnvironment } from "./config/env.js";
import { closeSocketServer, initSocketServer } from "./realtime/socket.js";
import { log, logError } from "./utils/logger.js";
import { startOtpOutboxWorker, stopOtpOutboxWorker } from "./utils/otpOutboxWorker.js";

loadEnvironment();

export async function start() {
  const config = validateEnvironment();
  const { default: app } = await import("./app.js");
  app.set("trust proxy", config.trustProxy);
  await connectDatabase(process.env.MONGODB_URI);

  const server = createServer(app);
  initSocketServer(server, { clientOrigin: config.clientOrigin });
  try {
    await new Promise((resolve, reject) => {
      const onError = (error) => reject(error);
      server.once("error", onError);
      server.listen(config.port, () => {
        server.off("error", onError);
        resolve();
      });
    });
  } catch (error) {
    if (server.listening) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    await mongoose.disconnect();
    throw error;
  }

  log("info", "server.started", { port: config.port });
  startOtpOutboxWorker();
  mongoose.connection.on("disconnected", () => log("warn", "database.disconnected"));

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopOtpOutboxWorker();
    log("info", "server.shutdown_started", { signal });
    const forceCloseTimer = setTimeout(() => {
      log("warn", "server.shutdown_forced", { signal });
      server.closeAllConnections();
    }, 10_000);
    forceCloseTimer.unref();

    server.close(async (error) => {
      clearTimeout(forceCloseTimer);
      await closeSocketServer();
      try {
        await mongoose.disconnect();
      } catch (disconnectError) {
        logError("database.disconnect_failed", disconnectError);
        process.exitCode = 1;
      }
      if (error) {
        logError("server.shutdown_failed", error);
        process.exitCode = 1;
      } else {
        log("info", "server.shutdown_complete", { signal });
      }
    });
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().catch(async (error) => {
    logError("server.start_failed", error);
    try {
      await mongoose.disconnect();
    } catch (disconnectError) {
      logError("database.disconnect_failed", disconnectError);
    }
    process.exitCode = 1;
  });
}
