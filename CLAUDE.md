# icebreaker — project instructions

A realistic 3D game for two in the browser, after a classic family game: knock the ice blocks out of
the frame one at a time, and do not drop the penguin. Played on one screen, or on two devices with a link.

project: icebreaker

---

## Layout

```
src/shared/          rules, physics of the wedged sheet, protocol. runs in a worker AND on the server
src/server/          rooms for two devices, static files (node, no framework, one dependency: ws)
src/client/          the page: ui, sound, falling pieces (debris)
src/client/play/     links to a game, playback, input, camera, and theatre (events become a show)
src/client/render/   stage, looks, ice, penguin, mallets, splinters
src/client/assets/   packed textures and generated models (made by tools/, committed)
tools/               make-*.ts regenerate the assets; build-server.ts finishes a production build
tests/               vitest. pairs-1..4 check the physics against the paper model
dev/                 bench and sound pages for the dev server. never part of a build
deploy/              committed deploy stack (compose, tailscale.json, .env.example)
docs/                ARCHITECTURE.md, BRIEF.md (the prompts), CREDITS.md, research/ (the real game: rules, parts, physics)
```

## Rules

- **The game decides, the page only shows.** `Session` is the one truth, in a worker or on the server.
  Nothing in `src/client` may decide whether a block falls or who lost.
- **Nothing in the sheet is scripted.** Sinking, tilting and chain falls must come out of the forces in
  `sheet.ts`. Never add a rule such as "a block without two neighbours falls". After any change to the
  physics, all of `tests/pairs-*` and `tests/sheet.test.ts` must pass.
- **Units:** mm, g, ms (so force is N, and speed is m/s). The table or water is y = 0.
- **Node runs the TypeScript as it is**, so only syntax that can be erased: no enums, no parameter properties.
- **It must work over plain http on a home network.** That is not a secure context: no clipboard,
  share, wake lock or `crypto.randomUUID` without a fallback.
- **Everything the browser loads is self-hosted.** The CSP in `src/server/files.ts` enforces it.
- **Own models and sounds only.** Textures are CC0; list every borrowed file in `docs/CREDITS.md`.
- **The dive bar is words only**: a swearing penguin and cards. They belong to that look and never show in another
  one. There is no age check and no separate mode: the owner dropped both.
- **Nothing may need a new shader during a game**, except a look that a player picks (`Stage.prepare`). Nothing may
  change the size of the canvas after a picture was drawn. Either one shows black on a phone, for seconds.
- **Realistic, not cartoony.** Check any change to a shader in all four looks and on low quality.

## Commands

```
npm run dev          the page at :5173 (play on one screen)
npm run dev:server   the game server at :8080 (needed for two devices; vite passes /play on)
npm run check        type check and all tests: the same gate the image build runs
npm run build        dist/client and dist/server/main.js
npm start            serve the build at :8080
```

`?look=ice|plastic|arctic|bar` picks a look, and `?quality=high|medium|low` holds the picture quality.

## Deploy

Fleet standard: **shepherd** tracks `origin/main`, builds the image (the tests in the Dockerfile are the
gate), pushes `<registry>/icebreaker:<sha>`, materializes `deploy/` and runs `docker compose up`.

```
push to main ─▶ shepherd build (gate) ─▶ <registry>/icebreaker:<sha>
      ─▶ icebreaker :8080, also on the home network at http://<lan-ip>:<LAN_PORT>
      ─▶ icebreaker-tailscale :443 ─▶ https://icebreaker.<tailnet>.ts.net
```

`TS_FUNNEL=true` opens it to the public internet; anything else keeps it on the tailnet. **That is the
owner's decision, never a default.** A deploy restarts the server, and that ends games in progress.

**Stand up:** ① create `<instance-dir>/{deploy,data/tailscale}` (`deploy` `0700 PUID:PGID`,
`data/tailscale` `0700 root`) → ② fill `deploy/.env` from `deploy/.env.example` (`chmod 600`) →
③ `shepherd rescan` → ④ `shepherd deploy icebreaker` → ⑤ play a round on two devices.

---

@CLAUDE.local.md
