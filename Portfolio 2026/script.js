const root = document.documentElement;
root.classList.add("js");

// ---------------------------------------------------------
// Device check
//   lite : reduce motion or data saver -> everything static
//   low  : weak device                 -> fewer agents, slower
//                                         game ticks, no streaks
// ---------------------------------------------------------
const conn = navigator.connection || {};
const cores = navigator.hardwareConcurrency || 4;
const memory = navigator.deviceMemory || 4;
const still =
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
  !!conn.saveData;
const tier =
  cores <= 2 || memory <= 1
    ? "low"
    : cores <= 4 || memory <= 2
      ? "mid"
      : "high";

if (still) root.classList.add("lite");
if (tier === "low") root.classList.add("low");

// ---------------------------------------------------------
// Hero game: a little bot walks a grid and eats the resources you click,
// like the simulation engine in your projects. It runs on a
// fixed tick (not every frame), so it is very light.
// EDIT: agents (how many bots), tickMs (speed, lower = faster), seed
// ---------------------------------------------------------
const SIM = {
  cols: 32,
  rows: 20,
  seed: 42, // same seed = same world every load
  maxFood: 0, // resources that spawn by themselves (0 = only your clicks)
  high: { agents: 1, tickMs: 100, dpr: 2 },
  mid: { agents: 1, tickMs: 130, dpr: 1.5 },
  low: { agents: 1, tickMs: 170, dpr: 1 },
  agentColors: ["#c084fc", "#a855f7", "#9333ea", "#e9d5ff"],
  foodColors: ["#d8b4fe", "#f5e9ff"],
};

(function initSim() {
  const canvas = document.getElementById("sim-canvas");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cfg = SIM[tier];
  const COLS = SIM.cols,
    ROWS = SIM.rows;

  // Small seeded random generator (same numbers every run)
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32(SIM.seed);

  let agents = [],
    food = [],
    pops = [];
  let tick = 0,
    score = 0;
  let W = 0,
    H = 0,
    dpr = 1;

  for (let i = 0; i < cfg.agents; i++) {
    agents.push({
      x: (rand() * COLS) | 0,
      y: (rand() * ROWS) | 0,
      color: SIM.agentColors[i % SIM.agentColors.length],
      trail: [],
    });
  }

  function addFood(x, y) {
    if (food.length >= 14) return;
    if (food.some((f) => f.x === x && f.y === y)) return;
    food.push({ x, y });
  }
  function addRandomFood() {
    addFood((rand() * COLS) | 0, (rand() * ROWS) | 0);
  }
  addRandomFood();

  // One simulation step: each agent walks one tile toward the nearest resource
  function step() {
    tick++;
    if (tick % 6 === 0 && food.length < SIM.maxFood) addRandomFood();

    const claimed = new Set(); // so agents spread out instead of queuing
    for (const a of agents) {
      a.trail.push({ x: a.x, y: a.y });
      if (a.trail.length > 5) a.trail.shift();

      let best = null,
        bestDist = 1e9,
        fallback = null,
        fallbackDist = 1e9;
      for (const f of food) {
        const d = Math.abs(f.x - a.x) + Math.abs(f.y - a.y);
        if (d < fallbackDist) {
          fallbackDist = d;
          fallback = f;
        }
        if (!claimed.has(f) && d < bestDist) {
          bestDist = d;
          best = f;
        }
      }
      if (!best) best = fallback; // everything is claimed: go for the nearest
      if (best) claimed.add(best);

      if (best) {
        const dx = best.x - a.x,
          dy = best.y - a.y;
        const moveX =
          dx !== 0 &&
          (Math.abs(dx) > Math.abs(dy) ||
            dy === 0 ||
            (Math.abs(dx) === Math.abs(dy) && tick % 2 === 0));
        if (moveX) a.x += Math.sign(dx);
        else a.y += Math.sign(dy);
      } else {
        // nothing to chase: wander, keeping the same direction for a while
        if (a.dir === undefined || rand() < 0.15) a.dir = (rand() * 4) | 0;
        const mx = [-1, 1, 0, 0][a.dir],
          my = [0, 0, -1, 1][a.dir];
        const nx = a.x + mx,
          ny = a.y + my;
        if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS)
          a.dir = (rand() * 4) | 0; // hit a wall: turn
        else {
          a.x = nx;
          a.y = ny;
        }
      }

      const k = food.findIndex((f) => f.x === a.x && f.y === a.y);
      if (k > -1) {
        food.splice(k, 1);
        score++;
        pops.push({ x: a.x, y: a.y, t: 0 });
      }
    }

    for (const p of pops) p.t++;
    pops = pops.filter((p) => p.t < 4);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    const u = W / COLS; // tile size in pixels

    // resources (they blink)
    const blink = (tick >> 2) & 1;
    ctx.fillStyle = SIM.foodColors[blink];
    const fs = u * (blink ? 0.52 : 0.42);
    for (const f of food) {
      ctx.fillRect(f.x * u + (u - fs) / 2, f.y * u + (u - fs) / 2, fs, fs);
    }

    // agents: fading trail, body, eyes
    for (const a of agents) {
      ctx.fillStyle = a.color;
      for (let i = 0; i < a.trail.length; i++) {
        ctx.globalAlpha = 0.08 + i * 0.07;
        ctx.fillRect(
          a.trail[i].x * u + u * 0.25,
          a.trail[i].y * u + u * 0.25,
          u * 0.5,
          u * 0.5,
        );
      }
      ctx.globalAlpha = 1;
      ctx.fillRect(a.x * u + u * 0.12, a.y * u + u * 0.12, u * 0.76, u * 0.76);
      ctx.fillStyle = "#0a0714";
      ctx.fillRect(a.x * u + u * 0.3, a.y * u + u * 0.32, u * 0.14, u * 0.18);
      ctx.fillRect(a.x * u + u * 0.58, a.y * u + u * 0.32, u * 0.14, u * 0.18);
    }

    // little ring when a resource is collected
    ctx.strokeStyle = "#e9d5ff";
    ctx.lineWidth = Math.max(1, dpr);
    for (const p of pops) {
      const g = u * (0.9 + p.t * 0.55);
      ctx.globalAlpha = 1 - p.t / 4;
      ctx.strokeRect(p.x * u + u / 2 - g / 2, p.y * u + u / 2 - g / 2, g, g);
    }
    ctx.globalAlpha = 1;
  }

  const hudTick = document.getElementById("hud-tick");
  const hudAgents = document.getElementById("hud-agents");
  const hudScore = document.getElementById("hud-score");
  function hud() {
    hudTick.textContent = "tick " + String(tick).padStart(4, "0");
    hudAgents.textContent =
      (agents.length === 1 ? "bot " : "bots ") + agents.length;
    hudScore.textContent = "score " + score;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, cfg.dpr);
    W = canvas.width = Math.max(1, Math.round(rect.width * dpr));
    H = canvas.height = Math.max(1, Math.round(rect.height * dpr));
    draw();
  }

  hud();
  resize();

  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);
  else window.addEventListener("resize", resize);

  // Click or tap the grid to drop a resource
  if (!still) {
    canvas.addEventListener("pointerdown", (e) => {
      const r = canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left) / r.width) * COLS);
      const y = Math.floor(((e.clientY - r.top) / r.height) * ROWS);
      addFood(
        Math.min(COLS - 1, Math.max(0, x)),
        Math.min(ROWS - 1, Math.max(0, y)),
      );
      draw();
    });
  }

  // Only tick while the game is on screen and the tab is open
  let timer = 0,
    inView = true,
    tabHidden = document.hidden;

  function loop() {
    step();
    draw();
    if (tick % 2 === 0) hud();
    timer = setTimeout(loop, cfg.tickMs);
  }

  function update() {
    const run = inView && !tabHidden && !still;
    if (run && !timer) timer = setTimeout(loop, cfg.tickMs);
    else if (!run && timer) {
      clearTimeout(timer);
      timer = 0;
    }
  }

  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      inView = entries[0].isIntersecting;
      update();
    }).observe(canvas);
  }
  document.addEventListener("visibilitychange", () => {
    tabHidden = document.hidden;
    update();
  });

  update();
})();

// ---------------------------------------------------------
// Boxes: fade up once on first view, and tell the CSS which
// boxes are on screen (the highlight streaks only run there)
// ---------------------------------------------------------
const cards = document.querySelectorAll(".card");
cards.forEach((card, i) => card.style.setProperty("--d", (i % 4) * 70 + "ms"));

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        entry.target.classList.toggle("visible", entry.isIntersecting);
        if (entry.isIntersecting) entry.target.classList.add("seen");
      });
    },
    { threshold: 0.12 },
  );
  cards.forEach((card) => observer.observe(card));
} else {
  cards.forEach((card) => card.classList.add("visible", "seen"));
}

// Footer year updates itself
document.getElementById("year").textContent = new Date().getFullYear();

// Copy email button. The address is read from the mailto link.
const emailLink = document.getElementById("email-link");
const copyBtn = document.getElementById("copy-email");

copyBtn.addEventListener("click", async () => {
  const email = emailLink.getAttribute("href").replace("mailto:", "");
  try {
    await navigator.clipboard.writeText(email);
    copyBtn.textContent = "Copied";
  } catch (err) {
    copyBtn.textContent = "Copy failed";
  }
  setTimeout(() => (copyBtn.textContent = "Copy email"), 1800);
});
