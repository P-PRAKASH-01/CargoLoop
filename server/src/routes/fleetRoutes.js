import { Router } from "express";
import {
  createDriver,
  createVehicle,
  getFleetMap,
  listDrivers,
  listVehicles,
  updateDriver,
  updateVehicle
} from "../controllers/fleetController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/map", getFleetMap);
router.get("/vehicles", listVehicles);
router.post("/vehicles", authorize("admin"), createVehicle);
router.patch("/vehicles/:id", authorize("admin"), updateVehicle);

router.get("/drivers", listDrivers);
router.post("/drivers", authorize("admin"), createDriver);
router.patch("/drivers/:id", authorize("admin"), updateDriver);

export default router;
