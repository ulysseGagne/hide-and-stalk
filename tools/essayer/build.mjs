// Builds src/essayer/index.html, a round of the game to try alone, in French:
//   npm run build:essayer        (node tools/essayer/build.mjs)
// One file that asks nothing of any other: the campus map, the font and the
// hand-drawn red (src/ink.js) are written into it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { essayerData } from "./data.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const inScript = (code) => code.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--");

const parts = {
    font: fs.readFileSync(path.join(ROOT, "src/fonts/arimo-latin.woff2")).toString("base64"),
    data: JSON.stringify(essayerData()).replaceAll("<", "\\u003c"),
    freehand: inScript(read("src/vendor/perfect-freehand.js")),
    ink: inScript(read("src/ink.js")),
    hunt: inScript(read("tools/essayer/hunt.js").replace(/^export /gm, "")),
    page: inScript(read("tools/essayer/page.js")),
};
const html = read("tools/essayer/page.html").replace(/\{\{(\w+)\}\}/g, (_, name) => parts[name]);
const out = path.join(ROOT, "src/essayer/index.html");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`src/essayer/index.html: ${Math.round(html.length / 1024)} KB`);
