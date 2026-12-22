import { Router } from "express";
import {
  createCustomer,
  getCustomer,
  listCustomers,
  updateCustomer
} from "../controllers/customerController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", listCustomers);
router.post("/", authorize("admin"), createCustomer);
router.get("/:id", getCustomer);
router.patch("/:id", authorize("admin"), updateCustomer);

export default router;
