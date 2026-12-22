import assert from "node:assert/strict";
import test from "node:test";
import { apiDownload, apiRequest } from "../src/lib/api.js";

function installBrowserMocks({ response, fetchError } = {}) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchError
    ? async () => { throw fetchError; }
    : async (...args) => {
      globalThis.fetch.lastCall = args;
      return response;
    };
  return {
    restore() {
      globalThis.fetch = previousFetch;
    }
  };
}

test("API client sends JSON with cookie credentials", async () => {
  const mocks = installBrowserMocks({
    response: new Response(JSON.stringify({ success: true, data: { id: "shipment-1" } }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    })
  });
  try {
    const data = await apiRequest("/shipments", { method: "POST", body: { origin: "Mumbai" } });
    const [url, options] = globalThis.fetch.lastCall;
    assert.equal(url, "/api/shipments");
    assert.equal(options.credentials, "include");
    assert.match(options.headers.get("X-Request-Id"), /^[0-9a-f-]{36}$/i);
    assert.equal(options.headers.get("Content-Type"), "application/json");
    assert.equal(options.body, JSON.stringify({ origin: "Mumbai" }));
    assert.deepEqual(data, { id: "shipment-1" });
  } finally {
    mocks.restore();
  }
});

test("API client retries transient GET failures but not aborted requests", async () => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return calls === 1
      ? new Response("unavailable", { status: 503 })
      : new Response(JSON.stringify({ success: true, data: { ready: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
  };
  try {
    assert.deepEqual(await apiRequest("/health"), { ready: true });
    assert.equal(calls, 2);

    calls = 0;
    const controller = new AbortController();
    globalThis.fetch = async () => {
      calls += 1;
      controller.abort();
      throw new DOMException("Aborted", "AbortError");
    };
    await assert.rejects(apiRequest("/health", { signal: controller.signal }), {
      name: "AbortError"
    });
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("API client exposes server validation errors in a typed error", async () => {
  const mocks = installBrowserMocks({
    response: new Response(JSON.stringify({
      success: false,
      error: { code: "INVALID_INPUT", message: "Invalid shipment" }
    }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    })
  });
  try {
    await assert.rejects(apiRequest("/shipments"), {
      name: "ApiError",
      status: 400,
      code: "INVALID_INPUT",
      message: "Invalid shipment"
    });
  } finally {
    mocks.restore();
  }
});

test("API client reports network failures without hiding them", async () => {
  const mocks = installBrowserMocks({ fetchError: new Error("offline") });
  try {
    await assert.rejects(apiRequest("/auth/me"), {
      name: "ApiError",
      code: "NETWORK_ERROR"
    });
  } finally {
    mocks.restore();
  }
});

test("CSV download client includes cookie credentials and returns the file body", async () => {
  const mocks = installBrowserMocks({
    response: new Response("tracking,category\r\nCL-123,delay\r\n", {
      status: 200,
      headers: { "Content-Type": "text/csv" }
    })
  });
  try {
    const blob = await apiDownload("/reports/exceptions.csv");
    const [url, options] = globalThis.fetch.lastCall;
    assert.equal(url, "/api/reports/exceptions.csv");
    assert.equal(options.credentials, "include");
    assert.equal(await blob.text(), "tracking,category\r\nCL-123,delay\r\n");
  } finally {
    mocks.restore();
  }
});
