# 🪄 Roar Create — image to 3D (idea, last step)

**Status:** idea only (7 December 2026). To consider **after everything else is done**.

## Idea

1. A student uploads a **T-pose image** of a character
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
