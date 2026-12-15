import { Router } from "express";
import { exportExceptionsCsv, getReports } from "../controllers/reportController.js";
import { authenticate } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", getReports);
router.get("/exceptions.csv", exportExceptionsCsv);

export default router;
