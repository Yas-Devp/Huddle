import { LAYER_NAMES, MAP, TILESETS } from "../config.js";

/**
 * The house: Tiled map, its layers and its collision blockers.
 *
 * Knows nothing about players or networking — it only renders the world and
 * exposes `colliders`, which the scene hands to the physics engine.
 */
export class HouseMap {
  constructor(scene) {
    this.scene = scene;
    this.map = null;
    this.layers = {};
    this.colliders = [];
    this.widthInPixels = 0;
    this.heightInPixels = 0;
  }

  preload() {
    this.scene.load.tilemapTiledJSON(MAP.key, MAP.url);

    // Register each image under its Tileset name, which is also the key used
    // by addTilesetImage() in build().
    TILESETS.forEach(([name, url]) => {
      if (!this.scene.textures.exists(name)) {
        this.scene.load.image(name, url);
      }
    });
  }

  build() {
    const { scene } = this;

    this.map = scene.make.tilemap({ key: MAP.key });

    // The texture is registered under the tileset name in preload(), so the
    // same name is the Phaser key here; the second TILESETS value is only the
    // URL used to load it.
    const tilesets = TILESETS.map(([name]) =>
      this.map.addTilesetImage(name, name, MAP.tileSize, MAP.tileSize, 0, 0),
    ).filter(Boolean);

    if (tilesets.length !== TILESETS.length) {
      console.error(
        `Only ${tilesets.length}/${TILESETS.length} tilesets were linked.`,
      );
    }

    if (tilesets.length === 0) {
      console.error("No tileset could be linked; check the map asset names.");
      return false;
    }

    // Render every layer in the same order as Tiled.
    this.layers = {};

    LAYER_NAMES.forEach((name, index) => {
      const layer = this.map.createLayer(name, tilesets, 0, 0);

      if (!layer) {
        console.warn(`Layer not found: ${name}`);
        return;
      }

      layer.setDepth(index);
      this.layers[name] = layer;
    });

    this.widthInPixels = this.map.widthInPixels;
    this.heightInPixels = this.map.heightInPixels;

    scene.physics.world.setBounds(0, 0, this.widthInPixels, this.heightInPixels);

    this.colliders = this.buildColliders();

    return true;
  }

  /** Zones drawn in the Tiled "Collisions" object layer. */
  buildColliders() {
    const objectLayer = this.map.getObjectLayer(MAP.collisionLayer);
    const objects = objectLayer?.objects ?? [];

    if (objects.length === 0) {
      console.warn(
        `Object layer "${MAP.collisionLayer}" is empty or missing: nothing will block the player.`,
      );
      return [];
    }

    const { scene } = this;
    const walls = scene.physics.add.staticGroup();

    objects.forEach((object) => {
      if (!object.width || !object.height) return;

      // Tiled uses the top-left corner; a Phaser zone is centred.
      const zone = scene.add.zone(
        object.x + object.width / 2,
        object.y + object.height / 2,
        object.width,
        object.height,
      );

      scene.physics.add.existing(zone, true);
      walls.add(zone);
    });

    return [walls];
  }

  /** Keeps the camera inside the map; the scene owns the zoom level. */
  applyCameraBounds() {
    const camera = this.scene.cameras.main;

    camera.setBounds(0, 0, this.widthInPixels, this.heightInPixels);
  }

  /**
   * Smallest zoom that still covers the whole viewport: below it the camera
   * would reveal the empty space outside the map.
   */
  getMinZoom() {
    const camera = this.scene.cameras.main;

    return Math.max(
      camera.width / this.widthInPixels,
      camera.height / this.heightInPixels,
    );
  }
}
