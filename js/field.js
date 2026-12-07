// field.js —— 场地几何：圆角墙/球门/门柱碰撞、球员边界约束、进球判定、合法区域投影
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var F = CFG.field;

  // 四角圆弧圆心（idx: 0左上 1右上 2左下 3右下）
  var CORNERS = [
    { cx: F.left + F.cornerRadius,  cy: F.top + F.cornerRadius },
    { cx: F.right - F.cornerRadius, cy: F.top + F.cornerRadius },
    { cx: F.left + F.cornerRadius,  cy: F.bottom - F.cornerRadius },
    { cx: F.right - F.cornerRadius, cy: F.bottom - F.cornerRadius }
  ];

  // 四根门柱（圆形碰撞体，半径 postRadius）
  var POSTS = [
    { x: F.left,  y: F.goalTop }, { x: F.left,  y: F.goalBottom },
    { x: F.right, y: F.goalTop }, { x: F.right, y: F.goalBottom }
  ];

  function inCornerQuadrant(x, y, idx) {
    var c = CORNERS[idx];
    switch (idx) {
      case 0: return x < c.cx && y < c.cy;
      case 1: return x > c.cx && y < c.cy;
      case 2: return x < c.cx && y > c.cy;
      default: return x > c.cx && y > c.cy;
    }
  }

  function inAnyCorner(x, y) {
    for (var i = 0; i < 4; i++) if (inCornerQuadrant(x, y, i)) return true;
    return false;
  }

  // 球与场地碰撞（角弧 → 直墙 → 门网兜底 → 门柱）。返回碰撞事件数组 [{type,x,y,speed}]
  function collideBall(ball) {
    var events = [];
    var r = ball.radius;
    var rest = CFG.ball.wallRestitution;
    var postRest = CFG.ball.postRestitution;
    var i, c, dx, dy, d, nx, ny, vn;

    // 1) 角部圆弧：把球约束在弧内并按径向反弹（切向保留 → 滑出）
    for (i = 0; i < 4; i++) {
      c = CORNERS[i];
      if (!inCornerQuadrant(ball.x, ball.y, i)) continue;
      dx = ball.x - c.cx; dy = ball.y - c.cy;
      d = U.len(dx, dy);
      var maxD = F.cornerRadius - r;
      if (d > maxD && d > 1e-9) {
        nx = dx / d; ny = dy / d;
        ball.x = c.cx + nx * maxD;
        ball.y = c.cy + ny * maxD;
        vn = ball.vx * nx + ball.vy * ny;
        if (vn > 0) {
          ball.vx -= (1 + rest) * vn * nx;
          ball.vy -= (1 + rest) * vn * ny;
          events.push({ type: "corner", x: ball.x, y: ball.y, speed: vn });
        }
      }
    }

    // 2) 直墙（跳过角区与球门开口）
    var inMouthL = ball.y > F.goalTop && ball.y < F.goalBottom;
    var inMouthR = inMouthL; // 左右门开口 y 范围相同
    if (ball.y - r < F.top && !inAnyCorner(ball.x, ball.y)) {
      ball.y = F.top + r;
      if (ball.vy < 0) {
        events.push({ type: "wall", x: ball.x, y: F.top, speed: -ball.vy });
        ball.vy = -ball.vy * rest;
      }
    }
    if (ball.y + r > F.bottom && !inAnyCorner(ball.x, ball.y)) {
      ball.y = F.bottom - r;
      if (ball.vy > 0) {
        events.push({ type: "wall", x: ball.x, y: F.bottom, speed: ball.vy });
        ball.vy = -ball.vy * rest;
      }
    }
    if (ball.x - r < F.left && !inAnyCorner(ball.x, ball.y) && !inMouthL) {
      ball.x = F.left + r;
      if (ball.vx < 0) {
        events.push({ type: "wall", x: F.left, y: ball.y, speed: -ball.vx });
        ball.vx = -ball.vx * rest;
      }
    }
    if (ball.x + r > F.right && !inAnyCorner(ball.x, ball.y) && !inMouthR) {
      ball.x = F.right - r;
      if (ball.vx > 0) {
        events.push({ type: "wall", x: F.right, y: ball.y, speed: ball.vx });
        ball.vx = -ball.vx * rest;
      }
    }

    // 3) 门网后壁兜底（正常情况下球心过线即判进球，不会深入）
    if (ball.x - r < F.left - F.goalDepth && inMouthL) {
      ball.x = F.left - F.goalDepth + r;
      if (ball.vx < 0) ball.vx = -ball.vx * rest;
    }
    if (ball.x + r > F.right + F.goalDepth && inMouthR) {
      ball.x = F.right + F.goalDepth - r;
      if (ball.vx > 0) ball.vx = -ball.vx * rest;
    }

    // 4) 门柱（圆形碰撞体，恢复系数 postRestitution）
    for (i = 0; i < POSTS.length; i++) {
      var p = POSTS[i];
      dx = ball.x - p.x; dy = ball.y - p.y;
      d = U.len(dx, dy);
      var minD = r + F.postRadius;
      if (d < minD) {
        if (d < 1e-9) { d = 1e-9; dx = ball.x >= p.x ? 1 : -1; dy = 0; }
        nx = dx / d; ny = dy / d;
        ball.x = p.x + nx * minD;
        ball.y = p.y + ny * minD;
        vn = ball.vx * nx + ball.vy * ny;
        if (vn < 0) {
          ball.vx -= (1 + postRest) * vn * nx;
          ball.vy -= (1 + postRest) * vn * ny;
          events.push({ type: "post", x: p.x, y: p.y, speed: -vn });
        }
      }
    }
    return events;
  }

  // 球员约束在圆角矩形场地内（不得进入球门）。撞墙时法向速度归零 → 沿墙滑动。
  function clampPlayer(p) {
    var r = p.radius;
    var i, c, dx, dy, d;
    // 角部圆弧
    for (i = 0; i < 4; i++) {
      c = CORNERS[i];
      if (!inCornerQuadrant(p.x, p.y, i)) continue;
      dx = p.x - c.cx; dy = p.y - c.cy;
      d = U.len(dx, dy);
      var maxD = F.cornerRadius - r;
      if (d > maxD && d > 1e-9) {
        var nx = dx / d, ny = dy / d;
        p.x = c.cx + nx * maxD;
        p.y = c.cy + ny * maxD;
        var vn = p.vx * nx + p.vy * ny;
        if (vn > 0) { p.vx -= vn * nx; p.vy -= vn * ny; } // 滑动
      }
      return; // 角区只受圆弧约束（与直墙连续）
    }
    if (p.x < F.left + r)   { p.x = F.left + r;   if (p.vx < 0) p.vx = 0; }
    if (p.x > F.right - r)  { p.x = F.right - r;  if (p.vx > 0) p.vx = 0; }
    if (p.y < F.top + r)    { p.y = F.top + r;    if (p.vy < 0) p.vy = 0; }
    if (p.y > F.bottom - r) { p.y = F.bottom - r; if (p.vy > 0) p.vy = 0; }
  }

  // 进球判定：球心越过球门线且在两门柱之间。
  // 返回 0 = 无进球；1 = 红队（主队列）进右门得分；-1 = 蓝队（客队）进左门得分
  function detectGoal(ball) {
    if (ball.y > F.goalTop && ball.y < F.goalBottom) {
      if (ball.x > F.right) return 1;
      if (ball.x < F.left) return -1;
    }
    return 0;
  }

  // 把任意点投影到场地合法区域（供 AI 目标点使用）
  function projectToField(x, y, margin) {
    var m = margin === undefined ? 30 : margin;
    return {
      x: U.clamp(x, F.left + m, F.right - m),
      y: U.clamp(y, F.top + m, F.bottom - m)
    };
  }

  // 球门中心（side: "left" | "right"）
  function goalCenter(side) {
    var gx = side === "left" ? F.left - F.goalDepth / 2 : F.right + F.goalDepth / 2;
    return { x: gx, y: (F.goalTop + F.goalBottom) / 2 };
  }

  Soccer.Field = Object.freeze({
    CORNERS: CORNERS,
    POSTS: POSTS,
    inCornerQuadrant: inCornerQuadrant,
    inAnyCorner: inAnyCorner,
    collideBall: collideBall,
    clampPlayer: clampPlayer,
    detectGoal: detectGoal,
    projectToField: projectToField,
    goalCenter: goalCenter
  });
})(typeof window !== "undefined" ? window : globalThis);
