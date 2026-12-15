import { Router } from "express";
import { listAgents } from "../controllers/userController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate, authorize("admin"));
router.get("/agents", listAgents);

export default router;
