import { io } from "socket.io-client";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL;

let socket = null;

/**
 * One connection per browser tab, shared by every component that needs it.
 *
 * The server authenticates the handshake with the `access_token` cookie, so
 * `withCredentials` is required. Connecting is left to the caller.
 */
export function getWorkspaceSocket() {
  if (!socket) {
    socket = io(BACKEND_URL, {
      withCredentials: true,
      autoConnect: false,
      transports: ["websocket", "polling"],
    });
  }

  return socket;
}

/** Leaves the room, saves the position server-side and clears listeners. */
export function closeWorkspaceSocket() {
  if (!socket) return;

  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}
