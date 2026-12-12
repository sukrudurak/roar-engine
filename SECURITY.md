# Security

## Reporting a problem

If you find a security problem in Roar.js, the Roar Engine editor, Roar Create or Roar Rig, please **do not open a
public issue**. Use GitHub's private report instead:
**Security → Report a vulnerability** on https://github.com/sukrudurak/roar-engine/security

Please say what you found, how to make it happen and what it could affect. You will get a reply within a week.

## Supported versions

Only the newest version on npm (`npm install roar-engine`) gets security fixes.

## How Roar keeps you safe

- The npm package is published only by this repository's GitHub workflow (npm trusted publishing with signed
  provenance), and every version is approved by the owner before it goes live.
- Third-party code is bundled at fixed versions and listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The editor keeps projects in your own browser. The AI helper's key stays in your browser and is only sent to
  Anthropic. See [Privacy](docs/PRIVACY.md).
- Exported desktop and phone apps contain only your game's files; nothing runs on its own when you download them.
