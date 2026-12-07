// match.js —— 比赛核心：状态机（MENU→KICKOFF→PLAYING→GOAL→…→RESULT）、物理编排、进球/统计/金球
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var MC = CFG.match;

  // ---------- 创建一局比赛 ----------
  function createGame(options) {
    options = options || {};
    var game = {
      // 状态机：MENU | KICKOFF | PLAYING | GOAL | PAUSED | TIME_UP | GOLDEN_GOAL | RESULT
      state: "MENU",
      prevState: "MENU",
      mode: options.mode || "pvp",          // pvp | ai
      aiLevel: options.aiLevel || "normal",
      powerupsEnabled: options.powerups !== undefined ? options.powerups : CFG.powerups.enabledDefault,
      duration: options.duration || MC.durations[MC.defaultDurationIndex],

      time: 0,             // 已进行的逻辑时间（watchdog/计时器用）
      timeLeft: 0,         // 剩余比赛时间
      goldenGoal: false,
      stateTimer: 0,       // 当前状态停留时间（非 PLAYING 超时自愈用）
      countdown: 0,        // 开球倒计时
      kickingTeam: -1,     // 当前开球方（-1 无）；AI 据此决定是否主动冲球完成开球
      celebrationTimer: 0, // 进球庆祝剩余时间
      slowmoTimer: 0,      // 进球慢动作剩余时间

      ball: Soccer.Ball.create(),
      players: [Soccer.Player.create(0, 0), Soccer.Player.create(1, 1)],
      powerups: Soccer.Powerups.createSystem(),
      effects: Soccer.Effects.create(),
      stuck: Soccer.Stuck.createTracker(),

      score: [0, 0],       // [红队, 蓝队]
      stats: { shots: [0, 0], possession: [0, 0], tackles: 0 },
      lastGoalInfo: null,  // {team, longShot, golden, consecutive}
      consecutiveGoals: { team: -1, count: 0 },
      lastShotDist: 0,

      rng: options.rng || Soccer.rng || Math.random,
      aiControllers: [null, null],
      speedMul: 1,         // AI 难度速度系数（作用于 AI 球员）

      debugStats: {
        detectorCounts: { squeeze: 0, corner: 0, still: 0, wallSlide: 0, jitter: 0, postTrap: 0, playerStuck: 0 },
        watchdogResets: 0, nanResets: 0, teleports: 0,
        frames: 0, steps: 0
      },

      // 回调（由 main/ui 注入；逻辑层不直接碰 DOM）
      onStateChange: null
    };
    game.powerups.rng = game.rng;
    for (var i = 0; i < 2; i++) game.players[i].rng = game.rng;
    if (game.mode === "ai") {
      game.aiControllers[1] = Soccer.AI.createController(game.aiLevel);
      game.aiControllers[1].rng = game.rng;
      game.speedMul = 1; // 难度速度作用于 AI 球员，见下面 updatePlayer 调用
      game.players[1].ai = game.aiControllers[1];
    }
    // 供 player.js 调用的钩子（逻辑层，不碰 DOM）
    game.canShoot = function (p) { return canShoot(game, p); };
    game.shoot = function (p, speed, angle) { return shoot(game, p, speed, angle); };
    game.lastBallTouchPlayer = function () { return lastBallTouchPlayer(game); };
    game.forceKickoffReset = function (reason) { forceKickoffReset(game, reason); };
    return game;
  }

  function setState(game, next) {
    if (game.state === next) return;
    game.prevState = game.state;
    game.state = next;
    game.stateTimer = 0;
    if (typeof game.onStateChange === "function") game.onStateChange(game, next, game.prevState);
  }

  // ---------- 开球布置 ----------
  function setupKickoff(game, kickingTeam) {
    var F = CFG.field;
    var cx = (F.left + F.right) / 2, cy = (F.top + F.bottom) / 2;
    Soccer.Ball.reset(game.ball, cx, cy);
    // 红队守左、攻右；蓝队守右、攻左
    var homeX = F.left + 240, awayX = F.right - 240;
    Soccer.Player.resetPlayer(game.players[0], homeX, cy, 0);
    Soccer.Player.resetPlayer(game.players[1], awayX, cy, Math.PI);
    // 开球方球员贴近球（对方远离）
    if (kickingTeam === 0) {
      game.players[0].x = cx - 60; game.players[0].y = cy;
      game.players[1].x = cx + 200;
    } else {
      game.players[1].x = cx + 60; game.players[1].y = cy;
      game.players[0].x = cx - 200;
    }
    Soccer.Field.clampPlayer(game.players[0]);
    Soccer.Field.clampPlayer(game.players[1]);
    game.countdown = MC.kickoffCountdown;
    game.lastCountdownTick = MC.kickoffCountdown;
    game.kickingTeam = kickingTeam;
    // 每次开球完整重置防卡死跟踪器：避免上一轮 hold/冷却/采样泄漏进新一轮
    Soccer.Stuck.resetTracker(game.stuck);
    setState(game, "KICKOFF");
  }

  // 开始一场新比赛
  function startMatch(game, options) {
    options = options || {};
    if (options.mode) game.mode = options.mode;
    if (options.aiLevel) {
      game.aiLevel = options.aiLevel;
      game.aiControllers[1] = Soccer.AI.createController(options.aiLevel);
      game.aiControllers[1].rng = game.rng;
      game.players[1].ai = game.aiControllers[1];
    }
    if (options.duration) game.duration = options.duration;
    if (options.powerups !== undefined) game.powerupsEnabled = options.powerups;
    game.powerups.enabled = game.powerupsEnabled;
    Soccer.Powerups.resetSystem(game.powerups, game.rng);
    Soccer.Effects.reset(game.effects);
    game.stuck = Soccer.Stuck.createTracker();
    game.score = [0, 0];
    game.stats = { shots: [0, 0], possession: [0, 0], tackles: 0 };
    game.time = 0;
    game.timeLeft = game.duration;
    game.goldenGoal = false;
    game.lastGoalInfo = null;
    game.consecutiveGoals = { team: -1, count: 0 };
    game.debugStats = {
      detectorCounts: { squeeze: 0, corner: 0, still: 0, wallSlide: 0, jitter: 0, postTrap: 0, playerStuck: 0 },
      watchdogResets: 0, nanResets: 0, teleports: 0, frames: 0, steps: 0
    };
    for (var i = 0; i < 2; i++) {
      game.players[i].stats = { shots: 0, tackles: 0, pickups: 0, possession: 0 };
    }
    setupKickoff(game, 0);
  }

  // ---------- 射门/踢球（供 player.js 与 AI 调用） ----------
  function canShoot(game, p) {
    if (p.shotCooldown > 0) return false;
    var d = U.dist(p.x, p.y, game.ball.x, game.ball.y);
    return d < p.radius + game.ball.radius + 30;
  }

  function shoot(game, p, speed, angle) {
    if (!canShoot(game, p)) return false;
    if (p.powerShotCharges > 0) { speed *= 1.3; p.powerShotCharges--; }
    speed = Math.min(speed, CFG.ball.maxSpeed);
    game.ball.vx = Math.cos(angle) * speed;
    game.ball.vy = Math.sin(angle) * speed;
    game.ball.lastTouchBy = p.id;
    game.ball.lastTouchTime = game.time;
    p.shotCooldown = CFG.player.shotCooldown;
    p.stats.shots++;
    game.stats.shots[p.id]++;
    // 记录射门距离（远射判定用）
    var goalSide = p.team === 0 ? "right" : "left";
    var gc = Soccer.Field.goalCenter(goalSide);
    game.lastShotDist = U.dist(game.ball.x, game.ball.y, gc.x, gc.y);
    if (game.effects) {
      Soccer.Effects.addShake(game.effects, speed > 700 ? CFG.effects.shakeOnHardShot : 2);
    }
    Soccer.Audio.play("kick");
    return true;
  }

  function lastBallTouchPlayer(game) {
    if (game.ball.lastTouchBy < 0) return null;
    if (game.time - game.ball.lastTouchTime > MC.statsBallTouchWindow) return null;
    return game.players[game.ball.lastTouchBy];
  }

  // ---------- 球-球员接触（防贴球规则） ----------
  function ballPlayerContact(game, dt) {
    var ball = game.ball;
    for (var i = 0; i < game.players.length; i++) {
      var p = game.players[i];
      var dx = ball.x - p.x, dy = ball.y - p.y;
      var d = U.len(dx, dy);
      var minD = p.radius + ball.radius;
      if (d < minD) {
        if (d < 1e-9) { d = 1e-9; dx = 1; dy = 0; }
        var nx = dx / d, ny = dy / d;
        // 位置分离
        ball.x = p.x + nx * minD;
        ball.y = p.y + ny * minD;
        // 出射速度 = 法向速度分量 × kickTransfer，与 kickMinSpeed 取大
        var normalSpeed = p.vx * nx + p.vy * ny;
        var speed = Soccer.Ball.kickSpeedFromNormal(normalSpeed);
        ball.vx = nx * speed;
        ball.vy = ny * speed;
        ball.lastTouchBy = p.id;
        ball.lastTouchTime = game.time;
        Soccer.Audio.play("kick");
      }
    }
  }

  // ---------- 球员-球员碰撞（幽灵可穿过） ----------
  function playerPlayerContact(game) {
    var a = game.players[0], b = game.players[1];
    if (a.ghostTimer > 0 || b.ghostTimer > 0) return; // 幽灵穿过
    var hit = Soccer.Physics.collideCircles(a, b, 0.2);
    if (hit) {
      // 铲抢中：把对方顶开得更狠
      if (a.tackling || b.tackling) {
        var tackler = a.tackling ? a : b;
        var victim = a.tackling ? b : a;
        var n = U.norm(victim.x - tackler.x, victim.y - tackler.y);
        victim.vx += n.x * 260;
        victim.vy += n.y * 260;
      }
    }
  }

  // ---------- 进球处理 ----------
  function onGoal(game, scoringTeam) {
    game.score[scoringTeam]++;
    // 连续进球统计
    var cg = game.consecutiveGoals;
    if (cg.team === scoringTeam) cg.count++;
    else { cg.team = scoringTeam; cg.count = 1; }

    var gc = Soccer.Field.goalCenter(scoringTeam === 0 ? "right" : "left");
    var info = {
      team: scoringTeam,
      longShot: game.lastShotDist > 400,
      golden: game.goldenGoal,
      consecutive: cg.count >= 2
    };
    game.lastGoalInfo = info;

    // 庆祝：烟花 + 慢动作 + 哨声
    if (game.effects) {
      var color = scoringTeam === 0 ? CFG.teams.home.color : CFG.teams.away.color;
      Soccer.Effects.spawnGoalFireworks(game.effects, gc.x, gc.y, color);
    }
    game.slowmoTimer = MC.goalSlowmoTime;
    game.celebrationTimer = MC.goalCelebrationTime;
    Soccer.Audio.play("goal");
    setState(game, "GOAL");
  }

  // ---------- 强制重置（watchdog / 异常兜底） ----------
  function forceKickoffReset(game, reason) {
    // setupKickoff 内部会完整 resetTracker，无需在此单独清采样
    setupKickoff(game, 0);
    if (reason === "watchdog" && game.onRecover) game.onRecover("watchdog");
  }

  // ---------- 主更新（固定 dt 由外部注入） ----------
  function update(game, dt) {
    if (game.state === "MENU" || game.state === "PAUSED" || game.state === "RESULT") {
      game.debugStats.frames++;
      return;
    }
    game.debugStats.frames++;
    game.time += dt;
    game.stateTimer += dt;

    // 时间缩放：进球慢动作 × 子弹时间
    var scale = 1;
    if (game.slowmoTimer > 0) {
      game.slowmoTimer = Math.max(0, game.slowmoTimer - dt);
      scale = MC.goalSlowmoScale;
    }
    var puScale = Soccer.Powerups.timeScale(game.powerups);
    var sdt = dt * scale * puScale;

    // 非 PLAYING 状态超时自愈
    if (game.state !== "PLAYING" && game.stateTimer > MC.nonPlayingStateTimeout) {
      if (game.state === "KICKOFF") { setState(game, "PLAYING"); Soccer.Audio.play("whistle"); }
      else if (game.state === "GOAL") { game.celebrationTimer = 0; }
      game.stateTimer = 0;
    }

    if (game.state === "KICKOFF") {
      game.countdown -= dt;
      var tickNow = Math.ceil(game.countdown);
      if (tickNow < game.lastCountdownTick && tickNow > 0) {
        game.lastCountdownTick = tickNow;
        Soccer.Audio.play("tick");
      }
      Soccer.Effects.update(game.effects, dt);
      if (game.countdown <= 0) {
        setState(game, "PLAYING");
        Soccer.Audio.play("whistle");
      }
      return;
    }

    if (game.state === "GOAL") {
      game.celebrationTimer -= dt;
      Soccer.Effects.update(game.effects, sdt);
      if (game.celebrationTimer <= 0) {
        if (game.goldenGoal) {
          setState(game, "RESULT");
        } else {
          var kicking = game.lastGoalInfo && game.lastGoalInfo.team === 0 ? 1 : 0;
          setupKickoff(game, kicking);
        }
      }
      return;
    }

    // ---- PLAYING ----
    // 输入：人类玩家读 Input，AI 玩家由 AI 模块写
    for (var i = 0; i < 2; i++) {
      var p = game.players[i];
      if (p.ai) {
        Soccer.AI.update(p.ai, p, sdt, game);
      } else {
        var inp = Soccer.Input.getPlayerInput(i);
        p.input.moveX = inp.moveX; p.input.moveY = inp.moveY;
        p.input.aHeld = inp.aHeld; p.input.aPressed = inp.aPressed;
        p.input.aReleased = inp.aReleased; p.input.bHeld = inp.bHeld;
      }
      // AI 球员应用难度速度（通过临时 speedMul 上下文）
      var savedMul = game.speedMul;
      if (p.ai) game.speedMul = CFG.ai.levels[game.aiLevel].speedMul;
      Soccer.Player.updatePlayer(p, sdt, game);
      game.speedMul = savedMul;
    }

    playerPlayerContact(game);

    // 球积分 + 场地碰撞
    Soccer.Physics.integrate(game.ball, sdt);
    var F = CFG.field;
    Soccer.Physics.clampSpeed(game.ball, CFG.ball.maxSpeed);
    var events = Soccer.Field.collideBall(game.ball);
    for (var e = 0; e < events.length; e++) {
      var ev = events[e];
      if (ev.speed > 120) {
        Soccer.Audio.play(ev.type === "post" ? "post" : "wall");
        if (game.effects && ev.type !== "post") Soccer.Effects.spawnWallSparks(game.effects, ev.x, ev.y);
        if (game.effects && ev.type === "post") Soccer.Effects.addShake(game.effects, 4);
      }
    }
    Soccer.Ball.updateTrail(game.ball);
    Soccer.Ball.updateShrink(game.ball, sdt);

    // 球-球员接触（防贴球）
    ballPlayerContact(game, sdt);

    // 道具
    if (game.powerupsEnabled) Soccer.Powerups.update(game.powerups, game, sdt);

    // 防卡死
    Soccer.Stuck.update(game.stuck, game, sdt);
    Soccer.Stuck.watchdog(game.stuck, game, sdt);

    // NaN 自愈
    if (Soccer.Physics.sanitize(game.ball, function (b) { Soccer.Ball.reset(b); })) {
      game.debugStats.nanResets++;
    }
    for (var pi = 0; pi < 2; pi++) {
      if (Soccer.Physics.sanitize(game.players[pi], (function (idx) {
        return function (pl) {
          var cy = (F.top + F.bottom) / 2;
          Soccer.Player.resetPlayer(pl, idx === 0 ? F.left + 240 : F.right - 240, cy, idx === 0 ? 0 : Math.PI);
        };
      })(pi))) {
        game.debugStats.nanResets++;
      }
    }

    // 进球判定
    var goal = Soccer.Field.detectGoal(game.ball);
    if (goal !== 0) {
      onGoal(game, goal === 1 ? 0 : 1);
      return;
    }

    // 控球统计
    var toucher = lastBallTouchPlayer(game);
    if (toucher) game.stats.possession[toucher.id] += sdt;

    // 比赛时钟
    game.timeLeft -= sdt;
    if (game.timeLeft <= 0) {
      game.timeLeft = 0;
      if (game.score[0] === game.score[1] && !game.goldenGoal) {
        // 平局 → 金球
        game.goldenGoal = true;
        game.timeLeft = MC.goldenGoalTime;
        setState(game, "GOLDEN_GOAL");
        setupKickoff(game, 0);
      } else {
        setState(game, "RESULT");
        Soccer.Audio.play("whistle");
      }
    }

    Soccer.Effects.update(game.effects, sdt);
    game.debugStats.steps++;
  }

  // ---------- 暂停/恢复 ----------
  function togglePause(game) {
    if (game.state === "PAUSED") {
      setState(game, game.prevState === "PAUSED" ? "PLAYING" : game.prevState);
    } else if (game.state === "PLAYING" || game.state === "KICKOFF" || game.state === "GOAL") {
      game.prevState = game.state;
      setState(game, "PAUSED");
    }
  }

  Soccer.Match = Object.freeze({
    createGame: createGame,
    startMatch: startMatch,
    update: update,
    setState: setState,
    setupKickoff: setupKickoff,
    canShoot: canShoot,
    shoot: shoot,
    lastBallTouchPlayer: lastBallTouchPlayer,
    forceKickoffReset: forceKickoffReset,
    togglePause: togglePause,
    onGoal: onGoal
  });
})(typeof window !== "undefined" ? window : globalThis);
