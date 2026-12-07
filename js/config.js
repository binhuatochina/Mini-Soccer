// config.js —— 所有可调参数集中管理（物理/球员/球/规则/AI/道具/防卡死/键位），其余文件禁止裸数字
(function (global) {
  "use strict";
  var Soccer = global.Soccer || (global.Soccer = {});

  Soccer.CONFIG = Object.freeze({
    // ---------- 画布与逻辑分辨率 ----------
    canvas: Object.freeze({ width: 1280, height: 720, minScale: 0.5 }),

    // ---------- 场地几何（单位 px） ----------
    field: Object.freeze({
      left: 80, right: 1200, top: 60, bottom: 660,
      cornerRadius: 60,            // 四角四分之一圆弧导流面半径
      goalWidth: 180,              // 球门宽（y ∈ [270, 450]）
      goalDepth: 36,               // 浅门深度
      goalSlope: 20,               // 门内两侧梯形斜面宽度
      postRadius: 8,               // 圆形门柱半径
      goalLineX: 80,               // 球门线（与 left 相同）
      centerCircleRadius: 70,
      lineWidth: 3,
      // 球门 y 范围（由 goalWidth 与场地中线导出）
      get goalTop() { return (this.top + this.bottom) / 2 - this.goalWidth / 2; },   // 270
      get goalBottom() { return (this.top + this.bottom) / 2 + this.goalWidth / 2; } // 450
    }),

    // ---------- 球 ----------
    ball: Object.freeze({
      radius: 14,
      dampingPerSecond: 0.55,      // 指数阻尼：每秒速度乘以 0.55（physics.integrate 支持该字段；
                                   // 注意：当前刻意未接线到球实体——零阻尼是调校后的手感，
                                   // AI 射门/进球依赖球保能，实测 0.55 会让 AI 完全丧失进攻）
      maxSpeed: 900,
      wallRestitution: 0.75,
      postRestitution: 0.6,
      kickMinSpeed: 180,           // 任何接触的最小出射速度（防贴球/停球）
      kickTransfer: 1.3,           // 出射速度 = 球员法向速度分量 × 1.3（与最小值取大）
      trailLength: 14
    }),

    // ---------- 球员 ----------
    player: Object.freeze({
      radius: 22,
      accel: 2600,
      maxSpeed: 300,
      sprintMaxSpeed: 430,
      damping: 6,                  // 线性阻尼系数（1/s）
      // 动作键 A：蓄力射门 / 铲抢
      chargeMinTime: 0.15,
      chargeMaxTime: 0.9,
      shotMinSpeed: 450,
      shotMaxSpeed: 900,
      shotAimToleranceDeg: 15,     // 射门方向 ±15° 手动修正
      shotCooldown: 0.25,          // 射门后该时间内不能再给球加速
      tackleDuration: 0.25,        // 铲抢冲刺时长
      tackleCooldown: 1.0,
      tackleSpeedBoost: 1.6,       // 铲抢冲刺速度 = maxSpeed × 该系数
      // 动作键 B：冲刺
      staminaDrainTime: 1.2,       // 体力耗尽时间
      staminaRefillTime: 2.0,      // 体力回满时间
      // 其它
      pushSeparation: 10,          // 两球员互顶强制分离距离
      ghostDuration: 5             // 幽灵道具时长（穿过对方球员）
    }),

    // ---------- 比赛规则 ----------
    match: Object.freeze({
      durations: [120, 180, 300],  // 可选时长（秒）
      defaultDurationIndex: 1,     // 默认 3 分钟
      goldenGoalTime: 30,
      goalCelebrationTime: 2.0,    // 进球庆祝总时长
      goalSlowmoTime: 0.6,         // 进球慢动作时长
      goalSlowmoScale: 0.35,       // 慢动作时间缩放
      kickoffCountdown: 3,         // 开球倒计时秒数
      nonPlayingStateTimeout: 5,   // 任何非 PLAYING 状态超过该秒数强制恢复
      watchdogSampleInterval: 0.25,// watchdog 采样间隔
      watchdogWindow: 4.0,         // watchdog 判定窗口
      watchdogBBoxDiag: 40,        // 窗口内包围盒对角线阈值
      watchdogGrace: 3.0,          // 进入 PLAYING 后该秒数内不做 watchdog 判定（给开球方触球时间，防止重置后立即再触发）
      watchdogMinSpan: 3.5,        // watchdog 判定所需的最小样本时间跨度（必须小于 window，否则永不可满足）
      longScorelessTime: 10,       // 连续无进球秒数 → 提高道具刷新概率
      statsBallTouchWindow: 0.5    // 控球统计：最后一次触球归属窗口
    }),

    // ---------- 物理 ----------
    physics: Object.freeze({
      dt: 1 / 60,
      maxStepsPerFrame: 5,
      substepRefFactor: 0.5,       // 子步判据：v·dt > 0.5·r 时拆分
      maxSubsteps: 10,
      playerBallFriction: 0        // 预留：接触摩擦（当前为 0，保证不粘球）
    }),

    // ---------- 键位（event.code，与键盘布局无关；每动作两组键防鬼键） ----------
    controls: Object.freeze({
      p1: Object.freeze({
        up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD",
        actionA: ["KeyF", "Space"],        // 射门/铲抢
        actionB: ["KeyG", "ShiftLeft"]     // 冲刺
      }),
      p2: Object.freeze({
        up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
        actionA: ["KeyK", "Enter"],
        actionB: ["KeyL", "ShiftRight"]
      }),
      pause: ["Escape", "KeyP"],
      restart: ["KeyR"],
      mute: ["KeyM"],
      debug: ["F3"],
      // 需要 preventDefault 的按键（防页面滚动等）
      preventDefault: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Enter", "Tab", "F3"]
    }),

    // ---------- AI（人机对战） ----------
    ai: Object.freeze({
      thinkIntervalRange: [0.1, 0.3],  // 决策间隔范围（按难度取值）
      levels: Object.freeze({
        easy: Object.freeze({
          name: "轻松", speedMul: 0.82, reactionDelay: 0.45, predictError: 90,
          shotPower: 0.55, tackleChance: 0.15, defendDepth: 0.30, thinkInterval: 0.30,
          sprintChance: 0.15
        }),
        normal: Object.freeze({
          name: "普通", speedMul: 0.95, reactionDelay: 0.22, predictError: 45,
          shotPower: 0.75, tackleChance: 0.4, defendDepth: 0.35, thinkInterval: 0.2,
          sprintChance: 0.35
        }),
        hard: Object.freeze({
          name: "困难", speedMul: 1.0, reactionDelay: 0.08, predictError: 15,
          shotPower: 1.0, tackleChance: 0.75, defendDepth: 0.42, thinkInterval: 0.1,
          sprintChance: 0.6
        })
      }),
      shootRange: 420,             // 射门距离阈值
      shootMinAngleDeg: 25,        // 射门夹角阈值（球-球员-球门 方向夹角）
      lateralDetourTime: 0.4,      // 绕行时长
      noProgressTime: 1.0,         // 多久没有明显靠近球 → 绕行
      noProgressDist: 24,          // “明显靠近”的位移阈值
      kickoffEngageTime: 2.5       // 开球后该秒数内作为开球方主动冲球完成开球
    }),

    // ---------- 道具 ----------
    powerups: Object.freeze({
      enabledDefault: true,
      spawnIntervalRange: [25, 35], // 刷新间隔（秒）
      maxActive: 2,
      spawnWarnTime: 1.0,           // 刷新提示圈时长
      lifetime: 12,                 // 道具未被拾取的存活时间
      pickupRadius: 26,             // 拾取判定半径（相对球心）
      avoidCornerDist: 130,         // 刷新位置避角
      avoidGoalDist: 150,           // 刷新位置避门
      margin: 90,                   // 距墙最小距离
      effectDurationScale: 1.0,
      types: Object.freeze({
        speedBoot:  { name: "加速靴", duration: 8,  color: "#ffb347" },
        powerShot:  { name: "大力球", duration: 12, color: "#ff5e5e" },
        magnet:     { name: "磁铁",   duration: 6,  color: "#b06cff" },
        freeze:     { name: "冰冻",   duration: 1.5, color: "#7fd7ff" },
        ghost:      { name: "幽灵",   duration: 5,  color: "#c9f7ff" },
        shrinkBall: { name: "缩小球", duration: 6,  color: "#8dff8d" },
        portal:     { name: "传送门", duration: 10, color: "#ff8df0" },
        slowmo:     { name: "子弹时间", duration: 3, color: "#fff27f" }
      }),
      magnetForce: 520,             // 磁铁引力加速度
      magnetRange: 260,
      portalPairRadius: 26,         // 传送门半径
      bulletTimeScale: 0.45
    }),

    // ---------- 防卡死（stuck）阈值 ----------
    stuck: Object.freeze({
      enabled: true,
      nudgeSpeed: 260,              // nudge 速度
      nudgeAngleJitterDeg: 25,      // nudge 方向随机角
      nudgePushDist: 20,            // nudge 时把对方球员推开的距离
      cooldown: 1.0,                // 每类检测器触发冷却
      squeeze: Object.freeze({ extraDist: 2, minPlayers: 2, maxBallSpeed: 60, holdTime: 0.5, pushDist: 26 }),
      corner:  Object.freeze({ holdTime: 0.8 }),
      still:   Object.freeze({ maxBallSpeed: 12, holdTime: 0.7 }),
      wallSlide: Object.freeze({ wallDist: 2, maxAngleDeg: 10, maxBallSpeed: 80, holdTime: 0.5, minNormalSpeed: 140 }),
      jitter:  Object.freeze({ window: 1.0, minFlips: 6, maxBBoxDiag: 60 }),
      postTrap: Object.freeze({ maxBallSpeed: 60, holdTime: 0.4 }),
      playerStuck: Object.freeze({ window: 0.6, minDisplacement: 6, pushTime: 0.2, aiEscapeTime: 0.3 }),
      // 硬兜底 watchdog 参数引用 match 模块（采样间隔/窗口/对角线阈值在 CONFIG.match）
      enabledDetectors: ["squeeze", "corner", "still", "wallSlide", "jitter", "postTrap", "playerStuck"]
    }),

    // ---------- 音效 ----------
    audio: Object.freeze({
      masterVolume: 0.5,
      mutedDefault: false
    }),

    // ---------- 视觉效果 ----------
    effects: Object.freeze({
      shakeOnGoal: 14,
      shakeOnHardShot: 6,
      shakeDecay: 6,                // 震屏衰减（1/s）
      goalParticleCount: 90,
      wallSparkCount: 10,
      tackleDustCount: 14,
      pickupRingCount: 26,
      particleLifeRange: [0.4, 1.1],
      maxParticles: 600
    }),

    // ---------- 队伍 ----------
    teams: Object.freeze({
      home: { name: "红队", color: "#e5484d", color2: "#ff8787", kickoffSide: "left" },
      away: { name: "蓝队", color: "#3f7fe0", color2: "#8ab6ff", kickoffSide: "right" }
    }),

    // ---------- 调试 ----------
    debug: Object.freeze({
      autoSelfTest: true,           // 页面加载后自动跑 selfTest
      fuzzDefaultSeconds: 60
    })
  });

  // 可注入随机数发生器（默认 Math.random；测试可替换为种子随机以便复现）
  Soccer.rng = Math.random;
})(typeof window !== "undefined" ? window : globalThis);
