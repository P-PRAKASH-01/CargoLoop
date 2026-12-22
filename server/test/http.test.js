import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import app from "../src/app.js";

async function withServer(run) {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(origin);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("health reports database unavailability and responses include security and request headers", async () => {
  await withServer(async (origin) => {
    const response = await fetch(`${origin}/api/health`);
    const payload = await response.json();
    assert.equal(response.status, 503);
    assert.equal(payload.error.code, "DATABASE_UNAVAILABLE");
    assert.match(response.headers.get("x-request-id"), /^[0-9a-f-]{36}$/i);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.ok(response.headers.get("content-security-policy"));
  });
});

test("CORS reflects only the configured application origin", async () => {
  await withServer(async (origin) => {
    const allowed = await fetch(`${origin}/api/health`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "GET"
      }
    });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:5173");
    assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");

    const denied = await fetch(`${origin}/api/health`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://attacker.example",
        "Access-Control-Request-Method": "GET"
      }
    });
    assert.equal(denied.headers.get("access-control-allow-origin"), null);
  });
});

test("registration and login routes throttle repeated requests by client IP", async () => {
  await withServer(async (origin) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await fetch(`${origin}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      assert.equal(response.status, 400);
    }
    const registrationLimit = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(registrationLimit.status, 429);
    assert.equal((await registrationLimit.json()).error.code, "RATE_LIMITED");

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await fetch(`${origin}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "invalid", password: "bad" })
      });
      assert.equal(response.status, 400);
    }
    const loginLimit = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "invalid", password: "bad" })
    });
    assert.equal(loginLimit.status, 429);
    assert.equal((await loginLimit.json()).error.code, "RATE_LIMITED");
  });
});
