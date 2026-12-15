import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { httpError } from "../utils/httpError.js";

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw httpError(500, "SERVER_CONFIGURATION_ERROR", "JWT_SECRET must be at least 32 characters");
  }
  return secret;
}

export async function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const [scheme, token] = authorization.split(" ");

  if (scheme !== "Bearer" || !token) {
    return next(httpError(401, "UNAUTHENTICATED", "Authentication is required"));
  }

  try {
    const claims = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer: "cargoloop"
    });
    if (typeof claims === "string" || !claims.sub) {
      return next(httpError(401, "UNAUTHENTICATED", "Invalid or expired token"));
    }

    const user = await User.findById(claims.sub).select("_id name email role");
    if (!user) {
      return next(httpError(401, "UNAUTHENTICATED", "Invalid or expired token"));
    }

    req.user = user;
    return next();
  } catch (error) {
    if (error.status) {
      return next(error);
    }
    return next(httpError(401, "UNAUTHENTICATED", "Invalid or expired token"));
  }
}

export function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(httpError(401, "UNAUTHENTICATED", "Authentication is required"));
    }
    if (!roles.includes(req.user.role)) {
      return next(httpError(403, "FORBIDDEN", "You do not have permission to perform this action"));
    }
    return next();
  };
}

export function createAccessToken(userId) {
  return jwt.sign({ sub: userId.toString() }, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
    issuer: "cargoloop"
  });
}
