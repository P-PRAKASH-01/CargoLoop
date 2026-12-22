import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { httpError } from "../utils/httpError.js";

export const SESSION_COOKIE_NAME = "cargoloop_session";
export const SESSION_MAX_AGE_MS = 60 * 60 * 1000;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw httpError(500, "SERVER_CONFIGURATION_ERROR", "JWT_SECRET must be at least 32 characters");
  }
  return secret;
}

export function readCookie(header, name) {
  for (const part of (header || "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return undefined;
}

export async function verifyAccessToken(token) {
  if (!token) {
    throw httpError(401, "UNAUTHENTICATED", "Authentication is required");
  }

  let claims;
  try {
    claims = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer: "cargoloop"
    });
  } catch (error) {
    if (error.status) {
      throw error;
    }
    throw httpError(401, "UNAUTHENTICATED", "Invalid or expired token");
  }

  if (typeof claims === "string" || !claims.sub || !Number.isInteger(claims.sessionVersion)) {
    throw httpError(401, "UNAUTHENTICATED", "Invalid or expired token");
  }

  const user = await User.findById(claims.sub).select("_id name email role +sessionVersion");
  if (!user || !sessionVersionMatches(claims.sessionVersion, user.sessionVersion)) {
    throw httpError(401, "UNAUTHENTICATED", "Invalid or expired token");
  }

  return user;
}

export function getAccessTokenFromRequest(req) {
  const cookieToken = readCookie(req.get("cookie"), SESSION_COOKIE_NAME);
  if (cookieToken) {
    return cookieToken;
  }

  const authorization = req.get("authorization") || "";
  const [scheme, token, extra] = authorization.split(" ");
  return scheme === "Bearer" && token && !extra ? token : undefined;
}

export function sessionVersionMatches(tokenVersion, userVersion) {
  return Number.isInteger(tokenVersion) && tokenVersion === userVersion;
}

export function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api",
    maxAge: SESSION_MAX_AGE_MS
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api"
  });
}

export async function authenticate(req, res, next) {
  const token = getAccessTokenFromRequest(req);
  if (!token) {
    return next(httpError(401, "UNAUTHENTICATED", "Authentication is required"));
  }

  try {
    req.user = await verifyAccessToken(token);
    return next();
  } catch (error) {
    return next(error);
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

export function createAccessToken(userId, sessionVersion = 0) {
  return jwt.sign({ sub: userId.toString(), sessionVersion }, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: "1h",
    issuer: "cargoloop"
  });
}
