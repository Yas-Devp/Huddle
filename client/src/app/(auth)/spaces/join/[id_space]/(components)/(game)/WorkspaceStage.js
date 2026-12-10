"use client";

import { useEffect, useRef } from "react";

import { SPAWN } from "./config.js";

/**
 * React <-> Phaser boundary.
 *
 * Creates the game, hands the latest remote players to the scene and forwards
 * the local player's moves to the outside world. All game rules live in
 * `scene/`, not here.
 */
export default function WorkspaceStage({
  localName = "You",
  start = SPAWN,
  players = [],
  onMove,
}) {
  const containerRef = useRef(null);
  const gameRef = useRef(null);
  const sceneRef = useRef(null);

  const playersRef = useRef(players);
  const onMoveRef = useRef(onMove);
  const bootRef = useRef({ localName, start });

  // Refs are updated after render, never during it.
  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  // Boot the game once per page visit.
  useEffect(() => {
    let cancelled = false;
    const boot = bootRef.current;

    async function initializeGame() {
      if (!containerRef.current || gameRef.current) return;

      // Phaser touches `window`, so it is imported in the browser only.
      const Phaser = (await import("phaser")).default;
      const { WorkspaceScene } = await import("./scene/WorkspaceScene.js");

      if (cancelled || !containerRef.current) return;

      const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: containerRef.current,
        width: "100%",
        height: "100%",
        backgroundColor: "#1e293b",
        pixelArt: true,

        physics: {
          default: "arcade",
          arcade: {
            debug: false,
          },
        },

        input: {
          mouse: {
            // Lets the wheel zoom the map instead of scrolling the page.
            preventDefaultWheel: true,
          },
        },

        scale: {
          mode: Phaser.Scale.RESIZE,
          autoCenter: Phaser.Scale.CENTER_BOTH,
        },

        scene: [],
      });

      gameRef.current = game;

      const scene = new WorkspaceScene();

      game.scene.add("WorkspaceScene", scene, true, {
        localPlayer: {
          name: boot.localName,
          x: boot.start?.x ?? SPAWN.x,
          y: boot.start?.y ?? SPAWN.y,
        },
        onLocalMove: (payload) => onMoveRef.current?.(payload),
        // The world is only safe to populate once create() has run.
        onReady: (readyScene) => {
          sceneRef.current = readyScene;
          readyScene.setPlayers(playersRef.current);
        },
      });
    }

    initializeGame();

    return () => {
      cancelled = true;
      sceneRef.current = null;
      gameRef.current?.destroy(true);
      gameRef.current = null;
    };
  }, []);

  // Push every presence update into the scene.
  useEffect(() => {
    playersRef.current = players;
    sceneRef.current?.setPlayers(players);
  }, [players]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--workspace-canvas)]">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
