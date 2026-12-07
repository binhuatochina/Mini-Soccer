// ui.js —— 界面层：Canvas 渲染（场地/球员/球/道具/HUD）+ DOM 菜单、结算、提示
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;
  var F = CFG.field;

  var els = {};
  var menuState = {
    mode: "pvp",
    aiLevel: "normal",
    durationIndex: CFG.match.defaultDurationIndex,
    powerups: CFG.powerups.enabledDefault
  };

  function $(id) { return document.getElementById(id); }
  function make(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // ---------- DOM 构建 ----------
  function init() {
    els.menu = $("menu");
    els.toastLayer = $("toast-layer");
    buildMenu();
    buildResultPanel();
  }

  function selectRow(rowEl, btns, onPick) {
    btns.forEach(function (b, i) {
      b.addEventListener("click", function () {
        btns.forEach(function (x) { x.classList.remove("sel"); });
        b.classList.add("sel");
        onPick(i);
      });
    });
  }

  function buildMenu() {
    var m = els.menu;
    m.innerHTML = "";
    m.appendChild(make("h1", null, "⚽ 迷你足球"));
    m.appendChild(make("h2", null, "2D 双人足球 · 纯本地离线运行 · Canvas 2D"));

    // 模式
    m.appendChild(make("h3", null, "模式"));
    var r1 = make("div", "row");
    var bPvp = make("button", "btn sel", "👥 双人同屏");
    var bAi = make("button", "btn", "🤖 人机对战");
    r1.appendChild(bPvp); r1.appendChild(bAi);
    m.appendChild(r1);
    selectRow(r1, [bPvp, bAi], function (i) {
      menuState.mode = i === 0 ? "pvp" : "ai";
      diffRow.style.display = menuState.mode === "ai" ? "" : "none";
    });

    // 难度（人机时显示）
    var diffRow = make("div", "row");
    diffRow.style.display = "none";
    var diffLabels = ["轻松", "普通", "困难"];
    var diffBtns = diffLabels.map(function (t) { return make("button", "btn", t); });
    diffBtns[1].classList.add("sel");
    diffBtns.forEach(function (b) { diffRow.appendChild(b); });
    m.appendChild(diffRow);
    selectRow(diffRow, diffBtns, function (i) { menuState.aiLevel = ["easy", "normal", "hard"][i]; });

    // 时长
    m.appendChild(make("h3", null, "时长"));
    var r2 = make("div", "row");
    var durBtns = CFG.match.durations.map(function (d, i) {
      return make("button", "btn" + (i === CFG.match.defaultDurationIndex ? " sel" : ""), (d / 60) + " 分钟");
    });
    durBtns.forEach(function (b) { r2.appendChild(b); });
    m.appendChild(r2);
    selectRow(r2, durBtns, function (i) { menuState.durationIndex = i; });

    // 道具
    m.appendChild(make("h3", null, "道具"));
    var r3 = make("div", "row");
    var puOn = make("button", "btn sel", "开启");
    var puOff = make("button", "btn", "关闭");
    if (!menuState.powerups) { puOn.classList.remove("sel"); puOff.classList.add("sel"); }
    r3.appendChild(puOn); r3.appendChild(puOff);
    m.appendChild(r3);
    selectRow(r3, [puOn, puOff], function (i) { menuState.powerups = i === 0; });

    // 按键说明
    m.appendChild(make("h3", null, "按键"));
    var keys = make("div", "keys");
    keys.innerHTML =
      "<div><b>红队 P1</b>：<span class='kbd'>W</span><span class='kbd'>A</span><span class='kbd'>S</span><span class='kbd'>D</span> 移动 · " +
      "<span class='kbd'>F</span>/<span class='kbd'>空格</span> 蓄力射门 / 短按铲抢 · <span class='kbd'>G</span>/<span class='kbd'>左Shift</span> 冲刺</div>" +
      "<div><b>蓝队 P2</b>：<span class='kbd'>↑</span><span class='kbd'>↓</span><span class='kbd'>←</span><span class='kbd'>→</span> 移动 · " +
      "<span class='kbd'>K</span>/<span class='kbd'>回车</span> 蓄力射门 / 短按铲抢 · <span class='kbd'>L</span>/<span class='kbd'>右Shift</span> 冲刺</div>";
    m.appendChild(keys);

    var hint = make("div", "hint");
    hint.innerHTML = "Esc / P 暂停 · R 重开 · M 静音 · F3 调试面板<br>" +
      "射门：按住动作键蓄力（0.15~0.9 秒），松开出脚；轻点则铲抢冲刺。<br>" +
      "进球后 3 秒重新开球；平局进入 30 秒金球决胜。";
    m.appendChild(hint);

    // 开始按钮
    var r4 = make("div", "row");
    r4.style.justifyContent = "center"; r4.style.marginTop = "18px";
    var startBtn = make("button", "btn big", "开始比赛");
    startBtn.addEventListener("click", function () {
      if (typeof Soccer.Main !== "undefined" && Soccer.Main.startFromMenu) {
        Soccer.Main.startFromMenu(menuState);
      }
    });
    r4.appendChild(startBtn);
    m.appendChild(r4);
  }

  function buildResultPanel() {
    els.result = make("div", "panel hidden");
    els.result.id = "result-panel";
    document.body.appendChild(els.result);
  }

  function showMenu() { els.menu.classList.remove("hidden"); }
  function hideMenu() { els.menu.classList.add("hidden"); }

  // ---------- 提示 ----------
  function toast(msg) {
    if (!els.toastLayer) return;
    var t = make("div", "toast", msg);
    els.toastLayer.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 2300);
  }

  // ---------- Canvas 渲染 ----------
  function render(ctx, game) {
    ctx.save();
    // 震屏偏移
    var off = Soccer.Effects.shakeOffset(game.effects);
    ctx.translate(off.x, off.y);

    drawField(ctx);
    drawPortals(ctx, game);
    drawPowerupItems(ctx, game);
    drawBallTrail(ctx, game.ball);
    drawBall(ctx, game.ball);
    drawPlayer(ctx, game.players[0], game);
    drawPlayer(ctx, game.players[1], game);
    Soccer.Effects.render(game.effects, ctx);
    ctx.restore();

    drawHUD(ctx, game);
    if (game.state === "KICKOFF") drawCountdown(ctx, game);
    if (game.state === "GOAL") drawGoalBanner(ctx, game);
    if (game.state === "PAUSED") drawPause(ctx);
  }

  function drawField(ctx) {
    // 草坪 + 条纹
    ctx.fillStyle = "#1d5c2f";
    ctx.fillRect(0, 0, CFG.canvas.width, CFG.canvas.height);
    ctx.fillStyle = "#216336";
    var stripeW = (F.right - F.left) / 8;
    for (var i = 0; i < 8; i += 2) {
      ctx.fillRect(F.left + i * stripeW, F.top, stripeW, F.bottom - F.top);
    }
    // 场外
    ctx.fillStyle = "#123a1f";
    ctx.fillRect(0, 0, CFG.canvas.width, F.top);
    ctx.fillRect(0, F.bottom, CFG.canvas.width, CFG.canvas.height - F.bottom);
    ctx.fillRect(0, F.top, F.left, F.bottom - F.top);
    ctx.fillRect(F.right, F.top, CFG.canvas.width - F.right, F.bottom - F.top);

    // 边界（圆角矩形）
    ctx.strokeStyle = "rgba(255,255,255,.85)";
    ctx.lineWidth = CFG.field.lineWidth;
    roundRectPath(ctx, F.left, F.top, F.right - F.left, F.bottom - F.top, F.cornerRadius);
    ctx.stroke();

    // 中线 + 中圈 + 中点
    ctx.beginPath();
    ctx.moveTo((F.left + F.right) / 2, F.top);
    ctx.lineTo((F.left + F.right) / 2, F.bottom);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc((F.left + F.right) / 2, (F.top + F.bottom) / 2, CFG.field.centerCircleRadius, 0, U.TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc((F.left + F.right) / 2, (F.top + F.bottom) / 2, 4, 0, U.TAU);
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.fill();

    // 球门（网 + 门柱）
    drawGoalNet(ctx, "left");
    drawGoalNet(ctx, "right");
    for (var pi = 0; pi < Soccer.Field.POSTS.length; pi++) {
      var p = Soccer.Field.POSTS[pi];
      ctx.beginPath();
      ctx.arc(p.x, p.y, F.postRadius, 0, U.TAU);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#c9d4e0";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function drawGoalNet(ctx, side) {
    var gx = side === "left" ? F.left : F.right;
    var backX = side === "left" ? F.left - F.goalDepth : F.right + F.goalDepth;
    var slope = F.goalSlope;
    var topY = F.goalTop, botY = F.goalBottom;
    // 梯形网框
    ctx.beginPath();
    ctx.moveTo(gx, topY);
    ctx.lineTo(backX, topY + slope);
    ctx.lineTo(backX, botY - slope);
    ctx.lineTo(gx, botY);
    ctx.closePath();
    ctx.fillStyle = "rgba(255,255,255,.10)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.6)";
    ctx.lineWidth = 2;
    ctx.stroke();
    // 网线
    ctx.strokeStyle = "rgba(255,255,255,.22)";
    ctx.lineWidth = 1;
    for (var i = 1; i < 6; i++) {
      var t = i / 6;
      ctx.beginPath();
      ctx.moveTo(U.lerp(gx, backX, t), U.lerp(topY, topY + slope, t));
      ctx.lineTo(U.lerp(gx, backX, t), U.lerp(botY, botY - slope, t));
      ctx.stroke();
    }
    for (var j = 1; j < 4; j++) {
      var u = j / 4;
      ctx.beginPath();
      ctx.moveTo(gx, U.lerp(topY, botY, u));
      ctx.lineTo(backX, U.lerp(topY + slope, botY - slope, u));
      ctx.stroke();
    }
  }

  function drawPlayer(ctx, p, game) {
    var team = p.team === 0 ? CFG.teams.home : CFG.teams.away;
    ctx.save();
    if (p.ghostTimer > 0) ctx.globalAlpha = 0.45;

    // 阴影
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + p.radius * 0.55, p.radius * 0.9, p.radius * 0.45, 0, 0, U.TAU);
    ctx.fillStyle = "rgba(0,0,0,.3)";
    ctx.fill();

    // 本体
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, U.TAU);
    ctx.fillStyle = team.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = team.color2;
    ctx.stroke();

    // 朝向指示
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(p.facing) * p.radius * 0.4, p.y + Math.sin(p.facing) * p.radius * 0.4);
    ctx.lineTo(p.x + Math.cos(p.facing) * (p.radius + 7), p.y + Math.sin(p.facing) * (p.radius + 7));
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();

    // 状态效果环
    if (p.speedBootTimer > 0) ring(ctx, p.x, p.y, p.radius + 4, "#ffb347");
    if (p.freezeTimer > 0) ring(ctx, p.x, p.y, p.radius + 4, "#7fd7ff");
    if (p.powerShotCharges > 0) ring(ctx, p.x, p.y, p.radius + 8, "#ff5e5e");

    // 蓄力条
    if (p.charging) {
      var k = U.clamp(p.chargeTime / CFG.player.chargeMaxTime, 0, 1);
      ctx.fillStyle = "rgba(0,0,0,.5)";
      ctx.fillRect(p.x - 24, p.y - p.radius - 14, 48, 7);
      ctx.fillStyle = k >= 1 ? "#ff5e5e" : "#ffd75e";
      ctx.fillRect(p.x - 23, p.y - p.radius - 13, 46 * k, 5);
    }
    // 体力条
    if (p.stamina < 1) {
      ctx.fillStyle = "rgba(0,0,0,.5)";
      ctx.fillRect(p.x - 20, p.y + p.radius + 6, 40, 5);
      ctx.fillStyle = "#6ee7a0";
      ctx.fillRect(p.x - 19, p.y + p.radius + 7, 38 * p.stamina, 3);
    }
    ctx.restore();
  }

  function ring(ctx, x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, U.TAU);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function drawBallTrail(ctx, ball) {
    for (var i = 0; i < ball.trail.length; i++) {
      var t = i / ball.trail.length;
      ctx.beginPath();
      ctx.arc(ball.trail[i].x, ball.trail[i].y, ball.radius * t * 0.8, 0, U.TAU);
      ctx.fillStyle = "rgba(255,255,255," + (t * 0.18).toFixed(3) + ")";
      ctx.fill();
    }
  }

  function drawBall(ctx, ball) {
    ctx.beginPath();
    ctx.ellipse(ball.x, ball.y + ball.radius * 0.5, ball.radius * 0.9, ball.radius * 0.4, 0, 0, U.TAU);
    ctx.fillStyle = "rgba(0,0,0,.3)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius, 0, U.TAU);
    ctx.fillStyle = "#f7f9fb";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#9aa7b5";
    ctx.stroke();
    // 简单花纹
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius * 0.45, 0, U.TAU);
    ctx.fillStyle = "#2b3440";
    ctx.fill();
  }

  var PU_LETTER = {
    speedBoot: "速", powerShot: "力", magnet: "磁", freeze: "冻",
    ghost: "隐", shrinkBall: "缩", portal: "传", slowmo: "缓"
  };

  function drawPowerupItems(ctx, game) {
    if (!game.powerupsEnabled) return;
    var items = game.powerups.items;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var type = CFG.powerups.types[it.type];
      if (it.warn > 0) {
        // 警告圈 + 倒计时
        var k = 1 - it.warn / CFG.powerups.spawnWarnTime;
        ctx.beginPath();
        ctx.arc(it.x, it.y, 14 + k * 18, 0, U.TAU);
        ctx.strokeStyle = type.color;
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = type.color;
        ctx.font = "14px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(it.warn.toFixed(1), it.x, it.y - 24);
        continue;
      }
      var bob = Math.sin(game.time * 4 + i) * 3;
      ctx.beginPath();
      ctx.arc(it.x, it.y + bob, 16, 0, U.TAU);
      ctx.fillStyle = type.color;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.8)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#0b1220";
      ctx.font = "bold 15px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(PU_LETTER[it.type] || "?", it.x, it.y + bob + 1);
      ctx.textBaseline = "alphabetic";
    }
  }

  function drawPortals(ctx, game) {
    var portals = game.powerups.portals;
    for (var i = 0; i < portals.length; i++) {
      var po = portals[i];
      var pulse = 1 + Math.sin(game.time * 6) * 0.15;
      [[po.ax, po.ay, "#ff8df0"], [po.bx, po.by, "#8df0ff"]].forEach(function (pp) {
        ctx.beginPath();
        ctx.arc(pp[0], pp[1], CFG.powerups.portalPairRadius * pulse, 0, U.TAU);
        ctx.strokeStyle = pp[2];
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(pp[0], pp[1], CFG.powerups.portalPairRadius * 0.55 * pulse, 0, U.TAU);
        ctx.strokeStyle = "rgba(255,255,255,.5)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
    }
  }

  // ---------- HUD ----------
  function drawHUD(ctx, game) {
    var cx = CFG.canvas.width / 2;
    // 记分板
    ctx.fillStyle = "rgba(8,14,26,.75)";
    roundRectPath(ctx, cx - 130, 8, 260, 54, 12);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.font = "bold 30px sans-serif";
    ctx.fillStyle = CFG.teams.home.color;
    ctx.fillText(String(game.score[0]), cx - 60, 45);
    ctx.fillStyle = "#e8eef7";
    ctx.fillText(":", cx, 43);
    ctx.fillStyle = CFG.teams.away.color;
    ctx.fillText(String(game.score[1]), cx + 60, 45);
    // 时间
    var t = Math.max(0, game.timeLeft);
    var mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    ctx.font = "16px sans-serif";
    ctx.fillStyle = game.goldenGoal ? "#ffd75e" : "#9fb4d0";
    ctx.fillText((game.goldenGoal ? "金球 " : "") + mm + ":" + (ss < 10 ? "0" : "") + ss, cx, 78);

    // 激活效果（左上）
    var effects = [];
    if (game.powerupsEnabled) {
      if (game.powerups.magnetTimer > 0) effects.push(["磁铁", game.powerups.magnetTimer, "#b06cff"]);
      if (game.powerups.slowmoTimer > 0) effects.push(["子弹时间", game.powerups.slowmoTimer, "#fff27f"]);
      for (var i = 0; i < 2; i++) {
        var p = game.players[i];
        var nm = i === 0 ? "红" : "蓝";
        if (p.speedBootTimer > 0) effects.push([nm + "·加速", p.speedBootTimer, "#ffb347"]);
        if (p.freezeTimer > 0) effects.push([nm + "·冰冻", p.freezeTimer, "#7fd7ff"]);
        if (p.ghostTimer > 0) effects.push([nm + "·幽灵", p.ghostTimer, "#c9f7ff"]);
        if (p.powerShotCharges > 0) effects.push([nm + "·大力×" + p.powerShotCharges, 99, "#ff5e5e"]);
      }
      if (game.ball.shrinkTimer > 0) effects.push(["缩小球", game.ball.shrinkTimer, "#8dff8d"]);
    }
    ctx.textAlign = "left";
    ctx.font = "14px sans-serif";
    for (var e = 0; e < effects.length && e < 6; e++) {
      ctx.fillStyle = "rgba(8,14,26,.7)";
      roundRectPath(ctx, 12, 12 + e * 26, 150, 22, 6);
      ctx.fill();
      ctx.fillStyle = effects[e][2];
      ctx.fillText(effects[e][0] + " " + (effects[e][1] > 90 ? "" : effects[e][1].toFixed(1) + "s"), 20, 27 + e * 26);
    }
    ctx.textAlign = "left";
  }

  function drawCountdown(ctx, game) {
    var n = Math.ceil(game.countdown);
    if (n <= 0) return;
    ctx.textAlign = "center";
    ctx.font = "bold 110px sans-serif";
    ctx.fillStyle = "rgba(255,215,94,.95)";
    ctx.strokeStyle = "rgba(0,0,0,.6)";
    ctx.lineWidth = 8;
    ctx.strokeText(String(n), CFG.canvas.width / 2, CFG.canvas.height / 2 + 20);
    ctx.fillText(String(n), CFG.canvas.width / 2, CFG.canvas.height / 2 + 20);
  }

  function drawGoalBanner(ctx, game) {
    ctx.textAlign = "center";
    ctx.font = "bold 90px sans-serif";
    var color = game.lastGoalInfo && game.lastGoalInfo.team === 0
      ? CFG.teams.home.color : CFG.teams.away.color;
    ctx.fillStyle = color;
    ctx.strokeStyle = "rgba(0,0,0,.65)";
    ctx.lineWidth = 10;
    var cx = CFG.canvas.width / 2, cy = CFG.canvas.height / 2;
    ctx.strokeText("GOAL!", cx, cy);
    ctx.fillText("GOAL!", cx, cy);
    ctx.font = "24px sans-serif";
    ctx.fillStyle = "#ffd75e";
    var teamName = game.lastGoalInfo && game.lastGoalInfo.team === 0 ? CFG.teams.home.name : CFG.teams.away.name;
    ctx.strokeText(teamName + " 进球！", cx, cy + 46);
    ctx.fillText(teamName + " 进球！", cx, cy + 46);
  }

  function drawPause(ctx) {
    ctx.fillStyle = "rgba(5,9,18,.6)";
    ctx.fillRect(0, 0, CFG.canvas.width, CFG.canvas.height);
    ctx.textAlign = "center";
    ctx.font = "bold 60px sans-serif";
    ctx.fillStyle = "#ffd75e";
    ctx.fillText("已暂停", CFG.canvas.width / 2, CFG.canvas.height / 2 - 10);
    ctx.font = "20px sans-serif";
    ctx.fillStyle = "#9fb4d0";
    ctx.fillText("按 Esc / P 继续 · R 重开 · M 静音", CFG.canvas.width / 2, CFG.canvas.height / 2 + 34);
  }

  // ---------- 结算面板 ----------
  function fmtPct(v) { return (v * 100).toFixed(1) + "%"; }

  function funTitles(game) {
    var titles = [];
    var p0 = game.players[0], p1 = game.players[1];
    if (p0.stats.shots !== p1.stats.shots) {
      var shooter = p0.stats.shots > p1.stats.shots ? p0 : p1;
      titles.push((shooter.team === 0 ? "红队" : "蓝队") + "「远射王」 射门 ×" + Math.max(p0.stats.shots, p1.stats.shots));
    }
    if (p0.stats.tackles !== p1.stats.tackles) {
      var tackler = p0.stats.tackles > p1.stats.tackles ? p0 : p1;
      titles.push((tackler.team === 0 ? "红队" : "蓝队") + "「铲球王」 铲抢 ×" + Math.max(p0.stats.tackles, p1.stats.tackles));
    }
    if (p0.stats.pickups !== p1.stats.pickups) {
      var picker = p0.stats.pickups > p1.stats.pickups ? p0 : p1;
      titles.push((picker.team === 0 ? "红队" : "蓝队") + "「道具达人」 拾取 ×" + Math.max(p0.stats.pickups, p1.stats.pickups));
    }
    if (game.score[0] !== game.score[1]) {
      var loser = game.score[0] < game.score[1] ? 0 : 1;
      titles.push((loser === 0 ? "红队" : "蓝队") + "「门神」 虽败犹荣");
    } else {
      titles.push("双方「门神」 针锋相对");
    }
    return titles;
  }

  function showResult(game) {
    var r = els.result;
    r.innerHTML = "";
    var winner = game.score[0] > game.score[1] ? 0 : (game.score[1] > game.score[0] ? 1 : -1);
    r.appendChild(make("h1", null, winner === -1 ? "🤝 平局" : (winner === 0 ? "🏆 红队获胜！" : "🏆 蓝队获胜！")));
    r.appendChild(make("h2", null, "比分 " + game.score[0] + " : " + game.score[1] +
      (game.goldenGoal ? "（金球决胜）" : "")));

    var table = make("table", "stats-table");
    var totalPoss = game.stats.possession[0] + game.stats.possession[1];
    var p0p = totalPoss > 0 ? game.stats.possession[0] / totalPoss : 0.5;
    var rows = [
      ["", "红队", "蓝队"],
      ["进球", game.score[0], game.score[1]],
      ["射门", game.stats.shots[0], game.stats.shots[1]],
      ["控球率", fmtPct(p0p), fmtPct(1 - p0p)],
      ["铲抢", game.players[0].stats.tackles, game.players[1].stats.tackles],
      ["道具拾取", game.players[0].stats.pickups, game.players[1].stats.pickups]
    ];
    for (var i = 0; i < rows.length; i++) {
      var tr = document.createElement("tr");
      for (var j = 0; j < 3; j++) {
        var cell = document.createElement(i === 0 ? "th" : "td");
        cell.textContent = String(rows[i][j]);
        tr.appendChild(cell);
      }
      table.appendChild(tr);
    }
    r.appendChild(table);

    // 特殊进球横幅
    if (game.lastGoalInfo) {
      var gi = game.lastGoalInfo;
      var badges = [];
      if (gi.longShot) badges.push("🚀 远射破门（>400px）");
      if (gi.golden) badges.push("🥇 金球先生");
      if (gi.consecutive) badges.push("🔥 连续进球 ×" + gi.consecutive);
      if (badges.length) r.appendChild(make("div", "title-line", badges.join(" · ")));
    }

    var titles = funTitles(game);
    for (var t = 0; t < titles.length; t++) {
      r.appendChild(make("div", "title-line", "🎖 " + titles[t]));
    }

    var row = make("div", "row");
    row.style.justifyContent = "center"; row.style.marginTop = "16px";
    var again = make("button", "btn big", "再来一局 (R)");
    again.addEventListener("click", function () {
      r.classList.add("hidden");
      if (Soccer.Main && Soccer.Main.restart) Soccer.Main.restart();
    });
    var back = make("button", "btn", "返回菜单");
    back.addEventListener("click", function () {
      r.classList.add("hidden");
      if (Soccer.Main && Soccer.Main.backToMenu) Soccer.Main.backToMenu();
    });
    row.appendChild(again); row.appendChild(back);
    r.appendChild(row);
    r.classList.remove("hidden");
  }

  function hideResult() {
    if (els.result) els.result.classList.add("hidden");
  }

  Soccer.UI = Object.freeze({
    init: init,
    render: render,
    showMenu: showMenu,
    hideMenu: hideMenu,
    showResult: showResult,
    hideResult: hideResult,
    toast: toast,
    menuState: menuState
  });
})(typeof window !== "undefined" ? window : globalThis);
