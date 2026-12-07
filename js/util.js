// util.js —— 数学工具：向量、clamp、可注入随机 RNG、插值、角度工具
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});

  var TAU = Math.PI * 2;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function invLerp(a, b, v) { return b === a ? 0 : (v - a) / (b - a); }
  function dist(ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return Math.sqrt(dx * dx + dy * dy); }
  function dist2(ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; }
  function len(x, y) { return Math.sqrt(x * x + y * y); }

  // 归一化；零向量返回 {x:0,y:0}
  function norm(x, y) {
    var l = Math.sqrt(x * x + y * y);
    if (l < 1e-9) return { x: 0, y: 0 };
    return { x: x / l, y: y / l };
  }

  function dot(ax, ay, bx, by) { return ax * bx + ay * by; }

  function randRange(rng, lo, hi) { return lo + (hi - lo) * rng(); }
  function randInt(rng, lo, hi) { return Math.floor(lo + (hi - lo + 1) * rng()); }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }
  function chance(rng, p) { return rng() < p; }

  // 可复现种子随机数（mulberry32）
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function deg2rad(d) { return d * Math.PI / 180; }
  function rad2deg(r) { return r * 180 / Math.PI; }

  // 角度归一化到 (-PI, PI]
  function normAngle(a) {
    while (a <= -Math.PI) a += TAU;
    while (a > Math.PI) a -= TAU;
    return a;
  }
  function angleLerp(a, b, t) { return a + normAngle(b - a) * t; }
  function angleDiff(a, b) { return Math.abs(normAngle(b - a)); }

  function isFiniteNum(v) { return typeof v === "number" && isFinite(v); }

  // 检查实体数值健康；返回 true 表示发现 NaN/Infinity
  function entityBroken(e) {
    return !isFiniteNum(e.x) || !isFiniteNum(e.y) ||
           !isFiniteNum(e.vx) || !isFiniteNum(e.vy);
  }

  Soccer.util = Object.freeze({
    TAU: TAU,
    clamp: clamp, lerp: lerp, invLerp: invLerp,
    dist: dist, dist2: dist2, len: len, norm: norm, dot: dot,
    randRange: randRange, randInt: randInt, pick: pick, chance: chance,
    mulberry32: mulberry32,
    deg2rad: deg2rad, rad2deg: rad2deg,
    normAngle: normAngle, angleLerp: angleLerp, angleDiff: angleDiff,
    isFiniteNum: isFiniteNum, entityBroken: entityBroken
  });
})(typeof window !== "undefined" ? window : globalThis);
