import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { currentUser, login, logout, register } from "../controllers/authController.js";
import { authenticate } from "../middleware/auth.js";

const router = Router();

function createAuthLimiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler(_req, res) {
      res.status(429).json({
        success: false,
        error: { code: "RATE_LIMITED", message }
      });
    }
  });
}

router.post(
  "/register",
  createAuthLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: "Too many registration attempts. Try again later."
  }),
  register
);
router.post(
  "/login",
  createAuthLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: "Too many login attempts. Try again later."
  }),
  login
);
router.get("/me", authenticate, currentUser);
router.post("/logout", authenticate, logout);

export default router;
