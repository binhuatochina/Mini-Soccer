// physics.js —— 物理核心：子步积分、阻尼、圆-圆碰撞、速度钳制、NaN 自愈
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;

  var stats = { nanResets: 0 };

  // 子步数：v·dt > substepRefFactor·r 时拆分，上限 maxSubsteps
  function substepCount(speed, radius) {
    var dt = CFG.physics.dt;
    var limit = CFG.physics.substepRefFactor * radius;
    var n = Math.ceil((speed * dt) / limit);
    if (!isFinite(n) || n < 1) n = 1;
    return Math.min(n, CFG.physics.maxSubsteps);
  }

  // 积分一个实体（带子步）。
  // entity.dampingPerSecond（指数阻尼，球用）或 entity.damping（线性阻尼，球员用）二者取其一即可。
  function integrate(e, dt) {
    var speed = U.len(e.vx, e.vy);
    var n = substepCount(speed, e.radius || CFG.ball.radius);
    var sdt = dt / n;
    var expDamp = e.dampingPerSecond !== undefined ? Math.pow(e.dampingPerSecond, sdt) : null;
    var linDamp = e.damping !== undefined ? e.damping : null;
    for (var i = 0; i < n; i++) {
      if (expDamp !== null) { e.vx *= expDamp; e.vy *= expDamp; }
      if (linDamp !== null) {
        var f = 1 - linDamp * sdt;
        if (f < 0) f = 0;
        e.vx *= f; e.vy *= f;
      }
      e.x += e.vx * sdt;
      e.y += e.vy * sdt;
    }
  }

  // 速度钳制
  function clampSpeed(e, max) {
    var s = U.len(e.vx, e.vy);
    if (s > max && s > 1e-9) {
      e.vx = e.vx / s * max;
      e.vy = e.vy / s * max;
    }
  }

  // 等质量圆-圆碰撞：位置分离 + 法向速度恢复（restitution）。无碰撞返回 null。
  function collideCircles(a, b, restitution) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var d = U.len(dx, dy);
    var minDist = a.radius + b.radius;
    if (d >= minDist) return null;
    if (d < 1e-9) { d = 1e-9; dx = 1; dy = 0; } // 退化：沿固定方向分开
    var nx = dx / d, ny = dy / d;
    var overlap = minDist - d;
    // 位置分离（各退一半）
    a.x -= nx * overlap * 0.5; a.y -= ny * overlap * 0.5;
    b.x += nx * overlap * 0.5; b.y += ny * overlap * 0.5;
    // 法向相对速度
    var vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (vn < 0) {
      var j = -(1 + (restitution || 0)) * vn * 0.5;
      a.vx -= j * nx; a.vy -= j * ny;
      b.vx += j * nx; b.vy += j * ny;
    }
    return { nx: nx, ny: ny, overlap: overlap };
  }

  // NaN/Infinity 自愈：发现坏值则调用 resetFn（缺省归中），计数并返回 true
  function sanitize(e, resetFn) {
    if (U.entityBroken(e)) {
      stats.nanResets++;
      if (typeof resetFn === "function") resetFn(e);
      else {
        e.x = CFG.canvas.width / 2; e.y = CFG.canvas.height / 2;
        e.vx = 0; e.vy = 0;
      }
      return true;
    }
    return false;
  }

  Soccer.Physics = Object.freeze({
    substepCount: substepCount,
    integrate: integrate,
    clampSpeed: clampSpeed,
    collideCircles: collideCircles,
    sanitize: sanitize,
    stats: stats
  });
})(typeof window !== "undefined" ? window : globalThis);
