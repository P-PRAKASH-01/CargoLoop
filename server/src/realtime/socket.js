import { Server } from "socket.io";
import {
  readCookie,
  SESSION_COOKIE_NAME,
  verifyAccessToken
} from "../middleware/auth.js";
import { log, logError } from "../utils/logger.js";

let ioInstance = null;

function extractSocketToken(socket) {
  const cookieToken = readCookie(socket.handshake.headers?.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return cookieToken;
  }
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.trim();
  }
  const authorization = socket.handshake.headers?.authorization || "";
  const [scheme, token, extra] = authorization.split(" ");
  return scheme === "Bearer" && token && !extra ? token : undefined;
}

/**
 * Attaches an authenticated Socket.IO server to the HTTP server.
 */
export function initSocketServer(httpServer, { clientOrigin }) {
  if (ioInstance) {
    return ioInstance;
  }

  const io = new Server(httpServer, {
    path: "/api/socket.io",
    cors: {
      origin: clientOrigin,
      credentials: true
    }
  });

  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket);
      const user = await verifyAccessToken(token);
      socket.data.user = {
        id: String(user._id),
        role: user.role,
        name: user.name
      };
      next();
    } catch (error) {
      next(new Error(error.code || "UNAUTHENTICATED"));
    }
  });

  io.on("connection", (socket) => {
    log("info", "socket.connected", {
      socketId: socket.id,
      userId: socket.data.user?.id
    });
    socket.on("disconnect", (reason) => {
      log("info", "socket.disconnected", { socketId: socket.id, reason });
    });
  });

  ioInstance = io;
  return io;
}

export function emitVehicleLocation(payload) {
  if (!ioInstance) return;
  ioInstance.emit("vehicle:location", payload);
}

export function emitGeofenceEntered(payload) {
  if (!ioInstance) return;
  ioInstance.emit("geofence:entered", payload);
}

export async function closeSocketServer() {
  if (!ioInstance) return;
  const current = ioInstance;
  ioInstance = null;
  try {
    current.disconnectSockets(true);
    if (current.httpServer?.listening) {
      await new Promise((resolve) => current.close(() => resolve()));
    }
  } catch (error) {
    logError("socket.close_failed", error);
  }
}
