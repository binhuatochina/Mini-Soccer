// ball.js —— 球实体：状态、复位、拖尾记录、缩小效果
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;

  function createBall() {
    return {
      x: CFG.canvas.width / 2,
      y: (CFG.field.top + CFG.field.bottom) / 2,
      vx: 0, vy: 0,
      radius: CFG.ball.radius,
      baseRadius: CFG.ball.radius,
      shrinkTimer: 0,            // 缩小球道具剩余时间
      trail: [],                 // [{x,y}] 渲染用拖尾
      lastTouchBy: -1,           // 最后触球球员 id（-1 无）
      lastTouchTime: -999        // 比赛时间戳（秒）
    };
  }

  function resetBall(ball, x, y) {
    ball.x = x === undefined ? CFG.canvas.width / 2 : x;
    ball.y = y === undefined ? (CFG.field.top + CFG.field.bottom) / 2 : y;
    ball.vx = 0; ball.vy = 0;
    ball.radius = ball.baseRadius;
    ball.shrinkTimer = 0;
    ball.trail.length = 0;
    ball.lastTouchBy = -1;
    ball.lastTouchTime = -999;
  }

  // 每逻辑帧记录拖尾（渲染层只读）
  function updateTrail(ball) {
    ball.trail.push({ x: ball.x, y: ball.y });
    while (ball.trail.length > CFG.ball.trailLength) ball.trail.shift();
  }

  // 缩小球道具：开启/关闭
  function setShrink(ball, on) {
    if (on) {
      ball.shrinkTimer = CFG.powerups.types.shrinkBall.duration;
      ball.radius = ball.baseRadius * 0.5;
    } else {
      ball.shrinkTimer = 0;
      ball.radius = ball.baseRadius;
    }
  }

  // 缩小道具计时（由 powerups 模块在结束时调用 setShrink(false)）
  function updateShrink(ball, dt) {
    if (ball.shrinkTimer > 0) {
      ball.shrinkTimer -= dt;
      if (ball.shrinkTimer <= 0) setShrink(ball, false);
    }
  }

  // 出射速度 = 法向速度分量 × kickTransfer，与 kickMinSpeed 取大（防贴球规则）
  function kickSpeedFromNormal(normalSpeed) {
    return Math.max(CFG.ball.kickMinSpeed, normalSpeed * CFG.ball.kickTransfer);
  }

  Soccer.Ball = Object.freeze({
    create: createBall,
    reset: resetBall,
    updateTrail: updateTrail,
    updateShrink: updateShrink,
    setShrink: setShrink,
    kickSpeedFromNormal: kickSpeedFromNormal
  });
})(typeof window !== "undefined" ? window : globalThis);
