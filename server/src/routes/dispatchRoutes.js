import { Router } from "express";
import {
  createDispatch,
  getDispatch,
  listDispatches,
  updateDispatch,
  updateDispatchStatus
} from "../controllers/dispatchController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", listDispatches);
router.post("/", authorize("admin"), createDispatch);
router.get("/:id", getDispatch);
router.patch("/:id", authorize("admin"), updateDispatch);
router.post("/:id/status", authorize("admin", "agent"), updateDispatchStatus);

export default router;
