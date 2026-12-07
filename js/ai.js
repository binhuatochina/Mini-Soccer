// ai.js —— AI 控制器：按难度决策（进攻/防守/守门/射门）、绕行、踢球方向评分；绝不闲站
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var AIC = CFG.ai;

  function createController(levelName) {
    var level = AIC.levels[levelName] || AIC.levels.normal;
    return {
      level: level,
      levelName: levelName,
      thinkTimer: 0,
      mode: "attack",          // attack | defend | keeper | shoot
      target: { x: 0, y: 0 },
      detourTimer: 0,
      detourSign: 1,
      noProgressTimer: 0,
      lastDistToBall: 1e9,
      shootHold: 0,            // >0 表示正在按住 A 蓄力
      tackleHold: 0,
      rng: global.Soccer.rng || Math.random
    };
  }

  // 预测球位置：反应延迟 + 线性外推 + 难度相关误差
  function predictBall(ball, ctrl) {
    var lvl = ctrl.level;
    var t = lvl.reactionDelay;
    var px = ball.x + ball.vx * t;
    var py = ball.y + ball.vy * t;
    var err = lvl.predictError;
    if (err > 0) {
      px += (ctrl.rng() * 2 - 1) * err;
      py += (ctrl.rng() * 2 - 1) * err;
    }
    return {
      x: U.clamp(px, CFG.field.left, CFG.field.right),
      y: U.clamp(py, CFG.field.top, CFG.field.bottom)
    };
  }

  // 踢球方向评分：进球期望 − 推向本角/墙回弹的惩罚。用于选带球改变方向
  function scoreKickDir(angle, from, oppGoal, game) {
    var dx = Math.cos(angle), dy = Math.sin(angle);
    var toGoal = U.norm(oppGoal.x - from.x, oppGoal.y - from.y);
    var align = dx * toGoal.x + dy * toGoal.y;      // -1..1，越大越好
    var score = align;
    // 惩罚：指向最近墙（会被反弹回不确定的方向）
    var F = CFG.field;
    var dLeft = from.x - F.left, dRight = F.right - from.x;
    var dTop = from.y - F.top, dBottom = F.bottom - from.y;
    var minWall = Math.min(dLeft, dRight, dTop, dBottom);
    if (minWall < 160) {
      var wallDir;
      if (minWall === dLeft) wallDir = { x: -1, y: 0 };
      else if (minWall === dRight) wallDir = { x: 1, y: 0 };
      else if (minWall === dTop) wallDir = { x: 0, y: -1 };
      else wallDir = { x: 0, y: 1 };
      var toward = dx * wallDir.x + dy * wallDir.y;
      if (toward > 0.3) score -= 0.6 * toward * (1 - minWall / 160);
    }
    // 惩罚：推向本方角区（易被防死）
    var corners = [
      { x: F.left + 60, y: F.top + 60 }, { x: F.right - 60, y: F.top + 60 },
      { x: F.left + 60, y: F.bottom - 60 }, { x: F.right - 60, y: F.bottom - 60 }
    ];
    for (var i = 0; i < 4; i++) {
      var cd = U.dist(from.x, from.y, corners[i].x, corners[i].y);
      if (cd < 140) {
        var cn = U.norm(corners[i].x - from.x, corners[i].y - from.y);
        var tc = dx * cn.x + dy * cn.y;
        if (tc > 0.5) score -= 0.4 * tc;
      }
    }
    return score;
  }

  // 在 16 个候选方向中选评分最高者（带球改变方向用）
  function chooseBestDir(from, oppGoal, game) {
    var best = -1e9, bestAngle = 0;
    for (var i = 0; i < 16; i++) {
      var a = (i / 16) * U.TAU;
      var s = scoreKickDir(a, from, oppGoal, game);
      if (s > best) { best = s; bestAngle = a; }
    }
    return bestAngle;
  }

  function ownGoal(p) { return Soccer.Field.goalCenter(p.team === 0 ? "left" : "right"); }
  function oppGoal(p) { return Soccer.Field.goalCenter(p.team === 0 ? "right" : "left"); }

  // 决策：每 thinkInterval 秒重选模式与目标点
  function think(ctrl, p, game) {
    var ball = game.ball;
    var lvl = ctrl.level;
    var pred = predictBall(ball, ctrl);
    var og = ownGoal(p), pg = oppGoal(p);
    var dBall = U.dist(p.x, p.y, ball.x, ball.y);
    var contactRange = p.radius + ball.radius + 8;
    var dGoal = U.dist(ball.x, ball.y, pg.x, pg.y);
    var F = CFG.field;

    // 是否为本轮开球方：engage 窗口内直接冲向球完成开球。
    // 默认进攻目标点是“球后侧”——开球时 AI 已站在那里，预测误差使目标点
    // 每个 think 周期前后翻转，导致 AI 永远碰不到球（旧 bug：方向前后一直换）。
    var isKicker = game.kickingTeam === p.team && game.state === "PLAYING" &&
                   game.stateTimer < AIC.kickoffEngageTime;
    var mode;
    var ballInOwnHalf = p.team === 0 ? (ball.x < (F.left + F.right) / 2) : (ball.x > (F.left + F.right) / 2);
    if (isKicker) {
      mode = "attack";
    } else if (dBall < contactRange + 60 && dGoal < AIC.shootRange) {
      mode = "shoot";
    } else if (ballInOwnHalf && U.dist(pred.x, pred.y, og.x, og.y) < 320) {
      mode = "defend";
    } else {
      mode = "attack";
    }
    ctrl.mode = mode;

    if (isKicker) {
      // 开球：直线冲球（不绕到球后侧），靠接触把球顶向对方球门
      ctrl.target = { x: pred.x, y: pred.y };
    } else if (mode === "shoot") {
      // 射门：绕到球后面（相对对方球门）准备出脚；蓄力时机由 update 每帧检测
      var back = U.norm(ball.x - pg.x, ball.y - pg.y);
      ctrl.target = Soccer.Field.projectToField(
        ball.x + back.x * (p.radius + ball.radius + 4),
        ball.y + back.y * (p.radius + ball.radius + 4), 24);
    } else if (mode === "defend") {
      // 防守：本方球门到球的连线上拦截（距球门 defendDepth 比例处）
      ctrl.target = {
        x: U.lerp(og.x, pred.x, lvl.defendDepth + 0.25),
        y: U.lerp(og.y, pred.y, lvl.defendDepth + 0.25)
      };
      // 球特别靠近本方球门 → 守门员模式：门线上挡角度
      if (U.dist(pred.x, pred.y, og.x, og.y) < 180) {
        ctrl.mode = "keeper";
        var gy = U.clamp(pred.y, CFG.field.goalTop + 10, CFG.field.goalBottom - 10);
        ctrl.target = { x: og.x + (p.team === 0 ? 46 : -46), y: gy };
      }
    } else {
      // 进攻：跑到球后面（相对对方球门）并带提前量
      var backA = U.norm(ball.x - pg.x, ball.y - pg.y);
      var lead = U.norm(pred.x - ball.x, pred.y - ball.y);
      ctrl.target = Soccer.Field.projectToField(
        pred.x + backA.x * (p.radius + ball.radius) + lead.x * 30,
        pred.y + backA.y * (p.radius + ball.radius) + lead.y * 30, 24);
    }
    ctrl.target = Soccer.Field.projectToField(ctrl.target.x, ctrl.target.y, 24);
  }

  // 每帧：合成输入写入 p.input（与键盘输入同一契约）
  function update(ctrl, p, dt, game) {
    var lvl = ctrl.level;
    var input = p.input;
    // 每帧清除残留的释放沿：否则上一轮 aReleased=true 会让新蓄力在同帧被取消
    input.aReleased = false;

    ctrl.thinkTimer -= dt;
    if (ctrl.thinkTimer <= 0) {
      think(ctrl, p, game);
      ctrl.thinkTimer = lvl.thinkInterval * U.randRange(ctrl.rng, 0.8, 1.2);
      // 随机尝试铲抢（按难度概率）；仅在不能射门时尝试——
      // 否则按 A 会进入蓄力，而 tackleHold 到期的释放沿会立刻打断蓄力
      if (U.chance(ctrl.rng, lvl.tackleChance * dt * 4) && p.tackleCooldown <= 0 &&
          !game.canShoot(p) &&
          U.dist(p.x, p.y, game.ball.x, game.ball.y) < 90) {
        input.aPressed = true; input.aHeld = true;
        ctrl.tackleHold = 0.05;
      }
    }

    // 无进展检测 → 横向绕行
    var dBall = U.dist(p.x, p.y, game.ball.x, game.ball.y);
    if (ctrl.lastDistToBall - dBall < AIC.noProgressDist * dt) {
      ctrl.noProgressTimer += dt;
    } else {
      ctrl.noProgressTimer = 0;
    }
    ctrl.lastDistToBall = dBall;
    if (ctrl.noProgressTimer > AIC.noProgressTime) {
      ctrl.detourTimer = AIC.lateralDetourTime;
      ctrl.detourSign = ctrl.rng() < 0.5 ? -1 : 1;
      ctrl.noProgressTimer = 0;
    }

    // 朝目标移动
    var n = U.norm(ctrl.target.x - p.x, ctrl.target.y - p.y);
    if (ctrl.detourTimer > 0) {
      ctrl.detourTimer -= dt;
      var px = -n.y * ctrl.detourSign, py = n.x * ctrl.detourSign;
      n = U.norm(n.x + px * 0.9, n.y + py * 0.9);
    }
    input.moveX = n.x; input.moveY = n.y;

    // 到达目标点附近（或逼近平衡中的球且速度高）：主动刹车
    // player 侧输入会归一化，无法靠短输入减速，必须反向加速制动
    // （开球冲刺窗口内不刹车，否则 AI 会悬停在球前永远碰不到球）
    var isKickerNow = game.kickingTeam === p.team && game.state === "PLAYING" &&
                      game.stateTimer < AIC.kickoffEngageTime;
    var dTarget = U.dist(p.x, p.y, ctrl.target.x, ctrl.target.y);
    if (!isKickerNow && (dTarget < 90 || (dBall < 64 && U.len(p.vx, p.vy) > 120))) {
      input.moveX = U.clamp(-p.vx / 100, -1, 1);
      input.moveY = U.clamp(-p.vy / 100, -1, 1);
    }

    // 冲刺：远离球时按概率冲刺
    input.bHeld = dBall > 140 && U.chance(ctrl.rng, lvl.sprintChance * dt * 6);

    // 每帧检测射门蓄力窗口（不依赖 mode，避免 think 间隔内模式闪烁漏窗口）
    var ballNow = game.ball;
    var pgNow = oppGoal(p);
    var dBallNow = U.dist(p.x, p.y, ballNow.x, ballNow.y);
    var dGoalNow = U.dist(ballNow.x, ballNow.y, pgNow.x, pgNow.y);
    if (dBallNow < 90 && dGoalNow < AIC.shootRange + 150) {
      // 球近但站在球门侧（朝向夹角过大）：强制绕到球后（相对对方球门）
      var toBallR = U.norm(ballNow.x - p.x, ballNow.y - p.y);
      var toGoalR = U.norm(pgNow.x - ballNow.x, pgNow.y - ballNow.y);
      var angR = U.rad2deg(Math.abs(U.angleDiff(
        Math.atan2(toBallR.y, toBallR.x), Math.atan2(toGoalR.y, toGoalR.x))));
      if (angR >= 95 && ctrl.shootHold <= 0 && !p.charging) {
        var backR = U.norm(ballNow.x - pgNow.x, ballNow.y - pgNow.y);
        ctrl.target = Soccer.Field.projectToField(
          ballNow.x + backR.x * (p.radius + ballNow.radius + 4),
          ballNow.y + backR.y * (p.radius + ballNow.radius + 4), 24);
      } else if (angR < 120 && dBallNow < p.radius + ballNow.radius + 24 &&
          U.len(p.vx, p.vy) < 300 && dGoalNow < AIC.shootRange + 150 &&
          ctrl.shootHold <= 0 && !p.charging && p.shotCooldown <= 0 && !p.tackling) {
        ctrl.shootHold = U.randRange(ctrl.rng, 0.3, CFG.player.chargeMaxTime * 0.85);
      }
    }

    // 射门蓄力 hold：按住 A 若干秒后释放（player.js 在释放时出脚）
    if (ctrl.shootHold > 0) {
      ctrl.shootHold -= dt;
      input.aHeld = true;
      if (!p.charging) input.aPressed = true; // 保证按下沿被检测到
      // 蓄力期间主动刹车站定：抵消惯性，保证出脚瞬间球仍在出脚范围内
      input.moveX = U.clamp(-p.vx / 100, -1, 1);
      input.moveY = U.clamp(-p.vy / 100, -1, 1);
      input.bHeld = false;
      if (ctrl.shootHold <= 0) {
        input.aHeld = false; input.aReleased = true; input.aPressed = false;
      }
    } else if (ctrl.tackleHold > 0) {
      ctrl.tackleHold -= dt;
      if (ctrl.tackleHold <= 0) { input.aHeld = false; input.aReleased = true; input.aPressed = false; }
    } else {
      if (input.aHeld) { input.aReleased = true; input.aHeld = false; }
      input.aPressed = false;
    }

    // 保底：绝不闲站（蓄力站定时除外）；shoot 模式朝球推进
    if (U.len(input.moveX, input.moveY) < 0.01 && ctrl.shootHold <= 0 && !p.charging) {
      if (ctrl.mode === "shoot") {
        var fb = U.norm(game.ball.x - p.x, game.ball.y - p.y);
        input.moveX = fb.x; input.moveY = fb.y;
      } else {
        input.moveX = Math.cos(p.facing); input.moveY = Math.sin(p.facing);
      }
    }
  }

  Soccer.AI = Object.freeze({
    createController: createController,
    update: update,
    scoreKickDir: scoreKickDir,
    chooseBestDir: chooseBestDir,
    predictBall: predictBall
  });
})(typeof window !== "undefined" ? window : globalThis);
