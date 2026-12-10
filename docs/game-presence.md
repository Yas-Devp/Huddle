# Huddle — 2D workspace: presence, map and camera

> **Written:** 2026-12-10 · **Branch:** `feature/2d_intergration` · **Status:** implemented, lint + build green, verified live with two clients (uncommitted)
>
> **Purpose of this document:** understand the code well enough to debug it and to defend it in the soutenance. Every section explains *what* the code does, *why* it is written that way, and *what the alternative was*.

---

## Table of contents

1. [Before → after](#1-before--after)
2. [File by file](#2-file-by-file)
   - [2.1 `config.js`](#21-configjs--one-source-of-truth-for-numbers)
   - [2.2 `world/HouseMap.js`](#22-worldhousemapjs--the-world-and-nothing-else)
   - [2.3 `entities/Player.js`](#23-entitiesplayerjs--one-avatar-used-for-you-and-for-everyone-else)
   - [2.4 `scene/WorkspaceScene.js`](#24-sceneworkspacescenejs--the-worlds-lifecycle-and-the-remote-api)
   - [2.5 `WorkspaceStage.js`](#25-workspacestagejs--the-boundary-and-the-only-reactphaser-code)
   - [2.6 `lib/socket.js`](#26-clientsrclibsocketjs--one-connection-per-tab)
   - [2.7 `hooks/useWorkspaceSocket.js`](#27-clientsrchooksuseworkspacesocketjs--presence--throttle)
   - [2.8 `page.js`](#28-pagejs--glue-and-10-lines-of-error-policy)
3. [Data flows](#3-data-flows-draw-these-on-a-slide)
4. [The three bugs hit during the build](#4-the-three-bugs-hit-during-the-build-excellent-defense-material)
5. [Debugging playbook](#5-debugging-playbook--symptom--where-to-look)
6. [Likely soutenance questions](#6-likely-soutenance-questions-short-answers)
7. [Honest limitations](#7-honest-limitations-say-them-before-the-jury-does)
8. [Numbers for the slide](#8-numbers-for-the-slide)

**Scope of this work:** the whole game layer of the workspace page. The server side already existed (`server/src/sockets/socketHandler.js`); this work connects the client to it, replaces the debug map, and splits one 294-line file into four layers.

```
 2 files deleted   376 lines removed   (WorkspaceMap.js 82, WorkspaceScene.js 294)
 1 file modified    page.js  (+40 / −2)
 5 new modules      config.js, world/HouseMap.js, entities/Player.js,
                    scene/WorkspaceScene.js, WorkspaceStage.js
 2 new modules      client/src/lib/socket.js, client/src/hooks/useWorkspaceSocket.js
 1 new asset set    public/assets/maps/house_map.json + houseMap_assets/ (6 PNG)
```

---

## 1. Before → after

### Before

```
(game)/
├── WorkspaceMap.js      React component: created Phaser, held the `people` prop
└── WorkspaceScene.js    everything: map loading, tilesets, player, name label,
                         keyboard, camera, "other players" (unused, from the
                         `people` prop of the sidebar, never from the server)
```

Four problems forced the rewrite:

1. **No multiplayer at all.** `people` was the sidebar's member list; nothing ever moved. No socket, no presence.
2. **The map was the debug map** (`rooms1.json`, 4 tilesets, `Group 1/furniture`-style layer names) — not the house designed in Tiled.
3. **One 294-line class** owning six responsibilities → any change touched everything (god class).
4. **The scene was coupled to React**: it read `people` and `useAuth()` indirectly, so it could not run or be tested alone.

### After

```
(id_space)/
├── page.js                            Next.js page: data fetching, auth guards, toasts
│   ├── lib/socket.js                  ONE io() connection for the tab
│   ├── hooks/useWorkspaceSocket.js    presence state + movement throttle
│   └── (components)/(game)/
│       ├── WorkspaceStage.js          React ⇄ Phaser boundary (no game rules)
│       ├── config.js                  the only place with magic numbers
│       ├── world/HouseMap.js          Tiled map, layers, colliders, camera maths
│       ├── entities/Player.js         one avatar (sprite, anims, hitbox, tag)
│       └── scene/WorkspaceScene.js    the world: map + local player + remotes
```

**Dependency rule (the one thing to memorise for the defense):**

```
page.js ──► WorkspaceStage ──► WorkspaceScene ──► HouseMap
   │             │                  │
   │             │                  └────► Player
   │             └────────────── (dynamic import, browser only)
   └──► useWorkspaceSocket ──► lib/socket ──► Socket.IO
```

- **`Player`** knows nothing about the map, sockets or React.
- **`HouseMap`** knows nothing about players or networking.
- **`WorkspaceScene`** knows nothing about Socket.IO — it exposes an imperative API.
- **`useWorkspaceSocket`** knows nothing about Phaser.
- **`WorkspaceStage`** knows nothing about game rules.

So: bug about *rendering* → `HouseMap`; *an avatar* → `Player`; *who exists* → `WorkspaceScene`; *who is online* → the hook; *lifecycle* → the stage.

---

## 2. File by file

### 2.1 `config.js` — one source of truth for numbers

```js
export const TILESETS = [            // [name in Tiled, image in public/]
  ["furniture1", "/assets/maps/houseMap_assets/furniture1.png"],
  ["Floors&Walls", "/assets/maps/houseMap_assets/floors.png"],
  ["furniture2", ...], ["doors&windows&stairs", ...],
  ["furniture3", ...], ["items", ...],
];

export const LAYER_NAMES = ["Floor", "Walls", "Walls2", "Windows",
                            "Furniture2", "Furniture", "Items"];

export const MAP = {
  key: "house",
  url: "/assets/maps/house_map.json",
  collisionLayer: "Collisions",
  tileSize: 16,
};

export const PLAYER = {
  texture: "player", sheet: "/assets/characters/Adventurer.png",
  frameWidth: 48, frameHeight: 48, scale: 1.5, speed: 150,
  body: { width: 9, height: 9, offsetX: 20, offsetY: 30 },
  labelGap: 14,        // screen px above the head
  depthOffset: 10,     // Y-sort bias
};

export const SPAWN = { x: 400, y: 300 };
```

**Why:** before, tilesets and layer names were inline in the scene; every tuning attempt meant scrolling 300 lines. Now every knob is in one 57-line file, and "why is the player slow?" has exactly one answer.

**Why the names must match `house_map.json` exactly:** `addTilesetImage(name)` looks the tileset up **by its name inside the JSON**, so `"Floors&Walls"` and `"doors&windows&stairs"` (with `&`) are literal strings — a typo silently drops a layer.

**Why the images are listed here and not read from the JSON:** the JSON's own `image` fields contain the absolute path of the Tiled working folder (`C:\Users\hp\Downloads\...`). The browser cannot fetch that, and it would leak a machine's layout into the repo. So the JSON is trusted for *data* (layers, tiles, objects), never for *paths*.

**Why the comment says the first element is the Tiled name:** that is the invariant the whole loader depends on. It is the #1 thing to check when a map renders black.

---

### 2.2 `world/HouseMap.js` — the world, and nothing else

Three jobs.

**a) Load** (`preload`)

```js
this.scene.load.tilemapTiledJSON(MAP.key, MAP.url);
TILESETS.forEach(([name, url]) => {
  if (!this.scene.textures.exists(name)) this.scene.load.image(name, url);
});
```

Images are registered **under the tileset name** — that single decision is what makes `addTilesetImage(name, name, …)` work (see the bug in §4.2).

**b) Build** (`build`)

```js
this.map = scene.make.tilemap({ key: MAP.key });

const tilesets = TILESETS
  .map(([name]) => this.map.addTilesetImage(name, name, MAP.tileSize, MAP.tileSize, 0, 0))
  .filter(Boolean);

if (tilesets.length === 0) { console.error("No tileset could be linked…"); return false; }
if (tilesets.length !== TILESETS.length) console.error(`Only ${…}/${…} tilesets were linked.`);

LAYER_NAMES.forEach((name, index) => {
  const layer = this.map.createLayer(name, tilesets, 0, 0);
  layer.setDepth(index);          // draw order = Tiled order
});
```

`build()` returns a boolean and the scene does `if (!this.house.build()) return;` — a broken map fails loudly in one place instead of half-rendering and producing mystery bugs.

**c) Collide** (`buildColliders`)

The 46 rectangles drawn in the `Collisions` object layer each become a static physics body:

```js
const zone = scene.add.zone(object.x + w/2, object.y + h/2, w, h); // Tiled = top-left, Phaser = centre
scene.physics.add.existing(zone, true);
walls.add(zone);
```

**Why an object layer and not tile collision:** the house is furniture-dense; per-tile `collides` flags would need a separate "collision tile layer", and a chair drawn on 2 tiles needs a hitbox that does not match its tiles. Free-form rectangles let the walkable area be shaped in the visual tool, and 46 bodies is nothing for Arcade Physics.

**d) Camera maths** — the map owns its own geometry, so it also owns the numbers derived from it:

```js
getMinZoom() {
  const cam = this.scene.cameras.main;
  return Math.max(cam.width / this.widthInPixels,   // 640 px wide
                  cam.height / this.heightInPixels); // 384 px tall
}
```

`Math.max`, not `min`: `max` = *cover* (no empty space around the map ever), `min` = *contain* (letterboxing with background visible). Cover is wanted — the floor always fills the pane, like a real room.

---

### 2.3 `entities/Player.js` — one avatar, used for you and for everyone else

A single class serves both roles because 90 % of an avatar is identical (sprite, animations, hitbox, tag, depth sort). The difference is *only how the position is set*:

| | Local player | Remote player |
|---|---|---|
| Position from | keyboard → `body.setVelocity` → physics resolves collisions | `setTarget({x, y})` from the server |
| Access | `updateLocal(keys)` every frame | `updateRemote(delta)` every frame |
| Collisions | yes (Arcade, world bounds + 46 colliders) | **no** (positions are display-only) |
| Returns | `{ x, y, anim }` to broadcast | nothing |

Details worth defending:

**Feet-sized hitbox.**

```js
body: { width: 9, height: 9, offsetX: 20, offsetY: 30 }
```

The frame is 48×48 (scaled ×1.5 = 72 px). A full-body hitbox means you cannot stand *behind* a table or *beside* a chair without blocking on the furniture's footprint. A 9×9 box at the feet is the standard top-down trick: the head may overlap the furniture, the feet may not.

**Diagonal speed normalisation.**

```js
const length = Math.hypot(vx, vy);          // 1 or √2
body.setVelocity((vx / length) * 150, (vy / length) * 150);
```

Without it, walking diagonally is 41 % faster — the classic bug every reviewer notices in a demo.

**Frame-rate-independent smoothing for remote players.**

```js
const factor = 1 - Math.exp(-delta / 40);
this.sprite.x += (this.target.x - this.sprite.x) * factor;
```

The server sends ~10 positions/s; the client renders at 60 fps. `lerp(a, b, 0.2)` per frame is the naive version — it moves faster on a 144 Hz screen and slower on a 30 Hz one. The exponential form depends only on *elapsed time*, so ~63 % of the gap is covered every 40 ms regardless of refresh rate. It never overshoots and never snaps.

Why not teleport to the target: at 10 Hz you would see a 100 ms stutter, and at 150 px/s that is a 15 px jump 10×/s — visibly robotic.

**Depth sort (Y-sorting).**

```js
const depth = this.sprite.y + PLAYER.depthOffset;
```

Depth = the sprite's Y, so someone standing lower on screen draws in front. The `+10` bias keeps the character in front of the floor tile row it stands on. This is what makes the room feel 2.5D, and why depth is per object, not per layer.

**Crisp, screen-constant name tag**

```js
new text(... {
  fontSize: "12px",
  resolution: 3,                          // rendered at 36 px internally
  backgroundColor: "#00000099",
})
label.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);   // text ≠ pixel art

// in syncDepth(), every frame:
label.setScale(1 / zoom);
label.setPosition(sprite.x, sprite.y - (HEAD_OFFSET + PLAYER.labelGap / zoom));
```

Three causes of blur, three fixes:

| Cause | Fix |
|---|---|
| Text authored at **8 px**, camera zoomed ~2.4× | author at 12 px |
| Canvas text rendered at CSS resolution | `resolution: 3` → 3× texture, downsampled |
| `pixelArt: true` forces **NEAREST** on all textures → blocky glyphs | `setFilter(LINEAR)` on the text texture only |

The tag is *counter-scaled* by `1/zoom` and the gap divided by `zoom`, so it keeps a constant size on screen whether zooming in or out. A tag that grows with the world becomes a billboard when zoomed in and unreadable when zoomed out.

Why `HEAD_OFFSET = frameHeight * scale / 2 = 36`: it is the head's top in world units, derived from config — change the sprite scale and the tag follows automatically. The old code hardcoded `-35`, exactly the kind of constant that silently breaks.

---

### 2.4 `scene/WorkspaceScene.js` — the world's lifecycle and the "remote API"

**`init(data)`** receives everything from React, including two **callbacks**:

```js
this.onLocalMove = data.onLocalMove;   // scene → page → socket
this.onReady      = data.onReady;      // scene → stage ("you can push players now")
```

Callbacks instead of events, for a hard reason (§4.1).

**`create()`** in order: build the map → register animations → spawn the local player → add colliders → keyboard → camera (bounds, min/max zoom, follow, wheel) → resize handler → shutdown handler → `onReady(this)`.

**`update()`** — the whole per-frame contract:

```js
const payload = this.local.updateLocal({ left, right, up, down });
if (payload && this.hasChanged(payload)) this.onLocalMove?.(payload);
this.remotes.forEach((player) => player.updateRemote(delta));
```

Two gates before anything leaves the browser:

1. `hasChanged()` — no packet if neither position nor animation changed (standing still sends **nothing**);
2. the hook's 100 ms throttle (§2.7).

**Camera zoom:**

```js
setupZoom() {
  this.input.on("wheel", (_p, _over, _dx, dy) => {
    if (!dy) return;
    this.applyZoom(this.cameras.main.zoom * (dy > 0 ? 0.9 : 1.1));
  });
}

applyZoom(value) {
  const zoom = Phaser.Math.Clamp(value, this.minZoom, this.maxZoom);
  this.cameras.main.setZoom(zoom);
  return zoom;
}
```

- **Multiplicative** (`×1.1`, not `+0.1`): additive steps are huge when zoomed out and invisible when zoomed in; multiplicative feels identical at any level and matches how trackpads report deltas.
- **Clamped** to `[getMinZoom(), max(min + 1.5, 3.5)]` → the camera can never see outside the map, and there is always a useful zoom range even on a small map.
- **On resize**: recompute `minZoom`, then `applyZoom(currentZoom)` — keeps the chosen level but pushes it above the new floor. Never reset to default: a user who zoomed in should not lose it when the sidebar collapses.

**Remote-player API** (the seam that keeps Socket.IO out of Phaser):

| Method | Called when | Semantics |
|---|---|---|
| `setPlayers(list)` | `currentPlayers`, reconnect, every React presence update | **declarative**: add missing, update existing, delete absent |
| `addPlayer(data)` | `newPlayer` | idempotent (ignores duplicates) |
| `movePlayer(data)` | `playerMoved` | updates target; **creates the player if unknown** (self-healing) |
| `removePlayer(id)` | `playerDisconnected` | destroy sprite + label, drop from map |

`setPlayers` is a **diff**, not "destroy all and recreate": recreating sprites on every presence tick would restart animations, flicker, and leak GameObjects. This is also why React can safely re-push the whole array on every state change.

`movePlayer`'s fallback is deliberate: Socket.IO with `polling` can deliver `playerMoved` before `newPlayer`; dropping it would leave an invisible player until the next event. Recovering costs 2 lines.

`shutdown` handler: `scale.off("resize")`, destroy remotes, null `local` — because `update()` would otherwise run on destroyed sprites after navigation and throw.

---

### 2.5 `WorkspaceStage.js` — the boundary (and the only React↔Phaser code)

**Dynamic import** — `await import("phaser")` inside the effect:

Phaser reads `window`, `document`, `canvas` at module scope. A static import breaks Next.js SSR with `ReferenceError: window is not defined`. Dynamic import inside `useEffect` guarantees "browser only, after mount", and Next puts Phaser in its own chunk instead of the page bundle.

**`bootRef`** — `{ localName, start }` captured in a ref, so the boot effect can have `[]` dependencies: the game must be created **once per visit**, not on every prop change. Reading `localName` directly would force a dependency and re-create the whole game whenever the user object refreshes.

**Refs, not state, for the game objects** (`gameRef`, `sceneRef`): a React re-render is not wanted when the Phaser game is created or the scene becomes ready — nothing on screen depends on it. Refs also survive re-renders without a dependency. Same for `playersRef` / `onMoveRef`: refreshed in effects, called later by the scene, long after render.

⚠️ React Compiler note (active in this project): refs may **not** be written during render, and `setState` in an effect body is flagged. That is why the prop→ref sync lives in its own `useEffect` and the boot effect never sets state.

**`onReady` instead of an event listener:**

```js
onReady: (readyScene) => {
  sceneRef.current = readyScene;      // only now is the scene safe to touch
  readyScene.setPlayers(playersRef.current);
}
```

This solves a race that *would* be hit otherwise: the socket may deliver `currentPlayers` before Phaser finishes `create()`. Pushing into a scene with no `remotes` map = crash. The stage buffers the latest list in `playersRef` and replays it the moment the world exists.

**Cleanup:** `game.destroy(true)` — `true` also removes the canvas, otherwise a stale canvas stays in the DOM after navigation and two stacked games appear.

Config of note: `scale: { mode: RESIZE }` (canvas follows its container, so the sidebar collapsing resizes the world instead of scaling it) and `input.mouse.preventDefaultWheel: true` (Phaser attaches a *passive* wheel listener by default; without this the page scrolls while zooming).

---

### 2.6 `client/src/lib/socket.js` — one connection per tab

```js
let socket = null;

export function getWorkspaceSocket() {
  if (!socket) {
    socket = io(BACKEND_URL, {
      withCredentials: true,          // the access_token cookie must travel
      autoConnect: false,             // connecting is the hook's job
      transports: ["websocket", "polling"],
    });
  }
  return socket;
}

export function closeWorkspaceSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();                // server saves posX/posY here
  socket = null;
}
```

**Why `withCredentials: true`:** the server authenticates the *handshake* by reading the `access_token` cookie (`server/src/middleware/auth.js → socketAuth`). Without it, the cross-origin request (`:3000` → `:5000`) drops the cookie and every connection ends in `CONNECT_ERROR: UNAUTHORIZED`. This was verified deliberately during testing — it is the single most likely "multiplayer is dead" bug in this app.

**Why a module-level singleton:** one socket = one `socket.id` = one presence identity. Two `io()` calls would join the room twice, appear twice in `currentPlayers`, and cost two connections. React Strict Mode / Fast Refresh mount effects twice in dev — the singleton plus `closeWorkspaceSocket()` in cleanup keeps it at exactly one.

**Why `autoConnect: false`:** the connection opens only when the room is known to be valid (`enabled` in the hook), not as a side effect of importing a module.

**Why `transports` is listed explicitly:** websocket first, polling as fallback for proxies; it also made headless testing possible.

---

### 2.7 `client/src/hooks/useWorkspaceSocket.js` — presence + throttle

```js
const MOVE_INTERVAL_MS = 100;   // 10 updates/s
```

**Returns:** `{ players, status, error, sendMove }` — `players` are **other** people only.

**Event map (mirrors the server exactly):**

| Direction | Event | Handling |
|---|---|---|
| out | `joinWorkspace { workspaceId }` | on `connect` (and on remount if already connected) |
| out | `playerMovement { x, y, anim }` | from `sendMove`, throttled |
| in | `currentPlayers [ … ]` | replace list, **filter out self** |
| in | `newPlayer` | upsert |
| in | `playerMoved` | upsert (merge) |
| in | `playerDisconnected socketId` | remove |
| in | `joinError { code }` | `error = "FORBIDDEN"` → page redirects |

**Why filter yourself out of `currentPlayers`:**

```js
const isSelf = (player) => !player || player.id === socket.id;
```

The server's `currentPlayers` **includes the requester** (it filters by `workspaceId`, not by socket). Without the filter a second avatar with your own name renders, one network round-trip behind, overlapping your own — the classic "I can see my ghost" bug. Self is filtered by **socket id**, not by name or user id: `socket.id` is unique per connection, so opening a second tab (same user) still shows the other tab's avatar, which is correct.

**Why the upsert is `{ ...existing, ...player }`:** `playerMoved` from the server always carries the full object, but merging keeps the handler tolerant if the server later sends partial payloads (e.g. only `{id, x, y}`). Cost: zero.

**Why the throttle lives here and not in the scene:**

```js
if (now - lastSentRef.current < MOVE_INTERVAL_MS) return;
lastSentRef.current = now;
socket.emit("playerMovement", { x, y, anim });
```

Phaser runs at 60 fps → 60 packets/s of ~60 bytes ≈ 3.6 kB/s/player, ×N players, for no visible benefit. At 10 Hz plus interpolation on the receiving side, motion looks continuous. It is the standard trade in every real-time game, and this is the line to quote in the defense.

It is a **trailing-drop** throttle (not a queue): during fast motion the newest position is sent at most every 100 ms. Because interpolation smooths 10 Hz into 60 fps, dropped intermediate positions are invisible.

**Why listeners are removed and the socket closed on cleanup:** React re-mounts effects; without `off()` the handlers would be registered twice and every `playerMoved` would run `setPlayers` twice (or keep updating a dead component). `closeWorkspaceSocket()` also triggers the server's `disconnect` handler, which **persists `posX/posY`** — leaving the room is what saves the position.

**Why `enabled`:**

```js
useWorkspaceSocket(spaceId, { enabled: state === "ready" && isAuthenticated })
```

The hook is called unconditionally (React rules: hooks before early returns), but the connection only happens once the workspace fetch succeeded and the user is authenticated. Result: no `FORBIDDEN` toast storm while the page is still loading, and no socket at all on the 403/404 branches.

---

### 2.8 `page.js` — glue, and 10 lines of error policy

1. Hook call **before** any early return (rules of hooks).
2. **Presence error policy** in an effect:

| `error` | UI |
|---|---|
| `UNAUTHORIZED` | toast "session ended" → `/login` |
| `FORBIDDEN` | toast "not a member" → `/spaces/join?next=…` |
| anything else | toast "moving alone for now" — **degrade, don't block** |

That last row is a design decision: if Socket.IO dies, the map must still work solo. Presence is an enhancement; the room is not.

3. **`localName`** built as `nom + " " + prenom` to match *exactly* what the server sends for others (`socketHandler.js:30`) — otherwise your tag reads "Pfe" and everyone else's reads "Test Pfe".

4. **Spawn from the database:**

```jsx
<WorkspaceStage
  localName={localName}
  start={{ x: membership?.posX ?? 400, y: membership?.posY ?? 300 }}
  players={livePlayers}
  onMove={sendMove}
/>
```

`membership.posX/posY` come from `GET /workspaces/:id` and are written back by the server on disconnect. Hardcoding `(200,200)` (the old behaviour) would make everyone spawn on the same tile and ignore the saved position.

---

## 3. Data flows (draw these on a slide)

### 3.1 Boot

```
page.js  GET /workspaces/:id  ──► data.workspace + membership(posX,posY)
   │  state = "ready"   →   useWorkspaceSocket enabled = true
   ├─► socket.connect()  ──► handshake w/ access_token cookie
   │                          └─ socketAuth → socket.data.userId
   │   on "connect"      ──► emit joinWorkspace { workspaceId }
   │                          server: verify membership → socket.join(workspace_<id>)
   │                                  → currentPlayers (incl. me)
   │                                  → others receive newPlayer
   └─► <WorkspaceStage start={{posX, posY}} players={livePlayers} />
          └─ create Phaser.Game → Scene.create() → onReady(this)
                 └─ setPlayers(playersRef.current)   ← replays events that
                                                       arrived too early
```

### 3.2 One frame of movement

```
keyboard ─► Player.updateLocal ─► arcade physics (collisions) ─► sprite.x/y
                                        │
                                        └─ {x, y, anim}
                                             │
                                    scene.hasChanged()  ← gate 1: nothing if unchanged
                                             │
                                      onLocalMove(payload)
                                             │
                                    sendMove() ← gate 2: ≤10/s
                                             │
                                  socket.emit("playerMovement")
                                             │
                       server: update players[socket.id]
                        socket.to(room).emit("playerMoved")   ← sender excluded
                                             │
                    other clients: hook upsert → players[] → stage effect
                                             │
                    scene.setPlayers / movePlayer → Player.setTarget
                                             │
                        updateRemote(delta): exponential smoothing @60 fps
```

### 3.3 Leave

```
closeWorkspaceSocket() → disconnect
      server: member.updateMany({ posX, posY })      ← position persisted
              io.to(room).emit("playerDisconnected", socket.id)
      clients: removePlayer(id) → sprite.destroy()
```

---

## 4. The three bugs hit during the build (excellent defense material)

### 4.1 `Uncaught TypeError: can't access property "once", l.events is undefined`

**Cause:** the code did `scene.events.once("ready", …)` on a *freshly constructed* `WorkspaceScene`. In Phaser 4, `Scene.sys` exists at construction but `scene.events` is created by `Systems.start()` — it is `undefined` until the scene boots. Nothing rendered at all: the exception aborted the mount.

**Fix:** readiness travels through the `data` object as a callback (`onReady`), which `create()` calls at the end.

**Lesson:** lifecycle hooks in game engines are not DOM events; a scene cannot be subscribed to before it exists. Also, a Phaser exception inside a dynamically-created game does not surface as a React error — only a blank canvas is visible, so **always check the console before the JSX**.

### 4.2 Black canvas — `No tileset could be linked`

**Cause:** `addTilesetImage(name, key)` was called with the **image URL** as the texture key:

```js
TILESETS.map(([name, key]) => map.addTilesetImage(name, key))  // key = "/assets/maps/…/furniture1.png"
```

but `preload()` had registered the texture under the *tileset name* (`furniture1`). The console said `Texture key not found /assets/…png` six times, then `addTilesetImage` returned `null` for every tileset → `createLayer` had nothing to draw → empty world.

Two arguments, two different keys:

- `addTilesetImage(tilesetNameInJSON, textureKeyInCache, …)`
- `createLayer(layerName, tilesets, x, y)`

**Fix:** `addTilesetImage(name, name, …)` — one registration, one key — plus a defensive `tilesets.length !== TILESETS.length` error so the next name mismatch is one console line, not a black screen.

**Lesson:** Phaser is silent about missing textures (warnings only). A "map renders nothing" bug is almost always "the six `<name, key>` pairs do not line up".

### 4.3 Blurry name tag

Three stacked causes: text authored at 8 px, camera zoom ~2.4×, and `pixelArt: true` forcing NEAREST on the text texture. Fixes: 12 px authoring, `resolution: 3`, `setFilter(LINEAR)`, plus counter-scaling by `1/zoom` so the tag keeps a constant screen size.

**Lesson:** `pixelArt: true` is a *global* filter choice; UI-ish textures (text) must opt out.

---

## 5. Debugging playbook — symptom → where to look

| Symptom | First check | Then |
|---|---|---|
| Blank/black canvas | Console for `No tileset could be linked`, `Only x/6 tilesets`, `Layer not found`, `Asset loading failed: …` | Network: `house_map.json` + 6 PNGs must be **200** |
| Map renders, no avatar | Console: is `Player` sprite 404? texture `player` loaded? | Is `start.x/y` inside physics bounds? `Player` clamps to `[16, w-16]` |
| I see my own ghost | `isSelf` filter in the hook | Server `currentPlayers` includes self by design |
| Other avatars don't move | Does `sendMove` emit? Check WS frames | throttle `lastSentRef`; does server have `players[socket.id]`? |
| Other avatars teleport | missing `updateRemote` in `scene.update` | is `delta` passed? |
| Wheel scrolls the page | `input.mouse.preventDefaultWheel` in `WorkspaceStage` | wheel handler bound to `this.input` (scene), not `keyboard` |
| Can't zoom out far enough | `getMinZoom()` = `max(w/640, h/384)` | that is the *cover* floor by design |
| Tag blurry again | `resolution: 3` + `setFilter(LINEAR)` | was `pixelArt` re-enabled anywhere? |
| Multiplayer dead, rest fine | **cookie** → `CONNECT_ERROR: UNAUTHORIZED` | `withCredentials: true`, `NEXT_PUBLIC_BACKEND_URL`, CORS `credentials: true` |
| Works solo, `FORBIDDEN` toast | server membership check | does the user have a `member` row? |

**Toggles to keep handy**

```js
arcade: { debug: true }        // WorkspaceStage → shows every hitbox + velocity
console.log in hasChanged()    // what the scene broadcasts
console.log in sendMove()      // what actually leaves (post-throttle)
// server console: "[*] Client connected: <id>" / "joinError"
```

Debug order that always works: **console → network → socket frames → game state**. Not the reverse.

---

## 6. Likely soutenance questions, short answers

**Q: How do two browsers see each other?**
The JWT cookie authenticates the socket handshake (`socketAuth`), the client emits `joinWorkspace`, the server verifies the `member` row and joins `workspace_<id>`; positions flow client → server → others in the same room at ≤10 Hz, and receivers interpolate to 60 fps.

**Q: Is it peer-to-peer / WebRTC?**
No. Today it is positional presence through the server (Socket.IO). WebRTC is planned for voice (the mic button) — proximity-gated, i.e. only connect to people within N tiles. The architecture is ready: `MediaBar` is already in the page, and the socket already knows who is in the room.

**Q: Who is authoritative?**
Identity and room membership: **the server** (from the JWT and the DB — the client never sends its own name or user id). Position: **the client** — the server relays and persists it. Honest limitation: a modified client could teleport. Mitigation if needed: server-side speed check per tick (delta position / delta time ≤ max speed) — one function in `socketHandler`.

**Q: Why Socket.IO and not plain WebSocket / Colyseus / Photon?**
Already in the stack (Express + rooms are a Socket.IO primitive), reconnect and fallback transports for free, no extra server. Colyseus would give state sync + delta compression, but that is a second concept to defend for a presence feature. A trade-off, not an oversight.

**Q: Why doesn't Phaser live inside React state?**
Phaser owns a canvas and a 60 fps loop; a React re-render per frame would be catastrophic. React owns the *chrome* (sidebar, names, who is online); Phaser owns the *world*. They meet at exactly two seams: props in (`players`, `start`) and one callback out (`onMove`).

**Q: Why 10 Hz and not 60?**
Bandwidth vs smoothness. 60 packets/s per player is 6× the traffic for no visible gain, because the receiver interpolates over 100 ms anyway. `MOVE_INTERVAL_MS = 100` is one constant if the demo needs denser sync.

**Q: Why a collision object layer?**
Because furniture hitboxes must not follow the tile grid, and it keeps collision *data* out of the code — it is edited in Tiled. 46 static bodies is trivial for Arcade Physics.

**Q: What happens on refresh?**
`disconnect` persists `posX/posY`, the page reads them from `GET /workspaces/:id`, and `WorkspaceStage` spawns there. No localStorage involved.

**Q: Why is the map the same for every workspace?**
It is loaded from `config.js`, not from `maps.url` in the DB (`workspace.mapId` is only validated at creation). A deliberate scope cut, with the next step identified: a per-map manifest (JSON + tilesets + spawn + collision layer name) so `mapId` genuinely selects the world.

---

## 7. Honest limitations (say them before the jury does)

1. `maps.url` / `mapId` are **not used** to pick the map — every workspace renders the house.
2. Positions persist **as-is**: disconnect inside a wall → respawn inside a wall. Fix: clamp on join, or reset if outside the walkable area.
3. The server keeps presence in **memory** (`players = {}`) → single instance only; a second node or a restart loses the room. Fine for one Express process, a Redis adapter for horizontal scaling.
4. No server-side speed validation (see "Who is authoritative?").
5. `MediaBar` overlays the bottom ~60 px of the canvas, so an avatar at the very bottom hides behind it. Fix: `camera.setViewport(0, 0, w, h - barHeight)`.
6. `rooms1.json` + `room1_assets/` still exist on disk but nothing references them (verified by grep) — candidates for deletion.
7. Remote players do not collide with furniture (display-only), which is invisible in practice but explains a rare "he walked through the sofa".

---

## 8. Numbers for the slide

| | |
|---|---|
| Map | 40 × 24 tiles × 16 px = **640 × 384 px** |
| Layers | 7 tile layers + 1 object layer (`Collisions`, 46 rectangles) |
| Tilesets | 6 images, `houseMap_assets/` |
| Avatar | 48 × 48 frames, ×1.5 scale, 9×9 feet hitbox, 150 px/s |
| Network | ≤ 10 position packets/s/player (~60 B each) |
| Smoothing | exponential, τ = 40 ms, frame-rate independent |
| Zoom | `×1.1` / `×0.9` per notch, clamped `[cover, max(cover+1.5, 3.5)]` |
| Code | −376 lines removed, ~+700 across 7 focused modules |
