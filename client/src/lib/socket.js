import { io } from "socket.io-client";

/**
 * Opens an authenticated Socket.IO connection using the HttpOnly session cookie
 * and subscribes to live telemetry and geofence events.
 */
export function connectTelemetrySocket({ onConnect, onDisconnect, onVehicleLocation, onGeofenceEntered }) {
  const socket = io({
    path: "/api/socket.io",
    withCredentials: true,
    transports: ["websocket", "polling"]
  });

  if (onConnect) socket.on("connect", onConnect);
  if (onDisconnect) socket.on("disconnect", onDisconnect);
  if (onVehicleLocation) socket.on("vehicle:location", onVehicleLocation);
  if (onGeofenceEntered) socket.on("geofence:entered", onGeofenceEntered);

  return () => {
    socket.off("connect");
    socket.off("disconnect");
    socket.off("vehicle:location");
    socket.off("geofence:entered");
    socket.close();
  };
}
