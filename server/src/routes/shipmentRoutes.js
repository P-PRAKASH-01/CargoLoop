import { Router } from "express";
import {
  addMilestone,
  createShipment,
  getShipment,
  listShipments,
  updateShipment
} from "../controllers/shipmentController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", listShipments);
router.post("/", authorize("admin"), createShipment);
router.get("/:id", getShipment);
router.patch("/:id", authorize("admin"), updateShipment);
router.post("/:id/milestones", authorize("admin", "agent"), addMilestone);

export default router;
