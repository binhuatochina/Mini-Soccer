// debug.js —— 可观测性：F3/?debug=1 调试面板、selfTest 6 场景、fuzzTest 模糊测试（纯逻辑可脱离 DOM）
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var F = CFG.field;

  var overlayVisible = false;

  // ---------- 无头比赛工厂（不碰 DOM） ----------
  function makeTestGame(seed) {
    var game = Soccer.Match.createGame({ mode: "pvp", rng: U.mulberry32(seed || 12345) });
    game.state = "PLAYING";
    game.timeLeft = 9999;
    // 固定随机种子便于复现
    Soccer.rng = game.rng;
    return game;
  }

  function stepFor(game, seconds) {
    var dt = CFG.physics.dt;
    var n = Math.round(seconds / dt);
    for (var i = 0; i < n; i++) {
      Soccer.Input.beginFrame();
      Soccer.Match.update(game, dt);
      Soccer.Input.endFrame();
      // 异常即失败
    }
  }

  // 断言：1.5s 逻辑时间内球速 > 100 或 watchdog 触发重置
  function assertEscaped(game, label) {
    var dt = CFG.physics.dt;
    var escaped = false;
    var maxSpeed = 0;
    for (var i = 0; i < Math.round(1.5 / dt); i++) {
      Soccer.Input.beginFrame();
      Soccer.Match.update(game, dt);
      Soccer.Input.endFrame();
      var s = U.len(game.ball.vx, game.ball.vy);
      if (s > maxSpeed) maxSpeed = s;
      if (s > 100 || game.debugStats.watchdogResets > 0) { escaped = true; break; }
    }
    return { label: label, pass: escaped, maxSpeed: maxSpeed, watchdog: game.debugStats.watchdogResets };
  }

  // ---------- selfTest：6 个卡死场景 ----------
  function selfTest() {
    var results = [];
    var seed = 777;

    // 场景 1-2：四角静止球（取两个代表角 + 另两角各一）
    var corners = [
      { x: F.left + 40, y: F.top + 40, name: "左上角" },
      { x: F.right - 40, y: F.bottom - 40, name: "右下角" }
    ];
    for (var ci = 0; ci < corners.length; ci++) {
      var g = makeTestGame(seed + ci);
      Soccer.Ball.reset(g.ball, corners[ci].x, corners[ci].y);
      results.push(assertEscaped(g, "静止球@" + corners[ci].name));
    }

    // 场景 3：门柱-墙夹角缝隙
    var g3 = makeTestGame(seed + 10);
    Soccer.Ball.reset(g3.ball, F.left + 10, F.goalTop - 10);
    results.push(assertEscaped(g3, "门柱墙缝"));

    // 场景 4：两球员夹球（墙角）
    var g4 = makeTestGame(seed + 20);
    Soccer.Ball.reset(g4.ball, F.left + 60, F.top + 60);
    g4.players[0].x = F.left + 30; g4.players[0].y = F.top + 60;
    g4.players[1].x = F.left + 60; g4.players[1].y = F.top + 30;
    results.push(assertEscaped(g4, "双人夹球"));

    // 场景 5：边线中点静止球
    var g5 = makeTestGame(seed + 30);
    Soccer.Ball.reset(g5.ball, (F.left + F.right) / 2, F.top + 16);
    results.push(assertEscaped(g5, "边线中点静止球"));

    // 场景 6：沿墙低速滑动（wallSlide 检测器目标场景）
    var g6 = makeTestGame(seed + 40);
    Soccer.Ball.reset(g6.ball, F.left + 15, (F.top + F.bottom) / 2);
    g6.ball.vy = 60; // 沿左墙缓慢下滑
    results.push(assertEscaped(g6, "沿墙滑动"));

    var passed = results.filter(function (r) { return r.pass; }).length;
    var report = { passed: passed, total: results.length, allPass: passed === results.length, results: results, time: new Date().toISOString() };
    Soccer.debug.lastSelfTest = report;
    return report;
  }

  // ---------- fuzzTest：随机输入 + 把球抛向角落/边缘 ----------
  function fuzzTest(seconds) {
    var dt = CFG.physics.dt;
    var game = makeTestGame(424242);
    var counts = { watchdog: 0, detectors: 0, nan: 0, oob: 0, exceptions: 0, teleports: 0 };
    var steps = Math.round(seconds / dt);
    var rng = U.mulberry32(9999);

    // 随机键盘覆盖（双人随机乱按）
    for (var pid = 0; pid < 2; pid++) {
      (function (id) {
        Soccer.Input.overrideSource(id, function () {
          return {
            moveX: rng() < 0.3 ? 0 : (rng() * 2 - 1),
            moveY: rng() < 0.3 ? 0 : (rng() * 2 - 1),
            aHeld: rng() < 0.15, aPressed: rng() < 0.05, aReleased: rng() < 0.05,
            bHeld: rng() < 0.2
          };
        });
      })(pid);
    }

    var nextThrow = 2; // 每 2 秒把球抛向随机角落/边缘
    try {
      for (var i = 0; i < steps; i++) {
        var t = i * dt;
        if (t >= nextThrow) {
          nextThrow = t + 2;
          var targets = [
            { x: F.left + 20, y: F.top + 20 }, { x: F.right - 20, y: F.top + 20 },
            { x: F.left + 20, y: F.bottom - 20 }, { x: F.right - 20, y: F.bottom - 20 },
            { x: F.left + 20, y: (F.top + F.bottom) / 2 }, { x: (F.left + F.right) / 2, y: F.top + 20 },
            { x: (F.left + F.right) / 2, y: F.bottom - 20 }, { x: F.left + 15, y: F.goalTop },
            { x: F.right - 15, y: F.goalBottom }
          ];
          var tg = targets[Math.floor(rng() * targets.length)];
          game.ball.x = tg.x; game.ball.y = tg.y;
          var a = rng() * U.TAU;
          game.ball.vx = Math.cos(a) * 500;
          game.ball.vy = Math.sin(a) * 500;
        }
        Soccer.Input.beginFrame();
        Soccer.Match.update(game, dt);
        Soccer.Input.endFrame();

        // OOB 检查（球必须留在场地矩形内，容差 2px）
        if (!isFinite(game.ball.x) || !isFinite(game.ball.y)) counts.nan++;
        else if (game.ball.x < F.left - 2 || game.ball.x > F.right + 2 ||
                 game.ball.y < F.top - 2 || game.ball.y > F.bottom + 2) {
          // 球门区域内允许（进球瞬间）
          var inGoalY = game.ball.y > F.goalTop - 5 && game.ball.y < F.goalBottom + 5;
          if (!(inGoalY && (game.ball.x < F.left || game.ball.x > F.right))) counts.oob++;
        }
        // 进球后重置继续 fuzz
        if (game.state === "GOAL" || game.state === "RESULT") {
          game.state = "PLAYING";
          game.timeLeft = 9999;
          Soccer.Ball.reset(game.ball, (F.left + F.right) / 2, (F.top + F.bottom) / 2);
        }
      }
    } catch (e) {
      counts.exceptions++;
      counts.exceptionMessage = String(e && e.message || e);
    } finally {
      Soccer.Input.clearOverrides();
    }

    counts.watchdog = game.debugStats.watchdogResets;
    counts.nan = game.debugStats.nanResets + counts.nan;
    var det = game.debugStats.detectorCounts;
    counts.detectors = det.squeeze + det.corner + det.still + det.wallSlide + det.jitter + det.postTrap + det.playerStuck;
    counts.teleports = game.debugStats.teleports;
    counts.pass = counts.exceptions === 0 && counts.nan === 0 && counts.oob === 0;
    Soccer.debug.lastFuzz = counts;
    return counts;
  }

  // ---------- 调试面板（F3 / ?debug=1） ----------
  function toggleOverlay() { overlayVisible = !overlayVisible; }

  function drawOverlay(ctx, game) {
    if (!overlayVisible) return;
    var lines = [];
    lines.push("FPS-ish frames: " + game.debugStats.frames + "  steps: " + game.debugStats.steps);
    lines.push("state: " + game.state + "  time: " + game.time.toFixed(1));
    lines.push("ball: (" + game.ball.x.toFixed(0) + "," + game.ball.y.toFixed(0) + ")  |v|=" + U.len(game.ball.vx, game.ball.vy).toFixed(0));
    var det = game.debugStats.detectorCounts;
    lines.push("detectors: sq" + det.squeeze + " co" + det.corner + " st" + det.still +
      " ws" + det.wallSlide + " ji" + det.jitter + " pt" + det.postTrap + " ps" + det.playerStuck);
    lines.push("watchdog: " + game.debugStats.watchdogResets + "  nanResets: " + game.debugStats.nanResets +
      "  teleports: " + game.debugStats.teleports);
    var st = Soccer.debug.lastSelfTest;
    if (st) lines.push("selfTest: " + st.passed + "/" + st.total + (st.allPass ? " ✓" : " ✗"));
    var fz = Soccer.debug.lastFuzz;
    if (fz) lines.push("fuzz: " + (fz.pass ? "PASS" : "FAIL") + " wd" + fz.watchdog + " det" + fz.detectors + " nan" + fz.nan + " oob" + fz.oob);

    ctx.fillStyle = "rgba(5,10,20,.82)";
    ctx.fillRect(10, CFG.canvas.height - 24 - lines.length * 18, 430, lines.length * 18 + 14);
    ctx.fillStyle = "#8dff8d";
    ctx.font = "13px Consolas, monospace";
    ctx.textAlign = "left";
    for (var i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], 20, CFG.canvas.height - 12 - (lines.length - 1 - i) * 18);
    }
  }

  Soccer.debug = {
    overlayVisible: function () { return overlayVisible; },
    toggleOverlay: toggleOverlay,
    drawOverlay: drawOverlay,
    selfTest: selfTest,
    fuzzTest: fuzzTest,
    lastSelfTest: null,
    lastFuzz: null
  };
})(typeof window !== "undefined" ? window : globalThis);
