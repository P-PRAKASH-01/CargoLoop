import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate, authorize } from "../../middleware/auth.js";
import { evaluateRouteHandler, previewRouteHandler } from "./routeIntelligence.controller.js";

const router = Router();

const previewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler(_req, res) {
    res.status(429).json({
      success: false,
      error: { code: "RATE_LIMITED", message: "Too many route preview requests. Try again later." }
    });
  }
});

router.use(authenticate);
router.post("/preview", authorize("admin", "agent"), previewLimiter, previewRouteHandler);
router.post("/evaluate", authorize("admin", "agent"), previewLimiter, evaluateRouteHandler);

export default router;
