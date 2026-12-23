/**
 * /consumption 이 쓰는 도우미 — 로컬 개발 서버(npm run dev)의 소비동향 브리핑에서 한 주의 수치·문장을 뽑아 보여 준다.
 * 어느 품목이 얼마나 움직였는지 보고 원인을 조사할 때, 그리고 써 넣은 문장이 화면·워드에 어떻게 나오는지 확인할 때 쓴다.
 *
 *   node scripts/consumption-week.mjs                 # 가장 최근 주
 *   node scripts/consumption-week.mjs 2026-11-27      # 그 주(주 기준일 = 금요일)
 *   node scripts/consumption-week.mjs --refresh       # 자료를 새로 모은 뒤(1분에 한 번만 가능)
 *   node scripts/consumption-week.mjs --base http://localhost:3001
 */
const args = process.argv.slice(2);
const refresh = args.includes("--refresh");
const baseAt = args.indexOf("--base");
const base = baseAt >= 0 ? args[baseAt + 1] : "http://localhost:3000";
const week = args.find((arg) => /^\d{4}-\d{2}-\d{2}$/.test(arg));

let brief;
try {
  const response = await fetch(`${base}/api/consumption/brief${refresh ? "?refresh=1" : ""}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  brief = await response.json();
} catch (error) {
  console.error(`브리핑을 받지 못했습니다(${error.message}). 개발 서버가 떠 있는지 확인하세요: npm run dev`);
  process.exit(1);
}

const views = brief.weeklyViews ?? [];
if (!views.length) {
  console.error("주간 자료가 없습니다(카드 이용금액 나우캐스트를 받지 못했을 수 있습니다).");
  process.exit(1);
}
console.log(`받은 주: ${views.map((item) => item.key).join(" ")}`);
const picked = week ? views.find((item) => item.key === week) : views.at(-1);
if (!picked) {
  console.error(`${week} 주는 최근 8주에 없습니다.`);
  process.exit(1);
}
const { key, label, view } = picked;
const report = brief.reports?.[key];

console.log(`\n■ ${label}  (배경 파일의 열쇠: weekly["${key}"])`);
console.log(`총평: ${view.headline}`);
for (const bullet of view.bullets ?? []) console.log(`  [${bullet.tag}] ${bullet.text}`);
for (const section of view.sections ?? []) {
  console.log(`\n▷ ${section.id} : ${section.title}`);
  console.log(`  요약: ${section.summary ?? ""}`);
  for (const block of section.blocks ?? []) {
    for (const insight of block.insights ?? []) {
      if (insight.tag === "읽는 법") continue;
      console.log(`  · ${block.title} [${insight.tag}] ${insight.text}`);
    }
  }
  if (section.background?.length) for (const line of section.background) console.log(`  (배경) ${line}`);
  else console.log("  (배경) 없음 — 써 넣을 자리");
}
if (report) {
  console.log(`\n■ 워드 보고서 요약 상자 (${report.weekLabel}) — 직접 쓴 줄: ${report.authored.join(", ") || "없음"}`);
  const plain = (text) => text.replace(/\{\{|\}\}/g, "");
  console.log(`  [${report.weekLabel.replace(/차$/, "")}] ${plain(report.lines.card)}`);
  console.log(`  (식생활) ${plain(report.lines.food)}`);
  console.log(`  (의류·신발) ${plain(report.lines.fashion)}`);
  console.log(`  (소비 여건) ${plain(report.lines.context)}`);
  console.log(`  [공식통계] ${plain(report.lines.official)}`);
}
console.log(`\n참고 자료 ${view.references?.length ?? 0}건`);
