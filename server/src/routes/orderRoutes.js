import { Router } from "express";
import {
  createOrder,
  createShipmentFromOrder,
  getOrder,
  listOrders,
  updateOrder
} from "../controllers/orderController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", listOrders);
router.post("/", authorize("admin"), createOrder);
router.get("/:id", getOrder);
router.patch("/:id", authorize("admin"), updateOrder);
router.post("/:id/shipments", authorize("admin"), createShipmentFromOrder);

export default router;
