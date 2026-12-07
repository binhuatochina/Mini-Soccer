// effects.js —— 视觉效果状态：粒子、震屏、球拖尾（update 纯逻辑 / render 只读画布）
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var EF = CFG.effects;

  function create() {
    return {
      particles: [],   // {x,y,vx,vy,life,maxLife,color,size}
      shake: 0         // 震屏强度（px）
    };
  }

  function reset(e) {
    e.particles.length = 0;
    e.shake = 0;
  }

  function addParticle(e, x, y, vx, vy, life, color, size) {
    if (e.particles.length >= EF.maxParticles) e.particles.shift();
    e.particles.push({ x: x, y: y, vx: vx, vy: vy, life: life, maxLife: life, color: color, size: size || 3 });
  }

  function burst(e, x, y, count, speedMin, speedMax, color, lifeRange, size) {
    var rng = global.Soccer.rng || Math.random;
    for (var i = 0; i < count; i++) {
      var a = rng() * U.TAU;
      var s = U.randRange(rng, speedMin, speedMax);
      var life = U.randRange(rng, lifeRange[0], lifeRange[1]);
      addParticle(e, x, y, Math.cos(a) * s, Math.sin(a) * s, life, color, size);
    }
  }

  // 进球烟花
  function spawnGoalFireworks(e, x, y, color) {
    burst(e, x, y, EF.goalParticleCount, 120, 520, color, EF.particleLifeRange, 4);
    addShake(e, EF.shakeOnGoal);
  }

  // 撞墙火花
  function spawnWallSparks(e, x, y) {
    burst(e, x, y, EF.wallSparkCount, 60, 220, "#ffd166", [0.2, 0.5], 2);
  }

  // 铲抢尘土
  function spawnTackleDust(e, x, y) {
    burst(e, x, y, EF.tackleDustCount, 40, 160, "#b0a58f", [0.3, 0.7], 3);
  }

  // 拾取光环
  function spawnPickupRing(e, x, y, color) {
    burst(e, x, y, EF.pickupRingCount, 80, 260, color, [0.4, 0.9], 3);
  }

  // 震屏
  function addShake(e, amount) {
    e.shake = Math.min(30, e.shake + amount);
  }

  function update(e, dt) {
    // 粒子
    for (var i = e.particles.length - 1; i >= 0; i--) {
      var p = e.particles[i];
      p.life -= dt;
      if (p.life <= 0) { e.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96; p.vy *= 0.96;
    }
    // 震屏衰减
    if (e.shake > 0) e.shake = Math.max(0, e.shake - EF.shakeDecay * dt * 10);
  }

  // 渲染（只读画布状态；shake 以随机偏移呈现）
  function render(e, ctx) {
    for (var i = 0; i < e.particles.length; i++) {
      var p = e.particles[i];
      var alpha = U.clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + alpha * 0.5), 0, U.TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function shakeOffset(e) {
    if (e.shake <= 0) return { x: 0, y: 0 };
    var rng = global.Soccer.rng || Math.random;
    return { x: (rng() * 2 - 1) * e.shake, y: (rng() * 2 - 1) * e.shake };
  }

  Soccer.Effects = Object.freeze({
    create: create,
    reset: reset,
    update: update,
    render: render,
    shakeOffset: shakeOffset,
    addShake: addShake,
    spawnGoalFireworks: spawnGoalFireworks,
    spawnWallSparks: spawnWallSparks,
    spawnTackleDust: spawnTackleDust,
    spawnPickupRing: spawnPickupRing
  });
})(typeof window !== "undefined" ? window : globalThis);
