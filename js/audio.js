// audio.js —— WebAudio 合成音效（无任何外部资源）；Node 环境下自动静默
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});
  var CFG = Soccer.CONFIG;

  var ctx = null;
  var master = null;
  var muted = CFG.audio.mutedDefault;

  function hasWebAudio() {
    return typeof global.AudioContext !== "undefined" || typeof global.webkitAudioContext !== "undefined";
  }

  function init() {
    if (ctx || !hasWebAudio()) return;
    try {
      var AC = global.AudioContext || global.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : CFG.audio.masterVolume;
      master.connect(ctx.destination);
    } catch (e) { ctx = null; }
  }

  function resume() {
    if (ctx && ctx.state === "suspended") { try { ctx.resume(); } catch (e) {} }
  }

  function setMuted(m) {
    muted = m;
    if (master) master.gain.value = m ? 0 : CFG.audio.masterVolume;
  }
  function toggleMute() { setMuted(!muted); return muted; }
  function isMuted() { return muted; }

  // 基础发声：振荡器 + 音量包络
  function tone(freq, dur, type, vol, slideTo) {
    if (!ctx || muted) return;
    try {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, ctx.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), ctx.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.3, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      o.connect(g); g.connect(master);
      o.start(); o.stop(ctx.currentTime + dur + 0.02);
    } catch (e) {}
  }

  // 噪声爆（撞墙/铲抢）
  function noise(dur, vol, filterFreq) {
    if (!ctx || muted) return;
    try {
      var len = Math.floor(ctx.sampleRate * dur);
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = ctx.createBufferSource();
      src.buffer = buf;
      var f = ctx.createBiquadFilter();
      f.type = "lowpass"; f.frequency.value = filterFreq || 800;
      var g = ctx.createGain();
      g.gain.value = vol || 0.3;
      src.connect(f); f.connect(g); g.connect(master);
      src.start();
    } catch (e) {}
  }

  var players = {
    kick:    function () { tone(180, 0.08, "square", 0.25, 90); },
    wall:    function () { noise(0.06, 0.2, 600); },
    post:    function () { tone(880, 0.25, "triangle", 0.3, 440); },
    whistle: function () { tone(2200, 0.35, "square", 0.12, 2100); tone(2600, 0.35, "square", 0.08, 2500); },
    goal:    function () {
      tone(523, 0.15, "square", 0.2); 
      setTimeout(function(){ tone(659, 0.15, "square", 0.2); }, 120);
      setTimeout(function(){ tone(784, 0.3, "square", 0.22); }, 240);
    },
    pickup:  function () { tone(660, 0.12, "sine", 0.25, 1320); },
    tick:    function () { tone(1000, 0.05, "square", 0.12); },
    charge:  function () { tone(300, 0.1, "sawtooth", 0.06, 500); }
  };

  function play(name) {
    if (!ctx) return;
    var fn = players[name];
    if (fn) fn();
  }

  Soccer.Audio = Object.freeze({
    init: init, resume: resume, play: play,
    setMuted: setMuted, toggleMute: toggleMute, isMuted: isMuted
  });
})(typeof window !== "undefined" ? window : globalThis);
