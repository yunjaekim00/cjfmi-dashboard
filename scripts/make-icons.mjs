/*
 * "CJ FMI" 아이콘(홈 화면 · 브라우저 탭)을 그려 PNG · ICO 로 굽는다 (사용자 지시, 2026-12-01).
 *   node scripts/make-icons.mjs <결과를 둘 폴더>
 * 그림은 아래 SVG 두 장이 전부다 — 색 · 글자 · 그래프를 고치려면 여기를 고치고 다시 굽는다.
 * 서체는 프로젝트의 CJ ONLYONE 600. 설치된 크롬을 헤드리스로 띄워 SVG 를 찍는다(크롬 경로는 윈도우 기본 설치 위치).
 * 구운 뒤 옮길 곳:
 *   icon-192.png · icon-512.png → public/icons/     apple-icon.png → app/apple-icon.png
 *   tab-64.png → app/icon.png                       favicon.ico → app/favicon.ico
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = process.argv[2];
if (!outDir) {
  console.error("사용법: node scripts/make-icons.mjs <결과를 둘 폴더>");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const font = readFileSync(path.join(root, "fonts/CJ_ONLYONE_FONT/CJ_ONLYONE_600.ttf")).toString("base64");

const BLUE = "#006ecd";
const LIGHT = "#5fb0f2";

/** 홈 화면 아이콘 — 512 좌표계. 내용은 가운데 80%(안전 영역) 안에 둔다(안드로이드가 원 · 둥근 사각으로 잘라도 잘리지 않게) */
const main = (radius) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" rx="${radius}" fill="${BLUE}"/>
  <text x="76" y="168" font-family="CJ" font-weight="600" font-size="86" fill="#fff" letter-spacing="2">CJ</text>
  <text x="72" y="296" font-family="CJ" font-weight="600" font-size="138" fill="#fff" letter-spacing="1">FMI</text>
  <g fill="${LIGHT}">
    <rect x="80" y="396" width="44" height="40" rx="5"/>
    <rect x="150" y="372" width="44" height="64" rx="5"/>
    <rect x="220" y="384" width="44" height="52" rx="5"/>
    <rect x="290" y="352" width="44" height="84" rx="5"/>
    <rect x="360" y="330" width="44" height="106" rx="5"/>
  </g>
  <polyline points="102,378 172,352 242,364 312,330 382,306" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="382" cy="306" r="17" fill="#fff"/>
</svg>`;

/** 브라우저 탭용 — 작게 줄어도 읽히게 글자만 크게 */
const small = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="13" fill="${BLUE}"/>
  <text x="32" y="28" text-anchor="middle" font-family="CJ" font-weight="600" font-size="20" fill="#fff">CJ</text>
  <text x="32" y="52" text-anchor="middle" font-family="CJ" font-weight="600" font-size="23" fill="#fff">FMI</text>
</svg>`;

const jobs = [
  // 이름, SVG, 굽는 크기(px)
  ["icon-512", main(0), 512],
  ["icon-192", main(0), 192],
  ["apple-icon", main(0), 180],
  ["preview-rounded", main(112), 512],
  ["tab-64", small, 64],
  ["tab-48", small, 48],
  ["tab-32", small, 32],
  ["tab-16", small, 16],
];

const port = 9400 + Math.floor(Math.random() * 400);
const profile = path.join(os.tmpdir(), `make-icons-profile-${port}`);
mkdirSync(profile, { recursive: true });
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50; i += 1) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); if (target) break; } catch {} await sleep(200); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
await send("Page.enable");

for (const [name, svg, size] of jobs) {
  const box = Number(/width="(\d+)"/.exec(svg)[1]);
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>@font-face{font-family:"CJ";font-weight:600;src:url(data:font/ttf;base64,${font}) format("truetype")}html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${svg}</body></html>`;
  await send("Emulation.setDeviceMetricsOverride", { width: box, height: box, deviceScaleFactor: size / box, mobile: false });
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const frame = (await send("Page.getFrameTree")).result.frameTree.frame.id;
  await send("Page.setDocumentContent", { frameId: frame, html });
  await send("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
  await sleep(400);
  const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: box, height: box, scale: 1 } });
  writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(shot.result.data, "base64"));
  console.log("saved", name, size);
}

// favicon.ico — PNG 를 그대로 담는 ICO (16 · 32 · 48)
const pngs = [16, 32, 48].map((size) => ({ size, data: readFileSync(path.join(outDir, `tab-${size}.png`)) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(pngs.length, 4);
let offset = 6 + 16 * pngs.length;
const entries = pngs.map(({ size, data }) => {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size, 0);
  entry.writeUInt8(size, 1);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += data.length;
  return entry;
});
writeFileSync(path.join(outDir, "favicon.ico"), Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]));
console.log("saved favicon.ico");
ws.close(); chrome.kill(); process.exit(0);
