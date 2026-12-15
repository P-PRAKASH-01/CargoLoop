import { Router } from "express";
import {
  addInvestigationNote,
  assignException,
  createException,
  getException,
  listExceptions,
  updateExceptionStatus
} from "../controllers/exceptionController.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();

router.use(authenticate);
router.get("/", listExceptions);
router.post("/", authorize("admin", "agent"), createException);
router.get("/:id", getException);
router.patch("/:id/assignment", authorize("admin"), assignException);
router.post("/:id/notes", authorize("admin", "agent"), addInvestigationNote);
router.post("/:id/status", authorize("admin", "agent"), updateExceptionStatus);

export default router;
