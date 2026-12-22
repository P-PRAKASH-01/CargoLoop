import assert from "node:assert/strict";
import test from "node:test";
import { validateEnvironment } from "../src/config/env.js";

const validEnvironment = {
  MONGODB_URI: "mongodb://127.0.0.1:27017/cargoloop",
  JWT_SECRET: "a-unique-random-test-secret-with-more-than-32-bytes",
  CLIENT_URL: "http://localhost:5173",
  PORT: "5000",
  NODE_ENV: "development"
};

test("environment validation applies development defaults and normalizes the client origin", () => {
  assert.deepEqual(validateEnvironment({
    ...validEnvironment,
    CLIENT_URL: "http://localhost:5173/",
    PORT: undefined
  }), {
    port: 5000,
    clientOrigin: "http://localhost:5173",
    trustProxy: 0
  });
});

test("environment validation rejects missing database settings and unsafe JWT secrets", () => {
  assert.throws(() => validateEnvironment({ ...validEnvironment, MONGODB_URI: "" }), /MONGODB_URI/);
  assert.throws(() => validateEnvironment({ ...validEnvironment, MONGODB_URI: "mongodb://" }), /MONGODB_URI/);
  assert.throws(() => validateEnvironment({ ...validEnvironment, JWT_SECRET: "short" }), /JWT_SECRET/);
  assert.throws(() => validateEnvironment({
    ...validEnvironment,
    JWT_SECRET: "replace-with-a-long-random-secret-value"
  }), /JWT_SECRET/);
});

test("production requires HTTPS client origin and valid proxy and port settings", () => {
  const production = { ...validEnvironment, NODE_ENV: "production" };
  assert.deepEqual(validateEnvironment({
    ...production,
    CLIENT_URL: "https://app.example.org/",
    TRUST_PROXY: "1"
  }), {
    port: 5000,
    clientOrigin: "https://app.example.org",
    trustProxy: 1
  });
  assert.throws(() => validateEnvironment({
    ...production,
    CLIENT_URL: "http://app.example.org"
  }), /CLIENT_URL/);
  assert.throws(() => validateEnvironment({
    ...validEnvironment,
    PORT: "70000"
  }), /PORT/);
  assert.throws(() => validateEnvironment({
    ...validEnvironment,
    TRUST_PROXY: "true"
  }), /TRUST_PROXY/);
});
