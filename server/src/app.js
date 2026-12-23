import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import auditRoutes from "./routes/auditRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import customerRoutes from "./routes/customerRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import dispatchRoutes from "./routes/dispatchRoutes.js";
import exceptionRoutes from "./routes/exceptionRoutes.js";
import fleetRoutes from "./routes/fleetRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import publicRoutes from "./routes/publicRoutes.js";
import reportRoutes from "./routes/reportRoutes.js";
import { routeIntelligenceRoutes } from "./modules/route-intelligence/index.js";
import shipmentRoutes from "./routes/shipmentRoutes.js";
import telemetryRoutes from "./routes/telemetryRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import { logError, requestObservability } from "./utils/logger.js";
import mongoose from "mongoose";

const app = express();
const allowedOrigin = new URL(process.env.CLIENT_URL || "http://localhost:5173").origin;

app.use(helmet());
app.use(requestObservability);
app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || origin === allowedOrigin);
  },
  credentials: true
}));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (req, res) => {
  let databaseReady = false;
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    try {
      await mongoose.connection.db.admin().command({ ping: 1 }, { maxTimeMS: 1000 });
      databaseReady = true;
    } catch (error) {
      logError("database.health_check_failed", error, { requestId: req.requestId });
    }
  }
  res.status(databaseReady ? 200 : 503).json({
    success: databaseReady,
    data: {
      status: databaseReady ? "ok" : "unavailable",
      database: databaseReady ? "connected" : "disconnected"
    },
    ...(!databaseReady
      ? { error: { code: "DATABASE_UNAVAILABLE", message: "Database is not ready" } }
      : {})
  });
});

app.use("/api/public", publicRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/fleet", fleetRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/dispatches", dispatchRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/shipments", shipmentRoutes);
app.use("/api/route-intelligence", routeIntelligenceRoutes);
app.use("/api/telemetry", telemetryRoutes);
app.use("/api/exceptions", exceptionRoutes);
app.use("/api/users", userRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
