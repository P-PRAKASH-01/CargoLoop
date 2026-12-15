import assert from "node:assert/strict";
import test from "node:test";
import { authorize } from "../src/middleware/auth.js";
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
