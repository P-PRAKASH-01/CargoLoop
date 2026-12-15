import { httpError } from "../utils/httpError.js";
import { Buffer } from "node:buffer";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw httpError(400, "INVALID_INPUT", "Request body must be an object");
  }
}

export function parseRegistrationInput(body) {
  requireObject(body);

  if (Object.hasOwn(body, "role")) {
    throw httpError(400, "INVALID_INPUT", "Role cannot be set during registration");
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (name.length < 2 || name.length > 80) {
    throw httpError(400, "INVALID_INPUT", "Name must be between 2 and 80 characters");
  }
  if (email.length > 254 || !emailPattern.test(email)) {
    throw httpError(400, "INVALID_INPUT", "A valid email address is required");
  }
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    throw httpError(400, "INVALID_INPUT", "Password must be at least 8 characters and no more than 72 UTF-8 bytes");
  }

  return { name, email, password };
}

export function parseLoginInput(body) {
  requireObject(body);

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (email.length > 254 || !emailPattern.test(email)) {
    throw httpError(400, "INVALID_INPUT", "A valid email address is required");
  }
  if (password.length < 1 || Buffer.byteLength(password, "utf8") > 72) {
    throw httpError(400, "INVALID_INPUT", "Password is required");
  }

  return { email, password };
}
