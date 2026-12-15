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

export async function apiRequest(path, { method = "GET", body, headers = {} } = {}) {
  const requestHeaders = new Headers(headers);
  if (body !== undefined) {
    requestHeaders.set("Content-Type", "application/json");
  }

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: requestHeaders,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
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

export async function apiDownload(path) {
  let response;
  try {
    response = await fetch(`/api${path}`, { credentials: "include" });
  } catch {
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
