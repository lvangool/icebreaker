# Icebreaker

A realistic 3D game for two in the browser. Knock the ice blocks out of the frame one at a time, and do not
drop the penguin.

- **Two ways to play:** take turns on one screen, or play on two devices with a link, a QR code or a
  four letter code.
- **Real physics:** the blocks are held only by the squeeze of the frame and the friction between them. They
  sink, tilt and take each other down because of the forces, not because of a script.
- **Four looks:** real ice, plastic, arctic and dive bar.
- **Computers and phones:** picture quality adapts to the device. The browser needs WebGL 2.

The dive bar is meant for adults: the penguin swears there, and some blocks hide cards about drinking and sex.
The other three looks have none of that.

## How to play

1. On your turn, choose a block and hit it until it falls. Your first hit decides which block it is.
2. Other blocks may fall with it. That is fine, as long as the penguin stays up.
3. If the penguin falls in your turn, you lose.

Press on a block, hold to raise the mallet, and let go to hit. A quick tap is a light hit. Drag next to the ice
to look around, and zoom with the wheel or two fingers. On a keyboard, use the arrow keys and space.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
git clone https://github.com/lvangool/icebreaker.git
cd icebreaker
npm install
npm run build
npm start
```

Then open <http://localhost:8080>.

To play on two devices at home, open the game by the network address of your computer instead, for example
`http://<address-of-your-computer>:8080`. The invitation repeats the address you used, and other devices
cannot reach `localhost`.

Or run it with Docker. The build also runs the tests, so it takes a few minutes:

```sh
docker build -t icebreaker .
docker run --rm -p 8080:8080 icebreaker
```

The server has three optional settings, given as environment variables:

| Name | Meaning | Default |
|---|---|---|
| `PORT` | port to listen on | `8080` |
| `HOST` | address to listen on | `0.0.0.0` (every network) |
| `MAX_ROOMS` | how many games on two devices may run at once | `24` |

Games live in memory only, so a restart ends them. There are no accounts and there is no database.

## Change it

```sh
npm run dev          # the page at http://localhost:5173, reloads as you edit
npm run dev:server   # the game server, needed only for games on two devices
npm run check        # type check and all tests
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the game works, and [docs/BRIEF.md](docs/BRIEF.md) shows
the prompts it was built from. `deploy/` holds the author's own Docker
Compose setup, which you do not need.

## Licence

[MIT](LICENSE): use it, change it and share it however you like. It comes as it is, without warranty or
support. The borrowed pictures, typeface and libraries have their own free licences, listed in
[docs/CREDITS.md](docs/CREDITS.md).

This is an independent project. It is not connected with the makers of any board game.
