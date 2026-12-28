// The hunt of "Un cache-cache à la grandeur d'un campus" (src/essayer/), without
// the page: the ground, the questions, and three seekers who know only the
// answers. The page and the tuning test (tune.mjs) run this same code.
//
// Everything is in metres, east and south of the campus's top-left corner.

export const CELL = 8; // side of a square of ground, in metres
export const QUESTION_EVERY = 300; // seconds, as in the real game
export const QUESTIONS = 6; // a seventh, at 30 minutes, means the hider wins
export const HUNT_S = QUESTION_EVERY * QUESTIONS;
export const SEEKERS = 3;

const OUT = 0;
const OPEN = 1;
const PATH = 2;
const WOOD = 3;
const BUILDING = 4;

// Fifths of a second to cross a square, straight and across, by kind of ground:
// a brisk walk on the paths (1.4 m/s), slower on the grass, slow in the trees and
// indoors, where there's more to look behind.
const STEP = [0, 36, 29, 66, 90];
const STEP_X = [0, 51, 41, 93, 127];
const UNIT = 0.2;
// How much of a seeker's sight a square uses up: trees and walls hide.
const HAZE = [1, 1, 1, 2.6, 2.6];
const SIGHT = 2; // squares, in the open (16 m)

// In the open, whoever comes into sight is seen. Walking past someone in the trees
// or indoors is not always seeing them: the chance of it, each time.
const NOTICE = [1, 1, 1, 0.55, 0.8];
const HEAR_S = 30; // seconds the seekers stand still for a question and its answer

/** Same seed, same round. */
export function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Undo the map's packing: running sums, then metres. */
export function unpack(deltas, scale) {
    const out = new Float32Array(deltas.length);
    let x = 0;
    let y = 0;
    for (let i = 0; i < deltas.length; i += 2) {
        x += deltas[i];
        y += deltas[i + 1];
        out[i] = x * scale;
        out[i + 1] = y * scale;
    }
    return out;
}

/** The ground, one kind per square, from the same shapes the map draws. */
export function makeGround({ width, height, campus, buildings, woods, roads }) {
    const w = Math.ceil(width / CELL);
    const h = Math.ceil(height / CELL);
    const kind = new Uint8Array(w * h);
    const fill = (rings, paint) => {
        for (let j = 0; j < h; j++) {
            const y = (j + 0.5) * CELL;
            const xs = [];
            for (const r of rings) {
                for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
                    if (r[i + 1] > y !== r[k + 1] > y) xs.push(r[i] + ((y - r[i + 1]) / (r[k + 1] - r[i + 1])) * (r[k] - r[i]));
                }
            }
            xs.sort((a, b) => a - b);
            for (let s = 0; s + 1 < xs.length; s += 2) {
                const from = Math.max(0, Math.ceil(xs[s] / CELL - 0.5));
                const to = Math.min(w - 1, Math.floor(xs[s + 1] / CELL - 0.5));
                for (let i = from; i <= to; i++) paint(j * w + i);
            }
        }
    };
    fill([campus], (c) => (kind[c] = OPEN));
    for (const r of woods) fill([r], (c) => kind[c] && (kind[c] = WOOD));
    for (const r of roads) {
        for (let i = 0; i + 3 < r.length; i += 2) {
            const steps = Math.ceil(Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]) / (CELL / 2)) || 1;
            for (let s = 0; s <= steps; s++) {
                const cx = Math.floor((r[i] + ((r[i + 2] - r[i]) * s) / steps) / CELL);
                const cy = Math.floor((r[i + 1] + ((r[i + 3] - r[i + 1]) * s) / steps) / CELL);
                const c = cy * w + cx;
                if (cx >= 0 && cy >= 0 && cx < w && cy < h && kind[c]) kind[c] = PATH;
            }
        }
    }
    for (const b of buildings) fill(b, (c) => kind[c] && (kind[c] = BUILDING));
    return { w, h, kind };
}

export const cellAt = (g, x, y) => {
    const i = Math.floor(x / CELL);
    const j = Math.floor(y / CELL);
    return i < 0 || j < 0 || i >= g.w || j >= g.h ? -1 : j * g.w + i;
};
export const centre = (g, c) => [((c % g.w) + 0.5) * CELL, (Math.floor(c / g.w) + 0.5) * CELL];

/** Which of these points is the nearest. */
function nearestOf(points, x, y) {
    let best = 0;
    let far = Infinity;
    for (let i = 0; i < points.length; i++) {
        const d = (x - points[i][0]) ** 2 + (y - points[i][1]) ** 2;
        if (d < far) {
            far = d;
            best = i;
        }
    }
    return best;
}

/** Distance to a closed line, positive inside it. */
export function insideBy(ring, x, y) {
    let inside = false;
    let best = Infinity;
    for (let i = 0, k = ring.length - 2; i < ring.length; k = i, i += 2) {
        const ax = ring[k];
        const ay = ring[k + 1];
        const bx = ring[i];
        const by = ring[i + 1];
        if (by > y !== ay > y && x < bx + ((y - by) / (ay - by)) * (ax - bx)) inside = !inside;
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
    }
    return (inside ? 1 : -1) * Math.sqrt(best);
}

// ---------------------------------------------------------------------------
// The questions
// ---------------------------------------------------------------------------
// The ones of the real deck (worker/src/cards.js) that the map alone can
// answer, with their real turns ("tiers"). A question asked from a place gives,
// for each possible answer, how far inside that answer a point is, in metres:
// zero on the red line, negative where it rules you out.

const YES_NO = ["Oui", "Non"];
const disc = (cx, cy, r) => (a) => (a ? (x, y) => Math.hypot(x - cx, y - cy) - r : (x, y) => r - Math.hypot(x - cx, y - cy));

const radius = (m, tiers) => ({
    id: `radius_${m}`,
    tiers,
    asker: true,
    text: `Êtes-vous à moins de ${m} m de moi?`,
    answers: () => YES_NO,
    side: (at) => disc(at[0], at[1], m),
    draw: (at) => ({ circle: [at[0], at[1], m], label: `${m} m` }),
});
const closer = (id, what, label, tiers = [1, 2]) => ({
    id: `closer_${id}`,
    tiers,
    asker: true,
    text: `Êtes-vous plus près ${what} que moi?`,
    answers: () => YES_NO,
    side: (at, w) => {
        const [x, y] = w.landmarks[id];
        return disc(x, y, Math.hypot(at[0] - x, at[1] - y));
    },
    draw: (at, w) => {
        const [x, y] = w.landmarks[id];
        return { circle: [x, y, Math.hypot(at[0] - x, at[1] - y)], dots: [[x, y]], label };
    },
});
const nearest = (group, text, tiers) => ({
    id: `nearest_${group}`,
    tiers,
    asker: false,
    text,
    answers: (w) => w.groups[group].map((p) => p[0]),
    side: (at, w) => (a) => {
        const all = w.groups[group];
        const [, px, py] = all[a];
        const others = all
            .filter((_, i) => i !== a)
            .map(([, x, y]) => [x, y, 2 * Math.hypot(x - px, y - py)])
            .filter((o) => o[2] > 1);
        return (x, y) => {
            const d = (x - px) ** 2 + (y - py) ** 2;
            let m = Infinity;
            for (const [ox, oy, k] of others) m = Math.min(m, ((x - ox) ** 2 + (y - oy) ** 2 - d) / k);
            return m;
        };
    },
    draw: (at, w) => ({ dots: w.groups[group].map((p) => [p[1], p[2]]) }),
});

export const DECK = [
    {
        id: "ns",
        tiers: [1, 2],
        asker: true,
        text: "Êtes-vous au nord ou au sud de moi?",
        answers: () => ["Au nord", "Au sud"],
        side: (at) => (a) => (a ? (x, y) => y - at[1] : (x, y) => at[1] - y),
        draw: (at) => ({ across: at[1], label: ["Nord", "Sud"] }),
    },
    {
        id: "ew",
        tiers: [1, 2],
        asker: true,
        text: "Êtes-vous à l'ouest ou à l'est de moi?",
        answers: () => ["À l'ouest", "À l'est"],
        side: (at) => (a) => (a ? (x) => x - at[0] : (x) => at[0] - x),
        draw: (at) => ({ down: at[0], label: ["Ouest", "Est"] }),
    },
    radius(50, [5, 6, 7]),
    radius(100, [3, 4, 5]),
    radius(200, [2, 3, 4]),
    radius(300, [2, 3, 4]),
    radius(500, [1, 2]),
    closer("church", "de l'église", "Église"),
    closer("twin_towers", "des tours jumelles", "Tours"),
    closer("greenhouses", "des serres", "Serres"),
    closer("football_stadium", "du stade", "Stade"),
    closer("pub_u", "du Pub U", "Pub U"),
    nearest("cafe", "De quel café êtes-vous le plus près?", [2, 3, 4]),
    nearest("bus_stop", "De quel arrêt d'autobus êtes-vous le plus près?", [3, 4, 5]),
    nearest("velo", "De quelle station àVélo êtes-vous le plus près?", [1, 2]),
];

/** Three cards for a question, dealt as the real game deals them; those heard last round come last. */
function deal(question, dealt, asked, stale, random) {
    let pool = DECK.filter((c) => !dealt.has(c.id));
    if (pool.length < 3) pool = DECK.filter((c) => !asked.has(c.id));
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const off = (c) => Math.min(...c.tiers.map((t) => Math.abs(t - question)));
    return pool.sort((a, b) => stale.has(a.id) - stale.has(b.id) || off(a) - off(b)).slice(0, 3);
}

// ---------------------------------------------------------------------------
// Moving and looking
// ---------------------------------------------------------------------------
const BUCKETS = 128; // one more than the slowest step

/**
 * Walk outwards from a square, nearest first (Dial's algorithm), calling
 * `visit(square, time)` on each; it stops when `visit` returns false.
 * `scratch.back` then holds the way back.
 */
function reach(g, from, scratch, visit) {
    const { w, kind } = g;
    const { back, buckets } = scratch;
    const time = scratch.time.fill(1e9);
    for (const b of buckets) b.length = 0;
    time[from] = 0;
    back[from] = -1;
    buckets[0].push(from);
    let waiting = 1;
    const around = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
    for (let t = 0; waiting; t++) {
        const bucket = buckets[t % BUCKETS];
        for (let n = 0; n < bucket.length; n++) {
            const c = bucket[n];
            waiting--;
            if (time[c] !== t) continue;
            if (visit(c, t) === false) return;
            for (let k = 0; k < 8; k++) {
                const d = c + around[k];
                const ground = kind[d];
                if (!ground) continue; // off campus; the array's edge always is (see makeWorld)
                const at = t + (k < 4 ? STEP[ground] : STEP_X[ground]);
                if (at < time[d]) {
                    time[d] = at;
                    back[d] = c;
                    buckets[at % BUCKETS].push(d);
                    waiting++;
                }
            }
        }
        bucket.length = 0;
    }
}

/** Every square a seeker standing on `c` can see. */
function look(g, c, see) {
    const { w, h, kind } = g;
    const x = c % w;
    const y = (c / w) | 0;
    const R = Math.ceil(SIGHT);
    for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const far = Math.hypot(dx, dy);
            if (far > SIGHT) continue;
            const steps = Math.max(Math.abs(dx), Math.abs(dy));
            let haze = 0;
            for (let s = 1; s <= steps; s++) {
                const k = (y + Math.round((dy * s) / steps)) * w + x + Math.round((dx * s) / steps);
                haze += (HAZE[kind[k]] * far) / steps;
            }
            if (haze <= SIGHT) see(ny * w + nx);
        }
    }
}

// ---------------------------------------------------------------------------
// The hunt
// ---------------------------------------------------------------------------
/**
 * One round, played in slices (a generator, so that the page never freezes).
 * `round` fills up as it goes: `questions`, one `tracks` list per seeker
 * ([second, x, y], …), `until` (how far it has been played) and, at the end,
 * `end`: {t, by} when found, {t} when not.
 * `openers`: the cards (ids) offered for the first question, instead of a deal.
 * `stale`: the cards heard last round, so that two rounds don't sound the same.
 *
 * The seekers never read `hider`, except through a true answer or by seeing it.
 */
export function* hunt(world, hider, seed, round, openers = null, stale = new Set()) {
    const { ground: g } = world;
    const { w, h, kind } = g;
    const size = w * h;
    const random = rng(seed);
    const home = cellAt(g, hider[0], hider[1]);
    const possible = new Uint8Array(size); // squares the answers allow
    const seen = new Uint8Array(size); // squares someone has looked at
    for (let c = 0; c < size; c++) possible[c] = kind[c] ? 1 : 0;
    const scratch = { time: new Int32Array(size), back: new Int32Array(size), buckets: Array.from({ length: BUCKETS }, () => []) };
    const sums = new Int32Array((w + 1) * (h + 1));
    const dealt = new Set();
    const asked = new Set();
    const seekers = Array.from({ length: SEEKERS }, (_, i) => {
        const x = world.start[0] + (i - 1) * 14;
        const y = world.start[1] + (i % 2) * 12;
        return { at: cellAt(g, x, y), way: [], clock: 0, close: false };
    });
    round.questions = [];
    round.tracks = seekers.map((s) => [[0, ...centre(g, s.at)]]);
    round.until = 0;
    round.end = null;

    const left = () => {
        const out = [];
        for (let c = 0; c < size; c++) if (possible[c] && !seen[c]) out.push(c);
        return out;
    };

    /** The best question of the three, asked by whoever stands best for it. */
    const ask = (n) => {
        const cells = left();
        const some = cells.length > 3000 ? cells.filter((_, i) => i % Math.ceil(cells.length / 3000) === 0) : cells;
        let best = null;
        const hand = n === 1 && openers ? DECK.filter((c) => openers.includes(c.id)) : deal(n, dealt, asked, stale, random);
        hand.forEach((c) => dealt.add(c.id));
        for (const card of hand) {
            const answers = card.answers(world);
            for (const by of card.asker ? [0, 1, 2] : [0]) {
                const at = centre(g, seekers[by].at);
                const sides = answers.map((_, a) => card.side(at, world)(a));
                const count = answers.map(() => 0);
                for (const c of some) {
                    const [x, y] = centre(g, c);
                    for (let a = 0; a < sides.length; a++) {
                        if (sides[a](x, y) >= 0) {
                            count[a]++;
                            break;
                        }
                    }
                }
                const expected = count.reduce((s, k) => s + k * k, 0) / (some.length || 1);
                if (!best || expected < best.expected - 1e-6) best = { card, by, at, sides, answers, expected };
            }
        }
        const { card, by, at, sides, answers } = best;
        asked.add(card.id);
        let a = 0;
        for (let i = 1; i < sides.length; i++) if (sides[i](...hider) > sides[a](...hider)) a = i;
        let before = 0;
        let after = 0;
        for (let c = 0; c < size; c++) {
            if (!possible[c]) continue;
            before++;
            const [x, y] = centre(g, c);
            // The hider's own square stays, even when the line crosses it.
            if (sides[a](x, y) < 0 && c !== home) possible[c] = 0;
            else after++;
        }
        const drawn = card.draw(at, world);
        round.questions.push({ n, t: (n - 1) * QUESTION_EVERY, id: card.id, text: card.text, by: card.asker ? by : -1, at, answer: answers[a], a, side: sides[a], drawn, before, after });
    };

    /** Split what's left in three corners, one per seeker, the walks as short as can be. */
    const split = () => {
        const cells = left();
        if (!cells.length) return;
        const step = Math.max(1, Math.floor(cells.length / 1500));
        const pts = [];
        for (let i = 0; i < cells.length; i += step) pts.push(centre(g, cells[i]));
        let mids = seekers.map((s) => {
            // Start from the point of what's left nearest to each seeker.
            const [x, y] = centre(g, s.at);
            return pts.reduce((b, p) => ((p[0] - x) ** 2 + (p[1] - y) ** 2 < (b[0] - x) ** 2 + (b[1] - y) ** 2 ? p : b)).slice();
        });
        mids = mids.map((m, i) => [m[0] + (i - 1) * 3, m[1] + (i % 2) * 3]);
        for (let pass = 0; pass < 12; pass++) {
            const sum = mids.map(() => [0, 0, 0]);
            for (const [x, y] of pts) {
                const b = nearestOf(mids, x, y);
                sum[b][0] += x;
                sum[b][1] += y;
                sum[b][2]++;
            }
            mids = mids.map((m, i) => (sum[i][2] ? [sum[i][0] / sum[i][2], sum[i][1] / sum[i][2]] : m));
        }
        const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
        let best = null;
        for (const o of orders) {
            const walk = seekers.reduce((s, k, i) => {
                const [x, y] = centre(g, k.at);
                return s + Math.hypot(x - mids[o[i]][0], y - mids[o[i]][1]);
            }, 0);
            if (!best || walk < best.walk) best = { walk, o };
        }
        seekers.forEach((s, i) => {
            s.mids = mids;
            s.mine = best.o[i];
            s.way = [];
        });
    };

    /** Where to look next: much still unseen around it, not far, in one's own corner. */
    const aim = (s) => {
        sums.fill(0);
        for (let j = 0; j < h; j++) {
            let row = 0;
            for (let i = 0; i < w; i++) {
                const c = j * w + i;
                row += possible[c] && !seen[c] ? 1 : 0;
                sums[(j + 1) * (w + 1) + i + 1] = sums[j * (w + 1) + i + 1] + row;
            }
        }
        let best = -1;
        let bestScore = 0;
        const R = 3;
        const most = (2 * R + 1) ** 2;
        reach(g, s.at, scratch, (c, t) => {
            const seconds = t * UNIT + 20;
            if (most / seconds <= bestScore) return false; // nothing farther can be better
            if (!possible[c] || seen[c]) return true;
            const i = c % w;
            const j = (c / w) | 0;
            const x0 = Math.max(0, i - R);
            const y0 = Math.max(0, j - R);
            const x1 = Math.min(w, i + R + 1);
            const y1 = Math.min(h, j + R + 1);
            const gain = sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0];
            let score = gain / seconds;
            if (score <= bestScore) return true;
            if (s.mids && nearestOf(s.mids, (i + 0.5) * CELL, (j + 0.5) * CELL) !== s.mine) score *= 0.25;
            if (score > bestScore) {
                bestScore = score;
                best = c;
            }
            return true;
        });
        s.way = [];
        if (best < 0) return;
        for (let c = best; c !== s.at; c = scratch.back[c]) s.way.push(c);
        s.goal = best;
    };

    /**
     * Look around; true when the hider is seen. One can walk past someone among the
     * trees, or indoors, on another floor; but not walk over them outside.
     */
    const watch = (s) => {
        let close = false;
        look(g, s.at, (c) => {
            seen[c] = 1;
            if (c === home) close = true;
        });
        const found = (s.at === home && kind[home] !== BUILDING) || (close && !s.close && random() < NOTICE[kind[home]]);
        s.close = close;
        return found;
    };

    seekers.forEach(watch);
    for (let n = 1; n <= QUESTIONS; n++) {
        ask(n);
        split();
        for (const s of seekers) {
            s.clock = Math.max(s.clock, (n - 1) * QUESTION_EVERY) + HEAR_S;
            round.tracks[seekers.indexOf(s)].push([s.clock, ...centre(g, s.at)]);
        }
        yield round;
        const stop = n * QUESTION_EVERY;
        // The seeker whose clock is furthest behind moves next.
        for (;;) {
            const s = seekers.reduce((a, b) => (b.clock < a.clock ? b : a));
            round.until = s.clock;
            if (s.clock >= stop) break;
            if (!s.way.length || (seen[s.goal] && s.way.length > 3)) {
                aim(s);
                yield round;
            }
            if (!s.way.length) {
                s.clock = stop; // nothing left to look at: wait for the next question
                continue;
            }
            const to = s.way.pop();
            const across = to % w !== s.at % w && ((to / w) | 0) !== ((s.at / w) | 0);
            s.clock += (across ? STEP_X : STEP)[kind[to]] * UNIT;
            s.at = to;
            const i = seekers.indexOf(s);
            round.tracks[i].push([s.clock, ...centre(g, to)]);
            if (watch(s)) {
                // Seen: straight to the hider.
                const [x, y] = centre(g, to);
                const run = Math.hypot(hider[0] - x, hider[1] - y) / 2.6;
                const t = Math.min(HUNT_S - 1, s.clock + run);
                round.tracks[i].push([t, hider[0], hider[1]]);
                round.end = { t, by: i };
                round.until = t;
                return round;
            }
        }
    }
    round.until = HUNT_S;
    round.end = { t: HUNT_S, by: -1 };
    return round;
}

/** The whole round at once (for the tests). */
export function play(world, hider, seed) {
    const round = {};
    for (const _ of hunt(world, hider, seed, round));
    return round;
}

/** Everything the page and the tests need, from the packed data. */
export function makeWorld(data) {
    const { map, campus, landmarks, groups, start, metresPerUnit: k } = data;
    // One empty square all around, so that no walk ever leaves the array.
    const pad = CELL;
    const shift = (r) => {
        for (let i = 0; i < r.length; i++) r[i] += pad;
        return r;
    };
    const ring = (d) => shift(unpack(d, k));
    const move = ([x, y]) => [x + pad, y + pad];
    const world = {
        width: data.width + 2 * pad,
        height: data.height + 2 * pad,
        campus: ring(campus),
        buildings: map.buildings.map((b) => b.map(ring)),
        woods: map.wood.flat().map(ring),
        grass: map.grass.flat().map(ring),
        sport: map.sport.map((s) => s.map(ring)),
        roads: map.roads.map(([rank, up, d]) => ({ rank, up, line: ring(d) })),
        landmarks: Object.fromEntries(Object.entries(landmarks).map(([id, p]) => [id, move(p)])),
        groups: Object.fromEntries(Object.entries(groups).map(([id, list]) => [id, list.map(([n, x, y]) => [n, x + pad, y + pad])])),
        start: move(start),
    };
    world.ground = makeGround({ ...world, roads: world.roads.map((r) => r.line) });
    return world;
}
