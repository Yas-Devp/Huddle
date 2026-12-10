"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { closeWorkspaceSocket, getWorkspaceSocket } from "@/lib/socket";

// The scene reports every frame; the server only needs ~10 positions/s.
const MOVE_INTERVAL_MS = 100;

/**
 * Presence for one workspace.
 *
 * Connects, joins the workspace room, keeps the list of *other* players up to
 * date, and throttles outgoing movement. Knows nothing about Phaser.
 *
 * Server contract (server/src/sockets/socketHandler.js):
 *   out: currentPlayers | newPlayer | playerMoved | playerDisconnected | joinError
 *   in:  joinWorkspace { workspaceId } | playerMovement { x, y, anim }
 */
export function useWorkspaceSocket(workspaceId, { enabled = true } = {}) {
  const [players, setPlayers] = useState([]);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState(null);

  const socketRef = useRef(null);
  const lastSentRef = useRef(0);
  const lastAnimRef = useRef(null);

  const sendMove = useCallback(({ x, y, anim }) => {
    const socket = socketRef.current;

    if (!socket?.connected) return;

    const now = Date.now();
    const isTransition = anim !== lastAnimRef.current;


    if (!isTransition && now - lastSentRef.current < MOVE_INTERVAL_MS) return;

    lastSentRef.current = now;
    lastAnimRef.current = anim;
    socket.emit("playerMovement", { x, y, anim });
  }, []);

  useEffect(() => {
    const numericId = Number(workspaceId);

    if (!enabled || !Number.isFinite(numericId)) return undefined;

    const socket = getWorkspaceSocket();
    socketRef.current = socket;

    const isSelf = (player) => !player || player.id === socket.id;

    const upsert = (player) => {
      if (isSelf(player)) return;

      setPlayers((current) => {
        const index = current.findIndex((item) => item.id === player.id);

        if (index === -1) return [...current, player];

        const next = current.slice();
        next[index] = { ...next[index], ...player };
        return next;
      });
    };

    const onConnect = () => {
      setStatus("connected");
      setError(null);
      socket.emit("joinWorkspace", { workspaceId: numericId });
    };

    const onDisconnect = () => {
      setStatus("disconnected");
      setPlayers([]);
    };

    const onConnectError = (err) => {
      setStatus("error");
      setError(err?.message === "UNAUTHORIZED" ? "UNAUTHORIZED" : "CONNECTION");
    };

    const onCurrentPlayers = (list) => {
      setPlayers((list ?? []).filter((player) => !isSelf(player)));
    };

    const onJoinError = ({ code } = {}) => {
      setError(code || "JOIN_FAILED");
      setPlayers([]);
    };

    const onPlayerDisconnected = (socketId) => {
      setPlayers((current) => current.filter((player) => player.id !== socketId));
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("currentPlayers", onCurrentPlayers);
    socket.on("newPlayer", upsert);
    socket.on("playerMoved", upsert);
    socket.on("playerDisconnected", onPlayerDisconnected);
    socket.on("joinError", onJoinError);

    if (socket.connected) {
      // Already connected (hot reload / remount): rejoin without an event.
      onConnect();
    } else {
      socket.connect();
    }

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("currentPlayers", onCurrentPlayers);
      socket.off("newPlayer", upsert);
      socket.off("playerMoved", upsert);
      socket.off("playerDisconnected", onPlayerDisconnected);
      socket.off("joinError", onJoinError);

      closeWorkspaceSocket();

      socketRef.current = null;
      setPlayers([]);
      setStatus("idle");
    };
  }, [enabled, workspaceId]);

  return { players, status, error, sendMove };
}
