/* شطرنج تدريبي — training chess, engine fully in-browser (Stockfish 19 lite, GPLv3). */
(function () {
  "use strict";

  // ---------- constants ----------
  var USER_COLOR = "w";
  var ANALYSIS_DEPTH = 16;   // best-move hint depth
  var REPLY_DEPTH = 12;      // engine reply depth
  var ANIM_MS = 230;         // piece slide duration
  var PIECE_IMG = {
    p: "pieces/%cP.svg", n: "pieces/%cN.svg", b: "pieces/%cB.svg",
    r: "pieces/%cR.svg", q: "pieces/%cQ.svg", k: "pieces/%cK.svg"
  };
  var VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  var AR_NAME = { p: "بيدق", n: "حصان", b: "فيل", r: "قلعة", q: "وزير", k: "ملك" };
  var AR_FILE = { a: "أ", b: "ب", c: "ج", d: "د", e: "هـ", f: "و", g: "ز", h: "ح" };
  var AR_NUM = ["١","٢","٣","٤","٥","٦","٧","٨"];

  // ---------- state ----------
  var game = new Chess();
  var worker = null, engineReady = false, engineBusy = false;
  var cmdQueue = [];
  var selected = null;          // selected square
  var legalForSelected = [];
  var lastMove = null;          // {from,to}
  var bestHint = null;          // {uci, from, to, sentence, cp}
  var phase = "boot";           // boot | analyze | user | reply | over
  var mode = "train";           // train | self
  var animating = false;
  var gen = 0;                  // bumps on every state reset/move, guards stale engine callbacks

  // ---------- DOM ----------
  var $ = function (id) { return document.getElementById(id); };
  var boardEl = $("board"), arrowsEl = $("arrows");
  var ideaEl = $("idea"), toastEl = $("toast");
  var statusEl = $("engineStatus");
  var boardWrap = document.querySelector(".board-wrap");

  // ---------- engine ----------
  function engineSend(s) { if (worker) worker.postMessage(s); }
  function engineInit() {
    worker = new Worker("vendor/stockfish-19-lite-single.js");
    worker.onmessage = function (ev) { onEngineLine(String(ev.data)); };
    engineSend("uci");
  }
  function onEngineLine(line) {
    if (line === "uciok") { engineSend("isready"); return; }
    if (line === "readyok") {
      if (!engineReady) {
        engineReady = true;
        setStatus("ready", "جاهز");
        startAnalysis();
      }
      flushQueue();
      return;
    }
    if (line.indexOf("info ") === 0) parseInfo(line);
    else if (line.indexOf("bestmove") === 0) onBestMove(line.split(/\s+/)[1]);
  }
  function flushQueue() {
    while (cmdQueue.length && engineReady && !engineBusy) {
      var job = cmdQueue.shift();
      runAnalysis(job.fen, job.depth, job.cb);
    }
  }

  var curInfo = null; // {cp, mate, pv}
  function parseInfo(line) {
    if (line.indexOf(" multipv ") !== -1 && line.indexOf(" multipv 1 ") === -1) return;
    var m;
    var d = line.match(/ depth (\d+)/);
    if (!d) return;
    var info = { depth: +d[1], cp: null, mate: null, pv: null };
    if ((m = line.match(/ score cp (-?\d+)/))) info.cp = +m[1];
    if ((m = line.match(/ score mate (-?\d+)/))) info.mate = +m[1];
    if ((m = line.match(/ pv (.+)$/))) info.pv = m[1].trim().split(/\s+/);
    curInfo = info;
  }

  function runAnalysis(fen, depth, cb) {
    engineBusy = true;
    curInfo = null;
    runAnalysis.cb = cb;
    engineSend("position fen " + fen);
    engineSend("go depth " + depth);
  }
  function analyze(fen, depth) {
    return new Promise(function (resolve) {
      if (!engineReady || engineBusy) { cmdQueue.push({ fen: fen, depth: depth, cb: resolve }); return; }
      runAnalysis(fen, depth, resolve);
    });
  }
  function onBestMove(uci) {
    engineBusy = false;
    var cb = runAnalysis.cb;
    runAnalysis.cb = null;
    if (cb) cb({ uci: uci, info: curInfo });
    flushQueue();
  }

  // ---------- board rendering ----------
  var sqEls = {};
  function buildBoard() {
    boardEl.innerHTML = "";
    sqEls = {};
    for (var r = 8; r >= 1; r--) {
      for (var f = 0; f < 8; f++) {
        var file = String.fromCharCode(97 + f);
        var sq = file + r;
        var el = document.createElement("div");
        el.className = "sq " + ((f + r) % 2 === 0 ? "dark" : "light");
        el.dataset.sq = sq;
        if (r === 1) {
          var cf = document.createElement("span");
          cf.className = "coord file"; cf.textContent = file;
          el.appendChild(cf);
        }
        if (f === 0) {
          var cr = document.createElement("span");
          cr.className = "coord rank"; cr.textContent = r;
          el.appendChild(cr);
        }
        el.addEventListener("click", onSquareTap);
        boardEl.appendChild(el);
        sqEls[sq] = el;
      }
    }
  }
  function pieceImg(p) {
    return PIECE_IMG[p.type].replace("%c", p.color === "w" ? "w" : "b");
  }
  function render() {
    var b = game.board(); // rank8..rank1 rows
    for (var ri = 0; ri < 8; ri++) {
      for (var f = 0; f < 8; f++) {
        var sq = String.fromCharCode(97 + f) + (8 - ri);
        var el = sqEls[sq];
        var old = el.querySelector("img");
        if (old) old.remove();
        var p = b[ri][f];
        if (p) {
          var img = document.createElement("img");
          img.src = pieceImg(p);
          img.alt = "";
          el.appendChild(img);
        }
        el.classList.remove("last-move", "selected", "hint", "hint-capture", "check");
      }
    }
    if (lastMove) {
      if (sqEls[lastMove.from]) sqEls[lastMove.from].classList.add("last-move");
      if (sqEls[lastMove.to]) sqEls[lastMove.to].classList.add("last-move");
    }
    if (selected) {
      sqEls[selected].classList.add("selected");
      legalForSelected.forEach(function (m) {
        var t = sqEls[m.to];
        if (t) t.classList.add(m.captured ? "hint-capture" : "hint");
      });
    }
    if (game.in_check()) {
      var ksq = kingSquare(game.turn());
      if (ksq) sqEls[ksq].classList.add("check");
    }
    renderCaptured();
    renderMoves();
  }
  function kingSquare(color) {
    var b = game.board();
    for (var ri = 0; ri < 8; ri++)
      for (var f = 0; f < 8; f++)
        if (b[ri][f] && b[ri][f].type === "k" && b[ri][f].color === color)
          return String.fromCharCode(97 + f) + (8 - ri);
    return null;
  }

  // ---------- animated movement ----------
  function squareCenter(sq) {
    var br = boardEl.getBoundingClientRect();
    var r = sqEls[sq].getBoundingClientRect();
    return { x: r.left - br.left + r.width / 2, y: r.top - br.top + r.height / 2, size: r.width };
  }
  // sliders: [{from, to, piece:{type,color}}]
  function slidePieces(sliders, done) {
    var pending = sliders.length;
    sliders.forEach(function (s) {
      var c1 = squareCenter(s.from), c2 = squareCenter(s.to);
      var img = document.createElement("img");
      img.src = pieceImg(s.piece);
      img.className = "anim-piece";
      var sizePercent = parseFloat(getComputedStyle(boardEl).getPropertyValue("--piece-size"));
      var sz = c1.size * (sizePercent || 100) / 100;
      img.style.width = sz + "px";
      img.style.height = sz + "px";
      img.style.transform = "translate(" + (c1.x - sz / 2) + "px," + (c1.y - sz / 2) + "px)";
      boardWrap.appendChild(img);
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          img.style.transform = "translate(" + (c2.x - sz / 2) + "px," + (c2.y - sz / 2) + "px)";
        });
      });
      setTimeout(function () {
        img.remove();
        if (--pending === 0) done();
      }, ANIM_MS + 40);
    });
  }
  // Renders the new position, then slides the moved piece(s) over it.
  function renderAnimated(move, done) {
    render();
    var sliders = [{ from: move.from, to: move.to, piece: { type: move.piece, color: move.color } }];
    // castling: slide the rook too
    if (move.flags.indexOf("k") !== -1 || move.flags.indexOf("q") !== -1) {
      var rank = move.color === "w" ? "1" : "8";
      if (move.flags.indexOf("k") !== -1) sliders.push({ from: "h" + rank, to: "f" + rank, piece: { type: "r", color: move.color } });
      else sliders.push({ from: "a" + rank, to: "d" + rank, piece: { type: "r", color: move.color } });
    }
    var hidden = [];
    sliders.forEach(function (s) {
      var img = sqEls[s.to].querySelector("img");
      if (img) { img.style.visibility = "hidden"; hidden.push(img); }
    });
    animating = true;
    slidePieces(sliders, function () {
      hidden.forEach(function (img) { img.style.visibility = ""; });
      animating = false;
      if (done) done();
    });
  }

  function renderCaptured() {
    var hist = game.history({ verbose: true });
    var lostByWhite = [], lostByBlack = [];
    hist.forEach(function (m) {
      if (m.captured) {
        if (m.color === "w") lostByBlack.push(m.captured);
        else lostByWhite.push(m.captured);
      }
    });
    var mat = 0;
    lostByBlack.forEach(function (t) { mat += VALUES[t]; });
    lostByWhite.forEach(function (t) { mat -= VALUES[t]; });
    fillCaptured($("capturedByUser"), lostByBlack, "b");
    fillCaptured($("capturedByEngine"), lostByWhite, "w");
    $("materialBottom").textContent = mat > 0 ? "+" + mat : "";
    $("materialTop").textContent = mat < 0 ? "+" + (-mat) : "";
  }
  function fillCaptured(el, list, color) {
    el.innerHTML = "";
    list.sort(function (a, b2) { return VALUES[b2] - VALUES[a]; });
    list.forEach(function (t) {
      var img = document.createElement("img");
      img.src = PIECE_IMG[t].replace("%c", color);
      el.appendChild(img);
    });
  }

  function renderMoves() {
    var hist = game.history();
    var el = $("moveList");
    el.innerHTML = "";
    for (var i = 0; i < hist.length; i += 2) {
      var span = document.createElement("span");
      var txt = (i / 2 + 1) + ". " + hist[i] + (hist[i + 1] ? " " + hist[i + 1] : "");
      span.textContent = txt;
      if (i + 2 >= hist.length) span.className = "last";
      el.appendChild(span);
    }
    el.scrollTop = el.scrollHeight;
  }

  // ---------- arrows ----------
  function sqCenter(sq) {
    var file = sq.charCodeAt(0) - 97;
    var rank = +sq[1];
    return { x: (file + 0.5) * 12.5, y: (8 - rank + 0.5) * 12.5 }; // 0..100 space
  }
  function drawArrow(from, to, color) {
    arrowsEl.innerHTML = "";
    arrowsEl.setAttribute("viewBox", "0 0 100 100");
    var a = sqCenter(from), b = sqCenter(to);
    var dx = b.x - a.x, dy = b.y - a.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / len, uy = dy / len;
    var headLen = 4.5;
    var x2 = b.x - ux * headLen * 0.4, y2 = b.y - uy * headLen * 0.4;
    var ns = "http://www.w3.org/2000/svg";
    var line = document.createElementNS(ns, "line");
    line.setAttribute("x1", a.x); line.setAttribute("y1", a.y);
    line.setAttribute("x2", x2); line.setAttribute("y2", y2);
    line.setAttribute("stroke", color); line.setAttribute("stroke-width", "3.2");
    line.setAttribute("stroke-linecap", "round"); line.setAttribute("opacity", "0.85");
    arrowsEl.appendChild(line);
    var px = -uy, py = ux;
    var bx = b.x - ux * headLen, by = b.y - uy * headLen;
    var hw = 3.4;
    var tri = document.createElementNS(ns, "polygon");
    tri.setAttribute("points",
      b.x + "," + b.y + " " +
      (bx + px * hw) + "," + (by + py * hw) + " " +
      (bx - px * hw) + "," + (by - py * hw));
    tri.setAttribute("fill", color); tri.setAttribute("opacity", "0.85");
    arrowsEl.appendChild(tri);
  }
  function clearArrow() { arrowsEl.innerHTML = ""; }

  // ---------- idea sentence ----------
  function attackedSquares(g, byColor) {
    // squares targeted by legal moves of byColor (approximation of attacks)
    var set = {};
    g.moves({ verbose: true }).forEach(function (m) {
      if (m.color === byColor) set[m.to] = true;
    });
    return set;
  }
  function describeMove(preGame, move) {
    var clauses = [];
    var san = move.san || "";
    if (san.indexOf("#") !== -1) clauses.push("مات بالكش");
    else if (san.indexOf("+") !== -1) clauses.push("شيك");

    if (move.flags.indexOf("k") !== -1 || move.flags.indexOf("q") !== -1) {
      clauses.push("بيحصّن الملك بالتبييت");
    }
    if (move.captured) {
      var gain = VALUES[move.captured] - VALUES[move.piece];
      if (gain > 0) clauses.push("بياخد الـ" + AR_NAME[move.captured] + " بمكسب مادي");
      else clauses.push("بياخد الـ" + AR_NAME[move.captured]);
    }

    // threats created by the moved piece
    var post = new Chess(preGame.fen());
    post.move({ from: move.from, to: move.to, promotion: "q" });
    var enemy = post.turn();
    var targets = {};
    post.moves({ square: move.to, verbose: true }).forEach(function (m) { targets[m.to] = true; });
    var board = post.board();
    var bestThreat = null;
    for (var ri = 0; ri < 8; ri++) {
      for (var f = 0; f < 8; f++) {
        var p = board[ri][f];
        if (!p || p.color !== enemy) continue;
        var sq = String.fromCharCode(97 + f) + (8 - ri);
        if (targets[sq] && VALUES[p.type] > VALUES[move.piece]) {
          if (!bestThreat || VALUES[p.type] > VALUES[bestThreat]) bestThreat = p.type;
        }
      }
    }
    if (bestThreat && !move.captured) clauses.push("بيهدد الـ" + AR_NAME[bestThreat]);

    // defense: own piece under attack before, safe after
    if (clauses.length === 0) {
      var before = attackedSquares(preGame, preGame.turn() === "w" ? "b" : "w");
      var wasAttacked = null;
      var b1 = preGame.board();
      for (var r2 = 0; r2 < 8; r2++) {
        for (var f2 = 0; f2 < 8; f2++) {
          var q = b1[r2][f2];
          if (!q || q.color !== preGame.turn()) continue;
          var s2 = String.fromCharCode(97 + f2) + (8 - r2);
          if (before[s2] && (!wasAttacked || VALUES[q.type] > VALUES[wasAttacked])) wasAttacked = q.type;
        }
      }
      var after = attackedSquares(post, post.turn() === "w" ? "b" : "w");
      var stillAttacked = false;
      var b2 = post.board();
      for (var r3 = 0; r3 < 8; r3++) {
        for (var f3 = 0; f3 < 8; f3++) {
          var q2 = b2[r3][f3];
          if (!q2 || q2.color !== preGame.turn()) continue;
          var s3 = String.fromCharCode(97 + f3) + (8 - r3);
          if (after[s3]) stillAttacked = true;
        }
      }
      if (wasAttacked && !stillAttacked) clauses.push("بيحمي الـ" + AR_NAME[wasAttacked]);
    }

    if (clauses.length === 0) {
      if ((move.piece === "n" || move.piece === "b") && (move.from[1] === "1" || move.from[1] === "8")) {
        clauses.push("بيطوّر الـ" + AR_NAME[move.piece]);
      } else if (["d4", "e4", "d5", "e5"].indexOf(move.to) !== -1) {
        clauses.push("بيسيطر على الوسط");
      } else {
        clauses.push("أقوى استمرار حسب المحرك");
      }
    }
    return clauses.slice(0, 2).join("، و");
  }
  function arSquare(sq) {
    return AR_FILE[sq[0]] + AR_NUM[+sq[1] - 1];
  }

  // ---------- eval ----------
  function evalDisplay(info, turnToMove) {
    // returns {text, whiteShare}
    if (!info) return { text: "0.0", share: 50 };
    var cp = info.cp, mate = info.mate;
    if (mate !== null && mate !== undefined) {
      var mForWhite = (turnToMove === "w" ? mate : -mate);
      return { text: (mForWhite > 0 ? "#" : "-#") + Math.abs(mate), share: mForWhite > 0 ? 100 : 0 };
    }
    if (cp === null || cp === undefined) cp = 0;
    var cpWhite = turnToMove === "w" ? cp : -cp;
    var share = 50 + 50 * (2 / (1 + Math.exp(-cpWhite / 300)) - 1);
    var pawns = (cpWhite / 100);
    var text = (pawns >= 0 ? "+" : "") + pawns.toFixed(1);
    return { text: text, share: Math.max(2, Math.min(98, share)) };
  }
  function updateEval(info, turnToMove) {
    var e = evalDisplay(info, turnToMove);
    $("evalFill").style.setProperty("--eval-white", e.share + "%");
  }

  // ---------- game flow ----------
  function sideName(c) { return c === "w" ? "الأبيض" : "الأسود"; }
  function setStatus(cls, txt) {
    statusEl.className = "status-pill " + cls;
    statusEl.textContent = txt;
  }
  function showIdea(html) {
    ideaEl.innerHTML = html;
    ideaEl.classList.remove("hidden");
  }
  function hideIdea() { ideaEl.classList.add("hidden"); }
  function showToast(txt, ms) {
    toastEl.textContent = txt;
    toastEl.classList.remove("hidden");
    setTimeout(function () { toastEl.classList.add("hidden"); }, ms || 3500);
  }

  function startAnalysis() {
    if (game.game_over()) { onGameOver(); return; }
    if (mode === "train" && game.turn() !== USER_COLOR) { engineReply(); return; }
    phase = "analyze";
    var myGen = gen;
    setStatus("thinking", "بيحسب أحسن حركة…");
    showIdea(mode === "self"
      ? "المحرك بيحسب أحسن حركة لـ" + sideName(game.turn()) + "…"
      : "المحرك بيحسب أحسن حركة ليك…");
    clearArrow();
    analyze(game.fen(), ANALYSIS_DEPTH).then(function (res) {
      if (myGen !== gen || phase === "over") return;
      var uci = res.uci;
      if (!uci || uci === "(none)") { onGameOver(); return; }
      var from = uci.slice(0, 2), to = uci.slice(2, 4);
      var pre = new Chess(game.fen());
      var mv = pre.move({ from: from, to: to, promotion: "q" });
      var sentence = mv ? describeMove(game, mv) : "أقوى استمرار حسب المحرك";
      bestHint = { uci: uci, from: from, to: to, sentence: sentence };
      showIdea("<b>أحسن حركة: الـ" + (mv ? AR_NAME[mv.piece] : "") + " إلى " + arSquare(to) + ".</b> " + sentence + ".");
      drawArrow(from, to, "#e8c766");
      updateEval(res.info, game.turn());
      phase = "user";
      setStatus("ready", mode === "self" ? "دور " + sideName(game.turn()) : "دورك");
    });
  }

  function engineReply() {
    phase = "reply";
    var myGen = gen;
    setStatus("thinking", "المحرك بيلعب…");
    hideIdea();
    clearArrow();
    analyze(game.fen(), REPLY_DEPTH).then(function (res) {
      if (myGen !== gen || phase === "over") return;
      if (!res.uci || res.uci === "(none)") { onGameOver(); return; }
      var from = res.uci.slice(0, 2), to = res.uci.slice(2, 4);
      var played = game.move({ from: from, to: to, promotion: "q" });
      lastMove = { from: from, to: to };
      updateEval(res.info, game.turn());
      renderAnimated(played, function () {
        if (myGen !== gen) return;
        if (game.game_over()) { onGameOver(); return; }
        startAnalysis();
      });
    });
  }

  function onGameOver() {
    phase = "over";
    hideIdea();
    clearArrow();
    var msg = "انتهت اللعبة";
    if (game.in_checkmate()) {
      var loser = game.turn();
      if (mode === "self") msg = "كش مات، " + sideName(loser === "w" ? "b" : "w") + " كسب";
      else msg = loser === USER_COLOR ? "كش مات، المحرك كسب. جرّب وضع جديد" : "كش مات، مبروك! كسبت";
    } else if (game.in_stalemate()) msg = "تعادل بالجمود";
    else if (game.in_threefold_repetition()) msg = "تعادل بتكرار الوضع";
    else if (game.insufficient_material()) msg = "تعادل، مادة غير كافية";
    else if (game.in_draw()) msg = "تعادل";
    showToast(msg, 8000);
    setStatus("ready", "انتهت اللعبة");
  }

  // ---------- input ----------
  function turnColor() { return mode === "self" ? game.turn() : USER_COLOR; }
  function onSquareTap(ev) {
    if (phase !== "user" || animating) return;
    var sq = ev.currentTarget.dataset.sq;
    if (selected && sq !== selected) {
      var mv = legalForSelected.find(function (m) { return m.to === sq; });
      if (mv) { tryUserMove(selected, sq); return; }
    }
    var p = game.get(sq);
    if (p && p.color === turnColor()) {
      selected = sq;
      legalForSelected = game.moves({ square: sq, verbose: true });
    } else {
      selected = null;
      legalForSelected = [];
    }
    render();
    if (bestHint) drawArrow(bestHint.from, bestHint.to, "#e8c766");
  }

  function tryUserMove(from, to) {
    var played = game.move({ from: from, to: to, promotion: "q" });
    if (!played) return;
    selected = null; legalForSelected = [];
    bestHint = null;
    clearArrow();
    gen++;
    var myGen = gen;
    lastMove = { from: from, to: to };
    renderAnimated(played, function () {
      if (myGen !== gen) return;
      if (game.game_over()) { onGameOver(); return; }
      if (mode === "train") engineReply();
      else startAnalysis();
    });
  }

  // ---------- controls ----------
  function resetGame() {
    gen++;
    game.reset();
    lastMove = null; bestHint = null; selected = null; legalForSelected = [];
    phase = "boot";
    render();
    clearArrow(); hideIdea();
    startAnalysis();
  }
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    $("modeTrain").classList.toggle("active", m === "train");
    $("modeSelf").classList.toggle("active", m === "self");
    $("topName").textContent = m === "train" ? "Stockfish 19" : "الأسود";
    $("bottomName").textContent = m === "train" ? "أنت (أبيض)" : "الأبيض";
    showToast(m === "train" ? "وضع التدريب ضد المحرك" : "وضع اللعب بالطرفين، المحرك يقترح أحسن حركة لكل دور", 3000);
    resetGame();
  }
  $("modeTrain").addEventListener("click", function () { setMode("train"); });
  $("modeSelf").addEventListener("click", function () { setMode("self"); });

  $("btnNew").addEventListener("click", function () {
    resetGame();
  });
  $("btnUndo").addEventListener("click", function () {
    if (animating || (phase !== "user" && phase !== "over")) return;
    var h = game.history();
    if (h.length === 0) return;
    gen++;
    if (mode === "self") {
      game.undo();
    } else {
      // undo engine reply + user move
      game.undo();
      if (game.history().length && game.turn() !== USER_COLOR) game.undo();
      if (game.turn() !== USER_COLOR) game.undo();
    }
    var vhist = game.history({ verbose: true });
    var lm = vhist[vhist.length - 1];
    lastMove = lm ? { from: lm.from, to: lm.to } : null;
    bestHint = null; selected = null; legalForSelected = [];
    phase = "boot";
    render();
    clearArrow();
    startAnalysis();
  });

  // ---------- boot ----------
  buildBoard();
  render();
  engineInit();
  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }
  window.__state = function () {
    return { phase: phase, mode: mode, fen: game.fen(), hint: bestHint, engineReady: engineReady, animating: animating };
  };
})();
