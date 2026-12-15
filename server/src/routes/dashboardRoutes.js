import { Router } from "express";
import { getDashboard } from "../controllers/reportController.js";
import { authenticate } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", getDashboard);

export default router;
