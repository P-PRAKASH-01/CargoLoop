import { Router } from "express";
import {
  getVehicleTelemetryHistory,
  ingestTraccarTelemetry,
  listGeofenceEvents,
  listLiveVehicles
} from "../controllers/telemetryController.js";
import { authenticate } from "../middleware/auth.js";
import { verifyTraccarSecret } from "../middleware/traccarAuth.js";

const router = Router();

router.post("/traccar", verifyTraccarSecret, ingestTraccarTelemetry);
router.get("/vehicles", authenticate, listLiveVehicles);
router.get("/vehicles/:id/history", authenticate, getVehicleTelemetryHistory);
router.get("/geofences/events", authenticate, listGeofenceEvents);

export default router;
