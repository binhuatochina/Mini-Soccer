// main.js —— 入口引导：Canvas/DPR 适配、rAF+累加器固定步长主循环、全局按键、菜单接线
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG, U = Soccer.util;

  var canvas, ctx;
  var game = null;
  var lastTime = 0;
  var accumulator = 0;
  var running = false;
  var audioUnlocked = false;

  // ---------- 尺寸适配（逻辑 1280×720，devicePixelRatio 缩放，最小 640×360） ----------
  function resize() {
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    canvas.width = CFG.canvas.width * dpr;
    canvas.height = CFG.canvas.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // CSS 等比缩放适配窗口
    var scale = Math.min(global.innerWidth / CFG.canvas.width, global.innerHeight / CFG.canvas.height);
    scale = Math.max(scale, CFG.canvas.minScale);
    var minW = 640 / CFG.canvas.width; // 最小可视比例 0.5
    if (scale < minW) scale = minW;
    canvas.style.width = Math.floor(CFG.canvas.width * scale) + "px";
    canvas.style.height = Math.floor(CFG.canvas.height * scale) + "px";
  }

  // ---------- 全局按键（每帧检测一次边沿） ----------
  function handleGlobalKeys() {
    if (Soccer.Input.globalPressed("pause")) {
      if (game.state !== "MENU" && game.state !== "RESULT") {
        Soccer.Match.togglePause(game);
      }
    }
    if (Soccer.Input.globalPressed("restart")) {
      if (game.state !== "MENU") restart();
    }
    if (Soccer.Input.globalPressed("mute")) {
      var m = Soccer.Audio.toggleMute();
      Soccer.UI.toast(m ? "🔇 已静音" : "🔊 声音开启");
    }
    if (Soccer.Input.globalPressed("debug")) {
      Soccer.debug.toggleOverlay();
    }
  }

  // ---------- 主循环：rAF + 累加器，固定 dt=1/60，最多 5 步追赶 ----------
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (!lastTime) lastTime = now;
    var elapsed = (now - lastTime) / 1000;
    lastTime = now;
    if (elapsed > 0.25) elapsed = 0.25; // 后台回来不追太多
    accumulator += elapsed;

    var dt = CFG.physics.dt;
    var steps = 0;
    Soccer.Input.beginFrame();
    handleGlobalKeys();
    while (accumulator >= dt && steps < CFG.physics.maxStepsPerFrame) {
      Soccer.Match.update(game, dt);
      accumulator -= dt;
      steps++;
    }
    if (steps >= CFG.physics.maxStepsPerFrame) accumulator = 0; // 丢弃积压
    Soccer.Input.endFrame();

    // 状态回调：结算面板
    if (game.state === "RESULT" && !resultShown) {
      resultShown = true;
      Soccer.UI.showResult(game);
    }
    if (game.state !== "RESULT") resultShown = false;

    // 渲染
    Soccer.UI.render(ctx, game);
    Soccer.debug.drawOverlay(ctx, game);
  }
  var resultShown = false;

  // ---------- 启动比赛 ----------
  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    Soccer.Audio.init();
    Soccer.Audio.resume();
  }

  function startFromMenu(menuState) {
    unlockAudio();
    Soccer.UI.hideMenu();
    Soccer.UI.hideResult();
    Soccer.Match.startMatch(game, {
      mode: menuState.mode,
      aiLevel: menuState.aiLevel,
      duration: CFG.match.durations[menuState.durationIndex],
      powerups: menuState.powerups
    });
  }

  function restart() {
    unlockAudio();
    Soccer.UI.hideResult();
    var ms = Soccer.UI.menuState;
    Soccer.Match.startMatch(game, {
      mode: game.mode,
      aiLevel: game.aiLevel,
      duration: game.duration,
      powerups: game.powerupsEnabled
    });
  }

  function backToMenu() {
    Soccer.UI.hideResult();
    game.state = "MENU";
    Soccer.Match.setState(game, "MENU");
    Soccer.UI.showMenu();
  }

  // ---------- 引导 ----------
  function boot() {
    canvas = document.getElementById("game");
    ctx = canvas.getContext("2d");

    Soccer.Input.init();
    Soccer.UI.init();

    game = Soccer.Match.createGame({ mode: "pvp" });
    // MENU 状态下也把球员/球摆好，供背景渲染
    Soccer.Match.setupKickoff(game, 0);
    game.state = "MENU";
    game.onStateChange = function (g, next) {
      // 逻辑层 → UI 的少量桥接（横幅提示）
      if (next === "GOAL" && g.lastGoalInfo) {
        var gi = g.lastGoalInfo;
        var badges = [];
        if (gi.longShot) badges.push("远射破门！");
        if (gi.golden) badges.push("金球！");
        if (gi.consecutive) badges.push("连续进球 ×" + gi.consecutive);
        if (badges.length) Soccer.UI.toast(badges.join(" · "));
      }
    };

    resize();
    global.addEventListener("resize", resize);

    // 首次交互解锁音频（浏览器策略）
    ["pointerdown", "keydown"].forEach(function (evt) {
      global.addEventListener(evt, unlockAudio, { once: false });
    });

    // ?debug=1 → 调试面板 + 自动自检
    var params = new URLSearchParams(global.location.search);
    if (params.get("debug") === "1" || params.get("debug") === "true") {
      Soccer.debug.toggleOverlay();
      if (CFG.debug.autoSelfTest) {
        var r = Soccer.debug.selfTest();
        console.log("[selfTest]", r.passed + "/" + r.total, r.allPass ? "PASS" : "FAIL");
        if (!r.allPass) Soccer.UI.toast("⚠ 自检未全部通过，按 F3 查看");
      }
    }

    Soccer.UI.showMenu();
    running = true;
    requestAnimationFrame(frame);
  }

  Soccer.Main = Object.freeze({
    startFromMenu: startFromMenu,
    restart: restart,
    backToMenu: backToMenu,
    getGame: function () { return game; },
    boot: boot
  });

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
