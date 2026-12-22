let unauthorizedHandler = () => {};

export class ApiError extends Error {
  constructor(message, { code = "API_ERROR", status = 0 } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

function waitBeforeRetry(signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The request was aborted", "AbortError"));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, 150);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("The request was aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchWithRetry(url, options) {
  const canRetry = options.method === "GET" || options.method === "HEAD";
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      if (error.name === "AbortError" || !canRetry || attempt >= 1) {
        throw error;
      }
      await waitBeforeRetry(options.signal);
      continue;
    }
    if (canRetry && attempt === 0 && [502, 503, 504].includes(response.status)) {
      await response.body?.cancel();
      await waitBeforeRetry(options.signal);
      continue;
    }
    return response;
  }
}

export async function apiRequest(path, { method = "GET", body, headers = {}, signal } = {}) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("X-Request-Id", globalThis.crypto.randomUUID());
  if (body !== undefined) {
    requestHeaders.set("Content-Type", "application/json");
  }

  let response;
  try {
    response = await fetchWithRetry(`/api${path}`, {
      method,
      headers: requestHeaders,
      credentials: "include",
      signal,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("Unable to reach CargoLoop. Check your connection and try again.", {
      code: "NETWORK_ERROR"
    });
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError("CargoLoop returned an unreadable response.", {
      code: "INVALID_RESPONSE",
      status: response.status
    });
  }

  if (!response.ok) {
    if (response.status === 401 && path !== "/auth/login" && path !== "/auth/register") {
      unauthorizedHandler();
    }
    throw new ApiError(payload.error?.message || "The request failed.", {
      code: payload.error?.code || "API_ERROR",
      status: response.status
    });
  }

  return payload.data;
}

export async function apiDownload(path, { signal } = {}) {
  let response;
  try {
    response = await fetchWithRetry(`/api${path}`, {
      headers: { "X-Request-Id": globalThis.crypto.randomUUID() },
      credentials: "include",
      method: "GET",
      signal
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("Unable to reach CargoLoop. Check your connection and try again.", {
      code: "NETWORK_ERROR"
    });
  }

  if (!response.ok) {
    let payload;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (response.status === 401) {
      unauthorizedHandler();
    }
    throw new ApiError(payload?.error?.message || "The download failed.", {
      code: payload?.error?.code || "API_ERROR",
      status: response.status
    });
  }

  return response.blob();
}

export async function uploadPodPhoto(shipmentId, file) {
  let response;
  try {
    response = await fetch(`/api/shipments/${shipmentId}/pod/photo`, {
      method: "POST",
      headers: {
        "Content-Type": file.type || "image/jpeg",
        "X-Request-Id": globalThis.crypto.randomUUID()
      },
      credentials: "include",
      body: file
    });
  } catch {
    throw new ApiError("Unable to upload photo. Check your connection and try again.", {
      code: "NETWORK_ERROR"
    });
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.status === 401) {
    unauthorizedHandler();
  }
  if (!response.ok || payload?.success === false) {
    throw new ApiError(payload?.error?.message || "Photo upload failed.", {
      code: payload?.error?.code || "API_ERROR",
      status: response.status
    });
  }
  return payload?.data ?? null;
}
