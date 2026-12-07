// player.js —— 球员实体：移动、蓄力射门、铲抢、体力、状态效果（加速/冰冻/幽灵）
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var PC = CFG.player;

  function createPlayer(id, team) {
    return {
      id: id,                    // 0 = 红队(主)，1 = 蓝队(客)
      team: team,
      x: 0, y: 0, vx: 0, vy: 0,
      radius: PC.radius,
      damping: PC.damping,       // 线性阻尼（physics.integrate 读取）
      facing: team === 0 ? 0 : Math.PI,  // 朝向角（弧度）
      // 动作状态
      charging: false,
      chargeTime: 0,
      shotCooldown: 0,
      tackling: false,
      tackleTimer: 0,
      tackleCooldown: 0,
      // 体力（0..1，B 键冲刺消耗）
      stamina: 1,
      sprinting: false,
      // 状态效果计时器
      speedBootTimer: 0,         // 加速靴
      freezeTimer: 0,            // 冰冻（被对方拾取 freeze 时设为对方）
      ghostTimer: 0,             // 幽灵（穿过对方球员）
      powerShotCharges: 0,       // 大力球：剩余射门次数
      // AI 数据（人机模式）
      ai: null,
      // 本帧输入（键盘或 AI 合成）
      input: { moveX: 0, moveY: 0, aHeld: false, aPressed: false, aReleased: false, bHeld: false },
      // 统计
      stats: { shots: 0, tackles: 0, pickups: 0, possession: 0 }
    };
  }

  function resetPlayer(p, x, y, facing) {
    p.x = x; p.y = y; p.vx = 0; p.vy = 0;
    p.facing = facing;
    p.charging = false; p.chargeTime = 0;
    p.shotCooldown = 0;
    p.tackling = false; p.tackleTimer = 0; p.tackleCooldown = 0;
    p.stamina = 1; p.sprinting = false;
    p.speedBootTimer = 0; p.freezeTimer = 0; p.ghostTimer = 0;
    p.powerShotCharges = 0;
  }

  // 射门力度：蓄力时间线性映射到 [shotMinSpeed, shotMaxSpeed]
  function shotSpeed(chargeTime) {
    var t = U.clamp(chargeTime, PC.chargeMinTime, PC.chargeMaxTime);
    var k = U.invLerp(PC.chargeMinTime, PC.chargeMaxTime, t);
    return U.lerp(PC.shotMinSpeed, PC.shotMaxSpeed, k);
  }

  // 射门方向：以朝向为基准，释放时的移动输入在 ±15° 内修正
  function shotDirection(p) {
    var dir = p.facing;
    var ix = p.input.moveX, iy = p.input.moveY;
    if (ix !== 0 || iy !== 0) {
      var desired = Math.atan2(iy, ix);
      var tol = U.deg2rad(PC.shotAimToleranceDeg);
      var delta = U.normAngle(desired - dir);
      dir = dir + U.clamp(delta, -tol, tol);
    }
    return dir;
  }

  // 主更新：input 由外部注入（键盘 getPlayerInput 或 AI 合成输入）
  function updatePlayer(p, dt, game) {
    // --- 计时器 ---
    p.shotCooldown = Math.max(0, p.shotCooldown - dt);
    p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
    p.speedBootTimer = Math.max(0, p.speedBootTimer - dt);
    p.freezeTimer = Math.max(0, p.freezeTimer - dt);
    p.ghostTimer = Math.max(0, p.ghostTimer - dt);
    if (p.tackling) {
      p.tackleTimer -= dt;
      if (p.tackleTimer <= 0) p.tackling = false;
    }

    var frozen = p.freezeTimer > 0;
    var input = frozen
      ? { moveX: 0, moveY: 0, aHeld: false, aPressed: false, aReleased: false, bHeld: false }
      : p.input;

    // --- 动作键 A：蓄力射门 / 短按铲抢 ---
    if (input.aPressed && !p.charging && !p.tackling) {
      if (game.canShoot(p)) {
        p.charging = true;
        p.chargeTime = 0;
      } else if (p.tackleCooldown <= 0) {
        p.tackling = true;
        p.tackleTimer = PC.tackleDuration;
        p.tackleCooldown = PC.tackleCooldown;
        p.stats.tackles++;
        if (game.effects) Soccer.Effects.spawnTackleDust(game.effects, p.x, p.y);
      }
    }
    if (p.charging) {
      p.chargeTime += dt;
      if (input.aReleased || !input.aHeld) {
        p.charging = false;
        if (p.chargeTime >= PC.chargeMinTime && game.canShoot(p)) {
          game.shoot(p, shotSpeed(p.chargeTime), shotDirection(p));
        }
        p.chargeTime = 0;
      }
    }

    // --- 移动 ---
    var mx = input.moveX, my = input.moveY;
    var mlen = U.len(mx, my);
    if (mlen > 1e-6) {
      mx /= mlen; my /= mlen;
      p.facing = Math.atan2(my, mx);
    } else { mx = 0; my = 0; }

    var speedBootMul = p.speedBootTimer > 0 ? 1.3 : 1;
    var maxSpeed = PC.maxSpeed * speedBootMul;
    if (game.speedMul) maxSpeed *= game.speedMul; // AI 难度速度系数

    // 冲刺（B 键）：消耗体力，提高上限
    p.sprinting = false;
    if (input.bHeld && (mx !== 0 || my !== 0) && p.stamina > 0 && !frozen) {
      p.sprinting = true;
      maxSpeed = PC.sprintMaxSpeed * speedBootMul * (game.speedMul || 1);
      p.stamina = Math.max(0, p.stamina - dt / PC.staminaDrainTime);
    } else {
      p.stamina = Math.min(1, p.stamina + dt / PC.staminaRefillTime);
    }

    // 铲抢冲刺：强制朝当前移动方向（或朝向）高速冲刺
    if (p.tackling) {
      var tdir = (mx !== 0 || my !== 0)
        ? { x: mx, y: my }
        : { x: Math.cos(p.facing), y: Math.sin(p.facing) };
      var tackleSpeed = maxSpeed * PC.tackleSpeedBoost;
      p.vx = tdir.x * tackleSpeed;
      p.vy = tdir.y * tackleSpeed;
    } else {
      // 加速度驱动
      p.vx += mx * PC.accel * dt * (game.speedMul || 1);
      p.vy += my * PC.accel * dt * (game.speedMul || 1);
      Soccer.Physics.clampSpeed(p, maxSpeed);
    }

    Soccer.Physics.integrate(p, dt);
    Soccer.Field.clampPlayer(p);
  }

  Soccer.Player = Object.freeze({
    create: createPlayer,
    resetPlayer: resetPlayer,
    updatePlayer: updatePlayer,
    shotSpeed: shotSpeed,
    shotDirection: shotDirection
  });
})(typeof window !== "undefined" ? window : globalThis);
