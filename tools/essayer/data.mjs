// What the page needs from the game's own data: the campus map as the app
// draws it, the campus border, and the places the questions name.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAMPUS_BORDER, LANDMARK_GROUP_PLACES, LANDMARK_POINTS } from "../../worker/src/locations.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const Z = 20;
const WORLD = 256 * 2 ** Z;
// Metres per map unit (a pixel at zoom 20), at the latitude of the campus.
const metresPerUnit = (156543.03392 * Math.cos((46.782 * Math.PI) / 180)) / 2 ** Z;
// Where the seekers start: the middle of the Grand Axe, as on the day of the
// game (the park named "Grand Axe" in design/heatmap-study/osm-points.json).
const START = { lng: -71.2751685, lat: 46.7801147 };

export function essayerData() {
    const map = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/campus-map.json"), "utf8"));
    const units = (lng, lat) => {
        const s = Math.sin((lat * Math.PI) / 180);
        return [((lng + 180) / 360) * WORLD - map.origin[0], (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - map.origin[1]];
    };
    const metres = (p) => units(p.lng, p.lat).map((v) => Math.round(v * metresPerUnit));
    const border = CAMPUS_BORDER.ring.map(([lng, lat]) => units(lng, lat).map(Math.round));
    const campus = [];
    border.forEach(([x, y], i) => campus.push(x - (border[i - 1]?.[0] ?? 0), y - (border[i - 1]?.[1] ?? 0)));
    const places = (group) =>
        LANDMARK_GROUP_PLACES[group].places.map((p) => [p.label.replace(/ \([^)]*\)/g, "").replace(/^ULaval - /, ""), ...metres(p)]);
    return {
        metresPerUnit,
        width: Math.max(...border.map((p) => p[0])) * metresPerUnit,
        height: Math.max(...border.map((p) => p[1])) * metresPerUnit,
        campus,
        map: { roads: map.roads, buildings: map.buildings, wood: map.wood, grass: map.grass, sport: map.sport },
        landmarks: Object.fromEntries(["church", "twin_towers", "greenhouses", "football_stadium", "pub_u"].map((id) => [id, metres(LANDMARK_POINTS[id])])),
        groups: { cafe: places("cafe"), bus_stop: places("bus_stop"), velo: places("velo") },
        start: metres(START),
    };
}
