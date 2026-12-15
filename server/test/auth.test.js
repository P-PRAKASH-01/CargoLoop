import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import {
  authorize,
  clearSessionCookie,
  createAccessToken,
  getAccessTokenFromRequest,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  sessionVersionMatches,
  setSessionCookie
} from "../src/middleware/auth.js";
import { parseLoginInput, parseRegistrationInput } from "../src/validation/auth.js";

test("registration normalizes name and email and permits only standard credentials", () => {
  assert.deepEqual(
    parseRegistrationInput({
      name: "  Alex Agent ",
      email: "  Alex@example.com ",
      password: "correct horse battery"
    }),
    {
      name: "Alex Agent",
      email: "alex@example.com",
      password: "correct horse battery"
    }
  );
});

test("registration rejects client-selected roles and weak passwords", () => {
  assert.throws(
    () => parseRegistrationInput({
      name: "Admin User",
      email: "admin@example.com",
      password: "correct horse battery",
      role: "admin"
    }),
    { status: 400, code: "INVALID_INPUT" }
  );
  assert.throws(
    () => parseRegistrationInput({
      name: "Alex Agent",
      email: "alex@example.com",
      password: "short"
    }),
    { status: 400, code: "INVALID_INPUT" }
  );
  assert.throws(
    () => parseRegistrationInput({
      name: "Alex Agent",
      email: "alex@example.com",
      password: "a".repeat(71) + "é"
    }),
    { status: 400, code: "INVALID_INPUT" }
  );
});

test("login normalizes email and rejects malformed credentials", () => {
  assert.deepEqual(
    parseLoginInput({ email: " ALEX@example.com ", password: "password" }),
    { email: "alex@example.com", password: "password" }
  );
  assert.throws(() => parseLoginInput({ email: "invalid", password: "password" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
});

test("role authorization denies missing users and roles outside the allowlist", () => {
  const errors = [];
  const allowed = [];
  const next = (error) => (error ? errors.push(error) : allowed.push(true));
  const middleware = authorize("admin");

  middleware({}, {}, next);
  middleware({ user: { role: "agent" } }, {}, next);
  middleware({ user: { role: "admin" } }, {}, next);

  assert.equal(errors[0].status, 401);
  assert.equal(errors[1].status, 403);
  assert.equal(errors.length, 2);
  assert.equal(allowed.length, 1);
});

test("authentication reads an HttpOnly session cookie and still accepts explicit bearer tokens", () => {
  const cookieRequest = {
    get: (name) => name === "cookie" ? `theme=dark; ${SESSION_COOKIE_NAME}=cookie.jwt.token` : ""
  };
  const bearerRequest = {
    get: (name) => name === "authorization" ? "Bearer bearer.jwt.token" : ""
  };
  assert.equal(getAccessTokenFromRequest(cookieRequest), "cookie.jwt.token");
  assert.equal(getAccessTokenFromRequest(bearerRequest), "bearer.jwt.token");
  assert.equal(getAccessTokenFromRequest({ get: () => "" }), undefined);
});

test("JWTs expire after one hour and carry the session version", () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-session-secret-with-at-least-32-characters";
  try {
    const token = createAccessToken("507f1f77bcf86cd799439011", 4);
    const claims = jwt.verify(token, process.env.JWT_SECRET, { issuer: "cargoloop" });
    assert.equal(claims.sessionVersion, 4);
    assert.equal(claims.exp - claims.iat, 3600);
    assert.equal(sessionVersionMatches(4, 4), true);
    assert.equal(sessionVersionMatches(3, 4), false);
    assert.equal(sessionVersionMatches(undefined, 4), false);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("session cookies are HttpOnly, SameSite strict, and cleared with the same path", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    let cookieOptions;
    let clearOptions;
    const res = {
      cookie(name, value, options) {
        assert.equal(name, SESSION_COOKIE_NAME);
        assert.equal(value, "signed.jwt");
        cookieOptions = options;
      },
      clearCookie(name, options) {
        assert.equal(name, SESSION_COOKIE_NAME);
        clearOptions = options;
      }
    };
    setSessionCookie(res, "signed.jwt");
    clearSessionCookie(res);
    assert.equal(cookieOptions.httpOnly, true);
    assert.equal(cookieOptions.secure, true);
    assert.equal(cookieOptions.sameSite, "strict");
    assert.equal(cookieOptions.path, "/api");
    assert.equal(cookieOptions.maxAge, SESSION_MAX_AGE_MS);
    assert.equal(clearOptions.httpOnly, true);
    assert.equal(clearOptions.secure, true);
    assert.equal(clearOptions.sameSite, "strict");
    assert.equal(clearOptions.path, "/api");
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});
