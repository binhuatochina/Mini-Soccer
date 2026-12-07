// powerups.js —— 道具系统：刷新（避角避门+警告圈）、拾取、8 种效果（全部带结束时间与清理）
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var PU = CFG.powerups;

  function createSystem() {
    return {
      enabled: PU.enabledDefault,
      items: [],            // 场上待拾取道具 [{type,x,y,age,warn}]
      spawnTimer: nextSpawnInterval(),
      scorelessTime: 0,     // 连续无进球时间（提高刷新概率）
      // 进行中效果（带结束时间，便于清理）
      magnetOwner: -1, magnetTimer: 0,
      slowmoTimer: 0,
      portals: [],          // [{ax,ay,bx,by,age,life,cooldown}]
      rng: global.Soccer.rng || Math.random
    };
  }

  function nextSpawnInterval(rng) {
    return U.randRange(rng || global.Soccer.rng || Math.random, PU.spawnIntervalRange[0], PU.spawnIntervalRange[1]);
  }

  function resetSystem(sys, rng) {
    if (rng) sys.rng = rng;
    sys.items.length = 0;
    sys.spawnTimer = nextSpawnInterval(sys.rng);
    sys.scorelessTime = 0;
    sys.magnetOwner = -1; sys.magnetTimer = 0;
    sys.slowmoTimer = 0;
    sys.portals.length = 0;
  }

  // 刷新位置：场地内、避角、避门、离墙距离
  function randomSpawnPos(sys, game) {
    var F = CFG.field;
    for (var attempt = 0; attempt < 30; attempt++) {
      var x = U.randRange(sys.rng, F.left + PU.margin, F.right - PU.margin);
      var y = U.randRange(sys.rng, F.top + PU.margin, F.bottom - PU.margin);
      // 避角
      var bad = false;
      for (var i = 0; i < Soccer.Field.CORNERS.length; i++) {
        var c = Soccer.Field.CORNERS[i];
        if (U.dist(x, y, c.cx, c.cy) < PU.avoidCornerDist) { bad = true; break; }
      }
      if (bad) continue;
      // 避门
      if (x < F.left + PU.avoidGoalDist && y > F.goalTop - 60 && y < F.goalBottom + 60) continue;
      if (x > F.right - PU.avoidGoalDist && y > F.goalTop - 60 && y < F.goalBottom + 60) continue;
      // 避现有道具
      var tooClose = false;
      for (var j = 0; j < sys.items.length; j++) {
        if (U.dist(x, y, sys.items[j].x, sys.items[j].y) < 100) { tooClose = true; break; }
      }
      if (tooClose) continue;
      return { x: x, y: y };
    }
    return { x: (F.left + F.right) / 2, y: (F.top + F.bottom) / 2 };
  }

  function spawnItem(sys, game) {
    var types = Object.keys(PU.types);
    var type = U.pick(sys.rng, types);
    var pos = randomSpawnPos(sys, game);
    sys.items.push({ type: type, x: pos.x, y: pos.y, age: 0, warn: PU.spawnWarnTime });
  }

  // 应用道具效果到比赛（全部带计时器，到期自动清理）
  function applyEffect(sys, game, type, player) {
    var dur = PU.types[type].duration;
    switch (type) {
      case "speedBoot":
        player.speedBootTimer = dur;
        break;
      case "powerShot":
        player.powerShotCharges++;
        break;
      case "magnet":
        sys.magnetOwner = player.id;
        sys.magnetTimer = dur;
        break;
      case "freeze":
        var opp = game.players[1 - player.id];
        opp.freezeTimer = dur;
        break;
      case "ghost":
        player.ghostTimer = dur;
        break;
      case "shrinkBall":
        Soccer.Ball.setShrink(game.ball, true);
        break;
      case "portal": {
        // 传送门对：随机两点（合法性检查），球进入 A 端从 B 端射出
        var a = randomSpawnPos(sys, game);
        var b = randomSpawnPos(sys, game);
        sys.portals.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, age: 0, life: dur, cooldown: 0 });
        break;
      }
      case "slowmo":
        sys.slowmoTimer = dur;
        break;
    }
    player.stats.pickups++;
  }

  function update(sys, game, dt) {
    if (!sys.enabled) return;
    if (game.rng) sys.rng = game.rng; // 使用对局注入的 RNG，保证可复现
    sys.scorelessTime += dt;

    // 刷新计时（无进球时间长 → 间隔缩短）
    var boost = sys.scorelessTime >= CFG.match.longScorelessTime ? 0.6 : 1.0;
    sys.spawnTimer -= dt / boost;
    if (sys.spawnTimer <= 0 && sys.items.length < PU.maxActive) {
      spawnItem(sys, game);
      sys.spawnTimer = nextSpawnInterval(sys.rng);
    }

    // 道具生命周期：警告圈 → 可拾取 → 到期消失
    for (var i = sys.items.length - 1; i >= 0; i--) {
      var it = sys.items[i];
      it.age += dt;
      if (it.warn > 0) { it.warn -= dt; continue; } // 警告期内不可拾取
      // 拾取判定：球员碰到（球也可触发，方便滚过拾取）
      var picked = false;
      for (var pi = 0; pi < game.players.length && !picked; pi++) {
        var p = game.players[pi];
        if (U.dist(p.x, p.y, it.x, it.y) < p.radius + PU.pickupRadius) {
          applyEffect(sys, game, it.type, p);
          if (game.effects) Soccer.Effects.spawnPickupRing(game.effects, it.x, it.y, PU.types[it.type].color);
          picked = true;
        }
      }
      if (!picked && U.dist(game.ball.x, game.ball.y, it.x, it.y) < game.ball.radius + PU.pickupRadius) {
        var owner = game.lastBallTouchPlayer();
        if (owner) {
          applyEffect(sys, game, it.type, owner);
          if (game.effects) Soccer.Effects.spawnPickupRing(game.effects, it.x, it.y, PU.types[it.type].color);
          picked = true;
        }
      }
      if (picked || it.age > PU.lifetime) sys.items.splice(i, 1);
    }

    // 磁铁：球被吸向持有效果的玩家
    if (sys.magnetTimer > 0) {
      sys.magnetTimer -= dt;
      var ownerP = game.players[sys.magnetOwner];
      if (ownerP) {
        var d = U.dist(ownerP.x, ownerP.y, game.ball.x, game.ball.y);
        if (d < PU.magnetRange && d > 1e-6) {
          var n = U.norm(ownerP.x - game.ball.x, ownerP.y - game.ball.y);
          game.ball.vx += n.x * PU.magnetForce * dt;
          game.ball.vy += n.y * PU.magnetForce * dt;
          Soccer.Physics.clampSpeed(game.ball, CFG.ball.maxSpeed);
        }
      }
      if (sys.magnetTimer <= 0) sys.magnetOwner = -1;
    }

    // 子弹时间
    if (sys.slowmoTimer > 0) sys.slowmoTimer = Math.max(0, sys.slowmoTimer - dt);

    // 传送门：寿命 + 球传送（出口合法性检查，带冷却防连传）
    for (var k = sys.portals.length - 1; k >= 0; k--) {
      var po = sys.portals[k];
      po.age += dt;
      po.cooldown = Math.max(0, po.cooldown - dt);
      if (po.age > po.life) { sys.portals.splice(k, 1); continue; }
      if (po.cooldown > 0) continue;
      var b = game.ball;
      if (U.dist(b.x, b.y, po.ax, po.ay) < PU.portalPairRadius + b.radius) {
        teleportBall(b, po.bx, po.by, po, game);
      } else if (U.dist(b.x, b.y, po.bx, po.by) < PU.portalPairRadius + b.radius) {
        teleportBall(b, po.ax, po.ay, po, game);
      }
    }
  }

  function teleportBall(ball, tx, ty, portal, game) {
    ball.x = tx; ball.y = ty;
    portal.cooldown = 0.8; // 防止立即回传
    if (game && game.debugStats) game.debugStats.teleports++;
  }

  // 当前时间缩放（子弹时间生效时 < 1）
  function timeScale(sys) {
    return sys.slowmoTimer > 0 ? PU.bulletTimeScale : 1;
  }

  Soccer.Powerups = Object.freeze({
    createSystem: createSystem,
    resetSystem: resetSystem,
    update: update,
    applyEffect: applyEffect,
    timeScale: timeScale
  });
})(typeof window !== "undefined" ? window : globalThis);
