// stuck.js —— 防卡死核心：7 类检测器 + nudge 解脱 + watchdog 硬兜底（纯逻辑，可脱离 DOM 测试）
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var ST = CFG.stuck;
  var F = CFG.field;

  // ---------- 追踪器（每局一份，挂在 game.stuck 上） ----------
  function createTracker() {
    var t = {
      // 每类检测器：hold 计时 + 触发冷却
      hold: {}, cool: {},
      // jitter：方向翻转历史 [{t, angle}] + 球位置历史（算包围盒）
      dirHistory: [],
      ballHist: [],
      lastBallAngle: null,
      // watchdog：球位置采样 [{t,x,y}]
      samples: [],
      sampleAccum: 0,
      // playerStuck：每球员位移历史 [{t,x,y}]
      pHist: [[], []],
      // 统计（可观测性）
      counts: { squeeze: 0, corner: 0, still: 0, wallSlide: 0, jitter: 0, postTrap: 0, playerStuck: 0 },
      watchdogResets: 0,
      nanResets: 0
    };
    var names = ST.enabledDetectors;
    for (var i = 0; i < names.length; i++) { t.hold[names[i]] = 0; t.cool[names[i]] = 0; }
    return t;
  }

  function fieldCenter() {
    return { x: (F.left + F.right) / 2, y: (F.top + F.bottom) / 2 };
  }

  // nudge：球速度指向场地中心 ±25° 随机 × nudgeSpeed，并把最近对方球员推开 nudgePushDist
  function nudgeBall(tracker, game, kind) {
    var ball = game.ball;
    var c = fieldCenter();
    var dir = U.norm(c.x - ball.x, c.y - ball.y);
    if (dir.x === 0 && dir.y === 0) dir = { x: 1, y: 0 };
    var jitter = U.deg2rad(ST.nudgeAngleJitterDeg);
    var a = Math.atan2(dir.y, dir.x) + (game.rng() * 2 - 1) * jitter;
    ball.vx = Math.cos(a) * ST.nudgeSpeed;
    ball.vy = Math.sin(a) * ST.nudgeSpeed;
    // 推开最近对方球员
    var nearest = null, nd = 1e9;
    for (var i = 0; i < game.players.length; i++) {
      var p = game.players[i];
      var d = U.dist(p.x, p.y, ball.x, ball.y);
      if (d < nd) { nd = d; nearest = p; }
    }
    if (nearest) {
      var push = U.norm(ball.x - nearest.x, ball.y - nearest.y);
      nearest.x += push.x * ST.nudgePushDist;
      nearest.y += push.y * ST.nudgePushDist;
      Soccer.Field.clampPlayer(nearest);
    }
    if (tracker.counts[kind] !== undefined) tracker.counts[kind]++;
    if (game.debugStats) game.debugStats.detectorCounts[kind]++;
  }

  function ready(tracker, kind) { return tracker.cool[kind] <= 0; }
  function fire(tracker, kind) { tracker.cool[kind] = ST.cooldown; tracker.hold[kind] = 0; }

  function touchingBall(p, ball, extra) {
    return U.dist(p.x, p.y, ball.x, ball.y) <= p.radius + ball.radius + (extra || 0);
  }

  // ---------- 各检测器 ----------
  function detectSqueeze(tracker, game, dt) {
    var ball = game.ball;
    var speed = U.len(ball.vx, ball.vy);
    var count = 0;
    for (var i = 0; i < game.players.length; i++) {
      if (touchingBall(game.players[i], ball, ST.squeeze.extraDist)) count++;
    }
    if (count >= ST.squeeze.minPlayers && speed < ST.squeeze.maxBallSpeed) {
      tracker.hold.squeeze += dt;
      if (tracker.hold.squeeze >= ST.squeeze.holdTime && ready(tracker, "squeeze")) {
        fire(tracker, "squeeze");
        nudgeBall(tracker, game, "squeeze");
      }
    } else tracker.hold.squeeze = 0;
  }

  function detectCorner(tracker, game, dt) {
    var ball = game.ball;
    // 球处于任一角区（圆角导流面内）
    var inCorner = Soccer.Field.inAnyCorner(ball.x, ball.y);
    if (inCorner) {
      tracker.hold.corner += dt;
      if (tracker.hold.corner >= ST.corner.holdTime && ready(tracker, "corner")) {
        fire(tracker, "corner");
        nudgeBall(tracker, game, "corner");
      }
    } else tracker.hold.corner = 0;
  }

  function detectStill(tracker, game, dt) {
    var ball = game.ball;
    var speed = U.len(ball.vx, ball.vy);
    var contact = false;
    for (var i = 0; i < game.players.length; i++) {
      if (touchingBall(game.players[i], ball, 0)) { contact = true; break; }
    }
    if (speed < ST.still.maxBallSpeed && !contact) {
      tracker.hold.still += dt;
      if (tracker.hold.still >= ST.still.holdTime && ready(tracker, "still")) {
        fire(tracker, "still");
        nudgeBall(tracker, game, "still");
      }
    } else tracker.hold.still = 0;
  }

  function detectWallSlide(tracker, game, dt) {
    var ball = game.ball;
    var speed = U.len(ball.vx, ball.vy);
    if (speed >= ST.wallSlide.maxBallSpeed || speed < 1e-6) { tracker.hold.wallSlide = 0; return; }
    // 距墙距离
    var dLeft = ball.x - (F.left + ball.radius);
    var dRight = (F.right - ball.radius) - ball.x;
    var dTop = ball.y - (F.top + ball.radius);
    var dBottom = (F.bottom - ball.radius) - ball.y;
    var minD = Math.min(dLeft, dRight, dTop, dBottom);
    if (minD > ST.wallSlide.wallDist) { tracker.hold.wallSlide = 0; return; }
    // 速度方向与墙夹角 < 10°（近似沿墙滑动）；墙的两端等价（沿墙向上/下滑行都算）
    var va = Math.atan2(ball.vy, ball.vx);
    var wallAngle;
    if (minD === dLeft || minD === dRight) wallAngle = Math.PI / 2; // 竖墙：贴墙滑行沿 y 方向
    else wallAngle = 0;                                             // 横墙：贴墙滑行沿 x 方向
    var diff = Math.min(U.angleDiff(va, wallAngle), U.angleDiff(va, wallAngle + Math.PI));
    if (diff > U.deg2rad(ST.wallSlide.maxAngleDeg)) { tracker.hold.wallSlide = 0; return; }
    tracker.hold.wallSlide += dt;
    if (tracker.hold.wallSlide >= ST.wallSlide.holdTime && ready(tracker, "wallSlide")) {
      fire(tracker, "wallSlide");
      // 保证法向速度至少 minNormalSpeed（脱离墙）
      if (minD === dLeft) { ball.vx = Math.max(ball.vx, ST.wallSlide.minNormalSpeed); }
      else if (minD === dRight) { ball.vx = Math.min(ball.vx, -ST.wallSlide.minNormalSpeed); }
      else if (minD === dTop) { ball.vy = Math.max(ball.vy, ST.wallSlide.minNormalSpeed); }
      else { ball.vy = Math.min(ball.vy, -ST.wallSlide.minNormalSpeed); }
      if (game.debugStats) game.debugStats.detectorCounts.wallSlide++;
      tracker.counts.wallSlide++;
    }
  }

  function detectJitter(tracker, game, dt, now) {
    var ball = game.ball;
    var speed = U.len(ball.vx, ball.vy);
    if (speed > 1e-6) {
      var a = Math.atan2(ball.vy, ball.vx);
      if (tracker.lastBallAngle !== null) {
        var diff = Math.abs(U.normAngle(a - tracker.lastBallAngle));
        if (diff > Math.PI / 2) { // 方向翻转 > 90°
          tracker.dirHistory.push({ t: now, angle: a });
        }
      }
      tracker.lastBallAngle = a;
    }
    // 记录球位置历史（用于包围盒）
    tracker.ballHist.push({ t: now, x: ball.x, y: ball.y });
    // 清理窗口外历史
    while (tracker.dirHistory.length && now - tracker.dirHistory[0].t > ST.jitter.window) {
      tracker.dirHistory.shift();
    }
    while (tracker.ballHist.length && now - tracker.ballHist[0].t > ST.jitter.window) {
      tracker.ballHist.shift();
    }
    if (tracker.dirHistory.length >= ST.jitter.minFlips && tracker.ballHist.length >= 2) {
      // 窗口内球活动范围（包围盒对角线）
      var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (var i = 0; i < tracker.ballHist.length; i++) {
        var h = tracker.ballHist[i];
        if (h.x < minX) minX = h.x; if (h.x > maxX) maxX = h.x;
        if (h.y < minY) minY = h.y; if (h.y > maxY) maxY = h.y;
      }
      var diag = U.dist(minX, minY, maxX, maxY);
      if (diag < ST.jitter.maxBBoxDiag && ready(tracker, "jitter")) {
        fire(tracker, "jitter");
        nudgeBall(tracker, game, "jitter");
      }
    }
  }

  function detectPostTrap(tracker, game, dt) {
    var ball = game.ball;
    var speed = U.len(ball.vx, ball.vy);
    if (speed >= ST.postTrap.maxBallSpeed) { tracker.hold.postTrap = 0; return; }
    // 与门柱接触
    var nearPost = false;
    for (var i = 0; i < Soccer.Field.POSTS.length; i++) {
      var post = Soccer.Field.POSTS[i];
      if (U.dist(ball.x, ball.y, post.x, post.y) <= ball.radius + F.postRadius + 2) { nearPost = true; break; }
    }
    if (!nearPost) { tracker.hold.postTrap = 0; return; }
    // 同时贴近墙（门柱多在墙角附近）
    var nearWall =
      ball.x - ball.radius < F.left + 30 || ball.x + ball.radius > F.right - 30 ||
      ball.y - ball.radius < F.top + 30 || ball.y + ball.radius > F.bottom - 30;
    if (!nearWall) { tracker.hold.postTrap = 0; return; }
    tracker.hold.postTrap += dt;
    if (tracker.hold.postTrap >= ST.postTrap.holdTime && ready(tracker, "postTrap")) {
      fire(tracker, "postTrap");
      nudgeBall(tracker, game, "postTrap");
    }
  }

  function detectPlayerStuck(tracker, game, dt, now) {
    var ps = ST.playerStuck;
    for (var i = 0; i < game.players.length; i++) {
      var p = game.players[i];
      var hist = tracker.pHist[i];
      hist.push({ t: now, x: p.x, y: p.y });
      while (hist.length && now - hist[0].t > ps.window) hist.shift();
      // 有输入但位移过小
      var hasInput = Math.abs(p.input.moveX) > 0.01 || Math.abs(p.input.moveY) > 0.01;
      if (!hasInput || hist.length < 2) continue;
      var first = hist[0], last = hist[hist.length - 1];
      var disp = U.dist(first.x, first.y, last.x, last.y);
      if (disp >= ps.minDisplacement) continue;
      // 是否在顶墙/顶人
      var pushingWall =
        p.x <= F.left + p.radius + 2 || p.x >= F.right - p.radius - 2 ||
        p.y <= F.top + p.radius + 2 || p.y >= F.bottom - p.radius - 2;
      var pushingPlayer = false;
      for (var j = 0; j < game.players.length; j++) {
        if (j === i) continue;
        if (U.dist(p.x, p.y, game.players[j].x, game.players[j].y) < p.radius + game.players[j].radius + 2) {
          pushingPlayer = true; break;
        }
      }
      if (!pushingWall && !pushingPlayer) continue;
      if (!ready(tracker, "playerStuck")) continue;
      fire(tracker, "playerStuck");
      tracker.counts.playerStuck++;
      if (game.debugStats) game.debugStats.detectorCounts.playerStuck++;
      // 解脱：人类玩家反向推；AI 随机逃逸
      var away = U.norm(
        (F.left + F.right) / 2 - p.x, (F.top + F.bottom) / 2 - p.y);
      if (p.ai) {
        var ra = game.rng() * U.TAU;
        p.vx += Math.cos(ra) * 300; p.vy += Math.sin(ra) * 300;
        p.aiEscapeUntil = now + ps.aiEscapeTime;
      } else {
        p.vx = -away.x * 320; p.vy = -away.y * 320;
        p.reversePushUntil = now + ps.pushTime;
      }
    }
    // 互顶强制分离
    if (game.players.length === 2) {
      var a = game.players[0], b = game.players[1];
      var d = U.dist(a.x, a.y, b.x, b.y);
      var minD = a.radius + b.radius;
      if (d < minD) {
        var push = U.norm(b.x - a.x, b.y - a.y);
        if (push.x === 0 && push.y === 0) push = { x: 1, y: 0 };
        var need = (minD - d) / 2 + 0.5;
        a.x -= push.x * need; a.y -= push.y * need;
        b.x += push.x * need; b.y += push.y * need;
        Soccer.Field.clampPlayer(a); Soccer.Field.clampPlayer(b);
      }
    }
  }

  // ---------- 主更新 ----------
  function update(tracker, game, dt) {
    if (!ST.enabled) return;
    var now = game.time;
    // 冷却递减
    for (var k in tracker.cool) {
      if (tracker.cool[k] > 0) tracker.cool[k] = Math.max(0, tracker.cool[k] - dt);
    }
    detectSqueeze(tracker, game, dt);
    detectCorner(tracker, game, dt);
    detectStill(tracker, game, dt);
    detectWallSlide(tracker, game, dt);
    detectJitter(tracker, game, dt, now);
    detectPostTrap(tracker, game, dt);
    detectPlayerStuck(tracker, game, dt, now);
  }

  // 每次开球完整重置跟踪器状态：清空 hold/冷却/方向与位置历史/采样，
  // 避免上一轮状态泄漏进新一轮（如 still 保持量已接近触发、或 watchdog 重置后立即再触发）。
  // 累计计数（counts/watchdogResets/nanResets）保留。
  function resetTracker(tracker) {
    for (var k in tracker.hold) tracker.hold[k] = 0;
    for (var c in tracker.cool) tracker.cool[c] = 0;
    tracker.dirHistory.length = 0;
    tracker.ballHist.length = 0;
    tracker.lastBallAngle = null;
    tracker.samples.length = 0;
    tracker.sampleAccum = 0;
    tracker.pHist[0].length = 0;
    tracker.pHist[1].length = 0;
    return tracker;
  }

  // ---------- Watchdog 硬兜底 ----------
  // 每 0.25s 采样球位置；4s 窗口内包围盒对角线 < 40 → 强制重置 + 开球。
  // 防误报两道闸：进入 PLAYING 后 watchdogGrace 秒内不判定；样本时间跨度须达 watchdogMinSpan
  function watchdog(tracker, game, dt) {
    tracker.sampleAccum += dt;
    if (tracker.sampleAccum < CFG.match.watchdogSampleInterval) return;
    tracker.sampleAccum = 0;
    tracker.samples.push({ t: game.time, x: game.ball.x, y: game.ball.y });
    // 清理窗口外采样
    while (tracker.samples.length && game.time - tracker.samples[0].t > CFG.match.watchdogWindow) {
      tracker.samples.shift();
    }
    if (tracker.samples.length < 2) return;
    // 宽限期：进入 PLAYING（如刚开球/刚重置）后 watchdogGrace 秒内不判定，
    // 给开球方触球时间，防止重置后 watchdog 0.5s 立即再触发形成“重新开始”循环
    if (game.stateTimer < CFG.match.watchdogGrace) return;
    // 样本跨度：样本时间跨度须达判定窗口下限才判定（设计窗口 4s，取 3.5s）
    if (game.time - tracker.samples[0].t < CFG.match.watchdogMinSpan) return;
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (var i = 0; i < tracker.samples.length; i++) {
      var s = tracker.samples[i];
      if (s.x < minX) minX = s.x; if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y; if (s.y > maxY) maxY = s.y;
    }
    var diag = U.dist(minX, minY, maxX, maxY);
    if (diag < CFG.match.watchdogBBoxDiag && game.state === "PLAYING") {
      tracker.watchdogResets++;
      if (game.debugStats) game.debugStats.watchdogResets = tracker.watchdogResets;
      if (typeof game.forceKickoffReset === "function") game.forceKickoffReset("watchdog");
    }
  }

  Soccer.Stuck = Object.freeze({
    createTracker: createTracker,
    resetTracker: resetTracker,
    update: update,
    watchdog: watchdog,
    nudgeBall: nudgeBall,
    fieldCenter: fieldCenter
  });
})(typeof window !== "undefined" ? window : globalThis);
