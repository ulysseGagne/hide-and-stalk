// The page around the hunt: the map, the red pen, and the visitor's one move.
/* global Ink, CELL, HUNT_S, QUESTION_EVERY, SEEKERS, cellAt, hunt, insideBy, makeWorld */

const $ = (s, root = document) => root.querySelector(s);
const world = makeWorld(JSON.parse($("#donnees").textContent));
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const RED = "#e7191f";

const panel = $(".carte");
const canvas = $(".carte canvas");
const svg = $(".encre");
const ctx = canvas.getContext("2d", { alpha: false });
const box = $(".boite");
const strip = $(".bas");
const layer = (name) => $(`.${name}`, svg);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

// ---------------------------------------------------------------------------
// The view: which part of the ground the panel shows
// ---------------------------------------------------------------------------
const view = { w: 0, h: 0, ratio: 1 };
let cam = { x: 0, y: 0, s: 1 }; // the ground at the panel's centre, and pixels per metre
const toScreen = (x, y) => [view.w / 2 + (x - cam.x) * cam.s, view.h / 2 + (y - cam.y) * cam.s];
const toGround = (px, py) => [cam.x + (px - view.w / 2) / cam.s, cam.y + (py - view.h / 2) / cam.s];

/** The panel's free room, once what lies over it is taken away. */
let free = null;
function room() {
    const p = panel.getBoundingClientRect();
    const over = (el) => {
        const r = el.getBoundingClientRect();
        return r.height && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top ? r : null;
    };
    const top = over(box);
    const bottom = over(strip);
    // Over the map, the box keeps room to grow by a line: some questions take two.
    free = { left: 18, right: 18, top: top ? top.bottom - p.top + 34 : 22, bottom: (bottom ? p.bottom - bottom.top : 22) + 10 };
    return free;
}
/** The view that shows these ground bounds, whole. */
function fit([x0, y0, x1, y1]) {
    const r = room();
    const s = Math.min((view.w - r.left - r.right) / (x1 - x0), Math.max(80, view.h - r.top - r.bottom) / (y1 - y0), 2.4);
    return { s, x: (x0 + x1) / 2 + (r.right - r.left) / 2 / s, y: (y0 + y1) / 2 + (r.bottom - r.top) / 2 / s };
}
const around = (points, margin = 0) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) {
        b[0] = Math.min(b[0], x - margin);
        b[1] = Math.min(b[1], y - margin);
        b[2] = Math.max(b[2], x + margin);
        b[3] = Math.max(b[3], y + margin);
    }
    return b;
};

// ---------------------------------------------------------------------------
// The map, drawn as the app draws it (src/mapdraw.js): black on white, dots for
// the grass and the trees; and what's ruled out turned inside out, black
// ---------------------------------------------------------------------------
const trace = (lines, closed = true) => {
    const p = new Path2D();
    for (const l of lines) {
        p.moveTo(l[0], l[1]);
        for (let i = 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]);
        if (closed) p.closePath();
    }
    return p;
};
const shapes = {
    campus: trace([world.campus]),
    sport: trace(world.sport.flat()),
    grass: trace(world.grass),
    wood: trace(world.woods),
    buildings: trace(world.buildings.flat()),
    roads: [5, 4, 3, 2, 1, 0].map((rank) => [rank, trace(world.roads.filter((r) => r.rank === rank).map((r) => r.line), false)]),
};
// Road widths by rank: in metres on the ground, and in pixels at the least.
const ROAD = [[13, 3.2], [10, 2.6], [7, 2], [4.5, 1.5], [3, 1.2], [2, 1]];
const roadWidth = (rank) => (rank === 5 ? clamp(cam.s * 1.6, 0.6, 2.4) : Math.max(ROAD[rank][1] * 0.7, ROAD[rank][0] * cam.s * 0.55));
const DOTS = {
    wood: [3, (c) => [[1.1, 1.1]].forEach(([x, y]) => dot(c, x, y))],
    grass: [6, (c) => [[1.1, 1.1], [4.1, 4.1]].forEach(([x, y]) => dot(c, x, y))],
    sport: [3.2, (c) => c.fillRect(0, 0, 0.9, 3.2)],
};
const dot = (c, x, y) => {
    c.beginPath();
    c.arc(x, y, 0.8, 0, 7);
    c.fill();
};
const tiles = {};
function dots(kind) {
    const [size, draw] = DOTS[kind];
    const key = `${kind}${view.ratio}`;
    if (!tiles[key]) {
        const cv = document.createElement("canvas");
        cv.width = cv.height = Math.round(size * view.ratio * 4); // four times finer, so that no cell is rounded
        const c = cv.getContext("2d");
        c.scale(cv.width / size, cv.height / size);
        c.fillStyle = "#fff";
        c.fillRect(0, 0, size, size);
        c.fillStyle = "#000";
        draw(c);
        tiles[key] = { cv, scale: size / cv.width };
    }
    const { cv, scale } = tiles[key];
    const pattern = ctx.createPattern(cv, "repeat");
    pattern.setTransform(new DOMMatrix().rotate(kind === "sport" ? 45 : 0).scale(scale / cam.s));
    return pattern;
}

let shown = null; // {out, line}: the ruled-out part, and the red line around the rest
function paint() {
    const k = view.ratio * cam.s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, view.ratio * (view.w / 2 - cam.x * cam.s), view.ratio * (view.h / 2 - cam.y * cam.s));
    ctx.save();
    ctx.clip(shapes.campus);
    ctx.fillStyle = "#fff";
    ctx.fill(shapes.campus);
    for (const kind of ["sport", "grass", "wood"]) {
        ctx.fillStyle = dots(kind);
        ctx.fill(shapes[kind]);
    }
    ctx.strokeStyle = ctx.fillStyle = "#000";
    ctx.lineCap = ctx.lineJoin = "round";
    for (const [rank, p] of shapes.roads) {
        ctx.lineWidth = roadWidth(rank) / cam.s;
        ctx.stroke(p);
    }
    ctx.fill(shapes.buildings, "evenodd");
    if (shown.out) {
        ctx.globalCompositeOperation = "difference";
        ctx.fillStyle = "#fff";
        ctx.fill(shown.out, "evenodd");
    }
    ctx.restore();
    ctx.strokeStyle = RED;
    ctx.lineJoin = "round";
    ctx.lineWidth = 4 / cam.s;
    ctx.stroke(shown.line);
}

// ---------------------------------------------------------------------------
// What's left of the map: how far inside every answer each point is
// ---------------------------------------------------------------------------
/** Sample `inside` over these bounds; positive is still possible. */
function sample(bounds, inside, most = 110) {
    const step = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) / most;
    const x0 = bounds[0] - 2 * step;
    const y0 = bounds[1] - 2 * step;
    const nx = Math.ceil((bounds[2] - x0) / step) + 3;
    const ny = Math.ceil((bounds[3] - y0) / step) + 3;
    const v = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = inside(x0 + i * step, y0 + j * step);
    return { x0, y0, nx, ny, step, v };
}

/** The lines where the samples cross zero, as closed loops (marching squares). */
function outline({ x0, y0, nx, ny, step }, v) {
    const next = new Map();
    const at = (i, j) => (i <= 0 || j <= 0 || i >= nx - 1 || j >= ny - 1 ? Math.min(v[j * nx + i], -1e-3) : v[j * nx + i]);
    // Edges are numbered: 2n goes right from sample n, 2n + 1 goes down from it.
    for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
            const n = j * nx + i;
            const a = at(i, j) > 0;
            const b = at(i + 1, j) > 0;
            const c = at(i + 1, j + 1) > 0;
            const d = at(i, j + 1) > 0;
            if (a === b && b === c && c === d) continue;
            const top = 2 * n;
            const left = 2 * n + 1;
            const right = 2 * (n + 1) + 1;
            const bottom = 2 * (n + nx);
            // Walk around the square: enter where it turns possible, leave where it stops.
            const walk = [[a, b, top], [b, c, right], [c, d, bottom], [d, a, left]];
            const ins = walk.filter(([p, q]) => !p && q).map((w) => w[2]);
            const outs = walk.filter(([p, q]) => p && !q).map((w) => w[2]);
            if (ins.length === 1) next.set(outs[0], ins[0]);
            else {
                const joined = at(i, j) + at(i + 1, j) + at(i + 1, j + 1) + at(i, j + 1) > 0;
                const order = walk.filter(([p, q]) => p !== q).map((w) => w[2]);
                for (const o of outs) {
                    const k = order.indexOf(o);
                    next.set(o, order[(k + (joined ? 1 : 3)) % 4]);
                }
            }
        }
    }
    const point = (edge) => {
        const n = edge >> 1;
        const i = n % nx;
        const j = (n / nx) | 0;
        const p = at(i, j);
        const q = edge & 1 ? at(i, j + 1) : at(i + 1, j);
        const t = p / (p - q);
        return edge & 1 ? [x0 + i * step, y0 + (j + t) * step] : [x0 + (i + t) * step, y0 + j * step];
    };
    const loops = [];
    while (next.size) {
        const first = next.keys().next().value;
        const loop = [];
        for (let e = first; next.has(e); ) {
            loop.push(point(e));
            const to = next.get(e);
            next.delete(e);
            e = to;
        }
        if (loop.length > 2) loops.push(loop);
    }
    return loops;
}

/** A line as a hand draws it: never quite straight. Same place, same tremor. */
function handLine(loops, scale) {
    const p = new Path2D();
    const f = 1 / scale;
    const sway = (x, y) => f * (Math.sin((x * 0.09 + y * 0.041) * scale) + 0.8 * Math.sin((y * 0.071 - x * 0.033) * scale + 2));
    for (const l of loops) {
        const n = l.length;
        l.forEach(([x, y], i) => {
            const [ax, ay] = l[(i + n - 1) % n];
            const [bx, by] = l[(i + 1) % n];
            const d = Math.hypot(bx - ax, by - ay) || 1;
            const k = sway(x, y);
            const px = x - ((by - ay) / d) * k;
            const py = y + ((bx - ax) / d) * k;
            if (i) p.lineTo(px, py);
            else p.moveTo(px, py);
        });
        p.closePath();
    }
    return p;
}

const EVERYWHERE = "M-9000-9000H18000V18000H-9000Z";
function picture(loops, scale, whole = false) {
    const out = new Path2D(EVERYWHERE);
    out.addPath(trace(loops.map((l) => l.flat())));
    return { out: whole ? null : out, line: handLine(loops, scale) };
}

const onCampus = (x, y) => insideBy(world.campus, x, y);
let zone; // {sides, loops, bounds}: every answer so far, and what they leave
function makeZone(sides, bounds) {
    const inside = (x, y) => sides.reduce((m, f) => (m <= 0 ? m : Math.min(m, f(x, y))), onCampus(x, y));
    let loops = outline(...both(sample(bounds, inside)));
    if (!loops.length) return { sides, loops, bounds };
    const near = around(loops.flat());
    loops = outline(...both(sample(near, inside)));
    return { sides, loops, bounds: around(loops.flat()) };
}
const both = (g) => [g, g.v];
const CAMPUS = [0, 0, world.width, world.height];

// ---------------------------------------------------------------------------
// The red pen
// ---------------------------------------------------------------------------
/** Handwriting, stroke after stroke: {svg, width}. */
function pen(text, o = {}) {
    const w = Ink.write(text, { size: 18, tilt: -2, color: RED, ...o, x: 0, y: 0 });
    let n = 0;
    const count = (w.svg.match(/<path/g) ?? []).length || 1;
    const total = o.over ?? Math.min(500, count * 45);
    return { width: w.width, svg: w.svg.replace(/<path/g, () => `<path style="animation-delay:${Math.round(((o.after ?? 0) + (total * n++) / count))}ms"`) };
}

// Things that stay on a spot of the ground, whatever the view.
let marks = [];
function mark(where, x, y, inner, o = {}) {
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    g.innerHTML = inner;
    layer(where).append(g);
    const m = { g, x, y, half: o.half ?? 0, up: o.up ?? 0, down: o.down ?? 0, dx: o.dx ?? 0, dy: o.dy ?? 0, flip: !!o.flip };
    marks.push(m);
    placeMark(m);
    return m;
}
/** Words at a spot, kept whole inside the panel. */
function words(where, x, y, text, o = {}) {
    let size = o.size ?? 17;
    let w = pen(text, { ...o, size });
    const most = (view.w || innerWidth) - 28; // the panel isn't measured yet when the page opens
    if (w.width > most) w = pen(text, { ...o, size: (size *= most / w.width) });
    // The same strokes twice: wide and white, so that they stand off the map, then red.
    const at = `transform="translate(${-w.width / 2} ${size / 2})"`;
    return mark(where, x, y, `<g class="halo" ${at}>${w.svg}</g><g class="main" ${at}>${w.svg}</g>`, { half: w.width / 2 + 13, up: size / 2 + 8, down: size / 2 + 8, dx: o.dx, dy: o.dy, flip: o.flip });
}
function placeMark(m) {
    let [px, py] = toScreen(m.x, m.y);
    px += m.dx;
    py += m.dy;
    if (m.half) {
        // No room above: below; and the other way round.
        if (m.flip && (m.dy < 0 ? py - m.up < free.top - 10 : py + m.down > view.h - free.bottom + 6)) py -= 2 * m.dy;
        px = clamp(px, m.half, Math.max(m.half, view.w - m.half));
        py = clamp(py, free.top - 10 + m.up, Math.max(free.top - 10 + m.up, view.h - free.bottom + 6 - m.down));
    }
    m.g.setAttribute("transform", `translate(${px.toFixed(1)} ${py.toFixed(1)})`);
}
/** Puts a name on the first side of its mark (below, above, right, left) where it hides nothing. */
function settle(name) {
    const box = (m, dx = m.dx, dy = m.dy) => {
        const [x, y] = toScreen(m.x, m.y);
        const [half, up, down] = m.half ? [m.half - 6, m.up - 4, m.down - 4] : [14, 14, 14];
        return [x + dx - half, y + dy - up, x + dx + half, y + dy + down];
    };
    const others = marks.filter((m) => m.g.parentNode !== name.g.parentNode).map((m) => box(m));
    const clear = ([dx, dy]) => {
        const [a, b, c, d] = box(name, dx, dy);
        return a > 0 && c < view.w && b > free.top - 14 && d < view.h - free.bottom + 10 && others.every(([e, f, g, h]) => c < e || a > g || d < f || b > h);
    };
    const side = name.half + 14;
    [name.dx, name.dy] = [[0, 32], [0, -34], [side, 0], [-side, 0], [side, 16], [-side, 16]].find(clear) ?? [0, 32];
    placeMark(name);
}
function place() {
    marks.forEach(placeMark);
    layer("dessin").setAttribute("transform", `matrix(${cam.s} 0 0 ${cam.s} ${view.w / 2 - cam.x * cam.s} ${view.h / 2 - cam.y * cam.s})`);
}
function wipe(...names) {
    for (const name of names) layer(name).textContent = "";
    marks = marks.filter((m) => m.g.isConnected);
}

const ARROW = `<path d="M0-17 13 14 0 7-13 14Z" fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><path d="M0-17 13 14 0 7-13 14Z" fill="${RED}" stroke="#000" stroke-width="2.6" stroke-linejoin="round"/><path d="M-1.6-7.5-6.4 6.6" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`;
const PIN = (i) => `<circle r="11.5" fill="#fff"/>${Ink.pin(0, 0, { size: 8.5, color: RED, seed: i })}`;
// Three pins never hide one another, however far the view is.
const PIN_OFF = [[-9, 4], [9, 4], [0, -9]];

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------
let turn = 0; // the round being played: anything older stops by itself
class Stopped extends Error {}
const frame = (mine) =>
    new Promise((go, stop) =>
        requestAnimationFrame((now) => (mine === turn ? go(now) : stop(new Stopped()))),
    );
/** Run `step(0..1)` over some time; at once when the visitor wants no motion. */
async function over(ms, mine, step) {
    if (calm.matches) return step(1);
    let last = await frame(mine);
    for (let t = 0; t < 1; ) {
        const now = await frame(mine);
        t = Math.min(1, t + Math.min(60, now - last) / ms);
        last = now;
        step(t);
    }
}
async function wait(ms, mine) {
    let last = await frame(mine);
    for (let left = ms; left > 0; ) {
        const now = await frame(mine);
        left -= Math.min(60, now - last);
        last = now;
    }
}
async function glide(to, ms, mine) {
    const from = cam;
    await over(ms, mine, (t) => {
        cam = between(from, to, ease(t));
        place();
        paint();
    });
}
function between(a, b, t) {
    const s = a.s * (b.s / a.s) ** t;
    // Move with the zoom, so that the place we go to stays in sight.
    const k = Math.abs(b.s - a.s) < 1e-6 ? t : (1 / a.s - 1 / s) / (1 / a.s - 1 / b.s);
    return { s, x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) };
}

// ---------------------------------------------------------------------------
// The round
// ---------------------------------------------------------------------------
let state = "choose"; // choose, hunt, end
let rounds = 0;
let heard = new Set(); // the questions of the round before
let ready = 0; // before this moment a tap on the map is the end of a double tap
let you = null;
let pins = [];
const past = []; // the places tried so far: {x, y, minutes}

const say = (part) => {
    for (const el of box.children) el.hidden = !el.classList.contains(part);
};
const minutes = (s) => `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, "0")}`;
const round10 = (m) => (m >= 100 ? Math.round(m / 10) * 10 : Math.round(m));

function movePins(at) {
    pins.forEach((p, i) => {
        [p.x, p.y] = at[i];
        placeMark(p);
    });
}
const startSpots = () => Array.from({ length: SEEKERS }, () => world.start);

function choose() {
    state = "choose";
    panel.classList.add("choisir");
    strip.hidden = true;
    say("consigne");
    wipe("dessin", "reperes", "eux", "vous", "cris");
    pins = PIN_OFF.map(([dx, dy], i) => mark("eux", ...world.start, PIN(i), { dx, dy }));
    you = null;
    for (const p of past.slice(-8)) {
        const cross = Ink.cross(0, 0, 9, { color: RED, seed: p.x });
        mark("reperes", p.x, p.y, `<g class="halo">${cross}</g>${cross}`);
        words("reperes", p.x, p.y, `${p.minutes} min`, { size: 12, dy: 18, over: 0 });
    }
    zone = { sides: [], loops: [pairs(world.campus)], bounds: CAMPUS };
    words("reperes", ...world.start, "Eux", { size: 17, dy: 28, after: 300, seed: "eux" });
    ready = performance.now() + 450;
}
const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);

async function hide(x, y) {
    const mine = ++turn;
    state = "hunt";
    panel.classList.remove("choisir");
    wipe("reperes", "vous", "cris");
    you = mark("vous", x, y, `<g class="tombe"><g class="coeur">${ARROW}</g></g>`);
    you.name = words("vous", x, y, "Vous", { size: 17, dy: 32, seed: "vous" });
    const film = {};
    // The first round opens with the plainest question: it shows how the rest works.
    const sim = hunt(world, [x, y], (Math.random() * 1e9) | 0, film, rounds ? null : ["ns", "ew"], heard);
    const pace = rounds === 0 ? 1 : 0.8;
    rounds++;
    try {
        clock(0, null);
        strip.hidden = false;
        stage(true);
        show(strip);
        await glide(fit(CAMPUS), 350, mine); // the clock may now cover the map's foot
        await wait(350, mine);
        for (let n = 1; ; n++) {
            while (!film.end && (film.questions?.length ?? 0) < n) sim.next();
            if ((film.questions?.length ?? 0) < n) break;
            const q = film.questions[n - 1];
            await askAndAnswer(q, film, mine, pace);
            you.name.g.remove();
            await run(film, sim, q.t, q.t + QUESTION_EVERY, mine, pace);
            if (film.end && film.end.t <= q.t + QUESTION_EVERY) break;
        }
        await finish(film, mine);
    } catch (e) {
        if (!(e instanceof Stopped)) throw e;
    }
}

/** On a short screen, bring this whole in sight. */
const show = (el) => el.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });

/** The question, drawn in red; its answer; then the black closing in on it. */
async function askAndAnswer(q, film, mine, pace) {
    say("question");
    $(".question .petit").textContent = `Question ${q.n}`;
    $(".question h2").textContent = q.text;
    const answer = $(".reponse .main");
    answer.textContent = "";
    $(".reponse .lu").textContent = "";
    const first = $(".premiere");
    first.hidden = !(q.n === 1 && rounds === 1);
    first.style.visibility = "hidden"; // its line is kept, so that the box doesn't grow
    room();
    if (q.n === 1) show(strip);
    drawQuestion(q);
    await wait((q.n === 1 ? 1700 : 1250) * pace, mine);
    first.style.visibility = "";
    const w = pen(q.answer, { size: 21, tilt: 0, seed: q.answer });
    answer.setAttribute("transform", "translate(2 27)");
    answer.innerHTML = w.svg;
    $(".reponse .lu").textContent = `Votre réponse: ${q.answer}`;
    if (q.id.startsWith("nearest")) nameAnswer(q);
    await wait((q.n === 1 ? 800 : 550) * pace, mine);

    // Everything the answer rules out turns black, from the far side to the line.
    const before = sample(zone.bounds, (x, y) => zone.sides.reduce((m, f) => (m <= 0 ? m : Math.min(m, f(x, y))), onCampus(x, y)));
    const { x0, y0, nx, step } = before;
    const side = before.v.map((_, i) => q.side(x0 + (i % nx) * step, y0 + Math.floor(i / nx) * step));
    let deep = 0;
    before.v.forEach((v, i) => v > 0 && (deep = Math.max(deep, -side[i])));
    const next = makeZone([...zone.sides, q.side], zone.bounds);
    if (!next.loops.length) next.loops = zone.loops;
    const from = cam;
    const to = fit(around([[next.bounds[0], next.bounds[1]], [next.bounds[2], next.bounds[3]], [you.x, you.y], ...pins.map((p) => [p.x, p.y])], 24));
    const now = new Float32Array(before.v.length);
    await over(1050 * pace, mine, (t) => {
        const front = deep * (1 - ease(clamp(t / 0.6, 0, 1)));
        for (let i = 0; i < now.length; i++) now[i] = Math.min(before.v[i], side[i] + front);
        cam = between(from, to, ease(clamp((t - 0.35) / 0.65, 0, 1)));
        shown = picture(outline(before, now), to.s);
        place();
        paint();
    });
    zone = next;
    shown = picture(zone.loops, to.s);
    layer("dessin").textContent = "";
    wipe("cris");
    paint();
}

function drawQuestion(q) {
    const g = layer("dessin");
    wipe("reperes", "cris");
    const { across, down, circle, dots, label } = q.drawn;
    const [x0, y0, x1, y1] = [-40, -40, world.width + 40, world.height + 40];
    if (across !== undefined) g.innerHTML = `<path class="trace" pathLength="1" d="M${x0} ${across}H${x1}"/>`;
    if (down !== undefined) g.innerHTML = `<path class="trace" pathLength="1" d="M${down} ${y0}V${y1}"/>`;
    if (circle) g.innerHTML = `<circle class="trace" pathLength="1" cx="${circle[0]}" cy="${circle[1]}" r="${circle[2]}"/>`;
    const at = q.at;
    if (across !== undefined) label.forEach((l, i) => words("cris", at[0], across, l, { size: 18, dx: 70, dy: i ? 22 : -22, after: 250 }));
    if (down !== undefined) label.forEach((l, i) => words("cris", down, at[1], l, { size: 18, dx: i ? 44 : -52, dy: -56, after: 250 }));
    for (const [x, y] of dots ?? []) mark("cris", x, y, `<circle r="6" fill="#fff"/><circle r="4" fill="${RED}"/>`);
    if (circle) {
        const [cx, cy, r] = circle;
        if (dots) words("cris", cx, cy, label, { size: 15, dy: -18, after: 250 });
        else words("cris", cx, cy - r, label, { size: 16, dy: 18, after: 250 });
    }
    if (q.by >= 0) {
        const [dx, dy] = PIN_OFF[q.by];
        mark("cris", ...at, `<circle class="demande" r="17" fill="none" stroke="${RED}" stroke-width="3"/>`, { dx, dy });
        words("cris", ...at, "Moi", { size: 17, dx, dy: dy + 35, flip: true });
    }
    if (you.name.g.isConnected) settle(you.name);
}
function nameAnswer(q) {
    const place = q.drawn.dots[q.a];
    words("cris", place[0], place[1], q.answer, { size: 14, dy: -20, flip: true });
}

/** Everyone runs until the next question, or until you're seen. */
async function run(film, sim, from, to, mine, pace) {
    let t = from;
    let beat = 0;
    let wrote = 0;
    let last = await frame(mine);
    const at = [0, 0, 0];
    const spot = (i, when) => {
        const track = film.tracks[i];
        const end = film.end ? film.end.t : Infinity;
        const w = Math.min(when, end);
        while (at[i] > 0 && track[at[i]][0] > w) at[i]--;
        while (at[i] < track.length - 2 && track[at[i] + 1][0] < w) at[i]++;
        const a = track[at[i]];
        const b = track[Math.min(at[i] + 1, track.length - 1)];
        const k = b[0] > a[0] ? clamp((w - a[0]) / (b[0] - a[0]), 0, 1) : 1;
        return [mix(a[1], b[1], k), mix(a[2], b[2], k)];
    };
    // Between two squares nobody turns at right angles: the way is smoothed.
    const smooth = (i, when) => {
        const p = [-8, -4, 0, 4, 8].map((d) => spot(i, clamp(when + d, 0, to)));
        return [p.reduce((s, q) => s + q[0], 0) / 5, p.reduce((s, q) => s + q[1], 0) / 5];
    };
    for (;;) {
        const now = await frame(mine);
        const dt = Math.min(60, now - last);
        last = now;
        const limit = performance.now() + 5;
        while (!film.end && film.until < Math.min(HUNT_S, t + 120) && performance.now() < limit) if (sim.next().done) break;
        const stop = Math.min(to, film.end ? film.end.t : Infinity);
        const spots = pins.map((_, i) => smooth(i, t));
        const near = Math.min(...spots.map(([x, y]) => Math.hypot(x - you.x, y - you.y)));
        film.closest = Math.min(film.closest ?? Infinity, near);
        // Time slows down as they come near.
        const speed = calm.matches ? 100 : (115 / pace) * clamp(near / 90, 0.3, 1);
        t = Math.min(stop, t + (dt / 1000) * speed, film.end ? Infinity : Math.max(t, film.until - 9));
        if (!calm.matches || now - wrote > 600 || t >= stop) movePins(spots);
        if (now - wrote > (calm.matches ? 600 : 160) || t >= stop) {
            wrote = now;
            clock(t, near);
        }
        beat += (dt / 1000) * (1.1 + 2.4 * clamp(1 - near / 150, 0, 1));
        const swell = 1 + (0.05 + 0.2 * clamp(1 - near / 120, 0, 1)) * Math.max(0, Math.sin(beat * Math.PI * 2)) ** 2;
        if (!calm.matches) $(".coeur", you.g).setAttribute("transform", `scale(${swell.toFixed(3)})`);
        if (t >= stop) return;
    }
}

function clock(t, near) {
    $(".temps b").textContent = minutes(HUNT_S - t);
    $(".pres").style.visibility = near === null ? "hidden" : "";
    if (near === null) return;
    const w = Ink.write(`${round10(near)} m`, { size: 25, tilt: -2, seed: "pres", mess: 0.35, color: RED, x: 2, y: 30 });
    $(".pres g").innerHTML = w.svg;
}

async function finish(film, mine) {
    const { t, by } = film.end;
    const found = by >= 0;
    wipe("cris");
    movePins(film.tracks.map((track, i) => (i === by ? [you.x, you.y] : [pins[i].x, pins[i].y])));
    if (!found) clock(HUNT_S, null);
    const cry = words("cris", you.x, you.y, found ? "Je vous vois!" : "Vous gagnez!", { size: 34, dy: -48, flip: true, weight: 6.5, over: 420 });
    cry.g.classList.add("cri");
    await wait(1500, mine);
    state = "end";
    heard = new Set(film.questions.map((q) => q.id));
    past.push({ x: you.x, y: you.y, minutes: Math.floor(t / 60) });
    strip.hidden = true;
    say("fin");
    stage(innerHeight < 620); // on the shortest phones, the card and the map need all of it
    const m = Math.floor(t / 60);
    const title = $(".fin h2");
    title.textContent = !found ? "Vous avez tenu les 30 minutes." : m ? `Vous avez tenu ${m} minute${m > 1 ? "s" : ""} sur 30.` : `Vous avez tenu ${Math.max(1, Math.round(t))} secondes.`;
    const worst = film.questions.reduce((a, b) => (b.after / b.before < a.after / a.before ? b : a));
    const gone = Math.round(100 * (1 - worst.after / worst.before));
    // The page opens on « how do you find someone on a whole campus? »: this answers it.
    const asked = film.questions.length;
    const count = ["", "Une question", "Deux questions", "Trois questions", "Quatre questions", "Cinq questions", "Six questions"][asked];
    const quote = `«\u00a0${worst.text}\u00a0» Votre réponse a éliminé ${gone}\u00a0%`;
    if (!found) $(".pourquoi").textContent = `${count} n'ont pas suffi. Le plus proche est passé à ${Math.max(1, Math.round(film.closest))}\u00a0m de vous${film.closest < 60 ? " sans vous voir" : ""}.`;
    else if (asked === 1) $(".pourquoi").textContent = `${count} a suffi: ${quote} de la carte.`;
    else $(".pourquoi").textContent = `${count} ont suffi. Celle qui les a le plus aidés: ${quote} de ce qui restait de la carte.`;
    title.focus({ preventScroll: true });
    show(box);
    glide(fit(around([[zone.bounds[0], zone.bounds[1]], [zone.bounds[2], zone.bounds[3]], [you.x, you.y], ...pins.map((p) => [p.x, p.y])], 24)), 500, mine).catch(() => {});
}

async function again() {
    const mine = ++turn;
    stage(false);
    choose();
    shown = picture(zone.loops, fit(CAMPUS).s, true);
    canvas.focus({ preventScroll: true });
    show(box);
    await glide(fit(CAMPUS), 700, mine).catch(() => {});
}

// ---------------------------------------------------------------------------
// The visitor
// ---------------------------------------------------------------------------
function shout(x, y, text) {
    wipe("cris");
    const m = words("cris", x, y, text, { size: 16, dy: -40, flip: true, over: 200 });
    setTimeout(() => m.g.isConnected && (m.g.remove(), wipe()), 1600);
}
function touch(x, y) {
    if (performance.now() < ready) return;
    if (state === "choose") {
        if (onCampus(x, y) < 0 || cellAt(world.ground, x, y) < 0 || !world.ground.kind[cellAt(world.ground, x, y)]) shout(x, y, "Restez sur le campus");
        else hide(x, y);
    } else if (state === "hunt" && you) {
        const heart = $(".coeur", you.g).parentNode;
        heart.classList.remove("tombe", "secoue");
        void heart.getBoundingClientRect();
        heart.classList.add("secoue");
        shout(you.x, you.y, "Interdit de bouger");
    }
}
canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    if (e.detail === 0) return; // the keyboard's own click: see below
    touch(...toGround(e.clientX - r.left, e.clientY - r.top));
});
$(".fin button").addEventListener("click", again);
// A double click counts as a click; it doesn't paint the text blue.
addEventListener("mousedown", (e) => e.detail > 1 && e.preventDefault());

/** The visitor's arrow before it's put down, with its name: « EUX » against « VOUS », even with no sentence read. */
function draft(x, y, inner, o = {}) {
    const m = mark("vous", x, y, inner);
    m.name = words("vous", x, y, "Vous", { size: 17, dy: 32, seed: "vous", ...o });
    settle(m.name);
    return m;
}
function erase(m) {
    if (!m) return;
    m.g.remove();
    m.name.g.remove();
}

/**
 * Until the visitor does something, the page shows the move without a sentence: their
 * arrow lands here, then there, with the ring a finger would make.
 */
const TRIES = [[0.3, 0.3], [0.72, 0.34], [0.2, 0.55], [0.8, 0.6]]; // shares of the campus's width and height
let trial = null; // the arrow that shows the move; false once the visitor has moved
async function invite() {
    const mine = turn;
    if (calm.matches) return;
    try {
        await wait(900, mine);
        for (let i = 0; trial !== false; i = (i + 1) % TRIES.length) {
            const [u, v] = TRIES[i];
            trial = draft(u * world.width, v * world.height, `<circle class="rond" r="25" fill="none" stroke="${RED}" stroke-width="3"/><g class="essai">${ARROW}</g>`, { after: 250, over: 200 });
            trial.name.g.classList.add("efface");
            await wait(1800, mine);
            if (!trial) return;
            erase(trial);
            wipe();
            await wait(i === TRIES.length - 1 ? 2500 : 200, mine);
        }
    } catch (e) {
        if (!(e instanceof Stopped)) throw e;
    }
}
function alone() {
    erase(trial);
    trial = false;
}

// The arrow follows the mouse, or the arrow keys, until it's put down.
let ghost = null;
function showGhost(x, y) {
    if (state !== "choose") return;
    alone();
    if (!ghost?.g.isConnected) ghost = draft(x, y, `<g opacity=".75">${ARROW}</g>`);
    for (const m of [ghost, ghost.name]) {
        Object.assign(m, { x, y });
        m.g.style.display = onCampus(x, y) > 0 ? "" : "none";
    }
    placeMark(ghost);
    settle(ghost.name);
}
canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = canvas.getBoundingClientRect();
    showGhost(...toGround(e.clientX - r.left, e.clientY - r.top));
});
canvas.addEventListener("pointerleave", () => erase(ghost));
canvas.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const from = ghost?.g.isConnected ? ghost : { x: world.start[0] - 120, y: world.start[1] - 160 };
    if (step && state === "choose") {
        e.preventDefault();
        const x = from.x + (step[0] * 14) / cam.s;
        const y = from.y + (step[1] * 14) / cam.s;
        if (onCampus(x, y) > 0) showGhost(x, y);
    } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        touch(from.x, from.y);
    }
});

let last = null;
/** On a phone, the title leaves its place to the map, or takes it back; the ground doesn't move. */
function stage(hunting) {
    const middle = () => {
        const r = panel.getBoundingClientRect();
        return r.top + r.height / 2;
    };
    const was = middle();
    $(".page").classList.toggle("chasse", hunting);
    resize({ ...cam, y: cam.y + (middle() - was) / cam.s });
}
function resize(seen) {
    const r = panel.getBoundingClientRect();
    if (last === `${r.width} ${r.height} ${devicePixelRatio}`) return;
    last = `${r.width} ${r.height} ${devicePixelRatio}`;
    Object.assign(view, { w: r.width, h: r.height, ratio: Math.min(3, devicePixelRatio || 1) });
    canvas.width = Math.round(view.w * view.ratio);
    canvas.height = Math.round(view.h * view.ratio);
    cam = seen ?? fit(state === "choose" ? CAMPUS : around([[zone.bounds[0], zone.bounds[1]], [zone.bounds[2], zone.bounds[3]], [you.x, you.y], ...pins.map((p) => [p.x, p.y])], 24));
    shown = picture(zone.loops, cam.s, !zone.sides.length);
    place();
    paint();
}

room();
choose();
resize();
new ResizeObserver(() => resize()).observe(panel);
invite();
