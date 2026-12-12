# Devices Roar has been checked on

Anyone can check their own device at **https://sukrudurak.github.io/roar-engine/check.html**: it draws a 2D scene and
a 3D scene with WebGL 2 and with WebGPU, reads the pictures back and says whether they are right. Press **Copy results**
and add them to an issue to grow this list.

| Date | Device | Browser | 2D | 3D WebGL 2 | 3D WebGPU | Notes |
|---|---|---|---|---|---|---|
| 2026-12-12 | Linux test machine, software graphics (llvmpipe / SwiftShader) | Chromium 158 headless | ✅ | ✅ | ✅ (software, games use WebGL 2) | Runs before every deploy |
| 2026-12-12 | Windows 10/11 laptop, Intel UHD Graphics (gen-12lp), 1920×1080 | Chrome 158 | ✅ (WebGPU) | ✅ about 91 fps | ✅ about 142 fps | The owner's laptop; WebGPU is the faster one |
| 2026-12-12 | (benchmark) same Intel laptop | Chrome 158 | ~~25,500 sprites~~ | ~~775 boxes~~ | ~~775 boxes~~ | Withdrawn: measured with the old 18.5 ms rule (about 54 fps). To be measured again, see [PERFORMANCE.md](PERFORMANCE.md) |
