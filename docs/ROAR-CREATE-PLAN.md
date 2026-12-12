# 🪄 Roar Create — image to 3D

**Status:** stage 1 built (12 December 2026) — the [Roar Create page](https://sukrudurak.github.io/roar-engine/create.html).

## Stage 1 (built)

Decisions (Sukru, 12 December 2026): **free TRELLIS only**; **rigging on the user's own computer** with Roar Rig.

Found while testing: Microsoft's TRELLIS.2 page asks Hugging Face for **6 minutes of GPU per model**, more than a
visitor without an account (about 2 minutes a day) or a free account may use, so in practice it needs a paid PRO
account. The page therefore uses the first **TRELLIS** (also Microsoft, MIT) through `trellis-community/TRELLIS`,
the copy kept running by Hugging Face's Apolinário: it asks for 2 minutes and made our sample in **17 seconds**.
TRELLIS.2 stays as an option for people with a PRO token.

| Step | How |
|---|---|
| 1. Picture | Upload a T-pose picture (or use the sample). A see-through background is used as it is; otherwise TRELLIS.2 removes the background |
| 2. 3D model | The page calls TRELLIS on Hugging Face **straight from the user's browser** (Gradio's browser client, downloaded only when used). Light settings for games: simplify 95 %, 1024 texture (our sample: one mesh, 3,700 faces, 1.1 MB). Optional: the user's own free Hugging Face token for more turns — kept in the page's memory only, never saved or sent anywhere else |
| Backup | If the Space is busy or out of free turns: make the model on the TRELLIS page and open the `.glb` here |
| 3. Check and rig | Preview (turned to face the front, scaled to 1.8 m), download, then `python roar_rig.py auto character.glb -o character-rigged.glb --height 1.8` on the user's computer. New `--height` option: image-to-3D models come out about 1 m tall. Roar Rig now also **turns the character to face the front** (TRELLIS hands it back turned sideways): arms out make the widest direction, and toes point forward (`--keep-facing` to switch this off) |
| 4. Play | Open the rigged `.glb`: Idle, Walk, Wave and Show bones |
| 5. Use | `await this.model('character-rigged.glb')` and `hero.play('Walk')` |

Free turns: Hugging Face shares free GPU time per internet connection. A free account (a read token) gives more.

## Later (ideas)

- A small Roar Rig server for one-click rigging in the browser (needs hosting)
- Paid services (Tripo, Meshy) as optional plug-ins with the user's own key
- Inside the editor, once it makes 3D games

## Idea

1. A user uploads a **T-pose image** of a character
2. An AI image-to-3D model turns it into a **textured 3D model** (GLB)
3. **Roar Rig** adds the skeleton and skin weights automatically
4. The character arrives in Roar Engine **ready to animate**

## Options

| Option | Notes |
|---|---|
| **TRELLIS.2** (Microsoft, MIT) | Free and licence-safe. Needs a strong NVIDIA GPU server. Research release (model last changed December 2025) |
| Paid APIs (Tripo, Meshy, Rodin) | Quickest start, monthly cost |
| Hunyuan3D (Tencent) | Check the licence first — it may exclude the UK and EU |

TRELLIS.2 links:
- Code: https://github.com/microsoft/TRELLIS.2
- Demo: https://huggingface.co/spaces/microsoft/TRELLIS.2
- Model: https://huggingface.co/microsoft/TRELLIS.2-4B
- Project page: https://microsoft.github.io/TRELLIS.2

## Rules

- Runs outside the browser as an optional service (light by design)
- Every generated model goes through Roar Rig's validation before use
- Check each service's terms about who owns generated models
