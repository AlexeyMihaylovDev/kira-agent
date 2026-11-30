(() => {
  "use strict";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Deterministic PRNG: the pixel art must look the same on every load.
  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /* ---------- mobile menu ---------- */
  const header = $(".header");
  const toggle = $(".menu-toggle");
  if (header && toggle) {
    const set = (open) => {
      header.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
    };
    toggle.addEventListener("click", () =>
      set(!header.classList.contains("open")),
    );
    $$("nav a", header).forEach((a) =>
      a.addEventListener("click", () => set(false)),
    );
    addEventListener("keydown", (e) => e.key === "Escape" && set(false));
  }

  /* ---------- install platform tabs ---------- */
  const tablist = $("[data-install-tabs]");
  const cmdEl = $("#cmd");
  if (tablist && cmdEl) {
    const tabs = $$('[role="tab"]', tablist);
    const noteEl = $("#install-os-note");
    const select = (tab) => {
      tabs.forEach((btn) => {
        const active = btn === tab;
        btn.setAttribute("aria-selected", String(active));
        btn.tabIndex = active ? 0 : -1;
      });
      if (tab.dataset.cmd) cmdEl.textContent = tab.dataset.cmd;
      if (noteEl && tab.dataset.note) noteEl.textContent = tab.dataset.note;
    };
    tabs.forEach((tab, idx) => {
      tab.addEventListener("click", () => select(tab));
      tab.addEventListener("keydown", (e) => {
        const rtl = document.documentElement.dir === "rtl";
        const nextKey = rtl ? "ArrowLeft" : "ArrowRight";
        const prevKey = rtl ? "ArrowRight" : "ArrowLeft";
        if (e.key !== nextKey && e.key !== prevKey) return;
        e.preventDefault();
        const step = e.key === nextKey ? 1 : -1;
        const target = tabs[(idx + step + tabs.length) % tabs.length];
        select(target);
        target.focus();
      });
    });
  }

  /* ---------- reveal on scroll ---------- */
  const targets = $$(".reveal");
  if ("IntersectionObserver" in window && !reduced) {
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.add("in");
          io.unobserve(e.target);
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    targets.forEach((el) => io.observe(el));
  } else targets.forEach((el) => el.classList.add("in"));

  /* ---------- phone demo ---------- */
  const demo = $("#demo");
  const dataEl = $("#demo-data");
  if (demo && dataEl) {
    const data = JSON.parse(dataEl.textContent);
    const chat = $("#demo-chat");
    const clock = $("#demo-clock");
    const status = $("#demo-status");
    const next = $("#demo-next");
    const first = chat.innerHTML;
    let index = 0;
    let run = 0;
    let busy = false;
    let waiting = false;
    let lastAction = Date.now();
    let visible = false;

    const wait = (ms) =>
      new Promise((done) => setTimeout(done, reduced ? 0 : ms));
    const stamp = (time, mine) => `<time>${time}${mine ? " ✓✓" : ""}</time>`;
    const add = (html, cls) => {
      const el = document.createElement("div");
      el.className = `${cls} enter`;
      el.innerHTML = html;
      chat.append(el);
      void el.offsetWidth;
      el.classList.remove("enter");
      return el;
    };
    const typing = async (ms, id) => {
      status.textContent = data.typing;
      status.classList.add("on");
      await wait(ms);
      if (id !== run) return false;
      status.textContent = data.idle;
      status.classList.remove("on");
      return true;
    };

    const play = async () => {
      const scene = data.scenes[index];
      const id = run;
      index += 1;
      busy = true;
      clock.textContent = scene.time;
      add(scene.me + stamp(scene.time, true), "msg me");
      await wait(450);
      if (id !== run || !(await typing(1200, id))) return;
      add(scene.bot + stamp(scene.time), "msg bot");
      if (scene.kb) {
        const kb = add(
          scene.kb
            .map(
              (label, n) =>
                `<button type="button" data-reply="${n}">${label}</button>`,
            )
            .join(""),
          "kb",
        );
        kb.dataset.scene = String(index - 1);
        waiting = true;
      }
      busy = false;
      lastAction = Date.now();
    };

    const reset = () => {
      run += 1;
      index = 0;
      busy = false;
      waiting = false;
      chat.innerHTML = first;
      clock.textContent = data.start;
      status.textContent = data.idle;
      status.classList.remove("on");
      lastAction = Date.now();
    };

    const advance = () => {
      if (busy) return;
      $$(".kb button", chat).forEach((b) => (b.disabled = true));
      waiting = false;
      if (index >= data.scenes.length) reset();
      else void play();
    };

    next.addEventListener("click", () => {
      demo.classList.add("touched");
      lastAction = Date.now();
      advance();
    });
    $("#demo-restart").addEventListener("click", () => {
      demo.classList.add("touched");
      reset();
    });

    chat.addEventListener("click", async (e) => {
      const tab = e.target.closest("[data-tab]");
      if (tab) {
        const card = tab.closest(".msg");
        $$("[data-tab]", card).forEach((b) =>
          b.classList.toggle("on", b === tab),
        );
        $$("[data-pane]", card).forEach(
          (p) => (p.hidden = p.dataset.pane !== tab.dataset.tab),
        );
        lastAction = Date.now();
        return;
      }
      const reply = e.target.closest("[data-reply]");
      if (!reply || reply.disabled || busy) return;
      demo.classList.add("touched");
      const kb = reply.parentElement;
      const scene = data.scenes[Number(kb.dataset.scene)];
      $$("button", kb).forEach((b) => (b.disabled = true));
      reply.classList.add("picked");
      waiting = false;
      busy = true;
      const id = run;
      if (!(await typing(900, id))) return;
      add(
        scene.after[Number(reply.dataset.reply)] + stamp(scene.time),
        "msg bot",
      );
      busy = false;
      lastAction = Date.now();
    });

    // Autoplay while the phone is on screen and nobody is clicking.
    if ("IntersectionObserver" in window && !reduced) {
      new IntersectionObserver(
        (entries) => (visible = entries[0].isIntersecting),
        {
          threshold: 0.5,
        },
      ).observe(demo);
      setInterval(() => {
        if (!visible || busy || document.hidden || index >= data.scenes.length)
          return;
        if (Date.now() - lastAction < (waiting ? 6500 : 4200)) return;
        advance();
      }, 500);
    }
  }

  /* ---------- services marquee ---------- */
  $$(".marq-row").forEach((row) => {
    if (reduced) return;
    $$(".svc", row).forEach((chip) => {
      const copy = chip.cloneNode(true);
      copy.setAttribute("aria-hidden", "true");
      row.append(copy);
    });
  });

  /* ---------- scattered pixels behind the use-case art ---------- */
  $$(".case-art").forEach((art, n) => {
    const rand = rng(n + 7);
    const colors = ["#c4ed2d", "#98f4c1", "#08451e", "#c3f1d9", "#ffffff"];
    const side = n % 2 ? 0 : 1;
    const cx = side ? 78 + rand() * 12 : 10 + rand() * 12;
    const cy = 18 + rand() * 56;
    for (let i = 0; i < 9; i += 1) {
      const px = document.createElement("span");
      px.className = "px";
      px.style.left = `${cx + (rand() - 0.5) * 16}%`;
      px.style.top = `${cy + (rand() - 0.5) * 20}%`;
      px.style.setProperty("--s", `${5 + Math.round(rand() * 8)}px`);
      px.style.setProperty("--c", colors[Math.floor(rand() * colors.length)]);
      px.style.setProperty("--o", (0.55 + rand() * 0.45).toFixed(2));
      art.append(px);
    }
  });

  /* ---------- pixel art: the K panel of the logo ---------- */
  const fit = (canvas) => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  };

  const DARK = ["#08451e", "#0b5226", "#0a4a21", "#0e5c2c", "#08451e"];
  const MINT = ["#98f4c1", "#86eab3", "#aaf7cd", "#98f4c1"];
  const LIME = ["#c4ed2d", "#b6e01f", "#d0f24f", "#c4ed2d"];
  const TONES = [null, DARK, MINT, LIME];

  const art = $("#pixel-mark");
  const group = $("#mark-shape");
  const shape = {};
  $$("#mark-shape path").forEach(
    (p) => (shape[p.dataset.k] = new Path2D(p.getAttribute("d"))),
  );
  const drawMark = () => {
    if (!art || !group || !shape.body || !art.clientWidth) return;
    const { ctx, width, height } = fit(art);
    // Sample the vector mark on a grid of square cells.
    const srcW = Number(group.dataset.w);
    const srcH = Number(group.dataset.h);
    const rows = 40;
    const cell = height / rows;
    const scale = (cell * (rows - 6)) / srcH;
    const cols = Math.floor(width / cell);
    const offX = (cols * cell - srcW * scale) / 2;
    const offY = cell * 3;
    const probe = document.createElement("canvas").getContext("2d");
    const at = (col, row) => [
      ((col + 0.5) * cell - offX) / scale,
      ((row + 0.5) * cell - offY) / scale,
    ];
    const kind = (col, row) => {
      const [x, y] = at(col, row);
      if (shape.lime && probe.isPointInPath(shape.lime, x, y)) return 3;
      if (shape.mint && probe.isPointInPath(shape.mint, x, y)) return 2;
      return probe.isPointInPath(shape.body, x, y, "evenodd") ? 1 : 0;
    };
    const inside = (col, row) => {
      const [x, y] = at(col, row);
      return x > 0 && x < srcW && y > 0 && y < srcH;
    };
    const rand = rng(42);
    const gap = Math.max(1.5, cell * 0.14);
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        let k = kind(col, row);
        let alpha = 1;
        if (!k) {
          // The letter stays clean; loose pixels only fall off the outer edge.
          if (inside(col, row)) continue;
          const near =
            kind(col - 1, row) ||
            kind(col + 1, row) ||
            kind(col, row - 1) ||
            kind(col, row + 1);
          const far =
            kind(col - 2, row) ||
            kind(col + 2, row) ||
            kind(col, row + 2) ||
            kind(col, row - 2);
          const roll = rand();
          if (near && roll < 0.3) k = near;
          else if (far && roll < 0.1) k = far;
          else continue;
          alpha = 0.3 + rand() * 0.4;
        }
        const set = TONES[k];
        ctx.globalAlpha = alpha * (rand() < 0.06 ? 0.7 : 1);
        ctx.fillStyle = set[Math.floor(rand() * set.length)];
        ctx.fillRect(
          col * cell + gap / 2,
          row * cell + gap / 2,
          cell - gap,
          cell - gap,
        );
      }
    }
    ctx.globalAlpha = 1;
  };

  /* ---------- pixel grass under the footer ---------- */
  const grass = $("#pixel-grass");
  const drawGrass = () => {
    if (!grass || !grass.clientWidth) return;
    const { ctx, width, height } = fit(grass);
    const cell = 13;
    const rows = Math.floor(height / cell);
    const rand = rng(11);
    for (let col = 0; col * cell < width; col += 1) {
      const tall = 1 + Math.floor(rand() * rows);
      for (let row = 0; row < tall; row += 1) {
        const top = row === tall - 1;
        const set = row < 1 ? DARK : rand() < 0.3 ? MINT : LIME;
        ctx.globalAlpha = top ? 0.45 + rand() * 0.4 : 1;
        ctx.fillStyle = set[Math.floor(rand() * set.length)];
        ctx.fillRect(
          col * cell + 1,
          height - (row + 1) * cell + 1,
          cell - 2,
          cell - 2,
        );
      }
    }
    ctx.globalAlpha = 1;
  };

  const draw = () => {
    drawMark();
    drawGrass();
  };
  draw();
  let resize = 0;
  addEventListener("resize", () => {
    clearTimeout(resize);
    resize = setTimeout(draw, 150);
  });
})();
