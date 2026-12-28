// How the hunt goes, over many hiding places picked at random on campus:
//   node tools/essayer/tune.mjs [how many]
import os from "node:os";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { essayerData } from "./data.mjs";
import { centre, makeWorld, play, rng } from "./hunt.js";

const KINDS = ["", "open", "path", "wood", "building"];
const world = makeWorld(essayerData());
const g = world.ground;
const cells = [];
for (let c = 0; c < g.kind.length; c++) if (g.kind[c]) cells.push(c);

if (!isMainThread) {
    const { from, to } = workerData;
    const out = [];
    for (let i = from; i < to; i++) {
        const random = rng(i * 7919 + 13);
        const c = cells[Math.floor(random() * cells.length)];
        const [x, y] = centre(g, c);
        const t = performance.now();
        const r = play(world, [x + random() * 4 - 2, y + random() * 4 - 2], i + 1);
        out.push({
            x, y,
            kind: g.kind[c],
            ms: performance.now() - t,
            min: r.end.by < 0 ? 30 : r.end.t / 60,
            held: r.end.by < 0,
            asked: r.questions.map((q) => q.id),
            keep: r.questions.map((q) => q.after / q.before),
            lied: r.questions.filter((q) => q.side(x, y) < -8).length,
        });
    }
    parentPort.postMessage(out);
} else {
    const N = Number(process.argv[2] ?? 1000);
    const cores = Math.max(1, os.cpus().length - 2);
    const parts = await Promise.all(
        Array.from({ length: cores }, (_, k) => new Promise((ok, no) => {
            const w = new Worker(fileURLToPath(import.meta.url), { workerData: { from: Math.floor((N * k) / cores), to: Math.floor((N * (k + 1)) / cores) } });
            w.on("message", ok);
            w.on("error", no);
        })),
    );
    const all = parts.flat();
    const pct = (n, of = all.length) => `${Math.round((100 * n) / of)}%`;
    const sorted = all.map((r) => r.min).sort((a, b) => a - b);
    const at = (p) => sorted[Math.floor(p * (all.length - 1))].toFixed(1);
    console.log(`campus: ${((cells.length * 64) / 1e6).toFixed(2)} km², ${KINDS.slice(1).map((k, i) => `${k} ${pct(cells.filter((c) => g.kind[c] === i + 1).length, cells.length)}`).join(", ")}`);
    console.log(`${all.length} rounds, ${(all.reduce((s, r) => s + r.ms, 0) / all.length).toFixed(0)} ms each; answers off by more than a square: ${all.reduce((s, r) => s + r.lied, 0)}`);
    console.log(`not found: ${pct(all.filter((r) => r.held).length)}; minutes: p10 ${at(0.1)}, p25 ${at(0.25)}, p50 ${at(0.5)}, p75 ${at(0.75)}`);
    console.log("found by 5-minute slice:", [0, 1, 2, 3, 4, 5].map((s) => pct(all.filter((r) => !r.held && Math.floor(r.min / 5) === s).length)).join(" "));
    console.log("not found, by ground:", KINDS.slice(1).map((k, i) => `${k} ${pct(all.filter((r) => r.kind === i + 1 && r.held).length, all.filter((r) => r.kind === i + 1).length || 1)}`).join(", "));
    const near = (r) => Math.hypot(r.x - world.start[0], r.y - world.start[1]);
    console.log("not found, by distance from the start:", [0, 200, 400, 600, 800].map((d) => { const s = all.filter((r) => near(r) >= d && near(r) < d + 200); return `${d}+ m ${pct(s.filter((r) => r.held).length, s.length || 1)} (${s.length})`; }).join(", "));
    const first = {};
    all.forEach((r) => (first[r.asked[0]] = (first[r.asked[0]] ?? 0) + 1));
    console.log("first question:", Object.entries(first).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${pct(n)}`).join(", "));
}
