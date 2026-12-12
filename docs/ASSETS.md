# Opening models, pictures and sounds safely

A game may open models made by anyone. A file can be damaged or cut short, or it can be made on purpose to use up memory.
This page lists the checks Roar makes, and the tests behind them.

## Formats

| Format | Loader | Notes |
|---|---|---|
| glTF (`.gltf` + `.bin`), GLB | `src/engine3d/gltf.ts` | Meshes, materials, pictures, skins, animations. Draco and meshopt compression are supported. Morph targets are ignored |
| FBX (binary) | `src/engine3d/fbx.ts` | Packed lists are unpacked, but never beyond the size the file declares |
| OBJ, STL (binary and text), PLY (text and binary) | `src/engine3d/loaders.ts` | |
| Pictures inside models | the browser's own decoder (`createImageBitmap`) | Its size is read from the file's header first |
| Sounds | the browser's own decoder | Up to 64 MB per sound |

## Checks

- **Download size.** Each file is limited to 256 MB, checked while it downloads. Change it with `scene.model(url, x, y, z, { maxMB })`.
- **Unpacked size (the load budget).** A small compressed file can unpack into a huge one, so Roar also limits what a model unpacks into:
  - corners (vertices): 5,000,000;
  - triangle corners (indices): 15,000,000;
  - animation values: 20,000,000;
  - pixels in one picture: 8192 × 8192.

  Change these with `scene.model(url, x, y, z, { budget: { vertices: 10_000_000 } })`. A picture that is too big is left out with a warning, and the model still opens.
- **Pictures are measured before unpacking.** The width and height are read from the first bytes (PNG, JPEG, WebP, GIF), so a picture that would unpack into gigabytes is never unpacked.
- **Every data part is checked against its buffer:**
  - offsets, counts and strides must stay inside the buffer;
  - its type must be known;
  - sparse data must stay inside its part.
- **Every triangle is checked against the mesh.** It must point at corners the mesh has, otherwise a damaged model could read the wrong memory on the graphics card.
- **References must exist:** buffers, data parts, animation targets and the lists in the file.
- **OBJ:**
  - a face must point at corners the file has;
  - coordinates must be numbers.

  Before, a missing corner silently became `0, 0, 0`, and a non-number became `NaN`.
- **PLY:** the counts in the header must fit in the file before any room is made for them.
- **Clear messages.** A damaged, cut-short or mislabelled file stops with a plain `[Roar.js]` message that names the format and the problem. The original error is kept as `cause`.
- **Downloads:**
  - a wrong address or a network failure gives a clear message;
  - when a scene ends, its downloads stop;
  - paths inside a model are joined with the standard URL rules (`resolveUrl`, ROAR-013).
- **No stray errors.** Picture, material and FBX unpacking work never leaves a rejected promise behind when a load fails.

## Tests

`tests/loaderfuzz.test.ts` (part of `npm test`):

- **Fuzzing.** Each real fixture is cut short at 15 places and has random bytes changed in 150–200 copies:
  - glTF and GLB: plain, Draco, meshopt, morph and a Blender scene;
  - FBX, OBJ, STL and PLY.

  Every copy must either open, or stop within 3 seconds with a `[Roar.js]` message. No raw errors, no hangs and no unhandled rejections are allowed. That is about 2,300 damaged files per run.
- **Targeted cases:**
  - an offset past the buffer, too large a count, a negative count, a view longer than its buffer, an unknown type;
  - a triangle pointing at a missing corner, a missing data part, a missing buffer;
  - a required extension Roar does not support, lists that are not lists, an animation pointing at nothing.
- **Budgets:** for corners and for triangle corners.
- **Pictures:** sizes read from PNG, GIF and JPEG headers. A model whose picture claims 100,000 × 100,000 pixels opens, with the picture left out.
- **OBJ and PLY:** missing corners, non-numbers and impossible counts.
- **Downloads:** a closed port, a bad address, a stopped download, the size limit, and relative paths (including `../` and spaces).
- **Repeated loading:** the same model loaded 50 times gives 50 separate models.

Pictures and sounds that load in the browser are also tested in the browser by `npm run renderers` (models, textures and skeletal animation) and by `npm run stress` (sounds).
