import Phaser from "phaser";

import { PLAYER } from "../config.js";

// Half the avatar's height in world pixels, used to place the name tag.
const HEAD_OFFSET = (PLAYER.frameHeight * PLAYER.scale) / 2;

/**
 * One avatar.
 *
 * Handles its own sprite, animations, hitbox and name label. The local player
 * is moved by keyboard input; remote players follow the coordinates the server
 * sends, smoothed every frame so they do not teleport.
 *
 * Knows nothing about the map, sockets or React.
 */
export class Player {
  static preload(scene) {
    if (!scene.textures.exists(PLAYER.texture)) {
      scene.load.spritesheet(PLAYER.texture, PLAYER.sheet, {
        frameWidth: PLAYER.frameWidth,
        frameHeight: PLAYER.frameHeight,
      });
    }
  }

  static registerAnimations(scene) {
    if (scene.anims.exists("idle-down")) return;

    // [key, first frame, last frame, frame rate]
    const animations = [
      ["idle-down", 0, 1, 2],
      ["idle-left", 2, 3, 2],
      ["idle-right", 4, 5, 2],
      ["idle-up", 6, 7, 2],

      ["walk-down", 8, 11, 10],
      ["walk-left", 12, 15, 10],
      ["walk-right", 16, 19, 10],
      ["walk-up", 20, 23, 10],
    ];

    animations.forEach(([key, start, end, frameRate]) => {
      scene.anims.create({
        key,
        frames: scene.anims.generateFrameNumbers(PLAYER.texture, {
          start,
          end,
        }),
        frameRate,
        repeat: -1,
      });
    });
  }

  constructor(scene, { id, name, x, y, isLocal = false }) {
    this.scene = scene;
    this.id = id;
    this.isLocal = isLocal;

    this.direction = "down";
    this.moving = false;
    this.target = null;

    const bounds = scene.physics.world.bounds;

    this.sprite = scene.physics.add
      .sprite(
        clamp(x, bounds.left + 16, bounds.right - 16),
        clamp(y, bounds.top + 16, bounds.bottom - 16),
        PLAYER.texture,
      )
      .setScale(PLAYER.scale);

    this.sprite.setCollideWorldBounds(true);

    if (this.sprite.body) {
      this.sprite.body.setSize(PLAYER.body.width, PLAYER.body.height);
      this.sprite.body.setOffset(PLAYER.body.offsetX, PLAYER.body.offsetY);
    }

    this.sprite.play("idle-down");

    this.label = scene.add
      .text(this.sprite.x, this.sprite.y, name, {
        fontFamily: "Inter, Segoe UI, Arial, sans-serif",
        fontSize: "12px",
        // Rendered at 3x internally, so the tag stays sharp when scaled down.
        resolution: 3,
        color: "#ffffff",
        backgroundColor: "#00000099",
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 0.5);

    // `pixelArt: true` sets NEAREST on everything; text needs LINEAR to stay
    // readable, otherwise the camera zoom turns it into blocks.
    this.label.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);

    this.syncDepth();
  }

  // --------------------------------------------------------------- local

  /**
   * Applies keyboard input for this frame.
   * Returns the position/animation to broadcast, so the scene can decide
   * whether it actually changed.
   */
  updateLocal({ left, right, up, down }) {
    if (!this.sprite.body) return null;

    let velocityX = 0;
    let velocityY = 0;

    if (left) {
      velocityX = -1;
      this.direction = "left";
    } else if (right) {
      velocityX = 1;
      this.direction = "right";
    }

    if (up) {
      velocityY = -1;
      this.direction = "up";
    } else if (down) {
      velocityY = 1;
      this.direction = "down";
    }

    this.moving = velocityX !== 0 || velocityY !== 0;

    if (this.moving) {
      // Normalise so diagonals are not faster than straight lines.
      const length = Math.hypot(velocityX, velocityY);

      this.sprite.body.setVelocity(
        (velocityX / length) * PLAYER.speed,
        (velocityY / length) * PLAYER.speed,
      );
    } else {
      this.sprite.body.setVelocity(0, 0);
    }

    const animation = `${this.moving ? "walk" : "idle"}-${this.direction}`;
    this.sprite.play(animation, true);

    this.syncDepth();

    return {
      x: Math.round(this.sprite.x),
      y: Math.round(this.sprite.y),
      anim: animation,
    };
  }

  // -------------------------------------------------------------- remote

  /** Stores the latest position sent by the server. */
  setTarget({ x, y, anim }) {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      this.target = { x, y };
    }

    if (anim && this.scene.anims.exists(anim)) {
      this.sprite.play(anim, true);
    }
  }

  /** Smoothes the sprite toward its target, frame-rate independently. */
  updateRemote(delta) {
    if (!this.target) return;

    // ~90 ms to cover most of the distance, whatever the frame rate.
    const factor = 1 - Math.exp(-delta / 40);

    this.sprite.x += (this.target.x - this.sprite.x) * factor;
    this.sprite.y += (this.target.y - this.sprite.y) * factor;

    this.syncDepth();
  }

  // --------------------------------------------------------------- shared

  /** Y-sorting: an avatar in front of a piece of furniture draws over it. */
  syncDepth() {
    const depth = this.sprite.y + PLAYER.depthOffset;
    const zoom = this.scene.cameras.main.zoom || 1;

    this.sprite.setDepth(depth);

    // Counter-scale the tag so it keeps a constant size on screen whatever the
    // camera zoom, and anchor it just above the head (also in screen pixels).
    this.label.setScale(1 / zoom);
    this.label.setPosition(
      this.sprite.x,
      this.sprite.y - (HEAD_OFFSET + PLAYER.labelGap / zoom),
    );
    this.label.setDepth(depth + 1);
  }

  destroy() {
    this.label?.destroy();
    this.sprite?.destroy();
    this.target = null;
  }
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
