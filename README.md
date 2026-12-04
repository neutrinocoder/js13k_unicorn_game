# Angel Ascent

You were the brightest angel of Olympus, until Zeus grew afraid of you and cast you down. Fight through the circles of the underworld, defeat Hades, then climb back to the heavens to face Ares, Apollo, Athena, Poseidon and Zeus himself.

An open-world action platformer in plain JavaScript, Canvas 2D and Web Audio. All artwork, music and sound are made in code. There are no libraries and nothing to install to play.

## Play

Serve this folder with any static web server and open it in a browser, for example:

```sh
python -m http.server 5173
```

Then open `http://localhost:5173`.

- **Keyboard and mouse:** A/D to move, W or Space to jump, mouse to aim, left click to attack, right click to blast, P to pause. Keys go by position, so on a French keyboard it is Z/Q/S/D, and the names shown on screen follow the keyboard. The full list is under Controls on the title screen.
- **Phones and tablets:** on-screen controls appear by themselves: a thumb-stick on the left and buttons on the right. Attacks aim at the nearest foe.

Someone new lands straight in the game: the angel falls out of the dark and play begins, with prompts over its head for moving, jumping and attacking that go once each has been done. The full story cutscene is under Story on the title screen. Progress is saved in the browser (on CrazyGames, by the site).

The game moves in fixed steps of 1/60 s, so it plays the same on a 60, 144 or 165 Hz screen.

## What is where

| Path | What it is |
| :--- | :--- |
| `index.html`, `style.css` | The page and its styles |
| `src/` | The game, one module for each part (`main.js` starts it) |
| `fonts/` | The three fonts the game uses (SIL Open Font Licence), so nothing is fetched from outside |
| `stamp.py` | Writes a version stamp for every module into `index.html` |
| `tools/` | The release builds for Poki and CrazyGames |
| `classic/` | The original 13 KB js13k game, Unicorn Ascent, and (at the top level) its own build and tests |

## Working on the game

Edit the files in `src/`. Before committing, run:

```sh
python stamp.py
```

It gives every module an address that changes when the file does, so a browser never mixes old and new files.

The developer console (the backtick key) has cheats for testing: `help` lists them. It is always there when the game is served from your own computer (`localhost`). On the public website it is hidden until you open the game once with `?dev` at the end of the address (for example `https://aaditmuk.com/js13k_unicorn_game/?dev`); that browser then remembers it, and `?dev=off` hides it again. The release builds have no cheats.

## The CrazyGames and Poki builds

```sh
npm ci
python tools/crazygames_build.py
python tools/poki_build.py
```

`npm ci` installs the minifier and is only needed once; without it the builds are made unminified. Each build writes a folder and a zip: `build/crazygames/` and `build/angel-ascent-crazygames.zip`, `build/poki/` and `build/angel-ascent-poki.zip`. Upload the CrazyGames zip in the CrazyGames Developer Portal (its preview checks the SDK calls), and the Poki one to the [Poki Inspector](https://inspector.poki.dev), then to Poki for Developers.

Compared with the game as it runs from this folder, a release build (`tools/release.py`):

- loads the site's SDK and reports to it (`src/host.js`): play started and stopped, and an advert at the natural breaks: a new game started from the title, a continue, and rising after a fall (never before someone's first game);
- on CrazyGames, also saves progress through the Data module, follows the site's sound setting (it wins over the game's own), uses the site's word on whether this is a phone or tablet, and celebrates each boss beaten with happy time;
- has no developer console or cheats, and no link to the classic version;
- makes no request to anywhere but the site;
- is minified.

Outside those sites there is no SDK and `src/host.js` does nothing, so the same code runs everywhere.

## The classic version

`classic/index.html` is the readable source of the original js13k entry. `npm run build` minifies it to `dist/index.html` and packs `unicorn-ascent.zip` (it must stay under 13,312 bytes); `npm run check` tests the source and the build.
