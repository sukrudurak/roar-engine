# Testing on real devices — before going public

Everything below has been tested in a browser **with software graphics** (no graphics card). These checks need real
machines. Tick each one, and note the browser and device in an issue if something goes wrong.

**First, on every device:** open the **device check** <https://sukrudurak.github.io/roar-engine/check.html>, press
**Copy results** and add them to [DEVICES.md](DEVICES.md) (or an issue).

Automatic checks: every deploy runs the type checks, the unit tests and a browser smoke test (`npm run smoke`).

Pages: Home <https://sukrudurak.github.io/roar-engine/> · Editor `…/editor/` · 3D demo `…/3d.html` ·
Cinematic `…/cinematic.html` · Roar Create `…/create.html` · Rig `…/rig.html`

## 1. College computers (Windows, the usual browser)

- [ ] Editor opens; **New → Platformer** plays with the arrow keys; Stop works
- [ ] **New → 3D: Coin Run**: the 3D view appears, drag to look round, click the hero, move it with the arrows
- [ ] **Play** the 3D game: the hero walks and collects coins; no red messages at the bottom
- [ ] **Export → Web game (.zip)**: unzip, double-click `index.html`, the game plays
- [ ] The device check page says which graphics the games use (`webgpu` on a machine with a graphics card)
- [ ] Close the tab, open the editor again: the project is still there (autosave)
- [ ] AI helper: paste a key **without** ticking Remember, close the tab, reopen → the key is gone
- [ ] If the college blocks GitHub Pages or WebGPU, note it here: ____________

## 2. Chromebooks

- [ ] Same as 1 (editor, 2D play, 3D view and play, export)
- [ ] The 3D demo runs smoothly (note the frames per second if it feels slow)

## 3. Phones and tablets

- [ ] iPhone / iPad **Safari**: the 3D demo loads; touch to look round
- [ ] Android **Chrome**: the 3D demo loads
- [ ] An exported game with **Installable app (PWA)**: put it online (GitHub Pages or itch.io), open it on a phone,
      *Add to Home Screen*, open it again **offline**
- [ ] The editor on a tablet: buttons can be tapped (the editor is made for a computer, so small screens may be hard)

## 4. Graphics: WebGPU and the WebGL fallback

- [ ] Chrome with WebGPU off (open `chrome://flags`, search *WebGPU*, set to *Disabled*, restart): the 3D demo
      still runs and `roarGame.rendererName` says `webgl`
- [ ] A low-end laptop: the 3D demo and Coin Run stay smooth; if not, note which (shadows and glow cost the most)

## 5. Roar Create (from home, not the college network)

- [ ] **Use the sample → Make 3D model** finishes in under a minute and shows the model turned to face you
- [ ] Download it, run Roar Rig (`python roar_rig.py auto character.glb -o character-rigged.glb --height 1.8`),
      open the rigged file: **Idle, Walk, Wave** play
- [ ] Drop the rigged `.glb` into the editor's **Assets** (3D project) and drag it into the world

## 6. VR (only if you plan to show it)

- [ ] On a VR headset's browser (for example a Meta Quest): a 3D demo with VR shows **Enter VR**, and the world
      appears around you

## 7. College approval

- [ ] Ask whether students under 18 may use the **AI helper** (needs an API key) and **Roar Create** (sends
      pictures to Hugging Face). Everything else needs no accounts and sends nothing. See [Privacy](PRIVACY.md).
