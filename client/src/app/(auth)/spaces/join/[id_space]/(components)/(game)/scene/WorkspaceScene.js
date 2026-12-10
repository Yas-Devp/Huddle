import Phaser from "phaser";

import { SPAWN } from "../config.js";
import { Player } from "../entities/Player.js";
import { HouseMap } from "../world/HouseMap.js";

/**
 * The full scene: the house plus every avatar standing in it.
 *
 * The scene owns the map, the local player and the remote players. It never
 * touches Socket.IO: the React layer pushes remote players in through
 * `setPlayers` / `addPlayer` / `movePlayer` / `removePlayer`, and gets the
 * local player's position out through the `onLocalMove` callback.
 */
export class WorkspaceScene extends Phaser.Scene {
  constructor() {
    super("WorkspaceScene");

    this.house = null;
    this.local = null;
    this.remotes = new Map();
    this.keys = null;
    this.lastBroadcast = null;
    this.onLocalMove = null;
  }

  init(data) {
    this.localName = data?.localPlayer?.name || "You";
    this.startPosition = {
      x: data?.localPlayer?.x ?? SPAWN.x,
      y: data?.localPlayer?.y ?? SPAWN.y,
    };
    this.onLocalMove =
      typeof data?.onLocalMove === "function" ? data.onLocalMove : null;
    // `this.events` does not exist until the scene starts, so readiness is
    // signalled through the data object instead.
    this.onReady = typeof data?.onReady === "function" ? data.onReady : null;
  }

  preload() {
    this.house = new HouseMap(this);
    this.house.preload();
    Player.preload(this);

    this.load.on("loaderror", (file) => {
      console.error("Asset loading failed:", file.src);
    });
  }

  create() {
    if (!this.house.build()) return;

    Player.registerAnimations(this);

    this.local = new Player(this, {
      id: "local",
      name: this.localName,
      x: this.startPosition.x,
      y: this.startPosition.y,
      isLocal: true,
    });

    this.house.colliders.forEach((collider) => {
      this.physics.add.collider(this.local.sprite, collider);
    });

    this.keys = this.input.keyboard.addKeys("W,A,S,D,UP,LEFT,RIGHT,DOWN");

    const camera = this.cameras.main;

    this.house.applyCameraBounds();
    this.minZoom = this.house.getMinZoom();
    this.maxZoom = Math.max(this.minZoom + 1.5, 3.5);

    this.applyZoom(this.minZoom);
    camera.startFollow(this.local.sprite, true, 0.15, 0.15);

    this.setupZoom();

    this.handleResize = () => {
      this.house.applyCameraBounds();
      this.minZoom = this.house.getMinZoom();
      this.maxZoom = Math.max(this.minZoom + 1.5, 3.5);
      // Keep the level the user picked, but never below the new floor.
      this.applyZoom(this.cameras.main.zoom);
    };

    this.scale.on("resize", this.handleResize);

    this.events.once("shutdown", () => {
      this.scale.off("resize", this.handleResize);
      this.remotes.forEach((player) => player.destroy());
      this.remotes.clear();
      this.local = null;
    });

    // Tells the React stage that players can be pushed in now.
    this.onReady?.(this);
  }

  update(_time, delta) {
    if (!this.local) return;

    const keys = this.keys;

    const payload = this.local.updateLocal({
      left: keys.LEFT.isDown || keys.A.isDown,
      right: keys.RIGHT.isDown || keys.D.isDown,
      up: keys.UP.isDown || keys.W.isDown,
      down: keys.DOWN.isDown || keys.S.isDown,
    });

    // Only broadcast when the avatar actually moved or changed animation.
    if (payload && this.hasChanged(payload)) {
      this.onLocalMove?.(payload);
    }

    this.remotes.forEach((player) => player.updateRemote(delta));
  }

  hasChanged(payload) {
    const last = this.lastBroadcast;

    const changed =
      !last ||
      last.x !== payload.x ||
      last.y !== payload.y ||
      last.anim !== payload.anim;

    if (changed) this.lastBroadcast = payload;

    return changed;
  }

  // ---------------------------------------------------------------- camera

  setupZoom() {
    // Multiplicative steps feel the same on a mouse notch and a trackpad.
    this.input.on("wheel", (_pointer, _over, _deltaX, deltaY) => {
      if (!deltaY) return;

      this.applyZoom(this.cameras.main.zoom * (deltaY > 0 ? 0.9 : 1.1));
    });
  }

  /** Clamps a zoom level and applies it; returns the value actually used. */
  applyZoom(value) {
    const zoom = Phaser.Math.Clamp(value, this.minZoom, this.maxZoom);

    this.cameras.main.setZoom(zoom);

    return zoom;
  }

  // ------------------------------------------------- remote players (API)

  /** Full sync, used on `currentPlayers` and after a reconnect. */
  setPlayers(players = []) {
    const seen = new Set();

    players.forEach((player) => {
      const id = player?.id;
      if (!id || id === "local") return;

      seen.add(id);

      const existing = this.remotes.get(id);

      if (existing) {
        existing.setTarget(player);
      } else {
        this.addPlayer(player);
      }
    });

    this.remotes.forEach((player, id) => {
      if (!seen.has(id)) {
        player.destroy();
        this.remotes.delete(id);
      }
    });
  }

  addPlayer(data) {
    if (!data?.id || this.remotes.has(data.id)) return;

    this.remotes.set(
      data.id,
      new Player(this, {
        id: data.id,
        name: data.userName || "Member",
        x: data.x,
        y: data.y,
        isLocal: false,
      }),
    );
  }

  movePlayer(data) {
    if (!data?.id) return;

    const player = this.remotes.get(data.id);

    if (player) {
      player.setTarget(data);
    } else {
      // We missed the `newPlayer` event; recover instead of dropping the avatar.
      this.addPlayer(data);
    }
  }

  removePlayer(id) {
    const player = this.remotes.get(id);

    if (!player) return;

    player.destroy();
    this.remotes.delete(id);
  }
}
