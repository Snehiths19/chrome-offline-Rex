// Unit tests: rendering. The scene: sky, day/night, hills, clouds, stars, ground, the dino and the HUD and screens.
// Loaded by tests/unit.test.js (Node) and tests/test-runner.html (browser)
// after tests/harness.js; see tests/unit/files.js for the list and order.

beginTestFile('rendering');

describe('Clouds', () => {
  it('should initialise 3 clouds with x, y, speed', () => {
    resetGame();
    assertEquals(game.clouds.length, 3, 'Should have 3 clouds after resetGame');
    game.clouds.forEach((c, i) => {
      assert(typeof c.x === 'number', `Cloud ${i} missing x`);
      assert(c.y >= 10 && c.y <= 50, `Cloud ${i} y=${c.y} should be 10–50`);
      assert(c.speed > 0, `Cloud ${i} speed should be positive`);
    });
  });

  it('should move clouds left each frame via updateClouds', () => {
    resetGame();
    game.clouds[0].x = 300;
    updateClouds();
    assert(
      game.clouds[0].x < 300,
      `Cloud x (${game.clouds[0].x}) should be < 300 after updateClouds`
    );
  });

  it('respawns a cloud past the right edge when it exits the left', () => {
    initClouds();
    game.clouds[0].x = -(GAME_CONFIG.CLOUD_WIDTH + 1);
    updateClouds();
    assert(
      game.clouds[0].x >= GAME_CONFIG.CANVAS_W,
      `Cloud should respawn at or past CANVAS_W (got ${game.clouds[0].x})`
    );
    assert(
      game.clouds[0].x <= GAME_CONFIG.CANVAS_W + GAME_CONFIG.CLOUD_RESPAWN_OFFSET,
      `Cloud respawn x (${game.clouds[0].x}) should not exceed CANVAS_W + CLOUD_RESPAWN_OFFSET`
    );
  });
});

describe('Day/Night Cycle', () => {
  // Classic keeps the white sky; Updated and Daily start on the palette's.
  function skyIn(mode, score) {
    const origMode = game.mode;
    game.mode = mode;
    try {
      return getBackgroundColor(score);
    } finally {
      game.mode = origMode;
    }
  }

  it('should return the day sky at score 0', () => {
    assertEquals(skyIn(MODES.CLASSIC, 0), '#ffffff', 'Classic starts on white');
    assertEquals(skyIn(MODES.UPDATED, 0), PALETTES.desert.sky, 'Updated starts on its palette');
    assertEquals(skyIn(MODES.DAILY, 0), PALETTES.desert.sky, 'Daily shares the Updated sky');
  });

  it('should return #1a1a2e at score 400', () => {
    for (const mode of [MODES.CLASSIC, MODES.UPDATED, MODES.DAILY]) {
      assertEquals(skyIn(mode, scoreAtLight(400, mode)), '#1a1a2e', mode + ' is full night');
    }
  });

  it('should return the correct interpolated color at score 350', () => {
    assertEquals(
      skyIn(MODES.CLASSIC, 350),
      '#8d8d97',
      'Score 350 (t=0.5) should produce midpoint color #8d8d97'
    );
    assertEquals(
      skyIn(MODES.UPDATED, scoreAtLight(350, MODES.UPDATED)),
      '#8c898c',
      'Updated is halfway from its sky to night'
    );
  });

  it('returns the day sky at DAY_NIGHT_START (score 300, t=0 boundary)', () => {
    assertEquals(
      skyIn(MODES.CLASSIC, 300),
      '#ffffff',
      'Score 300 is the first frame of the interpolation window — t=0 still produces white'
    );
    assertEquals(
      skyIn(MODES.UPDATED, scoreAtLight(300, MODES.UPDATED)),
      PALETTES.desert.sky,
      'Updated has not left its day sky'
    );
  });

  it('should initialise stars once at score 400 and not re-init on second call', () => {
    resetGame();
    assert(!game.starsInitialised, 'starsInitialised should be false after reset');
    assertEquals(game.stars.length, 0, 'stars should be empty after reset');

    game.score = scoreAtLight(400);
    game.state = STATE.RUNNING;
    game.graceFrames = 0;
    gameLoop();
    cancelAnimationFrame(game.animationFrameId);
    assertEquals(game.stars.length, 12, 'Should have 12 stars after first gameLoop at score 400');
    assert(game.starsInitialised, 'starsInitialised should be true');

    gameLoop();
    cancelAnimationFrame(game.animationFrameId);
    assertEquals(game.stars.length, 12, 'Stars should not be re-initialised on second call');
  });

  function runRunningFrames(n) {
    for (let i = 0; i < n; i++) {
      gameLoop();
      cancelAnimationFrame(game.animationFrameId);
    }
  }

  // A night run that has not yet spawned, so the fade window cannot die to a cactus.
  function enterNightRun() {
    resetGame();
    if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
    game.state = STATE.RUNNING;
    game.graceFrames = 0;
    game.obstacles.length = 0;
    game.lastObstacleX = GAME_CONFIG.CANVAS_W;
  }

  function starPaintAlphas() {
    const alphas = [];
    const orig = ctx.fillRect;
    ctx.fillRect = function (x, y, w, h) {
      if (w === GAME_CONFIG.STAR_SIZE && h === GAME_CONFIG.STAR_SIZE) alphas.push(ctx.globalAlpha);
      return orig.call(this, x, y, w, h);
    };
    try {
      // A browser frame starts at alpha 1 (restore() undoes the last draw);
      // the Node stub's restore() is a no-op, so start there explicitly.
      ctx.globalAlpha = 1;
      drawBackground();
    } finally {
      ctx.fillRect = orig;
    }
    return alphas;
  }

  it('does not start the star fade before night is full', () => {
    resetGame();
    if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
    game.state = STATE.RUNNING;
    game.graceFrames = 0;
    runRunningFrames(1);
    assert(
      game.score < GAME_CONFIG.DAY_NIGHT_END,
      'one frame from 399 must still be day-side of night'
    );
    assert(!game.starsInitialised, 'stars wait until night is full');
    assertEquals(game.starFadeFrames, 0, 'the fade clock stays at 0 before night');
    assertEquals(starPaintAlphas().length, 0, 'no star pixels before night');
  });

  it('fades Updated stars in over the shorter beat, then holds the quiet peak', () => {
    const origMode = game.mode;
    try {
      game.mode = MODES.UPDATED;
      enterNightRun();
      const total = GAME_CONFIG.UPDATED_STAR_FADE_FRAMES;
      const half = total / 2;
      const peak = GAME_CONFIG.NIGHT_STAR_ALPHA;
      assertEquals(total, 24, 'Updated night settles in about 0.4 s');
      assert(total < GAME_CONFIG.STAR_FADE_FRAMES, 'the brightening ramp is shorter than Classic');
      runRunningFrames(1);
      assertEquals(game.state, STATE.RUNNING, 'the fade window should still be a live run');
      assert(game.starsInitialised, 'night initialises the star field');
      assertEquals(game.stars.length, GAME_CONFIG.STAR_COUNT, 'the field is the usual 12 stars');
      assertEquals(game.starFadeFrames, 1, 'the first night frame is the first fade step');
      assert(
        Math.abs(starFadeAlpha() - 1 / total) < 1e-9,
        `first-frame ramp should be 1/${total}, got ${starFadeAlpha()}`
      );
      let alphas = starPaintAlphas();
      assertEquals(alphas.length, GAME_CONFIG.STAR_COUNT, 'every star paints during the fade');
      assert(
        alphas.every((a) => Math.abs(a - peak / total) < 1e-9),
        'every star shares the quiet fade alpha'
      );
      assertEquals(ctx.globalAlpha, 1, 'the fade must not leave the obstacle lane dimmed');

      runRunningFrames(half - 1);
      assertEquals(game.starFadeFrames, half, 'the fade advances one step per running frame');
      assert(
        Math.abs(starFadeAlpha() - 0.5) < 1e-9,
        `halfway through the beat the ramp should be half, got ${starFadeAlpha()}`
      );

      runRunningFrames(total - game.starFadeFrames);
      assertEquals(game.starFadeFrames, total, 'the fade reaches the configured length');
      assertEquals(starFadeAlpha(), 1, 'the fade ramp finishes');
      alphas = starPaintAlphas();
      assert(
        alphas.every((a) => Math.abs(a - peak) < 1e-9),
        'full night holds the quiet Updated peak'
      );

      const positions = game.stars.map((s) => s.x + ',' + s.y).join('|');
      runRunningFrames(3);
      assertEquals(game.starFadeFrames, total, 'the fade holds at full instead of restarting');
      assertEquals(
        game.stars.length,
        GAME_CONFIG.STAR_COUNT,
        'stars are not re-seeded after the fade'
      );
      assertEquals(
        game.stars.map((s) => s.x + ',' + s.y).join('|'),
        positions,
        'star positions stay put while they fade'
      );
      assertEquals(game.state, STATE.RUNNING, 'a short night fade must not itself end the run');
    } finally {
      game.mode = origMode;
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    }
  });

  it('still fades stars in Classic — night sky stays, only the pop is softened', () => {
    const origMode = game.mode;
    try {
      game.mode = MODES.CLASSIC;
      enterNightRun();
      runRunningFrames(1);
      assertEquals(
        getBackgroundColor(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END)),
        '#1a1a2e',
        'Classic keeps the full night sky'
      );
      assert(game.starsInitialised, 'Classic keeps the night stars');
      assertEquals(game.stars.length, GAME_CONFIG.STAR_COUNT);
      assertEquals(
        game.starFadeFrames,
        1,
        'Classic still starts the fade on the first night frame'
      );
      assert(
        Math.abs(starFadeAlpha() - 1 / GAME_CONFIG.STAR_FADE_FRAMES) < 1e-9,
        'Classic still steps through the original 48-frame fade'
      );
      runRunningFrames(GAME_CONFIG.UPDATED_STAR_FADE_FRAMES - 1);
      assertEquals(
        game.starFadeFrames,
        GAME_CONFIG.UPDATED_STAR_FADE_FRAMES,
        'Classic keeps counting after Updated would have settled'
      );
      assert(
        Math.abs(
          starFadeAlpha() - GAME_CONFIG.UPDATED_STAR_FADE_FRAMES / GAME_CONFIG.STAR_FADE_FRAMES
        ) < 1e-9,
        'when Updated has settled, Classic is only halfway to full white'
      );
      assert(starPaintAlpha() < 1, 'Classic has not reached full white on the shorter clock');
    } finally {
      game.mode = origMode;
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    }
  });

  it('reduced motion still skips star init when night arrives', () => {
    try {
      setReducedMotion(true);
      enterNightRun();
      runRunningFrames(GAME_CONFIG.STAR_FADE_FRAMES);
      assert(!game.starsInitialised, 'reduced motion does not initialise stars');
      assertEquals(game.stars.length, 0, 'reduced motion leaves the star list empty');
      assertEquals(game.starFadeFrames, 0, 'reduced motion does not run the fade clock');
      assertEquals(starPaintAlphas().length, 0, 'reduced motion does not paint stars');
      assertEquals(
        getBackgroundColor(game.score),
        '#1a1a2e',
        'reduced motion still snaps to the night sky at DAY_NIGHT_END'
      );
    } finally {
      setReducedMotion(false);
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    }
  });

  it('resetGame clears the star field and the fade', () => {
    enterNightRun();
    runRunningFrames(2);
    assert(game.starFadeFrames > 0, 'precondition: the fade has started');
    resetGame();
    if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    assert(!game.starsInitialised, 'reset clears starsInitialised');
    assertEquals(game.stars.length, 0, 'reset clears the star list');
    assertEquals(game.starFadeFrames, 0, 'reset clears the fade clock');
    assertEquals(starFadeAlpha(), 0, 'a fresh run does not inherit night opacity');
  });
});

describe('Soft night stars', () => {
  function withTuning(overrides, fn) {
    const orig = window.GAME_TUNING;
    window.GAME_TUNING = overrides;
    try {
      fn();
    } finally {
      window.GAME_TUNING = orig;
    }
  }

  function runRunningFrames(n) {
    for (let i = 0; i < n; i++) {
      gameLoop();
      cancelAnimationFrame(game.animationFrameId);
    }
  }

  function enterNightRun() {
    resetGame();
    if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
    game.state = STATE.RUNNING;
    game.graceFrames = 0;
    game.obstacles.length = 0;
    game.lastObstacleX = GAME_CONFIG.CANVAS_W;
  }

  function starPaints() {
    const paints = [];
    const orig = ctx.fillRect;
    ctx.fillRect = function (x, y, w, h) {
      if (w === GAME_CONFIG.STAR_SIZE && h === GAME_CONFIG.STAR_SIZE) {
        paints.push({ alpha: ctx.globalAlpha, w, h, x, y });
      }
      return orig.call(this, x, y, w, h);
    };
    try {
      drawBackground();
    } finally {
      ctx.fillRect = orig;
    }
    return paints;
  }

  // Full white on night sky #1a1a2e. Channel lifts at a given peak alpha.
  function starLifts(alpha) {
    const sky = [0x1a, 0x1a, 0x2e];
    const white = [0xff, 0xff, 0xff];
    return white.map((channel, i) => (channel - sky[i]) * alpha);
  }

  function spriteLifts(brightness) {
    const sky = [0x1a, 0x1a, 0x2e];
    const sprite = 0x53 * brightness;
    return sky.map((channel) => sprite - channel);
  }

  function cloudLifts(alpha) {
    const sky = [0x1a, 0x1a, 0x2e];
    const puff = [0xe8, 0xe8, 0xe8];
    return puff.map((channel, i) => (channel - sky[i]) * alpha);
  }

  function sum(levels) {
    return levels.reduce((total, n) => total + n, 0);
  }

  it('keeps a quieter share of full white so the points stay under the lane', () => {
    const now = GAME_CONFIG.NIGHT_STAR_ALPHA;
    const threeFifths = 0.6;
    const nowLifts = starLifts(now);
    const fullLifts = starLifts(1);
    const cactusLifts = spriteLifts(GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS);
    const dinoLifts = spriteLifts(GAME_CONFIG.NIGHT_DINO_BRIGHTNESS);
    assertEquals(now, 0.35, 'night stars use the quieter peak');
    assertEquals(GAME_CONFIG.STAR_SIZE, 2, 'the points stay the same size');
    assertEquals(GAME_CONFIG.STAR_COUNT, 12, 'the field stays the usual twelve');
    assertEquals(GAME_CONFIG.STAR_COLOR, '#ffffff', 'the ink stays white; the quiet is opacity');
    assertEquals(GAME_CONFIG.STAR_FADE_FRAMES, 48, 'Classic still fades across the original beat');
    assertEquals(
      GAME_CONFIG.UPDATED_STAR_FADE_FRAMES,
      24,
      'Updated and Daily settle in half that beat'
    );
    assertEquals(
      GAME_CONFIG.UPDATED_STAR_FADE_FRAMES * 2,
      GAME_CONFIG.STAR_FADE_FRAMES,
      'the quieter fade is half of Classic'
    );
    assert(now < threeFifths, 'a full three-fifths of white still outruns the night cactus');
    assert(
      sum(starLifts(threeFifths)) > sum(cactusLifts),
      'three-fifths of full white is still brighter than night cacti'
    );
    assert(sum(nowLifts) > sum(dinoLifts), 'the softer night dino stays under this star whisper');
    assert(sum(nowLifts) < sum(cactusLifts), 'the whisper stays under night cacti');
    assert(
      sum(nowLifts) > sum(cloudLifts(GAME_CONFIG.NIGHT_CLOUD_ALPHA)),
      'white at this peak stays a step above the soft night clouds'
    );
    assert(
      sum(nowLifts) < sum(fullLifts) * 0.5,
      'the field loses a real share of the full-white sparkle'
    );
    assert(now > 0, 'the points still read against the night sky');
  });

  it('Updated and Daily hold the quiet peak; Classic keeps full white; day paints none', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      game.mode = MODES.UPDATED;
      game.score = 0;
      game.starsInitialised = false;
      game.stars = [];
      assertEquals(getBackgroundColor(0), PALETTES.desert.sky, 'day sky stays the day sky');
      assertEquals(starPaints().length, 0, 'day sky paints no stars');
      game.score = scoreAtLight(350);
      assertEquals(starPaints().length, 0, 'twilight still paints no stars');

      enterNightRun();
      game.mode = MODES.UPDATED;
      runRunningFrames(GAME_CONFIG.STAR_FADE_FRAMES);
      // The frames above leave whatever alpha their last draw set, because the
      // Node stub's restore() is a no-op. A browser frame starts at 1.
      ctx.globalAlpha = 1;
      assertEquals(starFadeAlpha(), 1, 'the shared fade ramp still finishes');
      assertEquals(
        starPaintAlpha(),
        GAME_CONFIG.NIGHT_STAR_ALPHA,
        'Updated night holds the quiet peak'
      );
      let paints = starPaints();
      assertEquals(paints.length, GAME_CONFIG.STAR_COUNT, 'every Updated star still paints');
      assert(
        paints.every((p) => Math.abs(p.alpha - GAME_CONFIG.NIGHT_STAR_ALPHA) < 1e-9),
        'Updated paint uses the quiet peak'
      );
      assert(
        paints.every((p) => p.w === GAME_CONFIG.STAR_SIZE && p.h === GAME_CONFIG.STAR_SIZE),
        'Updated stars stay the same size'
      );

      game.mode = MODES.DAILY;
      assertEquals(
        starPaintAlpha(),
        GAME_CONFIG.NIGHT_STAR_ALPHA,
        'Daily shares the Updated whisper'
      );

      game.mode = MODES.CLASSIC;
      enterNightRun();
      runRunningFrames(1);
      assert(
        Math.abs(starPaintAlpha() - 1 / GAME_CONFIG.STAR_FADE_FRAMES) < 1e-9,
        'Classic first frame is the full fade step, not the whisper'
      );
      runRunningFrames(GAME_CONFIG.STAR_FADE_FRAMES - 1);
      assertEquals(starPaintAlpha(), 1, 'Classic night still reaches full white');
      ctx.globalAlpha = 1;
      paints = starPaints();
      assertEquals(paints.length, GAME_CONFIG.STAR_COUNT, 'Classic still paints the field');
      assert(
        paints.every((p) => p.alpha === 1),
        'Classic paint stays full white'
      );
      assert(
        paints.every((p) => p.w === GAME_CONFIG.STAR_SIZE),
        'Classic size stays 2'
      );
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
      setReducedMotion(false);
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    }
  });

  it('?qaNight=1 shows the quiet Updated peak without moving the score', () => {
    const origMode = game.mode;
    try {
      setReducedMotion(false);
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      resetGame();
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      game.mode = MODES.UPDATED;
      game.state = STATE.RUNNING;
      game.graceFrames = 0;
      game.obstacles.length = 0;
      game.lastObstacleX = GAME_CONFIG.CANVAS_W;
      setQaFlag('night', true);
      runRunningFrames(1);
      assert(game.score < 1, 'the whisper must not jump the score to night');
      assertEquals(
        game.currentSpeed,
        DifficultyProfile.speedAtScore(game.score),
        'speed still follows the real score'
      );
      assert(game.starsInitialised, 'the existing night QA flag starts the field');
      assert(
        Math.abs(
          starPaintAlpha() - GAME_CONFIG.NIGHT_STAR_ALPHA / GAME_CONFIG.UPDATED_STAR_FADE_FRAMES
        ) < 1e-9,
        'the first QA frame is the first step of the shorter quiet fade'
      );
      game.starFadeFrames = GAME_CONFIG.STAR_FADE_FRAMES;
      assertEquals(
        starPaintAlpha(),
        GAME_CONFIG.NIGHT_STAR_ALPHA,
        'a settled QA night holds the quiet peak'
      );
      assert(game.score < 1, 'settling the fade must not write the score');
      assertEquals(
        game.currentSpeed,
        DifficultyProfile.speedAtScore(game.score),
        'settling the fade must not invent a speed'
      );

      game.mode = MODES.CLASSIC;
      assertEquals(starPaintAlpha(), 1, 'QA night still leaves Classic stars full white');
      assert(game.score < 1, 'Classic QA night must not write the score');
    } finally {
      game.mode = origMode;
      setQaFlag('night', false);
      setReducedMotion(false);
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    }
  });

  it('NIGHT_STAR_ALPHA override changes only the Updated and Daily peak', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origInit = game.starsInitialised;
    const origStars = game.stars.slice();
    const origFade = game.starFadeFrames;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      game.starsInitialised = true;
      game.stars = [{ x: 4, y: 6 }];
      game.starFadeFrames = GAME_CONFIG.STAR_FADE_FRAMES;
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      withTuning({ NIGHT_STAR_ALPHA: 0.2 }, () => {
        assertEquals(
          starPaintAlpha(),
          0.2,
          'a visual override should quiet night stars by the tuned amount'
        );
      });
      assertEquals(
        starPaintAlpha(),
        GAME_CONFIG.NIGHT_STAR_ALPHA,
        'clearing the override returns the configured whisper'
      );
      game.mode = MODES.DAILY;
      withTuning({ NIGHT_STAR_ALPHA: 0.2 }, () => {
        assertEquals(starPaintAlpha(), 0.2, 'Daily reads the same visual override');
      });
      game.mode = MODES.CLASSIC;
      withTuning({ NIGHT_STAR_ALPHA: 0.2 }, () => {
        assertEquals(starPaintAlpha(), 1, 'Classic ignores the night-star override');
      });
      game.mode = MODES.UPDATED;
      withTuning({ NIGHT_STAR_ALPHA: 'soft' }, () => {
        assertEquals(
          starPaintAlpha(),
          GAME_CONFIG.NIGHT_STAR_ALPHA,
          'a non-numeric override falls back to the configured whisper'
        );
      });
      withTuning({ NIGHT_STAR_ALPHA: 1.4 }, () => {
        assertEquals(
          starPaintAlpha(),
          GAME_CONFIG.NIGHT_STAR_ALPHA,
          'a peak above 1 falls back so a typo cannot restore the sparkle'
        );
      });
    } finally {
      game.mode = origMode;
      game.score = origScore;
      game.starsInitialised = origInit;
      game.stars = origStars;
      game.starFadeFrames = origFade;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('paints the whisper only around the stars and does not consume the run seed', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origAlpha = ctx.globalAlpha;
    const origInit = game.starsInitialised;
    const origStars = game.stars.slice();
    const origFade = game.starFadeFrames;
    const origRng = game.rng;
    let rngCalls = 0;
    game.rng = () => {
      rngCalls++;
      return origRng();
    };
    const randoms = [];
    const origRandom = Math.random;
    Math.random = () => {
      randoms.push(1);
      return origRandom();
    };
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      game.starsInitialised = true;
      game.stars = [
        { x: 20, y: 30 },
        { x: 40, y: 10 },
      ];
      game.starFadeFrames = GAME_CONFIG.STAR_FADE_FRAMES;
      ctx.globalAlpha = 0.8;
      const paints = starPaints();
      assertEquals(paints.length, 2, 'both stars paint');
      assert(
        paints.every((p) => Math.abs(p.alpha - 0.8 * GAME_CONFIG.NIGHT_STAR_ALPHA) < 1e-9),
        'night paint multiplies the existing alpha by the whisper'
      );
      assertEquals(ctx.globalAlpha, 0.8, 'the whisper must not leak onto the dino or cacti');
      assertEquals(rngCalls, 0, 'painting stars does not consume the run seed');
      assertEquals(randoms.length, 0, 'painting settled stars does not re-roll positions');
      assertEquals(
        game.score,
        scoreAtLight(GAME_CONFIG.DAY_NIGHT_END),
        'painting stars does not change the score'
      );

      game.mode = MODES.CLASSIC;
      ctx.globalAlpha = 1;
      const classic = starPaints();
      assert(
        classic.every((p) => p.alpha === 1),
        'Classic night paint stays full white'
      );
      assertEquals(ctx.globalAlpha, 1, 'Classic paint leaves the lane alone');
      assertEquals(rngCalls, 0, 'Classic star paint does not consume the run seed');
    } finally {
      Math.random = origRandom;
      game.rng = origRng;
      game.mode = origMode;
      game.score = origScore;
      game.starsInitialised = origInit;
      game.stars = origStars;
      game.starFadeFrames = origFade;
      ctx.globalAlpha = origAlpha;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('Daily settles on the shorter fade, and a tune stops the clock there', () => {
    const origMode = game.mode;
    try {
      setReducedMotion(false);
      setQaFlag('night', false);
      game.mode = MODES.DAILY;
      enterNightRun();
      const total = GAME_CONFIG.UPDATED_STAR_FADE_FRAMES;
      runRunningFrames(1);
      assert(Math.abs(starFadeAlpha() - 1 / total) < 1e-9, 'Daily starts the shorter fade');
      assert(
        Math.abs(starPaintAlpha() - GAME_CONFIG.NIGHT_STAR_ALPHA / total) < 1e-9,
        'Daily paint is the quiet peak times the shorter ramp'
      );
      runRunningFrames(total - 1);
      assertEquals(game.starFadeFrames, total, 'Daily stops at the shorter fade');
      assertEquals(starFadeAlpha(), 1, 'Daily ramp finishes on the shorter clock');
      assertEquals(starPaintAlpha(), GAME_CONFIG.NIGHT_STAR_ALPHA, 'Daily holds the quiet peak');
      runRunningFrames(GAME_CONFIG.STAR_FADE_FRAMES);
      assertEquals(game.starFadeFrames, total, 'Daily does not keep counting toward Classic');

      game.mode = MODES.UPDATED;
      enterNightRun();
      withTuning({ UPDATED_STAR_FADE_FRAMES: 4 }, () => {
        runRunningFrames(10);
        assertEquals(game.starFadeFrames, 4, 'the clock stops at the tuned Updated length');
        assertEquals(starFadeAlpha(), 1, 'the tuned length is what the ramp finishes on');
        assertEquals(
          starPaintAlpha(),
          GAME_CONFIG.NIGHT_STAR_ALPHA,
          'a shorter tune still settles on the quiet peak'
        );
      });
    } finally {
      game.mode = origMode;
      setQaFlag('night', false);
      setReducedMotion(false);
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
    }
  });
});

describe('HUD score format (polish pass)', () => {
  it('score renders as zero-padded 5-digit string without "Score:" prefix', () => {
    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    const origScore = game.score;
    const origPop = Animations.scorePopFrames;
    const origHS = game.highScore;
    game.score = 42;
    Animations.scorePopFrames = 0;
    game.highScore = 0;
    drawScore();
    ctx.fillText = origFill;
    game.score = origScore;
    Animations.scorePopFrames = origPop;
    game.highScore = origHS;
    assert(
      calls.some((t) => t === '00042'),
      `Expected '00042' in HUD calls, got: ${JSON.stringify(calls)}`
    );
    assert(
      !calls.some((t) => t.includes('Score:')),
      `Expected no 'Score:' prefix, got: ${JSON.stringify(calls)}`
    );
  });

  it('HI label appears in HUD when highScore > 0', () => {
    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    const origHS = game.highScore;
    const origScore = game.score;
    const origPop = Animations.scorePopFrames;
    game.highScore = 150;
    game.score = 42;
    Animations.scorePopFrames = 0;
    drawScore();
    ctx.fillText = origFill;
    game.highScore = origHS;
    game.score = origScore;
    Animations.scorePopFrames = origPop;
    assert(
      calls.some((t) => t.startsWith('HI ')),
      `Expected 'HI ...' label in HUD, got: ${JSON.stringify(calls)}`
    );
  });

  it('HI label absent when highScore is 0', () => {
    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    const origHS = game.highScore;
    const origScore = game.score;
    const origPop = Animations.scorePopFrames;
    game.highScore = 0;
    game.score = 42;
    Animations.scorePopFrames = 0;
    drawScore();
    ctx.fillText = origFill;
    game.highScore = origHS;
    game.score = origScore;
    Animations.scorePopFrames = origPop;
    assert(
      !calls.some((t) => t.startsWith('HI ')),
      `Expected no 'HI ...' label when highScore is 0, got: ${JSON.stringify(calls)}`
    );
  });

  it('in-run HUD omits the Daily TODAY label; game over still shows TODAY BEST', () => {
    const origMode = game.mode;
    const origBest = game.dailyBest;
    const origScore = game.score;
    const origHS = game.highScore;
    const origState = game.state;
    const origPop = Animations.scorePopFrames;
    const origAnim = Animations.deathAnimFrame;
    const origFill = ctx.fillText;
    game.mode = MODES.DAILY;
    game.state = STATE.RUNNING;
    game.dailyBest = 120;
    game.score = 40;
    game.highScore = 0;
    Animations.scorePopFrames = 0;

    const hud = [];
    ctx.fillText = (text) => hud.push(String(text));
    drawScore();

    const over = [];
    ctx.fillText = (text) => over.push(String(text));
    Animations.deathAnimFrame = GAME_CONFIG.DEATH_ANIM_FRAMES;
    drawGameOverScreen();
    ctx.fillText = origFill;

    game.mode = origMode;
    game.dailyBest = origBest;
    game.score = origScore;
    game.highScore = origHS;
    game.state = origState;
    Animations.scorePopFrames = origPop;
    Animations.deathAnimFrame = origAnim;

    assert(
      !hud.some((t) => t.indexOf('TODAY') !== -1),
      `In-run HUD must not show TODAY, got: ${JSON.stringify(hud)}`
    );
    assert(
      over.some((t) => t === 'TODAY BEST'),
      `Game over must still show TODAY BEST, got: ${JSON.stringify(over)}`
    );
  });
});

describe('Score ink follows the sky', () => {
  const inkContrast = (score) => {
    game.score = score;
    const sky = hexLuminance(getBackgroundColor(score));
    const ink = hexLuminance(hudInk());
    const hi = Math.max(sky, ink);
    const lo = Math.min(sky, ink);
    return (hi + 0.05) / (lo + 0.05);
  };

  it('keeps the score at 4.5:1 or better against the sky at every score in Updated and Daily', () => {
    const orig = { mode: game.mode, score: game.score };
    try {
      for (const mode of [MODES.UPDATED, MODES.DAILY]) {
        game.mode = mode;
        for (let score = 0; score <= 1300; score++) {
          const ratio = inkContrast(score);
          assert(ratio >= 4.5, `${mode} score ${score}: contrast ${ratio.toFixed(2)}`);
        }
      }
    } finally {
      game.mode = orig.mode;
      game.score = orig.score;
    }
  });

  it('is black on the pale sky at the start of dusk and white by night', () => {
    const orig = { mode: game.mode, score: game.score };
    try {
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_START + 1);
      assertEquals(hudInk(), '#000000', 'the sky is still pale here');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(hudInk(), '#ffffff');
      game.score = 0;
      assertEquals(hudInk(), '#000000');
    } finally {
      game.mode = orig.mode;
      game.score = orig.score;
    }
  });

  it('leaves Classic on its original rule: white from the start of dusk', () => {
    const orig = { mode: game.mode, score: game.score };
    try {
      game.mode = MODES.CLASSIC;
      game.score = GAME_CONFIG.DAY_NIGHT_START - 1;
      assertEquals(hudInk(), '#000000');
      game.score = GAME_CONFIG.DAY_NIGHT_START;
      assertEquals(hudInk(), '#ffffff');
    } finally {
      game.mode = orig.mode;
      game.score = orig.score;
    }
  });
});

describe('Game over screen (polish pass)', () => {
  it('score on game over screen is zero-padded without "Score:" prefix', () => {
    const calls = [];
    const origFill = ctx.fillText;
    const origScore = game.score;
    const origAnimFrame = Animations.deathAnimFrame;
    ctx.fillText = (text) => calls.push(String(text));
    game.score = 87;
    Animations.deathAnimFrame = GAME_CONFIG.DEATH_ANIM_FRAMES;
    drawGameOverScreen();
    ctx.fillText = origFill;
    game.score = origScore;
    Animations.deathAnimFrame = origAnimFrame;
    assert(
      calls.some((t) => t === '00087'),
      `Expected '00087' on game over screen, got: ${JSON.stringify(calls)}`
    );
    assert(
      !calls.some((t) => t.includes('Score:')),
      `Expected no 'Score:' prefix on game over screen, got: ${JSON.stringify(calls)}`
    );
  });

  it('Best line hidden when highScore is 0 (first run: new record screen, no YOUR BEST)', () => {
    const calls = [];
    const origFill = ctx.fillText;
    const origNewBest = game.isNewBest;
    const origPrevHS = game.previousHighScore;
    const origHS = game.highScore;
    const origScore = game.score;
    const origAnimFrame = Animations.deathAnimFrame;
    ctx.fillText = (text) => calls.push(String(text));
    game.isNewBest = true;
    game.previousHighScore = 0;
    game.highScore = 0;
    game.score = 500;
    Animations.deathAnimFrame = GAME_CONFIG.DEATH_ANIM_FRAMES;
    drawGameOverScreen();
    ctx.fillText = origFill;
    game.isNewBest = origNewBest;
    game.previousHighScore = origPrevHS;
    game.highScore = origHS;
    game.score = origScore;
    Animations.deathAnimFrame = origAnimFrame;
    assert(
      !calls.some((t) => t === 'YOUR BEST'),
      `Expected no 'YOUR BEST' on first-run new record screen, got: ${JSON.stringify(calls)}`
    );
    assert(
      !calls.some((t) => t.includes('over your previous best')),
      `Expected no delta line on first run (previousHighScore=0), got: ${JSON.stringify(calls)}`
    );
  });

  it('Best line shown when highScore > 0 (normal death side-by-side)', () => {
    const calls = [];
    const origFill = ctx.fillText;
    const origNewBest = game.isNewBest;
    const origHS = game.highScore;
    const origAnimFrame = Animations.deathAnimFrame;
    ctx.fillText = (text) => calls.push(String(text));
    game.isNewBest = false;
    game.highScore = 250;
    Animations.deathAnimFrame = GAME_CONFIG.DEATH_ANIM_FRAMES;
    drawGameOverScreen();
    ctx.fillText = origFill;
    game.isNewBest = origNewBest;
    game.highScore = origHS;
    Animations.deathAnimFrame = origAnimFrame;
    assert(
      calls.some((t) => t === 'YOUR BEST'),
      `Expected 'YOUR BEST' in normal death side-by-side, got: ${JSON.stringify(calls)}`
    );
  });
});

describe('Death screen', () => {
  // --- computeRunResult ---

  it('computeRunResult: normal run returns isNewBest=false and gap delta', () => {
    const r = computeRunResult(847, 1050);
    assertEquals(r.isNewBest, false, 'not a new best when score < highScore');
    assertEquals(r.delta, 203, 'delta = highScore - score = 1050 - 847');
    assertEquals(r.previousHighScore, 1050, 'previousHighScore preserved');
  });

  it('computeRunResult: new record returns isNewBest=true and improvement delta', () => {
    const r = computeRunResult(1253, 1050);
    assertEquals(r.isNewBest, true, 'is a new best when score > highScore');
    assertEquals(r.delta, 203, 'delta = score - previousHighScore = 1253 - 1050');
    assertEquals(r.previousHighScore, 1050, 'previousHighScore is old highScore');
  });

  it('computeRunResult: first run (highScore=0) is a first run, not a new best (R3)', () => {
    const r = computeRunResult(500, 0);
    assertEquals(r.isNewBest, false, 'nothing was beaten');
    assertEquals(r.isFirst, true, 'flagged as the first run');
    assertEquals(r.previousHighScore, 0, 'previousHighScore is 0 on first run');
    assertEquals(computeRunResult(10, 5).isFirst, false, 'a later run is not first');
  });

  it('computeRunResult: tie (score === highScore) is not a new best', () => {
    const r = computeRunResult(1000, 1000);
    assertEquals(r.isNewBest, false, 'tie is not a new best');
    assertEquals(r.delta, 0, 'delta is 0 on a tie');
  });

  // --- game state fields + death handler ---

  it('death handler sets isNewBest and previousHighScore before updating highScore', () => {
    const origHS = game.highScore;
    const origScore = game.score;
    const origState = game.state;
    const origObstacles = game.obstacles;
    const origLastObs = game.lastObstacleX;
    const origNewBest = game.isNewBest;
    const origPrevHS = game.previousHighScore;
    const origGraceFrames = game.graceFrames;

    game.highScore = 1000;
    game.score = 1200;
    game.state = STATE.RUNNING;
    game.graceFrames = 0;
    game.lastObstacleX = canvas.width; // prevent an extra spawn firing
    // Place obstacle exactly at the dino — guaranteed collision regardless of hitbox padding.
    game.obstacles = [
      {
        x: GAME_CONFIG.DINO_X,
        y: dino.y,
        width: GAME_CONFIG.DINO_WIDTH,
        height: GAME_CONFIG.DINO_HEIGHT,
      },
    ];

    gameLoop();
    cancelAnimationFrame(game.animationFrameId);

    assertEquals(game.state, STATE.DEAD, 'collision should set DEAD');
    assertEquals(game.isNewBest, true, 'score 1200 > highScore 1000 → new best');
    assertEquals(game.previousHighScore, 1000, 'previousHighScore should be pre-death highScore');
    assertEquals(game.highScore, 1200, 'highScore should be updated to 1200');

    game.highScore = origHS;
    game.score = origScore;
    game.state = origState;
    game.obstacles = origObstacles;
    game.lastObstacleX = origLastObs;
    game.isNewBest = origNewBest;
    game.previousHighScore = origPrevHS;
    game.graceFrames = origGraceFrames;
  });

  it('resetGame resets isNewBest to false and previousHighScore to 0', () => {
    game.isNewBest = true;
    game.previousHighScore = 999;
    resetGame();
    cancelAnimationFrame(game.animationFrameId);
    assertEquals(game.isNewBest, false, 'isNewBest should be false after resetGame');
    assertEquals(game.previousHighScore, 0, 'previousHighScore should be 0 after resetGame');
  });

  // --- drawGameOverScreen ---

  it('drawGameOverScreen normal state renders THIS RUN label', () => {
    const origNewBest = game.isNewBest;
    const origHS = game.highScore;
    const origScore = game.score;
    const origAnimFrame = Animations.deathAnimFrame;

    game.isNewBest = false;
    game.highScore = 1050;
    game.score = 847;
    Animations.deathAnimFrame = GAME_CONFIG.DEATH_ANIM_FRAMES;

    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    drawGameOverScreen();
    ctx.fillText = origFill;

    game.isNewBest = origNewBest;
    game.highScore = origHS;
    game.score = origScore;
    Animations.deathAnimFrame = origAnimFrame;

    assert(
      calls.some((t) => t === 'THIS RUN'),
      `Expected 'THIS RUN' in drawGameOverScreen calls, got: ${JSON.stringify(calls)}`
    );
  });

  it('drawGameOverScreen normal state renders gap delta value', () => {
    const origNewBest = game.isNewBest;
    const origHS = game.highScore;
    const origScore = game.score;
    const origAnimFrame = Animations.deathAnimFrame;

    game.isNewBest = false;
    game.highScore = 1050;
    game.score = 847;
    Animations.deathAnimFrame = GAME_CONFIG.DEATH_ANIM_FRAMES;

    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    drawGameOverScreen();
    ctx.fillText = origFill;

    game.isNewBest = origNewBest;
    game.highScore = origHS;
    game.score = origScore;
    Animations.deathAnimFrame = origAnimFrame;

    assert(
      calls.some((t) => t.includes('203')),
      `Expected a call containing '203' (the gap delta), got: ${JSON.stringify(calls)}`
    );
  });

  it('drawGameOverScreen new record state renders NEW BEST header', () => {
    const origNewBest = game.isNewBest;
    const origPrevHS = game.previousHighScore;
    const origScore = game.score;
    const origAnimFrame = Animations.deathAnimFrame;

    game.isNewBest = true;
    game.previousHighScore = 1050;
    game.score = 1253;
    Animations.deathAnimFrame = GAME_CONFIG.DEATH_ANIM_FRAMES;

    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    drawGameOverScreen();
    ctx.fillText = origFill;

    game.isNewBest = origNewBest;
    game.previousHighScore = origPrevHS;
    game.score = origScore;
    Animations.deathAnimFrame = origAnimFrame;

    assert(
      calls.some((t) => t.includes('NEW BEST')),
      `Expected a call containing 'NEW BEST', got: ${JSON.stringify(calls)}`
    );
  });
});

describe('Dino animation in WAITING state (polish pass)', () => {
  it('increments animFrame each frame during GET READY countdown', () => {
    resetGame();
    game.graceFrames = 2; // ensure graceFrames stays > 0 after one decrement
    const before = game.animFrame;
    gameLoop();
    cancelAnimationFrame(game.animationFrameId);
    assertEquals(game.animFrame, before + 1, 'animFrame should increment by 1 per WAITING frame');
    assertEquals(game.state, STATE.WAITING, 'state should remain WAITING when graceFrames > 0');
  });
});

describe('Hill colour interpolation (polish pass)', () => {
  it('returns HILL_COLOR_DAY below DAY_NIGHT_START', () => {
    assertEquals(getHillColor(0), PALETTES.desert.hill, 'score 0 → day colour');
    assertEquals(
      getHillColor(scoreAtLight(299)),
      PALETTES.desert.hill,
      'score 299 → its era day colour'
    );
  });

  it('returns HILL_COLOR_NIGHT at or above DAY_NIGHT_END', () => {
    assertEquals(
      getHillColor(scoreAtLight(400)),
      GAME_CONFIG.HILL_COLOR_NIGHT,
      'score 400 → night colour'
    );
    assertEquals(getHillColor(1000), GAME_CONFIG.HILL_COLOR_NIGHT, 'score 1000 → night colour');
  });

  it('returns a valid interpolated hex colour in the transition window', () => {
    const mid = getHillColor(scoreAtLight(350)); // midpoint between 300 and 400
    assert(mid !== PALETTES.desert.hill, 'midpoint should not be day colour');
    assert(mid !== GAME_CONFIG.HILL_COLOR_NIGHT, 'midpoint should not be night colour');
    assert(/^#[0-9a-f]{6}$/.test(mid), 'must be a valid lowercase 6-digit hex colour');
  });
});

describe('Soft day hills', () => {
  function hillFillStyles() {
    const seen = [];
    const orig = ctx.ellipse;
    ctx.ellipse = function (...args) {
      seen.push(ctx.fillStyle);
      return orig.apply(this, args);
    };
    return {
      seen,
      restore() {
        ctx.ellipse = orig;
      },
    };
  }

  it('day hills stay a distant mound: readable on the sky, far softer than the lane', () => {
    const day = PALETTES.desert.hill;
    assert(/^#[0-9a-f]{6}$/.test(day), 'day hills stay a 6-digit hex colour');
    const grey = (hex) =>
      0.299 * channel(hex, 1) + 0.587 * channel(hex, 3) + 0.114 * channel(hex, 5);
    const channel = (hex, at) => parseInt(hex.slice(at, at + 2), 16);
    const offSky = grey(PALETTES.desert.sky) - grey(day);
    const laneOffSky = grey(PALETTES.desert.sky) - grey(PALETTES.desert.rex[1]);
    assert(offSky > 20, 'the mounds still sit more than twenty levels off the day sky');
    assert(offSky < laneOffSky / 4, 'day hills stay much softer than the dino and the ground');
    assertEquals(PALETTES.classic.hill, '#e1e1e1', 'the grey row keeps the old quiet fill');
  });

  it('twilight still eases, and reduced motion holds the day colour until night', () => {
    try {
      setReducedMotion(false);
      setQaFlag('night', false);
      assertEquals(getHillColor(0), PALETTES.desert.hill, 'opening run is the day fill');
      assertEquals(
        getHillColor(scoreAtLight(GAME_CONFIG.DAY_NIGHT_START - 1)),
        PALETTES.desert.hill,
        'the ease starts with the sky'
      );
      const mid = getHillColor(scoreAtLight(350));
      assert(mid !== PALETTES.desert.hill, 'mid-twilight has left the day fill');
      assert(mid !== GAME_CONFIG.HILL_COLOR_NIGHT, 'mid-twilight has not snapped to night');
      assertEquals(
        getHillColor(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END)),
        GAME_CONFIG.HILL_COLOR_NIGHT,
        'full night holds the night hill colour'
      );

      setReducedMotion(true);
      assertEquals(
        getHillColor(scoreAtLight(350)),
        PALETTES.desert.hill,
        'reduced motion skips the twilight ease'
      );
      assertEquals(
        getHillColor(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1)),
        PALETTES.desert.hill,
        'reduced motion stays on the day fill until night is complete'
      );
      assertEquals(
        getHillColor(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END)),
        GAME_CONFIG.HILL_COLOR_NIGHT,
        'reduced motion still snaps to the night hill colour'
      );
    } finally {
      setReducedMotion(false);
      setQaFlag('night', false);
    }
  });

  it('GET READY already paints the quieter day hills, so playtest needs no query flag', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origState = game.state;
    const origGrace = game.graceFrames;
    const origFrame = game.animFrame;
    const origRng = game.rng;
    const paint = hillFillStyles();
    try {
      setQaFlag('spriteRex', true); // the sprite Rex, not the jointed one (M9)
      setQaFlag('night', false);
      setReducedMotion(false);
      game.rng = mulberry32(1);
      initHills();
      game.mode = MODES.UPDATED;
      game.score = 0;
      game.state = STATE.WAITING;
      game.graceFrames = GAME_CONFIG.GRACE_FRAMES;
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      gameLoop();
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      assert(game.state === STATE.WAITING, 'one opening frame stays on GET READY');
      assertEquals(game.score, 0, 'painting the opening hills must not write the score');
      assertEquals(paint.seen.length, GAME_CONFIG.HILL_COUNT, 'GET READY draws every mound');
      assert(
        paint.seen.every((style) => style === PALETTES.desert.hill),
        'the opening screen uses the quieter day fill'
      );

      paint.seen.length = 0;
      game.mode = MODES.DAILY;
      drawHills();
      assertEquals(
        paint.seen.length,
        GAME_CONFIG.HILL_COUNT,
        'Daily shares the Updated day mounds'
      );
      assert(
        paint.seen.every((style) => style === PALETTES.desert.hill),
        'Daily opening hills use the same quieter day fill'
      );

      paint.seen.length = 0;
      game.mode = MODES.CLASSIC;
      drawHills();
      assertEquals(paint.seen.length, 0, 'Classic never draws hills');
    } finally {
      setQaFlag('spriteRex', false);
      paint.restore();
      game.mode = origMode;
      game.score = origScore;
      game.state = origState;
      game.graceFrames = origGrace;
      game.animFrame = origFrame;
      game.rng = origRng;
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('?qaNight=1 paints the night hill colour immediately without moving the score', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origRng = game.rng;
    const paint = hillFillStyles();
    try {
      setReducedMotion(false);
      game.rng = mulberry32(1);
      initHills();
      game.mode = MODES.UPDATED;
      game.score = 0;
      setQaFlag('night', true);
      drawHills();
      assertEquals(paint.seen.length, GAME_CONFIG.HILL_COUNT, 'QA night still draws the mounds');
      assert(
        paint.seen.every((style) => style === GAME_CONFIG.HILL_COLOR_NIGHT),
        'the existing night flag is enough to see the night hills'
      );
      assertEquals(game.score, 0, 'the night hill colour must not write the score');

      paint.seen.length = 0;
      game.mode = MODES.CLASSIC;
      drawHills();
      assertEquals(paint.seen.length, 0, 'QA night still leaves Classic without hills');
      assertEquals(game.score, 0, 'Classic QA night must not write the score');
    } finally {
      paint.restore();
      game.mode = origMode;
      game.score = origScore;
      game.rng = origRng;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });
});

describe('Soft night hills', () => {
  // Mean channel distance from the night sky #1a1a2e.
  function nightSkyLift(hex) {
    const sky = [0x1a, 0x1a, 0x2e];
    const channels = [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ];
    const lifts = channels.map((c, i) => c - sky[i]);
    const mean = lifts.reduce((sum, n) => sum + n, 0) / lifts.length;
    return { channels, lifts, mean };
  }

  it('night hills keep three-fifths of the old band and stay a silhouette', () => {
    const night = GAME_CONFIG.HILL_COLOR_NIGHT;
    const now = nightSkyLift(night);
    const old = nightSkyLift('#3a3a55');
    const dino = 0x53 * GAME_CONFIG.NIGHT_DINO_BRIGHTNESS;
    const cactus = 0x53 * GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS;
    const ground = 0x1a + (0x53 - 0x1a) * GAME_CONFIG.NIGHT_GROUND_ALPHA;
    assertEquals(night, '#2d2d46', 'night hills use the quieter mound');
    assert(/^#[0-9a-f]{6}$/.test(night), 'night hills stay a 6-digit hex colour');
    assert(now.channels[0] === now.channels[1], 'red and green stay matched, like the night sky');
    assert(
      now.channels[2] > now.channels[0],
      'blue stays a step above, so the mound is still night'
    );
    assert(
      now.lifts.every((n) => n > 0),
      'the mounds still sit off the night sky'
    );
    assert(
      Math.abs(now.mean - old.mean * 0.6) < 0.5,
      'the quieter mound keeps about three-fifths of the old #3a3a55 lift'
    );
    assert(now.mean < old.mean * 0.75, 'night hills lose a real share of the old band');
    assert(now.channels[0] < ground, 'night hills stay darker than the night ground line');
    assert(now.channels[0] < dino / 2, 'night hills stay well behind the night dino');
    assert(now.channels[2] < cactus, 'night hills stay behind the night cactus');
  });

  it('a night-hill tune changes only the night fill', () => {
    const origTuning = window.GAME_TUNING;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      window.GAME_TUNING = { HILL_COLOR_NIGHT: '#112233' };
      assertEquals(getHillColor(0), PALETTES.desert.hill, 'day fill ignores the night tune');
      assertEquals(
        getHillColor(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END)),
        '#112233',
        'full night reads the tune'
      );
      assertEquals(getHillColor(1000), '#112233', 'later night keeps the tune');
      window.GAME_TUNING = { HILL_COLOR_NIGHT: 'nope' };
      assertEquals(
        getHillColor(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END)),
        GAME_CONFIG.HILL_COLOR_NIGHT,
        'a bad tune falls back to the shipped night fill'
      );
      assertEquals(game.score, origScore, 'tuning the night fill must not write the score');
    } finally {
      window.GAME_TUNING = origTuning;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });
});

describe('Idle screen', () => {
  it('drawIdleScreen does not throw', () => {
    let threw = false;
    try {
      drawIdleScreen();
    } catch {
      threw = true;
    }
    assert(!threw, 'drawIdleScreen should not throw');
  });

  it('drawIdleScreen renders REX RUN title', () => {
    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    drawIdleScreen();
    ctx.fillText = origFill;
    assert(
      calls.some((t) => t === 'REX RUN'),
      `Expected 'REX RUN' in drawIdleScreen calls, got: ${JSON.stringify(calls)}`
    );
  });

  it('drawIdleScreen renders start prompt', () => {
    const calls = [];
    const origFill = ctx.fillText;
    ctx.fillText = (text) => calls.push(String(text));
    drawIdleScreen();
    ctx.fillText = origFill;
    assert(
      calls.some((t) => t === 'TAP / PRESS SPACE TO START'),
      `Expected 'TAP / PRESS SPACE TO START' in drawIdleScreen calls, got: ${JSON.stringify(calls)}`
    );
  });

  it('handleAction in STATE.IDLE transitions to STATE.WAITING and sets graceFrames', () => {
    const origState = game.state;
    const origGraceFrames = game.graceFrames;

    game.state = STATE.IDLE;
    handleAction();

    const newState = game.state;
    const newGrace = game.graceFrames;

    game.state = origState;
    game.graceFrames = origGraceFrames;

    assertEquals(
      newState,
      STATE.WAITING,
      'handleAction in IDLE should transition to STATE.WAITING'
    );
    assertEquals(
      newGrace,
      GAME_CONFIG.GRACE_FRAMES,
      'handleAction in IDLE should set graceFrames to GAME_CONFIG.GRACE_FRAMES'
    );
  });
});

describe('Night obstacle contrast', () => {
  function placeSmall() {
    const small = GAME_CONFIG.OBSTACLE_TYPES.find((t) => t.id === 'small');
    game.obstacles = [
      {
        x: 40,
        y: 160,
        width: small.width,
        height: small.height,
        render: small.render,
        type: small.id,
      },
    ];
    return small;
  }

  function filtersDuringDraw() {
    const seen = [];
    const orig = ctx.drawImage;
    ctx.drawImage = (...args) => {
      seen.push(ctx.filter);
      return orig.apply(ctx, args);
    };
    try {
      drawObstacles();
    } finally {
      ctx.drawImage = orig;
    }
    return seen;
  }

  it('lifts Updated and Daily cactus ink only once the sky is night', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      assertEquals(
        GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        1.65,
        'the night lift stays a quiet brightness step, not a white invert'
      );

      game.mode = MODES.UPDATED;
      game.score = 0;
      assertEquals(obstacleNightBrightness(), 1, 'day Updated keeps the dark sprite');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
      assertEquals(obstacleNightBrightness(), 1, 'the lift waits until night has fully arrived');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        obstacleNightBrightness(),
        GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        'full night brightens the cactus enough to separate it from the hills'
      );
      game.score = 1000;
      assertEquals(
        obstacleNightBrightness(),
        GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        'later night keeps the same static lift'
      );

      game.mode = MODES.DAILY;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        obstacleNightBrightness(),
        GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        'Daily shares the Updated night lift'
      );

      game.mode = MODES.CLASSIC;
      game.score = 1000;
      assertEquals(
        obstacleNightBrightness(),
        1,
        'Classic keeps the dark silhouette on the shared night sky'
      );
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('stays static under reduced motion and still lifts at full night', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      game.mode = MODES.UPDATED;
      setReducedMotion(true);
      game.score = scoreAtLight(350);
      assertEquals(
        obstacleNightBrightness(),
        1,
        'reduced motion keeps the day sprite while the sky is still day'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        obstacleNightBrightness(),
        GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        'reduced motion still gets the static night lift'
      );
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setReducedMotion(false);
    }
  });

  it('?qaNight=1 lifts Updated cacti immediately without moving the score', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      game.mode = MODES.UPDATED;
      game.score = 0;
      setQaFlag('night', true);
      assertEquals(
        obstacleNightBrightness(),
        GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        'the existing night QA flag is enough to see the lift'
      );
      assertEquals(game.score, 0, 'the lift must not write the score');

      game.mode = MODES.CLASSIC;
      assertEquals(
        obstacleNightBrightness(),
        1,
        'QA night still leaves the Classic silhouette alone'
      );
      assertEquals(game.score, 0, 'Classic QA night must not write the score');
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
    }
  });

  it('paints the lift only around Updated night sprites and then clears it', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origFilter = ctx.filter;
    try {
      setQaFlag('night', false);
      placeSmall();
      game.mode = MODES.UPDATED;
      game.score = 0;
      ctx.filter = 'none';
      assertEquals(filtersDuringDraw()[0], 'none', 'day sprites are not brightened');
      assertEquals(ctx.filter, 'none', 'a day draw leaves the filter alone');

      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      ctx.filter = 'contrast(2)';
      const seen = filtersDuringDraw();
      assertEquals(seen.length, 1, 'a small cactus is still one sprite');
      assertEquals(seen[0], 'brightness(1.65)', 'night paint uses the quiet brightness lift');
      assertEquals(ctx.filter, 'contrast(2)', 'the lift must not leak onto the dino or HUD');
      assertEquals(game.obstacles[0].width, 20, 'the lift does not resize the hitbox');

      game.mode = MODES.CLASSIC;
      game.score = 1000;
      ctx.filter = 'none';
      assertEquals(filtersDuringDraw()[0], 'none', 'Classic night paint stays the dark sprite');
    } finally {
      game.mode = origMode;
      game.score = origScore;
      ctx.filter = origFilter;
      game.obstacles = [];
      setQaFlag('night', false);
    }
  });

  it('a night cluster still draws two full sprites, only brighter', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const cluster = GAME_CONFIG.OBSTACLE_TYPES.find((t) => t.id === 'cluster');
    const small = GAME_CONFIG.OBSTACLE_TYPES.find((t) => t.id === 'small');
    game.obstacles = [
      {
        x: 100,
        y: 160,
        width: cluster.width,
        height: cluster.height,
        render: cluster.render,
        type: cluster.id,
      },
    ];
    const calls = [];
    const origDrawImage = ctx.drawImage;
    ctx.drawImage = (...args) => calls.push(args);
    try {
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      drawObstacles();
      assertEquals(calls.length, 2, 'Night cluster is still two sprites');
      assertEquals(calls[0][3], small.width, 'First sprite keeps the small-cactus width');
      assertEquals(calls[1][3], small.width, 'Second sprite keeps the small-cactus width');
      assertEquals(
        calls[1][1] - (calls[0][1] + calls[0][3]),
        small.width,
        'The sky gap between the cacti stays one small cactus wide'
      );
      assertEquals(game.obstacles[0].width, cluster.width, 'Cluster hitbox width stays 50');
    } finally {
      ctx.drawImage = origDrawImage;
      game.mode = origMode;
      game.score = origScore;
      game.obstacles = [];
    }
  });
});

describe('Night dino contrast', () => {
  function filtersDuringSpriteDraw() {
    const seen = [];
    const orig = ctx.drawImage;
    ctx.drawImage = (...args) => {
      seen.push(ctx.filter);
      return orig.apply(ctx, args);
    };
    try {
      drawDino();
    } finally {
      ctx.drawImage = orig;
    }
    return seen;
  }

  it('lifts Updated and Daily dino ink only once the sky is night, quieter than cacti', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origFrame = game.animFrame;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      assertEquals(
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        1.2,
        'the night dino lift is the softer brightness step'
      );
      assert(
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS < GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        'the dino stays quieter than night cacti so obstacles still win the eye'
      );

      game.mode = MODES.UPDATED;
      game.score = 0;
      assertEquals(dinoNightBrightness(), 1, 'day Updated keeps the dark sprite');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_START);
      assertEquals(dinoNightBrightness(), 1, 'twilight start keeps the day sprite');
      game.score = scoreAtLight(350);
      assertEquals(dinoNightBrightness(), 1, 'mid-twilight keeps the day sprite');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
      assertEquals(dinoNightBrightness(), 1, 'the lift waits until night has fully arrived');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        dinoNightBrightness(),
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        'full night brightens the dino enough to separate it from the sky and hills'
      );
      game.animFrame = 0;
      const atRest = dinoNightBrightness();
      game.animFrame = 17;
      assertEquals(
        dinoNightBrightness(),
        atRest,
        'the night lift does not pulse with the run cycle'
      );
      game.score = 1000;
      assertEquals(
        dinoNightBrightness(),
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        'later night keeps the same static lift'
      );
      assert(
        dinoNightBrightness() < obstacleNightBrightness(),
        'at the same night score the cactus lift stays stronger'
      );

      game.mode = MODES.DAILY;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        dinoNightBrightness(),
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        'Daily shares the Updated night dino lift'
      );

      game.mode = MODES.CLASSIC;
      game.score = 1000;
      assertEquals(
        dinoNightBrightness(),
        1,
        'Classic keeps the dark silhouette on the shared night sky'
      );
    } finally {
      game.mode = origMode;
      game.score = origScore;
      game.animFrame = origFrame;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('stays static under reduced motion and still lifts at full night', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origFrame = game.animFrame;
    try {
      setQaFlag('night', false);
      game.mode = MODES.UPDATED;
      setReducedMotion(true);
      game.score = scoreAtLight(350);
      assertEquals(
        dinoNightBrightness(),
        1,
        'reduced motion keeps the day sprite while the sky is still fading'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      game.animFrame = 0;
      assertEquals(
        dinoNightBrightness(),
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        'reduced motion still gets the static night lift'
      );
      game.animFrame = 30;
      assertEquals(
        dinoNightBrightness(),
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        'reduced motion does not add a pulse'
      );
    } finally {
      game.mode = origMode;
      game.score = origScore;
      game.animFrame = origFrame;
      setReducedMotion(false);
    }
  });

  it('?qaNight=1 lifts the Updated dino immediately without moving the score', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      game.mode = MODES.UPDATED;
      game.score = 0;
      setQaFlag('night', true);
      assertEquals(
        dinoNightBrightness(),
        GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        'the existing night QA flag is enough to see the dino lift'
      );
      assertEquals(game.score, 0, 'the lift must not write the score');

      game.mode = MODES.CLASSIC;
      assertEquals(dinoNightBrightness(), 1, 'QA night still leaves the Classic silhouette alone');
      assertEquals(game.score, 0, 'Classic QA night must not write the score');
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
    }
  });

  it('paints the lift only around the Updated night dino and then clears it', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origFilter = ctx.filter;
    const origX = dino.x;
    const origY = dino.y;
    const origW = dino.width;
    const origH = dino.height;
    try {
      setQaFlag('spriteRex', true); // the sprite Rex, not the jointed one (M9)
      setQaFlag('night', false);
      game.mode = MODES.UPDATED;
      game.score = 0;
      ctx.filter = 'none';
      assertEquals(filtersDuringSpriteDraw()[0], 'none', 'day sprites are not brightened');
      assertEquals(ctx.filter, 'none', 'a day draw leaves the filter alone');

      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
      ctx.filter = 'none';
      assertEquals(filtersDuringSpriteDraw()[0], 'none', 'twilight paint keeps the day sprite');

      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      ctx.filter = 'contrast(2)';
      const seen = filtersDuringSpriteDraw();
      assertEquals(seen.length, 1, 'the dino is still one sprite');
      assertEquals(seen[0], 'brightness(1.20)', 'night paint uses the softer dino lift');
      assertEquals(ctx.filter, 'contrast(2)', 'the lift must not leak onto obstacles or the HUD');
      assertEquals(dino.x, origX, 'the lift does not move the dino');
      assertEquals(dino.y, origY, 'the lift does not move the dino');
      assertEquals(dino.width, origW, 'the lift does not resize the hitbox');
      assertEquals(dino.height, origH, 'the lift does not resize the hitbox');

      game.mode = MODES.CLASSIC;
      game.score = 1000;
      ctx.filter = 'none';
      assertEquals(
        filtersDuringSpriteDraw()[0],
        'none',
        'Classic night paint stays the dark sprite'
      );
    } finally {
      setQaFlag('spriteRex', false);
      game.mode = origMode;
      game.score = origScore;
      ctx.filter = origFilter;
      setQaFlag('night', false);
    }
  });

  it('the fillRect fallback uses the same static night lift', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origJumping = dino.isJumping;
    const origFilter = ctx.filter;
    const hadWidth = Object.prototype.hasOwnProperty.call(dino.image, 'naturalWidth');
    const origWidth = dino.image.naturalWidth;
    const seen = [];
    const origFill = ctx.fillRect;
    ctx.fillRect = (...args) => {
      seen.push({ filter: ctx.filter, style: ctx.fillStyle, args: args });
      return origFill.apply(ctx, args);
    };
    try {
      setQaFlag('spriteRex', true); // the sprite Rex, not the jointed one (M9)
      setQaFlag('night', false);
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      dino.isJumping = true;
      // A loaded browser image's naturalWidth is a getter, so shadow it.
      Object.defineProperty(dino.image, 'naturalWidth', {
        configurable: true,
        writable: true,
        value: 0,
      });
      ctx.filter = 'contrast(2)';
      drawDino();
      assertEquals(seen.length, 1, 'a missing sprite still paints one fallback rect');
      assertEquals(seen[0].filter, 'brightness(1.20)', 'the fallback shares the night dino lift');
      assertEquals(seen[0].style, '#535353', 'the fallback ink stays the day sprite colour');
      assertEquals(seen[0].args[2], dino.width, 'the fallback keeps the dino width');
      assertEquals(seen[0].args[3], dino.height, 'the fallback keeps the dino height');
      assertEquals(ctx.filter, 'contrast(2)', 'the fallback lift must not leak');
    } finally {
      setQaFlag('spriteRex', false);
      ctx.fillRect = origFill;
      ctx.filter = origFilter;
      dino.isJumping = origJumping;
      if (hadWidth) dino.image.naturalWidth = origWidth;
      else delete dino.image.naturalWidth;
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
    }
  });
});

describe('Night cloud dim', () => {
  function withTuning(overrides, fn) {
    const orig = window.GAME_TUNING;
    window.GAME_TUNING = overrides;
    try {
      fn();
    } finally {
      window.GAME_TUNING = orig;
    }
  }

  function alphasDuringCloudPaint() {
    const seen = [];
    const orig = ctx.arc;
    ctx.arc = function (...args) {
      seen.push(ctx.globalAlpha);
      return orig.apply(this, args);
    };
    try {
      drawClouds();
    } finally {
      ctx.arc = orig;
    }
    return seen;
  }

  // Night sky #1a1a2e showing through day cloud #e8e8e8. CSS brightness on
  // the #535353 sprite is the lane the clouds must stay under.
  function compositedCloudChannel(alpha) {
    return 0x1a + (0xe8 - 0x1a) * alpha;
  }

  function liftedSpriteChannel(brightness) {
    return 0x53 * brightness;
  }

  it('eases Updated and Daily clouds down after full night, quieter than the lane', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      const dayPeak = GAME_CONFIG.DAY_CLOUD_ALPHA;
      assert(dayPeak <= 1, 'the day puff is a valid opacity');
      assert(dayPeak > 0, 'the day puff still paints');
      assert(
        dayPeak > GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'the day whisper stays stronger than the night dim so twilight eases down'
      );
      // The day puff is the palette's cloud on the palette's sky: blue is the
      // channel where the cream sky and the white puff differ most.
      const blue = (hex) => parseInt(hex.slice(5, 7), 16);
      const dayInk = (blue(PALETTES.desert.cloud) - blue(PALETTES.desert.sky)) * dayPeak;
      assert(dayInk > 10, 'the puff still sits more than ten levels off the day sky');
      assert(
        dayInk < blue(PALETTES.desert.sky) - blue(PALETTES.desert.hill),
        'day clouds stay quieter than the day hills'
      );
      assert(GAME_CONFIG.NIGHT_CLOUD_ALPHA < dayPeak, 'night clouds are dimmer than the day puff');
      assert(GAME_CONFIG.NIGHT_CLOUD_ALPHA > 0, 'night clouds stay visible against the night sky');
      assert(
        compositedCloudChannel(GAME_CONFIG.NIGHT_CLOUD_ALPHA) <
          liftedSpriteChannel(GAME_CONFIG.NIGHT_DINO_BRIGHTNESS),
        'night clouds stay quieter than the night dino'
      );
      assert(
        compositedCloudChannel(GAME_CONFIG.NIGHT_CLOUD_ALPHA) <
          liftedSpriteChannel(GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS),
        'night clouds stay quieter than night cacti'
      );

      game.mode = MODES.UPDATED;
      game.score = 0;
      assertEquals(cloudPaintAlpha(), dayPeak, 'day Updated keeps the quieter day cloud');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_START);
      assertEquals(
        cloudPaintAlpha(),
        dayPeak,
        'the ease starts with the sky, still the quieter day cloud at the boundary'
      );
      game.score = scoreAtLight(350);
      const mid = dayPeak + (GAME_CONFIG.NIGHT_CLOUD_ALPHA - dayPeak) * 0.5;
      assert(
        Math.abs(cloudPaintAlpha() - mid) < 1e-9,
        'mid-twilight is halfway from the quieter day cloud to the night dim'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
      assert(
        cloudPaintAlpha() < dayPeak && cloudPaintAlpha() > GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'one point before night is still easing, not snapped'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'full night holds the soft dim'
      );
      game.score = 1000;
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'later night keeps the same static dim'
      );

      game.mode = MODES.DAILY;
      game.score = 0;
      assertEquals(cloudPaintAlpha(), dayPeak, 'Daily shares the quieter Updated day cloud');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'Daily shares the Updated night cloud dim'
      );

      game.mode = MODES.CLASSIC;
      game.score = 0;
      assertEquals(cloudPaintAlpha(), 1, 'Classic day clouds stay as they are');
      game.score = scoreAtLight(350);
      assertEquals(cloudPaintAlpha(), 1, 'Classic twilight clouds stay as they are');
      game.score = 1000;
      assertEquals(cloudPaintAlpha(), 1, 'Classic night clouds stay as they are');
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('reduced motion snaps to the static night dim instead of easing', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      game.mode = MODES.UPDATED;
      setReducedMotion(true);
      game.score = scoreAtLight(350);
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.DAY_CLOUD_ALPHA,
        'reduced motion keeps the quieter day cloud while the sky is still day'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.DAY_CLOUD_ALPHA,
        'reduced motion does not run the twilight ease'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'reduced motion still gets the static night dim'
      );
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setReducedMotion(false);
    }
  });

  it('?qaNight=1 dims Updated clouds immediately without moving the score', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      game.mode = MODES.UPDATED;
      game.score = 0;
      setQaFlag('night', true);
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'the existing night QA flag is enough to see the dim'
      );
      assertEquals(game.score, 0, 'the dim must not write the score');

      game.mode = MODES.CLASSIC;
      assertEquals(cloudPaintAlpha(), 1, 'QA night still leaves Classic clouds alone');
      assertEquals(game.score, 0, 'Classic QA night must not write the score');
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
    }
  });

  it('NIGHT_CLOUD_ALPHA override changes only the night dim', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      withTuning({ NIGHT_CLOUD_ALPHA: 0.2 }, () => {
        assertEquals(
          cloudPaintAlpha(),
          0.2,
          'a visual override should dim night clouds by the tuned amount'
        );
      });
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'clearing the override returns the configured night dim'
      );
      game.score = 0;
      withTuning({ NIGHT_CLOUD_ALPHA: 0.2 }, () => {
        assertEquals(
          cloudPaintAlpha(),
          GAME_CONFIG.DAY_CLOUD_ALPHA,
          'day clouds ignore the night override'
        );
      });
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      withTuning({ NIGHT_CLOUD_ALPHA: 'soft' }, () => {
        assertEquals(
          cloudPaintAlpha(),
          GAME_CONFIG.NIGHT_CLOUD_ALPHA,
          'a non-numeric override falls back to the configured dim'
        );
      });
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('DAY_CLOUD_ALPHA override changes only the day peak', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      game.mode = MODES.UPDATED;
      game.score = 0;
      withTuning({ DAY_CLOUD_ALPHA: 0.4 }, () => {
        assertEquals(
          cloudPaintAlpha(),
          0.4,
          'a visual override should quiet day clouds by the tuned amount'
        );
      });
      assertEquals(
        cloudPaintAlpha(),
        GAME_CONFIG.DAY_CLOUD_ALPHA,
        'clearing the override returns the configured day peak'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      withTuning({ DAY_CLOUD_ALPHA: 0.4 }, () => {
        assertEquals(
          cloudPaintAlpha(),
          GAME_CONFIG.NIGHT_CLOUD_ALPHA,
          'full night ignores the day override'
        );
      });
      game.score = 0;
      withTuning({ DAY_CLOUD_ALPHA: 'soft' }, () => {
        assertEquals(
          cloudPaintAlpha(),
          GAME_CONFIG.DAY_CLOUD_ALPHA,
          'a non-numeric override falls back to the configured day peak'
        );
      });
      game.mode = MODES.CLASSIC;
      game.score = 0;
      withTuning({ DAY_CLOUD_ALPHA: 0.4 }, () => {
        assertEquals(
          cloudPaintAlpha(),
          1,
          'Classic keeps its own full-opacity cloud when the day peak is tuned'
        );
      });
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('GET READY already paints the quieter day clouds, so playtest needs no query flag', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origState = game.state;
    const origGrace = game.graceFrames;
    const origFrame = game.animFrame;
    const origAlpha = ctx.globalAlpha;
    const origArc = ctx.arc;
    const seen = [];
    ctx.arc = function (...args) {
      // The sun is two arcs in the sun colour; only the cloud puffs count.
      if (ctx.fillStyle !== PALETTES.desert.sun) seen.push(ctx.globalAlpha);
      return origArc.apply(this, args);
    };
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      initClouds();
      game.mode = MODES.UPDATED;
      game.score = 0;
      game.state = STATE.WAITING;
      game.graceFrames = GAME_CONFIG.GRACE_FRAMES;
      ctx.globalAlpha = 1;
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      gameLoop();
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      assert(game.state === STATE.WAITING, 'one opening frame stays on GET READY');
      assertEquals(game.score, 0, 'painting the opening clouds must not write the score');
      assert(
        seen.length === GAME_CONFIG.CLOUD_COUNT * GAME_CONFIG.CLOUD_CIRCLES.length,
        'GET READY draws every cloud circle'
      );
      assert(
        seen.every((a) => a === GAME_CONFIG.DAY_CLOUD_ALPHA),
        'the opening screen uses the quieter day peak'
      );
      assertEquals(ctx.globalAlpha, 1, 'the opening cloud paint leaves the lane alone');
    } finally {
      ctx.arc = origArc;
      ctx.globalAlpha = origAlpha;
      game.mode = origMode;
      game.score = origScore;
      game.state = origState;
      game.graceFrames = origGrace;
      game.animFrame = origFrame;
      if (game.animationFrameId) cancelAnimationFrame(game.animationFrameId);
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('fills each cloud once so the night dim does not stack', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origFill = ctx.fill;
    let fills = 0;
    ctx.fill = function () {
      fills++;
      return origFill.apply(this, arguments);
    };
    try {
      setQaFlag('night', false);
      initClouds();
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      drawClouds();
      assertEquals(
        fills,
        GAME_CONFIG.CLOUD_COUNT,
        'each cloud is one fill so overlapping circles do not stack the night dim'
      );
      game.score = 0;
      fills = 0;
      drawClouds();
      assertEquals(fills, GAME_CONFIG.CLOUD_COUNT, 'day clouds use the same single fill');
    } finally {
      ctx.fill = origFill;
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
    }
  });

  it('paints the dim only around Updated night clouds and then clears it', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origAlpha = ctx.globalAlpha;
    const origRng = game.rng;
    let rngCalls = 0;
    game.rng = () => {
      rngCalls++;
      return origRng();
    };
    try {
      setQaFlag('night', false);
      initClouds();
      const before = game.clouds.map((c) => c.x + ',' + c.y + ',' + c.speed).join('|');
      game.mode = MODES.UPDATED;
      game.score = 0;
      ctx.globalAlpha = 1;
      const day = alphasDuringCloudPaint();
      assert(
        day.length === GAME_CONFIG.CLOUD_COUNT * GAME_CONFIG.CLOUD_CIRCLES.length,
        'day still paints every cloud circle'
      );
      assert(
        day.every((a) => a === GAME_CONFIG.DAY_CLOUD_ALPHA),
        'day clouds use the quieter day peak'
      );
      assertEquals(ctx.globalAlpha, 1, 'a day draw leaves the obstacle lane alone');
      assertEquals(ctx.fillStyle, PALETTES.desert.cloud, 'day ink is the palette cloud colour');

      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      ctx.globalAlpha = 0.8;
      const night = alphasDuringCloudPaint();
      assertEquals(night.length, day.length, 'night still paints the same circles');
      assert(
        night.every((a) => Math.abs(a - 0.8 * GAME_CONFIG.NIGHT_CLOUD_ALPHA) < 1e-9),
        'night paint multiplies the existing alpha by the soft dim'
      );
      assertEquals(ctx.globalAlpha, 0.8, 'the dim must not leak onto the dino or cacti');
      assertEquals(ctx.fillStyle, GAME_CONFIG.CLOUD_COLOR, 'night still uses the day cloud colour');
      assertEquals(
        game.clouds.map((c) => c.x + ',' + c.y + ',' + c.speed).join('|'),
        before,
        'painting clouds does not move them'
      );
      assertEquals(rngCalls, 0, 'painting clouds does not consume the run seed');

      game.mode = MODES.CLASSIC;
      game.score = 1000;
      ctx.globalAlpha = 1;
      const classic = alphasDuringCloudPaint();
      assert(
        classic.every((a) => a === 1),
        'Classic night paint stays day-bright'
      );
      assertEquals(ctx.globalAlpha, 1, 'Classic paint leaves the lane alone');
    } finally {
      game.rng = origRng;
      game.mode = origMode;
      game.score = origScore;
      ctx.globalAlpha = origAlpha;
      setQaFlag('night', false);
    }
  });
});

describe('Soft night clouds', () => {
  function cloudLifts(alpha) {
    const sky = [0x1a, 0x1a, 0x2e];
    const puff = [0xe8, 0xe8, 0xe8];
    return puff.map((channel, i) => (channel - sky[i]) * alpha);
  }

  function sum(levels) {
    return levels.reduce((total, n) => total + n, 0);
  }

  it('night clouds keep three-fifths of the old 0.35 band and stay a soft mound', () => {
    const now = GAME_CONFIG.NIGHT_CLOUD_ALPHA;
    const old = 0.35;
    const nowLifts = cloudLifts(now);
    const oldLifts = cloudLifts(old);
    const hill = [0x2d - 0x1a, 0x2d - 0x1a, 0x46 - 0x2e];
    const star = [
      (0xff - 0x1a) * GAME_CONFIG.NIGHT_STAR_ALPHA,
      (0xff - 0x1a) * GAME_CONFIG.NIGHT_STAR_ALPHA,
      (0xff - 0x2e) * GAME_CONFIG.NIGHT_STAR_ALPHA,
    ];
    assertEquals(now, 0.21, 'night clouds use the quieter dim');
    assertEquals(GAME_CONFIG.DAY_CLOUD_ALPHA, 0.9, 'day clouds keep their day peak');
    assertEquals(
      GAME_CONFIG.CLOUD_COLOR,
      '#e8e8e8',
      'the ink stays the day puff; the quiet is opacity'
    );
    assert(
      Math.abs(now - old * 0.6) < 1e-9,
      'the quieter dim keeps three-fifths of the old 0.35 band'
    );
    assert(sum(nowLifts) < sum(oldLifts) * 0.75, 'night clouds lose a real share of the old lift');
    assert(
      nowLifts.every((n, i) => n > hill[i]),
      'the mounds still sit lighter than the night hills'
    );
    assert(sum(star) > sum(nowLifts), 'large mounds stay under the night-star whisper');
    assert(now > 0.15, 'the puff still reads against the night sky');
    assert(now < GAME_CONFIG.DAY_CLOUD_ALPHA, 'twilight still eases downward');
    assert(GAME_CONFIG.NIGHT_GROUND_ALPHA - now >= 0.05, 'the road edge stays clearly firmer');
  });
});

describe('Night ground cool', () => {
  function withTuning(overrides, fn) {
    const orig = window.GAME_TUNING;
    window.GAME_TUNING = overrides;
    try {
      fn();
    } finally {
      window.GAME_TUNING = orig;
    }
  }

  // Night sky #1a1a2e showing through the day ground sprite #535353.
  function compositedGround(alpha) {
    const sky = [0x1a, 0x1a, 0x2e];
    const ground = [0x53, 0x53, 0x53];
    return sky.map((s, i) => s + (ground[i] - s) * alpha);
  }

  function relLuminance(channels) {
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  function dustLuminance() {
    const hex = GAME_CONFIG.NIGHT_LAND_DUST_COLOR;
    return relLuminance([
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ]);
  }

  it('eases Updated and Daily ground down after full night, cooler than the day strip', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      assert(GAME_CONFIG.NIGHT_GROUND_ALPHA < 1, 'night ground is dimmer than the day strip');
      assert(
        GAME_CONFIG.NIGHT_GROUND_ALPHA > 0,
        'night ground stays visible against the night sky'
      );
      assert(
        GAME_CONFIG.NIGHT_GROUND_ALPHA > GAME_CONFIG.NIGHT_CLOUD_ALPHA,
        'the running line stays firmer than the soft night clouds'
      );
      const night = compositedGround(GAME_CONFIG.NIGHT_GROUND_ALPHA);
      const day = compositedGround(1);
      assert(relLuminance(night) < relLuminance(day), 'night ground is dimmer than the day strip');
      assert(night[2] - night[0] > day[2] - day[0], 'night sky bleed cools the neutral day gray');
      assert(
        relLuminance(night) < dustLuminance(),
        'night ground stays quieter than the cooled foot dust'
      );
      assert(
        relLuminance(night) < 0x53 * GAME_CONFIG.NIGHT_DINO_BRIGHTNESS,
        'night ground stays quieter than the night dino'
      );
      assert(
        relLuminance(night) < 0x53 * GAME_CONFIG.NIGHT_OBSTACLE_BRIGHTNESS,
        'night ground stays quieter than night cacti'
      );

      game.mode = MODES.UPDATED;
      game.score = 0;
      assertEquals(groundPaintAlpha(), 1, 'day Updated keeps the day-bright ground');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_START);
      assertEquals(
        groundPaintAlpha(),
        1,
        'the ease starts with the sky, still day-bright at the boundary'
      );
      game.score = scoreAtLight(350);
      const mid = 1 + (GAME_CONFIG.NIGHT_GROUND_ALPHA - 1) * 0.5;
      assert(
        Math.abs(groundPaintAlpha() - mid) < 1e-9,
        'mid-twilight is halfway from day-bright to the night cool'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
      assert(
        groundPaintAlpha() < 1 && groundPaintAlpha() > GAME_CONFIG.NIGHT_GROUND_ALPHA,
        'one point before night is still easing, not snapped'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        groundPaintAlpha(),
        GAME_CONFIG.NIGHT_GROUND_ALPHA,
        'full night holds the cool dim'
      );
      game.score = 1000;
      assertEquals(
        groundPaintAlpha(),
        GAME_CONFIG.NIGHT_GROUND_ALPHA,
        'later night keeps the same static dim'
      );

      game.mode = MODES.DAILY;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        groundPaintAlpha(),
        GAME_CONFIG.NIGHT_GROUND_ALPHA,
        'Daily shares the Updated night ground cool'
      );

      game.mode = MODES.CLASSIC;
      game.score = 0;
      assertEquals(groundPaintAlpha(), 1, 'Classic day ground stays as it is');
      game.score = scoreAtLight(350);
      assertEquals(groundPaintAlpha(), 1, 'Classic twilight ground stays as it is');
      game.score = 1000;
      assertEquals(groundPaintAlpha(), 1, 'Classic night ground stays as it is');
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('reduced motion snaps to the static night dim instead of easing', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      game.mode = MODES.UPDATED;
      setReducedMotion(true);
      game.score = scoreAtLight(350);
      assertEquals(
        groundPaintAlpha(),
        1,
        'reduced motion keeps day-bright ground while the sky is still day'
      );
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1);
      assertEquals(groundPaintAlpha(), 1, 'reduced motion does not run the twilight ease');
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      assertEquals(
        groundPaintAlpha(),
        GAME_CONFIG.NIGHT_GROUND_ALPHA,
        'reduced motion still gets the static night ground'
      );
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setReducedMotion(false);
    }
  });

  it('?qaNight=1 cools Updated ground immediately without moving the score', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      game.mode = MODES.UPDATED;
      game.score = 0;
      setQaFlag('night', true);
      assertEquals(
        groundPaintAlpha(),
        GAME_CONFIG.NIGHT_GROUND_ALPHA,
        'the existing night QA flag is enough to see the cool'
      );
      assertEquals(game.score, 0, 'the cool must not write the score');

      game.mode = MODES.CLASSIC;
      assertEquals(groundPaintAlpha(), 1, 'QA night still leaves Classic ground alone');
      assertEquals(game.score, 0, 'Classic QA night must not write the score');
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
    }
  });

  it('NIGHT_GROUND_ALPHA override changes only the night dim', () => {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      game.mode = MODES.UPDATED;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      withTuning({ NIGHT_GROUND_ALPHA: 0.4 }, () => {
        assertEquals(
          groundPaintAlpha(),
          0.4,
          'a visual override should dim night ground by the tuned amount'
        );
      });
      assertEquals(
        groundPaintAlpha(),
        GAME_CONFIG.NIGHT_GROUND_ALPHA,
        'clearing the override returns the configured night dim'
      );
      game.score = 0;
      withTuning({ NIGHT_GROUND_ALPHA: 0.4 }, () => {
        assertEquals(groundPaintAlpha(), 1, 'day ground ignores the night override');
      });
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      withTuning({ NIGHT_GROUND_ALPHA: 'soft' }, () => {
        assertEquals(
          groundPaintAlpha(),
          GAME_CONFIG.NIGHT_GROUND_ALPHA,
          'a non-numeric override falls back to the configured dim'
        );
      });
    } finally {
      game.mode = origMode;
      game.score = origScore;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });

  it('paints the cool only around the ground blit and then clears it', () => {
    const origMode = game.mode;
    const origScore = game.score;
    const origAlpha = ctx.globalAlpha;
    const origGroundX = game.groundX;
    const origSpeed = game.currentSpeed;
    const origRng = game.rng;
    let rngCalls = 0;
    game.rng = () => {
      rngCalls++;
      return origRng();
    };
    const seen = [];
    const origDraw = ctx.drawImage;
    ctx.drawImage = function (...args) {
      seen.push(ctx.globalAlpha);
      return origDraw.apply(this, args);
    };
    try {
      setQaFlag('night', false);
      setReducedMotion(false);
      game.mode = MODES.UPDATED;
      game.groundX = -40;
      game.score = 0;
      ctx.globalAlpha = 1;
      drawGround();
      assertEquals(seen.length, 2, 'day still blits the strip twice so it can scroll');
      assert(
        seen.every((a) => a === 1),
        'day ground stays fully opaque'
      );
      assertEquals(ctx.globalAlpha, 1, 'a day draw leaves the obstacle lane alone');
      assertEquals(game.groundX, -40, 'painting ground does not scroll it');

      seen.length = 0;
      game.score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_END);
      ctx.globalAlpha = 0.8;
      drawGround();
      assertEquals(seen.length, 2, 'night still blits the same two tiles');
      assert(
        seen.every((a) => Math.abs(a - 0.8 * GAME_CONFIG.NIGHT_GROUND_ALPHA) < 1e-9),
        'night paint multiplies the existing alpha by the ground cool'
      );
      assertEquals(ctx.globalAlpha, 0.8, 'the cool must not leak onto the dino or cacti');
      assertEquals(game.groundX, -40, 'night paint does not scroll the strip');
      assertEquals(game.currentSpeed, origSpeed, 'night paint does not change speed');
      assertEquals(rngCalls, 0, 'painting ground does not consume the run seed');

      seen.length = 0;
      game.mode = MODES.CLASSIC;
      game.score = 1000;
      ctx.globalAlpha = 1;
      drawGround();
      assert(
        seen.every((a) => a === 1),
        'Classic night paint stays day-bright'
      );
      assertEquals(ctx.globalAlpha, 1, 'Classic paint leaves the lane alone');
      assertEquals(game.groundX, -40, 'Classic paint does not scroll the strip');
    } finally {
      ctx.drawImage = origDraw;
      game.rng = origRng;
      game.mode = origMode;
      game.score = origScore;
      game.groundX = origGroundX;
      ctx.globalAlpha = origAlpha;
      setQaFlag('night', false);
      setReducedMotion(false);
    }
  });
});

describe('Soft night ground', () => {
  function groundLifts(alpha) {
    const sky = [0x1a, 0x1a, 0x2e];
    const sprite = [0x53, 0x53, 0x53];
    return sprite.map((channel, i) => (channel - sky[i]) * alpha);
  }

  it('night ground keeps a quieter share of the old 0.55 band and stays the road edge', () => {
    const now = GAME_CONFIG.NIGHT_GROUND_ALPHA;
    const old = 0.55;
    const fullThreeFifths = old * 0.6;
    const nowLifts = groundLifts(now);
    const oldLifts = groundLifts(old);
    const sum = (levels) => levels.reduce((total, n) => total + n, 0);
    const groundRed = 0x1a + (0x53 - 0x1a) * now;
    const hillRed = parseInt(GAME_CONFIG.HILL_COLOR_NIGHT.slice(1, 3), 16);
    assertEquals(now, 0.42, 'night ground uses the quieter strip');
    assert(
      now > GAME_CONFIG.NIGHT_CLOUD_ALPHA,
      'the running line stays firmer than the soft night clouds'
    );
    assert(
      now - GAME_CONFIG.NIGHT_CLOUD_ALPHA >= 0.05,
      'the strip stays clearly above the night-cloud whisper'
    );
    assert(
      sum(nowLifts) < sum(oldLifts) * 0.85,
      'the strip loses a real share of the old 0.55 lift'
    );
    const threeFifthsRed = 0x1a + (0x53 - 0x1a) * fullThreeFifths;
    assert(
      fullThreeFifths > GAME_CONFIG.NIGHT_CLOUD_ALPHA,
      'a full three-fifths of 0.55 now sits above the quieter night clouds'
    );
    assert(
      Math.abs(threeFifthsRed - hillRed) < 1,
      'that step still lands on the night hills, so the strip stays at 0.42'
    );
    assert(groundRed > hillRed, 'the road edge stays lighter than the night hills');
  });
});

describe('Colour tints (Updated and Daily)', () => {
  function withTintState(mode, score, reduced, fn) {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(reduced);
      game.mode = mode;
      game.score = score;
      fn();
    } finally {
      setReducedMotion(false);
      game.mode = origMode;
      game.score = origScore;
    }
  }

  it('Classic is never tinted', () => {
    for (const score of [0, 150, 350, 900]) {
      withTintState(MODES.CLASSIC, score, false, () => {
        assertEquals(colourTintPhase(), null, 'Classic has no tint phase');
        assertEquals(skyGlowTint(), null, 'Classic has no horizon glow');
        assertEquals(groundTintColor(), '#535353', 'Classic keeps the original ground ink');
      });
    }
  });

  it('a run starts on the plain day look', () => {
    withTintState(MODES.UPDATED, 0, false, () => {
      assertEquals(skyGlowTint(), null, 'no glow at score 0');
      assertEquals(groundTintColor(), PALETTES.desert.ground, 'palette ground ink at score 0');
    });
  });

  it('the dusk glow and ground warmth build slowly through the day', () => {
    let lastAlpha = 0;
    for (const part of [0.2, 0.5, 0.8, 1]) {
      const score = scoreAtLight(GAME_CONFIG.DAY_NIGHT_START * part, MODES.UPDATED);
      withTintState(MODES.UPDATED, score, false, () => {
        const tint = skyGlowTint();
        assert(tint && tint.alpha > lastAlpha, `glow grows at score ${score}`);
        assertEquals(tint.color, GAME_CONFIG.DUSK_GLOW_COLOR, 'day glow is the dusk colour');
        lastAlpha = tint.alpha;
      });
    }
    withTintState(
      MODES.UPDATED,
      scoreAtLight(GAME_CONFIG.DAY_NIGHT_START, MODES.UPDATED),
      false,
      () => {
        assertEquals(skyGlowTint().alpha, GAME_CONFIG.DUSK_GLOW_ALPHA, 'full dusk at twilight');
        assertEquals(groundTintColor(), GAME_CONFIG.DUSK_GROUND_COLOR, 'ground fully warmed');
      }
    );
    withTintState(
      MODES.UPDATED,
      scoreAtLight(GAME_CONFIG.DAY_NIGHT_START / 2, MODES.UPDATED),
      false,
      () => {
        const mid = groundTintColor();
        assert(mid !== '#535353' && mid !== GAME_CONFIG.DUSK_GROUND_COLOR, 'halfway is in between');
      }
    );
  });

  it('twilight turns the glow and ground to the night colours', () => {
    withTintState(MODES.UPDATED, scoreAtLight(350, MODES.UPDATED), false, () => {
      const tint = skyGlowTint();
      assert(tint.color !== GAME_CONFIG.DUSK_GLOW_COLOR, 'mid-twilight has left dusk');
      assert(tint.color !== GAME_CONFIG.NIGHT_GLOW_COLOR, 'mid-twilight is not yet night');
    });
    withTintState(MODES.DAILY, scoreAtLight(GAME_CONFIG.DAY_NIGHT_END, MODES.DAILY), false, () => {
      const tint = skyGlowTint();
      assertEquals(tint.color, GAME_CONFIG.NIGHT_GLOW_COLOR, 'night glow colour');
      assertEquals(tint.alpha, GAME_CONFIG.NIGHT_GLOW_ALPHA, 'night glow alpha');
      assertEquals(groundTintColor(), GAME_CONFIG.NIGHT_GROUND_COLOR, 'night ground ink');
    });
  });

  it('reduced motion holds the day look, then snaps to night', () => {
    for (const score of [
      150,
      scoreAtLight(GAME_CONFIG.DAY_NIGHT_START),
      scoreAtLight(GAME_CONFIG.DAY_NIGHT_END - 1),
    ]) {
      withTintState(MODES.UPDATED, score, true, () => {
        assertEquals(skyGlowTint(), null, `no slow glow at score ${score}`);
        assertEquals(
          groundTintColor(),
          palette(score).ground,
          `ground holds the day ink at ${score}`
        );
      });
    }
    withTintState(
      MODES.UPDATED,
      scoreAtLight(GAME_CONFIG.DAY_NIGHT_END, MODES.UPDATED),
      true,
      () => {
        assertEquals(skyGlowTint().color, GAME_CONFIG.NIGHT_GLOW_COLOR, 'snaps to the night glow');
        assertEquals(groundTintColor(), GAME_CONFIG.NIGHT_GROUND_COLOR, 'snaps to night ground');
      }
    );
  });

  it('a bad tuned colour or alpha falls back to the default', () => {
    const orig = window.GAME_TUNING;
    window.GAME_TUNING = { DUSK_GROUND_COLOR: 'orange', DUSK_GLOW_ALPHA: 7 };
    try {
      withTintState(
        MODES.UPDATED,
        scoreAtLight(GAME_CONFIG.DAY_NIGHT_START, MODES.UPDATED),
        false,
        () => {
          assertEquals(groundTintColor(), GAME_CONFIG.DUSK_GROUND_COLOR, 'colour falls back');
          assertEquals(skyGlowTint().alpha, GAME_CONFIG.DUSK_GLOW_ALPHA, 'alpha falls back');
        }
      );
    } finally {
      window.GAME_TUNING = orig;
    }
  });

  it('the background paints the fade and the glow in every scene, and Classic paints neither', () => {
    // Where there is a second canvas the fade and the glow are stamped from
    // ready-painted copies (drawImage); otherwise they are painted straight
    // on as gradients. Either way Updated paints two, and Classic none.
    const origFill = ctx.fillRect;
    const origDraw = ctx.drawImage;
    const origGradient = ctx.createLinearGradient;
    let paints = 0;
    ctx.createLinearGradient = () => {
      paints++;
      return { addColorStop: () => {} };
    };
    ctx.drawImage = () => paints++;
    ctx.fillRect = () => {};
    try {
      withTintState(MODES.UPDATED, 200, false, () => drawBackground());
      assertEquals(paints, 2, 'Updated paints the sky fade and one horizon glow');
      withTintState(MODES.CLASSIC, 200, false, () => drawBackground());
      assertEquals(paints, 2, 'Classic paints neither');
    } finally {
      ctx.fillRect = origFill;
      ctx.drawImage = origDraw;
      if (origGradient) ctx.createLinearGradient = origGradient;
      else delete ctx.createLinearGradient;
    }
  });

  it('the ground sprite is only swapped when the ink changes', () => {
    withTintState(MODES.CLASSIC, 900, false, () => {
      assert(groundSpriteForTint() === groundImage, 'Classic draws the original sprite');
    });
    withTintState(MODES.CLASSIC, 0, false, () => {
      assert(groundSpriteForTint() === groundImage, 'Classic at score 0 draws it too');
    });
  });

  it('tints never touch gameplay randomness', () => {
    const origRng = game.rng;
    let calls = 0;
    game.rng = () => {
      calls++;
      return 0.5;
    };
    try {
      withTintState(MODES.DAILY, 250, false, () => {
        skyGlowTint();
        groundTintColor();
        drawBackground();
      });
      assertEquals(calls, 0, 'no game.rng() calls');
    } finally {
      game.rng = origRng;
    }
  });
});

describe('Colour table', () => {
  function inMode(mode, score, reduced, fn) {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(reduced);
      game.mode = mode;
      game.score = score;
      return fn();
    } finally {
      setReducedMotion(false);
      game.mode = origMode;
      game.score = origScore;
    }
  }
  const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  // WCAG relative luminance and contrast ratio.
  function luminance(c) {
    const lin = c.map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }
  function contrast(a, b) {
    const x = luminance(a);
    const y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  // The same colour with its hue thrown away, as a colour-blind check.
  function greyOf(c) {
    const g = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
    return [g, g, g];
  }
  const ROLES = ['sky', 'hill', 'cloud', 'ground', 'bird', 'rexFar', 'rexInk'];
  function inks(row) {
    const list = [row.ground, row.bird, row.rexFar, ...row.rex];
    if (row.cactus) list.push(row.cactus);
    return list;
  }
  function backdrops(row) {
    return [row.sky, row.hill].concat(row.horizon ? [row.horizon] : []);
  }

  it('every row fills every role with a colour', () => {
    for (const name of Object.keys(PALETTES)) {
      const row = PALETTES[name];
      for (const role of ROLES) {
        assert(/^#[0-9a-f]{6}$/.test(row[role]), name + '.' + role + ' is a 6-digit hex colour');
      }
      assertEquals(row.rex.length, 3, name + ' shades Rex top, middle and bottom');
      row.rex.forEach((c) => assert(/^#[0-9a-f]{6}$/.test(c), name + ' Rex shade is a hex colour'));
      for (const role of ['horizon', 'sun', 'cactus']) {
        assert(
          row[role] === null || /^#[0-9a-f]{6}$/.test(row[role]),
          name + '.' + role + ' is a hex colour or null'
        );
      }
    }
  });

  it('Rex and the obstacles keep 3:1 contrast on every row, in colour and in greyscale', () => {
    for (const name of Object.keys(PALETTES)) {
      const row = PALETTES[name];
      for (const ink of inks(row)) {
        for (const back of backdrops(row)) {
          const label = name + ' ' + ink + ' on ' + back;
          assert(contrast(rgb(ink), rgb(back)) >= 3, label + ' passes 3:1');
          assert(
            contrast(greyOf(rgb(ink)), greyOf(rgb(back))) >= 3,
            label + ' passes 3:1 with the colour taken away'
          );
        }
      }
    }
  });

  it('Rex and the obstacles are the darkest things on screen; scenery stays pale', () => {
    for (const name of Object.keys(PALETTES)) {
      const row = PALETTES[name];
      const darkestScenery = Math.min(...backdrops(row).map((c) => luminance(rgb(c))));
      const lightestInk = Math.max(...inks(row).map((c) => luminance(rgb(c))));
      assert(lightestInk < darkestScenery, name + ': every ink is darker than every backdrop');
      assert(
        contrast(rgb(row.hill), rgb(row.sky)) < 1.6,
        name + ': hills stay a soft shape behind the lane'
      );
    }
  });

  it('Classic only ever gets the original grey row', () => {
    const row = PALETTES.classic;
    for (const score of [0, 350, 900]) {
      assert(
        inMode(MODES.CLASSIC, score, false, () => palette()) === row,
        'Classic uses the grey row at score ' + score
      );
    }
    assertEquals(row.sky, '#ffffff', 'white sky');
    assertEquals(row.ground, '#535353', 'the sprite ink');
    assertEquals(row.horizon, null, 'no sky fade');
    assertEquals(row.sun, null, 'no sun');
    assertEquals(row.cactus, null, 'the cactus sprite as drawn');
    const greys = [row.sky, row.hill, row.cloud, row.ground, row.bird, row.rexFar, ...row.rex];
    greys.forEach((hex) => {
      const c = rgb(hex);
      assert(c[0] === c[1] && c[1] === c[2], hex + ' is a neutral grey');
    });
    inMode(MODES.CLASSIC, 0, false, () => {
      assertEquals(sunPaint(), null, 'Classic draws no sun');
      assert(cactusSprite() === obstacleImage, 'Classic draws the original cactus');
      assertEquals(cloudPaintColor(), GAME_CONFIG.CLOUD_COLOR, 'Classic keeps its cloud ink');
    });
  });

  it('Updated and Daily get the Tinted ink row', () => {
    assert(inMode(MODES.UPDATED, 0, false, () => palette()) === PALETTES.desert, 'Updated');
    assert(inMode(MODES.DAILY, 0, false, () => palette()) === PALETTES.desert, 'Daily');
    const mid = rgb(PALETTES.desert.rex[1]);
    assert(mid[1] > mid[0] && mid[1] > mid[2], 'Rex is tinted green');
    const cactus = rgb(PALETTES.desert.cactus);
    assert(cactus[1] > cactus[0] && cactus[1] > cactus[2], 'the cactus is tinted green');
  });

  it('daylight is 1 by day, eases out across twilight and is 0 at night', () => {
    const at = (score, reduced) => inMode(MODES.UPDATED, score, reduced, () => daylight());
    assertEquals(at(0, false), 1, 'full light at the start');
    assertEquals(
      at(scoreAtLight(GAME_CONFIG.DAY_NIGHT_START, MODES.UPDATED), false),
      1,
      'still full as twilight starts'
    );
    assertEquals(at(scoreAtLight(350, MODES.UPDATED), false), 0.5, 'half way through twilight');
    assertEquals(
      at(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END, MODES.UPDATED), false),
      0,
      'none at night'
    );
    assertEquals(at(scoreAtLight(350, MODES.UPDATED), true), 1, 'reduced motion holds the day');
    assertEquals(
      at(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END, MODES.UPDATED), true),
      0,
      'then snaps to night'
    );
  });

  it('the sun sinks and fades with the score, and reduced motion holds it still', () => {
    const at = (score, reduced) => inMode(MODES.UPDATED, score, reduced, () => sunPaint());
    const start = at(0, false);
    const later = at(scoreAtLight(200, MODES.UPDATED), false);
    const twilight = at(scoreAtLight(350, MODES.UPDATED), false);
    assertEquals(start.color, PALETTES.desert.sun, 'the sun is the palette accent');
    assertEquals(start.alpha, PALETTES.desert.sunAlpha, 'full strength at the start');
    assert(later.y > start.y, 'it sinks as the day goes on');
    assertEquals(later.x, start.x, 'it never slides sideways');
    assert(twilight.alpha < later.alpha, 'it fades across twilight');
    assertEquals(
      at(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END, MODES.UPDATED), false),
      null,
      'gone at night'
    );
    assert(
      twilight.y + 15 < GAME_CONFIG.CANVAS_H * 0.6,
      'even at its lowest the disc stays up in the sky, above the obstacle lane'
    );
    assertEquals(
      at(scoreAtLight(250, MODES.UPDATED), true).y,
      start.y,
      'reduced motion holds it still'
    );
    assertEquals(
      at(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END, MODES.UPDATED), true),
      null,
      'and drops it at nightfall'
    );
  });

  it('clouds ease from the palette colour to the night puff', () => {
    const at = (score) => inMode(MODES.UPDATED, score, false, () => cloudPaintColor());
    assertEquals(at(0), PALETTES.desert.cloud, 'palette cloud by day');
    assertEquals(
      at(scoreAtLight(GAME_CONFIG.DAY_NIGHT_END, MODES.UPDATED)),
      GAME_CONFIG.CLOUD_COLOR,
      'night puff at night'
    );
  });

  it('every cactus shape is drawn from the tinted copy: single, tall and cluster', () => {
    const origObstacles = game.obstacles;
    const origDraw = ctx.drawImage;
    const drawn = [];
    ctx.drawImage = (image) => drawn.push(image);
    try {
      inMode(MODES.UPDATED, 0, false, () => {
        for (const id of ['small', 'big', 'cluster']) {
          game.obstacles = [];
          spawnObstacle(GAME_CONFIG.OBSTACLE_TYPES.find((t) => t.id === id));
          drawn.length = 0;
          drawObstacles();
          assert(drawn.length > 0, id + ' draws at least one sprite');
          assert(
            drawn.every((image) => image === cactusSprite()),
            id + ' draws the palette cactus, never the plain sprite'
          );
        }
      });
    } finally {
      ctx.drawImage = origDraw;
      game.obstacles = origObstacles;
    }
  });

  it('the colour table never touches gameplay randomness or the course', () => {
    const origRng = game.rng;
    let calls = 0;
    game.rng = () => {
      calls++;
      return 0.5;
    };
    try {
      for (const mode of [MODES.CLASSIC, MODES.UPDATED, MODES.DAILY]) {
        inMode(mode, 250, false, () => {
          palette();
          sunPaint();
          cactusSprite();
          drawBackground();
        });
      }
      assertEquals(calls, 0, 'no game.rng() calls');
    } finally {
      game.rng = origRng;
    }
  });
});

describe('Eras', () => {
  function eraState(mode, score, reduced, fn) {
    const origMode = game.mode;
    const origScore = game.score;
    try {
      setQaFlag('night', false);
      setReducedMotion(reduced);
      game.mode = mode;
      game.score = score;
      return fn();
    } finally {
      setReducedMotion(false);
      game.mode = origMode;
      game.score = origScore;
    }
  }
  const second = () => ERAS[1];

  it('every era has a row in the colour table, and the list is in score order', () => {
    assertEquals(ERAS[0].from, 0, 'the first era starts the run');
    ERAS.forEach((era, i) => {
      assert(PALETTES[era.id] && era.id !== 'classic', era.id + ' has its own row');
      assert(typeof era.name === 'string' && era.name.length > 0, era.id + ' has a name');
      if (i > 0) assert(era.from > ERAS[i - 1].from, era.id + ' comes after the era before it');
    });
    assertEquals(ERAS[0].id, 'desert', 'a run starts in the desert');
    assertEquals(second().id, 'canyon', 'the canyon is next');
    assertEquals(ERAS[2].id, 'swamp', 'then the swamp');
    assertEquals(ERAS[3].id, 'volcano', 'then the volcano');
  });

  it('the score decides the era', () => {
    eraState(MODES.UPDATED, 0, false, () => {
      assertEquals(eraAt().id, 'desert', 'score 0');
      assertEquals(eraAt(second().from - 1).id, 'desert', 'one point before the canyon');
      assertEquals(eraAt(second().from).id, 'canyon', 'the canyon starts on its score');
    });
  });

  it('the colours ease in over ERA_FADE points, a whole point at a time', () => {
    const from = second().from;
    eraState(MODES.UPDATED, 0, false, () => {
      assert(palette(from - 1) === PALETTES.desert, 'still the desert row just before');
      assertEquals(palette(from).sky, PALETTES.desert.sky, 'the first canyon frame looks the same');
      const mid = palette(from + ERA_FADE / 2);
      assert(mid.sky !== PALETTES.desert.sky && mid.sky !== PALETTES.canyon.sky, 'part-way sky');
      assert(mid.ground !== PALETTES.desert.ground, 'the ground line moves with it');
      assertEquals(mid.rex.length, 3, 'a part-way row still shades Rex');
      assert(palette(from + ERA_FADE / 2 + 0.4) === mid, 'no new colours inside one point');
      assert(palette(from + ERA_FADE) === PALETTES.canyon, 'then the canyon row itself');
      assert(palette(from + ERA_FADE + 100) === PALETTES.canyon, 'and it stays');
    });
  });

  it('each later era eases in from the one before it', () => {
    eraState(MODES.UPDATED, 0, false, () => {
      for (let i = 1; i < ERAS.length; i++) {
        const before = PALETTES[ERAS[i - 1].id];
        const row = PALETTES[ERAS[i].id];
        const from = ERAS[i].from;
        assert(from - ERAS[i - 1].from > ERA_FADE, ERAS[i].id + ' starts after the last fade ends');
        assert(palette(from - 1) === before, ERAS[i].id + ': the era before, up to its score');
        const mid = palette(from + ERA_FADE / 2);
        assert(mid.hill !== before.hill && mid.hill !== row.hill, ERAS[i].id + ': part-way hills');
        assert(palette(from + ERA_FADE) === row, ERAS[i].id + ': then its own row');
      }
    });
  });

  it('reduced motion snaps to the new era', () => {
    const from = second().from;
    eraState(MODES.UPDATED, 0, true, () => {
      assert(palette(from - 1) === PALETTES.desert, 'desert before');
      assert(palette(from) === PALETTES.canyon, 'canyon at once');
    });
  });

  it('the sky, hills and ground follow the era; Daily shares it', () => {
    const score = second().from + ERA_FADE + ERA_DAWN + ERA_MORNING; // the canyon's noon
    for (const mode of [MODES.UPDATED, MODES.DAILY]) {
      eraState(mode, score, true, () => {
        assertEquals(getBackgroundColor(score), PALETTES.canyon.sky, mode + ' sky');
        assertEquals(getHillColor(score), PALETTES.canyon.hill, mode + ' hills');
        assertEquals(groundTintColor(), PALETTES.canyon.ground, mode + ' ground line');
        assertEquals(sunPaint().color, PALETTES.canyon.sun, mode + ' sun');
      });
    }
  });

  it('each era has its own day: night falls before the next era and dawn follows', () => {
    const dusk = GAME_CONFIG.DAY_NIGHT_START;
    const night = GAME_CONFIG.DAY_NIGHT_END;
    assertEquals(eraLightScore(0), 0, 'a run starts at clear noon');
    for (let i = 1; i < ERAS.length; i++) {
      const from = ERAS[i].from;
      const id = ERAS[i].id;
      assert(from - ERAS[i - 1].from >= 200, id + ': the era before is long enough for a day');
      const twilightAt = from - ERA_NIGHT_LEAD - ERA_TWILIGHT;
      assertEquals(eraLightScore(twilightAt), dusk, id + ': twilight starts at full dusk glow');
      assertEquals(eraLightScore(twilightAt + ERA_TWILIGHT / 2), (dusk + night) / 2, id + ': dims');
      assertEquals(eraLightScore(from - ERA_NIGHT_LEAD), night, id + ': night before the change');
      assertEquals(eraLightScore(from - 0.01), night, id + ': still night as the era ends');
      assertEquals(eraLightScore(from), night, id + ': the era opens in the dark');
      assertEquals(eraLightScore(from + ERA_FADE), night, id + ': dark until the colours are in');
      assertEquals(
        eraLightScore(from + ERA_FADE + ERA_DAWN / 2),
        (dusk + night) / 2,
        id + ': dawn brightens'
      );
      assertEquals(eraLightScore(from + ERA_FADE + ERA_DAWN), dusk, id + ': sunrise glow');
      assertEquals(
        eraLightScore(from + ERA_FADE + ERA_DAWN + ERA_MORNING),
        0,
        id + ': the glow clears by noon'
      );
    }
  });

  it('the light never jumps from one point of score to the next', () => {
    let last = eraLightScore(0);
    for (let score = 0.25; score <= 2000; score += 0.25) {
      const now = eraLightScore(score);
      assert(Math.abs(now - last) <= 4, 'smooth at score ' + score + ': ' + last + ' to ' + now);
      assert(now >= 0 && now <= GAME_CONFIG.DAY_NIGHT_END, 'on the scale at score ' + score);
      last = now;
    }
  });

  it('after the last era the day keeps turning every ERA_DAY_LENGTH points', () => {
    const lastFrom = ERAS[ERAS.length - 1].from;
    const noon = ERA_FADE + ERA_DAWN + ERA_MORNING;
    for (const lap of [0, 1, 4]) {
      const at = lastFrom + lap * ERA_DAY_LENGTH;
      assertEquals(eraLightScore(at + noon), 0, 'noon on lap ' + lap);
      assertEquals(eraLightScore(at + ERA_DAY_LENGTH - 1), GAME_CONFIG.DAY_NIGHT_END, 'then night');
    }
  });

  it("the colours change in the dark, and the sky follows the era's day in Updated and Daily", () => {
    for (const mode of [MODES.UPDATED, MODES.DAILY]) {
      for (let i = 1; i < ERAS.length; i++) {
        const from = ERAS[i].from;
        for (const score of [from - 1, from, from + ERA_FADE / 2, from + ERA_FADE]) {
          eraState(mode, score, false, () => {
            assertEquals(getBackgroundColor(score), '#1a1a2e', mode + ' night sky at ' + score);
            assertEquals(daylight(), 0, mode + ' no daylight at ' + score);
          });
        }
        const noon = from + ERA_FADE + ERA_DAWN + ERA_MORNING;
        eraState(mode, noon, false, () => {
          assertEquals(getBackgroundColor(noon), PALETTES[ERAS[i].id].sky, mode + ' day sky');
          assertEquals(daylight(), 1, mode + ' full daylight at noon');
          assertEquals(skyGlowTint(), null, mode + ' no glow at noon');
        });
      }
    }
  });

  it('Classic keeps its one night: the raw score, and it never ends', () => {
    eraState(MODES.CLASSIC, 0, false, () => {
      for (const score of [0, 150, 299, 350, 400, 620, 1000, 2400]) {
        assertEquals(scoreForNightSky(score), score, 'Classic reads the raw score at ' + score);
      }
      assertEquals(getBackgroundColor(2400), '#1a1a2e', 'Classic is still night far into a run');
    });
  });

  it('?qaNight=1 still holds full night at any score', () => {
    eraState(MODES.UPDATED, 0, false, () => {
      setQaFlag('night', true);
      try {
        for (const score of [0, 100, 340, 600]) {
          assert(scoreForNightSky(score) >= GAME_CONFIG.DAY_NIGHT_END, 'night at ' + score);
        }
      } finally {
        setQaFlag('night', false);
      }
    });
  });

  it('the stars leave at dawn and a fresh field comes with the next night', () => {
    const origMode = game.mode;
    const step = () => {
      game.state = STATE.RUNNING;
      game.obstacles.length = 0;
      gameLoop();
      cancelAnimationFrame(game.animationFrameId);
    };
    try {
      setReducedMotion(false);
      game.mode = MODES.UPDATED;
      resetGame();
      cancelAnimationFrame(game.animationFrameId);
      game.graceFrames = 0;
      const from = second().from;
      game.score = from - 5;
      step();
      assert(game.starsInitialised, 'stars are out in the night before the era change');
      for (let i = 0; i < 60; i++) step();
      game.score = from + ERA_FADE + ERA_DAWN / 2;
      step();
      assert(game.starsInitialised, 'still there at dawn');
      const dawn = starPaintAlpha();
      assert(dawn > 0 && dawn < GAME_CONFIG.NIGHT_STAR_ALPHA, 'but fading with the dark');
      game.score = from + ERA_FADE + ERA_DAWN + ERA_MORNING;
      step();
      assert(!game.starsInitialised, 'put away by day');
      assertEquals(game.stars.length, 0, 'no stars kept');
      game.score = ERAS[2].from - 5;
      step();
      assert(game.starsInitialised, 'and back for the next night');
      assertEquals(game.stars.length, GAME_CONFIG.STAR_COUNT, 'a full field again');
      assertEquals(game.starFadeFrames, 1, 'fading in from the start');
    } finally {
      game.mode = origMode;
      resetGame();
      cancelAnimationFrame(game.animationFrameId);
    }
  });

  it('Game Over says how far the run got, once it has left the first era', () => {
    eraState(MODES.UPDATED, 0, false, () => {
      assertEquals(reachedEraLine(), null, 'nothing at score 0');
      game.score = second().from - 0.5;
      assertEquals(reachedEraLine(), null, 'nothing for a run that ended in the desert');
      ERAS.slice(1).forEach((era) => {
        game.score = era.from + 0.4;
        assertEquals(reachedEraLine(), 'REACHED ' + era.name.toUpperCase(), era.id + ' line');
      });
      game.mode = MODES.DAILY;
      assert(reachedEraLine() !== null, 'Daily says it too');
      game.mode = MODES.CLASSIC;
      assertEquals(reachedEraLine(), null, 'Classic never does');
    });
  });

  it('the reached line is painted once on the Game Over card, and only there is an era to name', () => {
    const origFill = ctx.fillText;
    const origState = game.state;
    const texts = [];
    ctx.fillText = (text) => texts.push(String(text));
    try {
      eraState(MODES.UPDATED, second().from + 5, false, () => {
        game.state = STATE.DEAD;
        drawGameOverScreen();
        assertEquals(texts.filter((t) => t === 'REACHED THE CANYON').length, 1, 'painted once');
        texts.length = 0;
        game.score = 40;
        drawGameOverScreen();
        assertEquals(
          texts.filter((t) => t.indexOf('REACHED') === 0).length,
          0,
          'not in the desert'
        );
        game.score = second().from + 5;
        game.mode = MODES.DAILY;
        const origTip = game.moveTip;
        try {
          game.moveTip = null;
          texts.length = 0;
          drawGameOverScreen();
          assertEquals(texts.filter((t) => t === 'REACHED THE CANYON').length, 1, 'Daily too');
          game.moveTip = 'Hold Down to slide';
          texts.length = 0;
          drawGameOverScreen();
          assertEquals(
            texts.filter((t) => t.indexOf('REACHED') === 0).length,
            0,
            'a Daily move tip has that row first'
          );
        } finally {
          game.moveTip = origTip;
        }
      });
    } finally {
      ctx.fillText = origFill;
      game.state = origState;
      ctx.globalAlpha = 1;
    }
  });

  it('Classic has no eras', () => {
    for (const score of [0, second().from, second().from + ERA_FADE, 900]) {
      eraState(MODES.CLASSIC, score, false, () => {
        assert(palette() === PALETTES.classic, 'Classic keeps the grey row at score ' + score);
      });
    }
  });

  it('an era never changes the obstacles: Rex, cactus and bird inks are the same in every era', () => {
    ERAS.forEach((era) => {
      const row = PALETTES[era.id];
      assertEquals(row.cactus, PALETTES.desert.cactus, era.id + ' cactus ink');
      assertEquals(row.bird, PALETTES.desert.bird, era.id + ' bird ink');
      assertEquals(row.rex.join(), PALETTES.desert.rex.join(), era.id + ' Rex ink');
    });
  });

  it('eras never touch gameplay randomness', () => {
    const origRng = game.rng;
    let calls = 0;
    game.rng = () => {
      calls++;
      return 0.5;
    };
    try {
      eraState(MODES.DAILY, second().from + 5, false, () => {
        palette();
        eraAt();
        drawBackground();
      });
      assertEquals(calls, 0, 'no game.rng() calls');
    } finally {
      game.rng = origRng;
    }
  });
});

describe('Readable labels on phones (R1)', () => {
  const withCanvasScale = (scale, fn) => {
    const orig = canvasCssScale;
    canvasCssScale = scale;
    try {
      fn();
    } finally {
      canvasCssScale = orig;
    }
  };

  it('desktop (canvas at or above full size) keeps every label as designed', () => {
    withCanvasScale(2.1, () => {
      [11, 12, 13, 14, 15, 16].forEach((px) => assertEquals(labelPx(px), px, px + 'px kept'));
    });
    withCanvasScale(1, () => assertEquals(labelPx(11), 11, 'scale 1 kept'));
  });

  it('on an iPhone 13 (374px canvas) every small label is at least 12 CSS px on screen', () => {
    withCanvasScale(374 / 600, () => {
      [11, 12, 13, 14, 15, 16].forEach((px) => {
        const onScreen = labelPx(px) * canvasCssScale;
        assert(onScreen >= 12, px + 'px label is ' + onScreen.toFixed(1) + ' CSS px on screen');
      });
    });
  });

  it('never grows a label past the cap, and never shrinks one', () => {
    withCanvasScale(0.3, () => {
      assertEquals(labelPx(11), 20, 'a tiny canvas is capped at 20 logical px');
      assertEquals(labelPx(28), 28, 'a big label is left alone');
    });
  });

  it('resizing measures the scale the labels read', () => {
    const orig = canvasCssScale;
    initCanvasScale();
    assert(canvasCssScale > 0, 'scale measured');
    assertEquals(
      canvasCssScale,
      parseFloat(canvas.style.width) / GAME_CONFIG.CANVAS_W,
      'scale is CSS width / 600'
    );
    canvasCssScale = orig;
  });
});

describe('Game Over keeps the run scene (R2)', () => {
  const recordGameOverPaint = () => {
    const calls = [];
    const orig = { fillRect: ctx.fillRect, drawImage: ctx.drawImage };
    ctx.fillRect = (x, y, w, h) => calls.push(['fillRect', ctx.fillStyle, w, h]);
    ctx.drawImage = () => calls.push(['drawImage']);
    try {
      drawGameOverScreen();
    } finally {
      ctx.fillRect = orig.fillRect;
      ctx.drawImage = orig.drawImage;
    }
    return calls;
  };
  const dimIndex = (calls) =>
    calls.findIndex(
      (c) =>
        c[0] === 'fillRect' &&
        String(c[1]).replace(/\s/g, '') === 'rgba(0,0,0,0.6)' &&
        c[2] === GAME_CONFIG.CANVAS_W &&
        c[3] === GAME_CONFIG.CANVAS_H
    );

  ['classic', 'updated'].forEach((mode) => {
    it(mode + ': the last frame is painted, then dimmed, under the card', () => {
      const origMode = game.mode;
      const origFill = ctx.fillStyle;
      resetGame();
      game.mode = mode;
      game.state = STATE.DEAD;
      game.obstacles.push({ x: 120, y: 150, width: 20, height: 40, type: 'small' });
      Animations.deathAnimFrame = deathAnimFrames();
      const calls = recordGameOverPaint();
      const dim = dimIndex(calls);
      assert(dim > 0, 'one full-canvas 0.6 dim is painted');
      const sceneDraws = calls.slice(0, dim).filter((c) => c[0] === 'drawImage').length;
      assert(sceneDraws >= 2, 'dino and obstacle are drawn before the dim (' + sceneDraws + ')');
      assertEquals(
        calls.filter((c) => c[0] === 'fillRect' && c[2] === GAME_CONFIG.CANVAS_W).length >= 1,
        true,
        'background painted'
      );
      game.mode = origMode;
      ctx.fillStyle = origFill;
      resetGame();
    });
  });

  it('repainting twice does not stack the dim (one dim per paint)', () => {
    resetGame();
    game.state = STATE.DEAD;
    Animations.deathAnimFrame = deathAnimFrames();
    const first = recordGameOverPaint().filter((c) => dimIndex([c]) === 0).length;
    const second = recordGameOverPaint().filter((c) => dimIndex([c]) === 0).length;
    assertEquals(first, 1, 'one dim in the first paint');
    assertEquals(second, 1, 'one dim in the second paint');
    resetGame();
  });

  it('white score text over the dimmed day sky keeps at least 4.5:1 contrast', () => {
    const lum = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const dimmedWhite = Math.round(255 * (1 - 0.6));
    const ratio = (1 + 0.05) / (lum(dimmedWhite) + 0.05);
    assert(ratio >= 4.5, 'contrast ' + ratio.toFixed(2) + ':1');
  });
});

describe('Game Over text contrast (A1)', () => {
  const lumA1 = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  // The lightest thing behind the card: the white day sky under the dim.
  const dimmedSky = Math.round(255 * (1 - 0.6));
  const skyHex = '#' + dimmedSky.toString(16).padStart(2, '0').repeat(3);
  const contrastA1 = (hex) => (lumA1(hex) + 0.05) / (lumA1(skyHex) + 0.05);
  const toHex = (style) => {
    if (style === 'white') return '#ffffff';
    if (/^#[0-9a-f]{6}$/i.test(style)) return style;
    return null; // anything translucent fails below
  };

  it('every Game Over text colour is opaque and meets 4.5:1 over the dimmed sky', () => {
    const scenarios = [
      () => {
        game.mode = 'updated';
        game.highScore = 0;
      },
      () => {
        game.mode = 'updated';
        game.highScore = 999;
      },
      () => {
        game.mode = 'daily';
        game.isNewTodayBest = true;
      },
      () => {
        game.mode = 'daily';
        game.isNewTodayBest = false;
        game.dailyBest = 999;
      },
    ];
    const orig = {
      mode: game.mode,
      highScore: game.highScore,
      dailyBest: game.dailyBest,
      isNewTodayBest: game.isNewTodayBest,
      fillText: ctx.fillText,
      fillStyle: ctx.fillStyle,
    };
    const seen = [];
    ctx.fillText = (text) => seen.push([String(text), ctx.fillStyle]);
    try {
      scenarios.forEach((setup) => {
        resetGame();
        setup();
        game.state = STATE.DEAD;
        game.score = 16;
        Animations.deathAnimFrame = deathAnimFrames();
        drawGameOverScreen();
        drawDailyDeathHint();
      });
    } finally {
      ctx.fillText = orig.fillText;
      ctx.fillStyle = orig.fillStyle;
      game.mode = orig.mode;
      game.highScore = orig.highScore;
      game.dailyBest = orig.dailyBest;
      game.isNewTodayBest = orig.isNewTodayBest;
      resetGame();
    }
    assert(seen.length > 10, 'captured the card text (' + seen.length + ')');
    seen.forEach(([text, style]) => {
      const hex = toHex(style);
      assert(hex, '"' + text + '" is drawn in an opaque colour, not ' + style);
      const ratio = contrastA1(hex);
      assert(ratio >= 4.5, '"' + text + '" ' + style + ' is ' + ratio.toFixed(2) + ':1');
    });
  });
});

describe('First run shows the plain score (R3)', () => {
  const dieWithR3 = (score) => {
    game.state = STATE.RUNNING;
    game.graceFrames = 0;
    game.score = score;
    game.obstacles.push({ x: dino.x, y: GAME_CONFIG.CANVAS_H - 40, width: 20, height: 40 });
    gameLoop();
    cancelAnimationFrame(game.animationFrameId);
  };
  const gameOverTextR3 = () => {
    const texts = [];
    const orig = ctx.fillText;
    ctx.fillText = (t) => texts.push(String(t));
    const anim = Animations.deathAnimFrame;
    Animations.deathAnimFrame = deathAnimFrames();
    try {
      drawGameOverScreen();
    } finally {
      ctx.fillText = orig;
      Animations.deathAnimFrame = anim;
    }
    return texts;
  };

  it('a first-ever run shows SCORE, not NEW BEST; the next record does', () => {
    const origMode = game.mode;
    const origHigh = game.highScore;
    try {
      game.mode = 'updated';
      resetGame();
      game.highScore = 0;
      dieWithR3(16);
      assert(game.isFirstRun && !game.isNewBest, 'first run, not a new best');
      assertEquals(game.highScore, 16, 'the score is still saved as the best');
      const first = gameOverTextR3();
      assert(first.includes('SCORE'), 'plain score label');
      assert(!first.some((t) => t.includes('NEW BEST')), 'no NEW BEST');
      assert(first.includes('00016'), 'the score');

      resetGame();
      dieWithR3(40);
      assert(game.isNewBest && !game.isFirstRun, 'a real record is a new best');
      assert(
        gameOverTextR3().some((t) => t.includes('NEW BEST')),
        'NEW BEST shows'
      );

      resetGame();
      dieWithR3(5);
      assert(!game.isNewBest && !game.isFirstRun, 'a worse run is a normal death');
    } finally {
      game.highScore = origHigh;
      ScoreStore.saveHighScore(origHigh);
      game.mode = origMode;
      resetGame();
    }
  });

  it('Daily still counts the first run of the day as a new today best', () => {
    const origMode = game.mode;
    const origHigh = game.highScore;
    const origDaily = game.dailyBest;
    const storedDate = safeStorage.get('dino-daily-date', '0');
    const storedBest = safeStorage.get('dino-daily-best', '0');
    try {
      game.mode = 'daily';
      resetGame();
      game.dailyBest = 0;
      safeStorage.set('dino-daily-best', '0');
      dieWithR3(12);
      assert(game.isNewTodayBest, 'first run today is a new today best');
    } finally {
      game.highScore = origHigh;
      ScoreStore.saveHighScore(origHigh);
      game.dailyBest = origDaily;
      safeStorage.set('dino-daily-date', storedDate);
      safeStorage.set('dino-daily-best', storedBest);
      game.mode = origMode;
      resetGame();
    }
  });
});

describe('Jointed Rex (M9)', () => {
  function withJointedRex(mode, fn) {
    const orig = {
      mode: game.mode,
      state: game.state,
      x: dino.x,
      y: dino.y,
      w: dino.width,
      h: dino.height,
      vy: dino.velocityY,
      jumping: dino.isJumping,
      slide: dino.slideFrames,
      rng: game.rng,
      random: Math.random,
      drawImage: ctx.drawImage,
      alpha: ctx.globalAlpha,
    };
    try {
      setQaFlag('spriteRex', false);
      setReducedMotion(false);
      game.mode = mode;
      game.state = STATE.RUNNING;
      dino.isJumping = false;
      dino.slideFrames = 0;
      dino.y = GAME_CONFIG.CANVAS_H - dino.height;
      newRex.reset();
      fn();
    } finally {
      game.mode = orig.mode;
      game.state = orig.state;
      dino.x = orig.x;
      dino.y = orig.y;
      dino.width = orig.w;
      dino.height = orig.h;
      dino.velocityY = orig.vy;
      dino.isJumping = orig.jumping;
      dino.slideFrames = orig.slide;
      game.rng = orig.rng;
      Math.random = orig.random;
      ctx.drawImage = orig.drawImage;
      ctx.globalAlpha = orig.alpha;
      setQaFlag('spriteRex', false);
      setReducedMotion(false);
      newRex.reset();
    }
  }

  it('is the Rex in Updated and Daily, and Classic keeps the sprite', () => {
    withJointedRex(MODES.UPDATED, () => {
      assert(newRexOn(), 'Updated draws the jointed Rex');
      game.mode = MODES.DAILY;
      assert(newRexOn(), 'Daily draws the jointed Rex');
      game.mode = MODES.CLASSIC;
      assert(!newRexOn(), 'Classic keeps the original sprite');
      game.mode = MODES.UPDATED;
      setQaFlag('spriteRex', true);
      assert(!newRexOn(), '?qaSpriteRex=1 brings back the sprite in Updated');
    });
  });

  it('draws no sprite in Updated and the sprite in Classic', () => {
    withJointedRex(MODES.UPDATED, () => {
      const drawn = [];
      ctx.drawImage = (img) => drawn.push(img);
      drawDino();
      assertEquals(drawn.length, 0, 'the jointed Rex is drawn in code, not from a sprite');
      game.mode = MODES.CLASSIC;
      drawDino();
      assertEquals(drawn.length, 1, 'Classic draws one sprite');
    });
  });

  it('is visual only: no randomness, and the dino and hitbox stay as they were', () => {
    withJointedRex(MODES.UPDATED, () => {
      let draws = 0;
      game.rng = () => {
        draws++;
        return 0.5;
      };
      Math.random = () => {
        draws++;
        return 0.5;
      };
      const before = [dino.x, dino.y, dino.width, dino.height, dino.velocityY];
      for (let i = 0; i < 40; i++) {
        updateNewRex();
        drawDino();
      }
      dino.isJumping = true;
      dino.velocityY = -6;
      updateNewRex();
      drawDino();
      dino.isJumping = false;
      dino.velocityY = before[4];
      dino.slideFrames = 5;
      updateNewRex();
      drawDino();
      dino.slideFrames = 0;
      assertEquals(draws, 0, 'the rig draws on no random stream');
      assertEquals(
        [dino.x, dino.y, dino.width, dino.height, dino.velocityY].join(),
        before.join(),
        'the rig never moves or resizes the dino'
      );
      assertEquals(ctx.globalAlpha, 1, 'the ground shadow puts globalAlpha back');
    });
  });

  it('runs its legs, eases into the duck and swings its tail', () => {
    withJointedRex(MODES.UPDATED, () => {
      const start = newRex.phase;
      for (let i = 0; i < 5; i++) updateNewRex();
      assert(newRex.phase !== start, 'running moves the stride');
      dino.slideFrames = 10;
      for (let i = 0; i < 10; i++) updateNewRex();
      assert(newRex.duck > 0.9, 'a slide eases the body down into the duck');
      assert(newRexPose().head.y > -25, 'the head comes down low in the duck');
      dino.slideFrames = 0;
      assert(
        newRex.tail.some((a) => a !== 0),
        'the tail moves on its springs while running'
      );
    });
  });

  it('reduced motion keeps the tail and head still', () => {
    withJointedRex(MODES.UPDATED, () => {
      setReducedMotion(true);
      for (let i = 0; i < 20; i++) {
        dino.y -= 2;
        updateNewRex();
      }
      assert(
        newRex.tail.every((a) => a === 0),
        'no tail swing under reduced motion'
      );
      assertEquals(newRex.head, 0, 'no head lag under reduced motion');
    });
  });
});

describe('Bones on the road', () => {
  const bonesRun = (mode, fn) => {
    const orig = { mode: game.mode, fillRect: ctx.fillRect, fillStyle: ctx.fillStyle };
    game.mode = mode;
    try {
      resetGame();
      cancelAnimationFrame(game.animationFrameId);
      game.state = STATE.RUNNING;
      return fn();
    } finally {
      ctx.fillRect = orig.fillRect;
      ctx.fillStyle = orig.fillStyle;
      game.mode = orig.mode;
      resetGame();
      cancelAnimationFrame(game.animationFrameId);
    }
  };
  // Scroll the road until a fossil is fully on screen; returns it.
  const bonesFind = (fromRoadX = 0) => {
    for (let x = fromRoadX; x < fromRoadX + 3 * FOSSIL_SPACING; x += 10) {
      game.roadX = x;
      const seen = visibleFossils();
      if (seen.length && seen[0].x > 100 && seen[0].x < 400) return seen[0];
    }
    return null;
  };

  it('every shape is a small pixel grid that fits under the ground line', () => {
    for (const [kind, rows] of Object.entries(FOSSIL_SHAPES)) {
      assert(rows.length >= 4 && rows.length <= 11, kind + ' fits the soil band');
      assert(rows[0].length <= 30, kind + ' stays small');
      for (const row of rows) {
        assertEquals(row.length, rows[0].length, kind + ' rows are one width');
        assert(/^[#.]+$/.test(row), kind + ' uses only # and .');
      }
    }
  });

  it('every era buries its own shapes, shared with no other era', () => {
    const seen = {};
    for (const era of ERAS) {
      const pair = ERA_FOSSILS[era.id];
      assert(Array.isArray(pair) && pair.length >= 1, era.id + ' has fossils');
      for (const kind of pair) {
        assert(FOSSIL_SHAPES[kind], kind + ' is a shape');
        assert(!seen[kind], kind + ' belongs to one era');
        seen[kind] = true;
      }
    }
  });

  it('the start of the road is bare, then fossils come by, never two close together', () => {
    bonesRun(MODES.UPDATED, () => {
      game.roadX = 0;
      assertEquals(visibleFossils().length, 0, 'none on the start screen');
      let count = 0;
      let lastSlot = 0;
      for (let x = 0; x < 10 * FOSSIL_SPACING; x += 20) {
        game.roadX = x;
        const seen = visibleFossils();
        assert(seen.length <= 1, 'at most one on screen');
        if (seen.length && seen[0].slot !== lastSlot) {
          count++;
          lastSlot = seen[0].slot;
        }
      }
      assert(count >= 8 && count <= 10, 'about one per stretch of road, got ' + count);
    });
  });

  it('a fossil scrolls with the ground and keeps its shape', () => {
    bonesRun(MODES.UPDATED, () => {
      const first = bonesFind();
      assert(first, 'found a fossil');
      assert(ERA_FOSSILS.desert.includes(first.kind), 'a desert shape at the start');
      const at = game.roadX;
      game.roadX = at + 50;
      const later = visibleFossils()[0];
      assertEquals(later.x, first.x - 50, 'moves exactly with the road');
      // The run reaches the canyon while it is still on screen.
      const origScore = game.score;
      game.score = ERAS[1].from + 30;
      assertEquals(visibleFossils()[0].kind, first.kind, 'no change at an era change');
      game.score = origScore;
    });
  });

  it('a fossil that comes into view in a later era takes that era shape', () => {
    bonesRun(MODES.UPDATED, () => {
      game.score = ERAS[2].from + 60;
      const fossil = bonesFind(4 * FOSSIL_SPACING);
      assert(fossil, 'found a fossil');
      assert(ERA_FOSSILS[ERAS[2].id].includes(fossil.kind), 'a swamp shape, got ' + fossil.kind);
    });
  });

  it('the same run seed buries the same fossils, and a new run starts clean', () => {
    bonesRun(MODES.UPDATED, () => {
      bonesFind();
      assert(Object.keys(game.fossilKinds).length > 0, 'a shape was kept');
      resetGame();
      cancelAnimationFrame(game.animationFrameId);
      assertEquals(Object.keys(game.fossilKinds).length, 0, 'reset clears the kept shapes');
    });
    bonesRun(MODES.UPDATED, () => {
      game.runSeed = 1234;
      const a = bonesFind();
      const roadA = game.roadX;
      game.fossilKinds = {};
      game.runSeed = 1234;
      const b = bonesFind();
      assertEquals(game.roadX, roadA, 'same spot on the road');
      assertEquals(b.kind, a.kind, 'same shape');
    });
  });

  it('is painted with the ground, in the ground ink, under the ground line', () => {
    bonesRun(MODES.UPDATED, () => {
      const fossil = bonesFind();
      const rects = [];
      ctx.fillRect = (x, y, w, h) => rects.push({ x, y, w, h, fill: ctx.fillStyle });
      drawGround();
      const line = GAME_CONFIG.CANVAS_H - 16;
      const mine = rects.filter((r) => r.w <= 1.5 && r.h <= 1.5);
      assert(mine.length > 10, 'the shape is painted');
      for (const r of mine) {
        assert(r.y > line, 'below the ground line, out of the obstacle lane');
        assert(r.y + r.h <= GAME_CONFIG.CANVAS_H, 'on the canvas');
        assert(r.x >= fossil.x && r.x < fossil.x + fossil.rows[0].length, 'inside its box');
        assertEquals(r.fill, groundTintColor(), 'ground ink');
      }
    });
  });

  it('Classic has none', () => {
    bonesRun(MODES.CLASSIC, () => {
      for (let x = 0; x < 4 * FOSSIL_SPACING; x += 20) {
        game.roadX = x;
        assertEquals(visibleFossils().length, 0);
      }
      const rects = [];
      ctx.fillRect = (x, y, w, h) => rects.push({ w, h });
      drawGround();
      assertEquals(rects.filter((r) => r.w <= 1.5 && r.h <= 1.5).length, 0);
    });
  });

  it('never draws on the course or scenery random streams', () => {
    bonesRun(MODES.UPDATED, () => {
      game.rng = mulberry32(99);
      game.sceneryRng = mulberry32(98);
      const origRandom = Math.random;
      let cosmetic = 0;
      Math.random = () => {
        cosmetic++;
        return 0.5;
      };
      try {
        bonesFind();
        drawFossils();
      } finally {
        Math.random = origRandom;
      }
      assertEquals(cosmetic, 0, 'no Math.random');
      assertEquals(game.rng(), mulberry32(99)(), 'course stream untouched');
      assertEquals(game.sceneryRng(), mulberry32(98)(), 'scenery stream untouched');
    });
  });
});
