# شطرنج تدريبي (Chess Trainer)

Single-page Arabic (RTL) chess training app. All engine computation runs in the browser; no server, no login, no paid APIs.

## Features
- Interactive board (tap piece, tap square), chess.com-style look with cburnett pieces.
- Stockfish 19 (lite single-threaded WASM build) runs in a Web Worker in the browser.
- Training mode: engine computes the best move before each user move, shows it as a gold arrow plus a short Arabic idea sentence (check / material gain / threat / defense / development / center control, rule-based).
- If the user plays the hinted move, the engine replies automatically and a new hint is computed.
- If the user plays anything else, the move is taken back with a toast and the arrow stays.
- Eval bar + numeric eval, move history, captured pieces and material diff in player bars.
- "وضع جديد" (new game) and "رجّع حركة" (undo) buttons.
- Service worker caches everything; works offline after first load. User plays White.

## Deploy (Cloudflare Workers static assets, same as prayer app)
The directory is fully static. Deploy with wrangler using a static-assets-only worker, e.g. wrangler.toml:
    name = "chess-trainer"
    compatibility_date = "2024-12-01"
    [assets]
    directory = "./"
No special headers are needed (single-threaded engine, no SharedArrayBuffer). .wasm must be served as application/wasm (Cloudflare does this automatically). sw.js must be served from the site root.

## Licenses / credits
- Stockfish engine (stockfish.js by Chess.com / nmrugg): GPLv3. Source: https://github.com/nmrugg/stockfish.js — keep this repo public to comply.
- chess.js (Jeff Hlywa): BSD-2-Clause. https://github.com/jhlywa/chess.js
- cburnett chess pieces (Colin M.L. Burnett): CC BY-SA 3.0 / GFDL, via Wikimedia Commons (set mirrored in lichess lila repo).
