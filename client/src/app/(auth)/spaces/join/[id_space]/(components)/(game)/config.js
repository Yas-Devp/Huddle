/**
 * Static description of the workspace world.
 *
 * Tileset names below are the exact names stored in public/assets/maps/house_map.json.
 * The `image` fields inside that file point outside public/ (they reference the Tiled
 * working folder), so the images are always loaded by key from houseMap_assets instead.
 */

// [name in Tiled, image in public/] — the first value must match the JSON.
export const TILESETS = [
  ["furniture1", "/assets/maps/houseMap_assets/furniture1.png"],
  ["Floors&Walls", "/assets/maps/houseMap_assets/floors.png"],
  ["furniture2", "/assets/maps/houseMap_assets/furniture2.png"],
  [
    "doors&windows&stairs",
    "/assets/maps/houseMap_assets/doors_windows_stairs.png",
  ],
  ["furniture3", "/assets/maps/houseMap_assets/furniture3.png"],
  ["items", "/assets/maps/houseMap_assets/items.png"],
];

// Draw order, bottom to top. Must match the order Tiled exports.
export const LAYER_NAMES = [
  "Floor",
  "Walls",
  "Walls2",
  "Windows",
  "Furniture2",
  "Furniture",
  "Items",
];

export const MAP = {
  key: "house",
  url: "/assets/maps/house_map.json",
  // Object layer holding the walkable-area blockers drawn in Tiled.
  collisionLayer: "Collisions",
  tileSize: 16,
};

export const PLAYER = {
  texture: "player",
  sheet: "/assets/characters/Adventurer.png",
  frameWidth: 48,
  frameHeight: 48,
  scale: 1.5,
  speed: 150,
  // Small hitbox around the feet, so the head can overlap furniture.
  body: { width: 9, height: 9, offsetX: 20, offsetY: 30 },
  // Screen pixels between the top of the head and the name tag.
  labelGap: 14,
  // Keeps the avatar sorted in front of / behind the tiles it overlaps.
  depthOffset: 10,
};

// Used when a member has no stored position yet.
export const SPAWN = { x: 400, y: 300 };
