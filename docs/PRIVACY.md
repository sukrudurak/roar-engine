# Privacy — Roar Engine, Roar.js and Roar Create

Written in plain words for learners, teachers and parents. Last updated 12 December 2026.

## The short version

- **Roar does not collect anything about you.** There are no accounts, no adverts, no tracking and no analytics.
- **Your projects stay in your browser** on the computer you use, until you press Save (which downloads a file to you).
- Two optional tools send something to another company, **only when you press their button**:
  - **Roar Create** sends your picture to Hugging Face (to make a 3D model)
  - **Describe it (AI)** sends your request and a summary of your scene to Anthropic (to write events)

## The editor (Roar Engine)

| What | Where it goes |
|---|---|
| Your project (scenes, objects, scripts, pictures, sounds, models) | Kept in this browser's storage (IndexedDB) on this computer, so work is not lost when the page closes. Nobody else can see it. Clearing the browser's site data removes it |
| Save | Downloads a `.roar.json` file to your computer |
| Export | Builds files on your computer. Nothing is uploaded |
| Play | Runs in your browser, in a locked box that cannot reach the editor, your saved work, your AI key or the internet |

The editor page itself comes from GitHub Pages (GitHub may keep normal web server logs, like any website).

## Describe it (AI helper, optional)

- It uses **your own** Claude API key. Your key and your request go **straight from your browser to Anthropic**,
  never to Roar.
- What is sent: the sentence you wrote; the names, kinds, tags and behaviours of the objects in the scene; the
  game's variables; the names of the scenes and sounds; and the list of things events can do. Not your scripts,
  pictures, sounds or models themselves.
- Your key is forgotten when you close the tab, unless you tick **Remember the key on this computer**.
  Only tick it on your own computer. **Forget key** removes it at any time.
- Anthropic's own privacy policy applies to what it receives: https://www.anthropic.com/legal/privacy

## Roar Create (optional)

- When you press **Make 3D model**, your picture is sent **straight from your browser** to a TRELLIS model on
  Hugging Face, which sends back a 3D model. Roar does not receive or keep the picture.
- If you paste a Hugging Face token, it stays in the page's memory only and is gone when you close the page.
- Hugging Face's privacy policy applies to what it receives: https://huggingface.co/privacy
- Use pictures you are allowed to use, and **never upload photos of real people**, yourself included.
- Rigging with Roar Rig runs on your own computer; nothing is uploaded.

## Games you make

A game made with Roar.js collects nothing unless its maker adds code that does. Exports for games websites
(itch.io, Poki, CrazyGames) load that website's own code, and the website's privacy rules apply there.

## For teachers

- No sign-up or personal data is needed to use the editor, the demos or Roar Create.
- For students under 18: the AI helper needs an API key from an account holder, and Roar Create sends pictures
  to an outside service. Check your school or college's rules before students use these two tools. Everything
  else works without them.

## Questions

Open an issue on GitHub: https://github.com/sukrudurak/roar-engine/issues
