// input.js —— 键盘输入状态（event.code，与布局无关）；失焦/页面隐藏清空按键；支持手柄；提供可替换的输入源接口
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG;

  var Input = {
    held: Object.create(null),        // 当前按住的 code 集合
    prevHeld: Object.create(null),    // 上一帧的 code 集合（用于边沿检测）
    justPressed: Object.create(null), // 本帧新按下的 code
    enabled: true,
    _attached: false,
    _overrides: [null, null],         // 可替换的输入源（调试/模糊测试用）
    _gamepadPrev: [Object.create(null), Object.create(null)]
  };

  function isHeld(code) { return !!Input.held[code]; }
  function anyHeld(codes) {
    for (var i = 0; i < codes.length; i++) if (Input.held[codes[i]]) return true;
    return false;
  }
  function wasPressed(code) { return !!Input.justPressed[code]; }

  function attach() {
    if (Input._attached || typeof window === "undefined" || !window.addEventListener) return;
    Input._attached = true;
    var pd = CFG.controls.preventDefault;
    window.addEventListener("keydown", function (ev) {
      if (pd.indexOf(ev.code) >= 0) ev.preventDefault();
      if (!ev.repeat) Input.held[ev.code] = true;
      else Input.held[ev.code] = true; // repeat 保持按住语义
    });
    window.addEventListener("keyup", function (ev) {
      if (pd.indexOf(ev.code) >= 0) ev.preventDefault();
      Input.held[ev.code] = false;
    });
    // 失焦 / 页面隐藏 → 清空所有按键，防止“按键粘滞”
    function clearAll() {
      Input.held = Object.create(null);
      Input.prevHeld = Object.create(null);
      Input.justPressed = Object.create(null);
    }
    window.addEventListener("blur", clearAll);
    if (document && document.addEventListener) {
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) clearAll();
      });
    }
  }

  // 手柄轮询（可选加分项）：pad0 → P1，pad1 → P2
  function pollGamepads(out) {
    if (typeof navigator === "undefined" || !navigator.getGamepads) return;
    var pads;
    try { pads = navigator.getGamepads(); } catch (e) { return; }
    if (!pads) return;
    for (var pi = 0; pi < 2 && pi < pads.length; pi++) {
      var pad = pads[pi];
      if (!pad || !pad.connected) continue;
      var prev = Input._gamepadPrev[pi];
      var ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      if (Math.abs(ax) < 0.25) ax = 0;
      if (Math.abs(ay) < 0.25) ay = 0;
      out[pi].padX = ax; out[pi].padY = ay;
      var bA = !!(pad.buttons[0] && pad.buttons[0].pressed);
      var bB = !!(pad.buttons[2] && pad.buttons[2].pressed);
      out[pi].padA = bA; out[pi].padB = bB;
      out[pi].padAPressed = bA && !prev.a;
      out[pi].padBPressed = bB && !prev.b;
      prev.a = bA; prev.b = bB;
    }
  }

  var _padOut = [
    { padX: 0, padY: 0, padA: false, padB: false, padAPressed: false, padBPressed: false },
    { padX: 0, padY: 0, padA: false, padB: false, padAPressed: false, padBPressed: false }
  ];

  // 每帧调用一次：快照 prev、生成 justPressed、轮询手柄
  function beginFrame() {
    if (!Input._attached) attach();
    Input.justPressed = Object.create(null);
    for (var code in Input.held) {
      if (Input.held[code] && !Input.prevHeld[code]) Input.justPressed[code] = true;
    }
    for (var pi = 0; pi < 2; pi++) {
      _padOut[pi] = { padX: 0, padY: 0, padA: false, padB: false, padAPressed: false, padBPressed: false };
    }
    pollGamepads(_padOut);
  }

  // 每帧末尾调用：prevHeld ← held
  function endFrame() {
    Input.prevHeld = Object.create(null);
    for (var code in Input.held) Input.prevHeld[code] = Input.held[code];
  }

  function clear() {
    Input.held = Object.create(null);
    Input.prevHeld = Object.create(null);
    Input.justPressed = Object.create(null);
  }

  // 构造某玩家的输入快照 {moveX, moveY, aHeld, aPressed, aReleased, bHeld}
  function getPlayerInput(pid) {
    if (Input._overrides[pid]) return Input._overrides[pid]();
    var c = pid === 0 ? CFG.controls.p1 : CFG.controls.p2;
    var pad = _padOut[pid];
    var mx = 0, my = 0;
    if (isHeld(c.left)) mx -= 1;
    if (isHeld(c.right)) mx += 1;
    if (isHeld(c.up)) my -= 1;
    if (isHeld(c.down)) my += 1;
    if (pad && (pad.padX || pad.padY)) { mx = pad.padX; my = pad.padY; }
    var aHeld = anyHeld(c.actionA) || !!(pad && pad.padA);
    var bHeld = anyHeld(c.actionB) || !!(pad && pad.padB);
    var aPressed = anyCodePressed(c.actionA) || !!(pad && pad.padAPressed);
    var aReleased = !aHeld && wasReleasedAction(c.actionA);
    return { moveX: mx, moveY: my, aHeld: aHeld, aPressed: aPressed, aReleased: aReleased, bHeld: bHeld };
  }

  function anyCodePressed(codes) {
    for (var i = 0; i < codes.length; i++) if (Input.justPressed[codes[i]]) return true;
    return false;
  }
  function wasReleasedAction(codes) {
    // 上一帧按住（任一 code）、当前帧全部松开
    var was = false, now = false;
    for (var i = 0; i < codes.length; i++) {
      if (Input.prevHeld[codes[i]]) was = true;
      if (Input.held[codes[i]]) now = true;
    }
    return was && !now;
  }

  // 全局快捷键边沿（pause/restart/mute/debug）
  function globalPressed(action) {
    var codes = CFG.controls[action];
    for (var i = 0; i < codes.length; i++) if (Input.justPressed[codes[i]]) return true;
    return false;
  }

  // 调试/模糊测试注入自定义输入源
  function overrideSource(pid, fn) { Input._overrides[pid] = fn; }
  function clearOverrides() { Input._overrides = [null, null]; }

  Input.init = attach;
  Input.beginFrame = beginFrame;
  Input.endFrame = endFrame;
  Input.clear = clear;
  Input.getPlayerInput = getPlayerInput;
  Input.globalPressed = globalPressed;
  Input.wasPressed = wasPressed;
  Input.overrideSource = overrideSource;
  Input.clearOverrides = clearOverrides;
  Input.isHeld = isHeld;

  Soccer.Input = Input;
})(typeof window !== "undefined" ? window : globalThis);
