// 소비동향 정기 모니터링(워드) 조립 — 2023년 3분기 보고서(.docx)를 틀로 삼아 본문 글과 그래프 23개를 갈아 끼운다.
//   틀 문서는 고치지 않는다. 본문 60개 요소의 순번(문단·표)은 틀 문서의 것 그대로다.
//   글 표시: {{파란 꼬리표}} · ((작은 글씨)) · ^^위첨자^^ · [[fn]] 각주 1
import { readFileSync, writeFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { chartXml, chartWorkbook } from "./docx-chart.mjs";

const escX = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
let FOOTNOTE_RUN = "";

/** xml 안에서 start 위치의 <tag …> 요소가 끝나는 곳(겹친 같은 태그를 센다) */
function elementEnd(xml, start, tag) {
  const open = new RegExp(`<${tag}[ >/]`, "g"), close = `</${tag}>`;
  const first = xml.indexOf(">", start);
  if (xml[first - 1] === "/") return first + 1;
  let depth = 1, pos = first + 1;
  while (depth > 0) {
    const c = xml.indexOf(close, pos); if (c < 0) throw new Error(`닫는 ${tag} 가 없다`);
    open.lastIndex = pos; const o = open.exec(xml);
    if (o && o.index < c) { const e = xml.indexOf(">", o.index); if (xml[e - 1] !== "/") depth++; pos = e + 1; } else { depth--; pos = c + close.length; }
  }
  return pos;
}
/** 바로 아래 자식 요소들(tags 중 하나) */
function childrenOf(xml, tags) {
  const re = new RegExp(`<(${tags.join("|")})[ >/]`, "g"); const out = []; let pos = 0;
  for (;;) { re.lastIndex = pos; const m = re.exec(xml); if (!m) break; const end = elementEnd(xml, m.index, m[1]); out.push({ tag: m[1], start: m.index, end, xml: xml.slice(m.index, end) }); pos = end; }
  return out;
}
const setTag = (rPr, re, tag) => (re.test(rPr) ? rPr.replace(re, tag) : rPr.replace("</w:rPr>", `${tag}</w:rPr>`));
const withColor = (rPr, hex) => setTag(rPr, /<w:color [^>]*\/>/, `<w:color w:val="${hex}"/>`);
const withSize = (rPr, n) => setTag(setTag(rPr, /<w:sz [^>]*\/>/, `<w:sz w:val="${n}"/>`), /<w:szCs [^>]*\/>/, `<w:szCs w:val="${n}"/>`);
const withSup = (rPr) => rPr.replace("</w:rPr>", `<w:vertAlign w:val="superscript"/></w:rPr>`);

/** 문단의 글을 바꾼다 — 문단 속성과 그림(차트·상자)·쪽 나눔은 그대로 두고 글 run 만 새로 쓴다 */
function retext(p, markup, { keepColor = false } = {}) {
  p = p.replace(/<w:autoSpaceDE\/><w:autoSpaceDN\/>/, "");
  const openEnd = p.indexOf(">") + 1;
  const pPrStart = p.indexOf("<w:pPr>", openEnd) === openEnd ? openEnd : -1;
  const pPrEnd = pPrStart >= 0 ? elementEnd(p, pPrStart, "w:pPr") : openEnd;
  const inner = p.slice(pPrEnd, p.lastIndexOf("</w:p>"));
  const runs = childrenOf(inner, ["w:r"]);
  const isArt = (r) => /<w:drawing>|<mc:AlternateContent>|<w:pict>|<w:br w:type="page"\/>/.test(r.xml);
  const kept = runs.filter(isArt).map((r) => r.xml.replace(/<w:lastRenderedPageBreak\/>/g, "").replace(/<w:t[ >][^<]*<\/w:t>/g, ""));
  const proto = runs.find((r) => !isArt(r) && /<w:t[ >]/.test(r.xml));
  let base = proto?.xml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? p.slice(pPrStart, pPrEnd).match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "<w:rPr></w:rPr>";
  base = base.replace(/<w:spacing w:val="-?\d+"\/>/, "").replace(/<w:vertAlign [^>]*\/>/, "").replace(/ w:hint="eastAsia"/, "");
  if (!keepColor) base = withColor(base, "000000");
  const size = Number(base.match(/<w:sz w:val="(\d+)"/)?.[1] ?? 26);
  const run = (text, rPr) => `<w:r>${rPr}<w:t xml:space="preserve">${escX(text)}</w:t></w:r>`;
  const out = [];
  for (const part of markup.split(/(\{\{[\s\S]*?\}\}|\(\([\s\S]*?\)\)|\^\^[\s\S]*?\^\^|\[\[fn\]\])/)) {
    if (!part) continue;
    if (part === "[[fn]]") out.push(FOOTNOTE_RUN);
    else if (part.startsWith("{{")) out.push(run(part.slice(2, -2), withColor(base, "0000CC")));
    else if (part.startsWith("((")) out.push(run(`(${part.slice(2, -2)})`, withSize(base, Math.max(size - 4, 18))));
    else if (part.startsWith("^^")) out.push(run(part.slice(2, -2), withSup(part.includes("별첨") ? withColor(base, "0070C0") : base)));
    else out.push(run(part, base));
  }
  return p.slice(0, pPrEnd) + kept.join("") + out.join("") + "</w:p>";
}
/** 표의 (행, 칸) 첫 문단 글을 바꾼다 */
function tableText(tbl, edits) {
  const rows = childrenOf(tbl.slice(tbl.indexOf(">") + 1, tbl.lastIndexOf("</w:tbl>")), ["w:tr"]);
  const head = tbl.slice(0, tbl.indexOf(">") + 1), body = tbl.slice(tbl.indexOf(">") + 1, tbl.lastIndexOf("</w:tbl>"));
  let out = body; const done = new Set();
  // 뒤에서부터 바꿔야 위치가 어긋나지 않는다
  const jobs = [];
  rows.forEach((row, r) => { const cells = childrenOf(row.xml.slice(row.xml.indexOf(">") + 1), ["w:tc"]); const off = row.start + row.xml.indexOf(">") + 1; cells.forEach((cell, c) => { const key = `${r},${c}`; if (!(key in edits)) return; const ps = childrenOf(cell.xml.slice(cell.xml.indexOf(">") + 1), ["w:p"]); const pOff = off + cell.start + cell.xml.indexOf(">") + 1; const target = ps.find((p) => /<w:t[ >]/.test(p.xml.replace(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g, ""))) ?? ps[0]; jobs.push({ start: pOff + target.start, end: pOff + target.end, xml: retext(target.xml, edits[key]) }); done.add(key); }); });
  for (const key of Object.keys(edits)) if (!done.has(key)) throw new Error("표에 그 칸이 없다: " + key);
  for (const j of jobs.sort((x, y) => y.start - x.start)) out = out.slice(0, j.start) + j.xml + out.slice(j.end);
  return head + out + "</w:tbl>";
}
/** 글상자(여러 벌) 안 문단들의 글을 차례로 바꾼다 */
function boxText(xml, lines) {
  return xml.replace(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g, (_, inner) => {
    const ps = childrenOf(inner, ["w:p"]);
    // 양식보다 줄이 많으면 마지막 문단(작은 항목) 모양을 베껴 늘린다
    if (ps.length > lines.length) throw new Error(`글상자 문단 수가 다르다: ${ps.length} > ${lines.length}`);
    return `<w:txbxContent>${lines.map((t, i) => retext((ps[i] ?? ps.at(-1)).xml, t)).join("")}</w:txbxContent>`;
  });
}
const dropRuns = (xml, pattern) => { const hit = xml.search(pattern); if (hit < 0) throw new Error("지울 도형을 못 찾았다: " + pattern); const start = xml.lastIndexOf("<w:r>", hit) > xml.lastIndexOf("<w:r ", hit) ? xml.lastIndexOf("<w:r>", hit) : xml.lastIndexOf("<w:r ", hit); return xml.slice(0, start) + xml.slice(elementEnd(xml, start, "w:r")); };


/**
 * @param {{ template: string, out: string, title: string, text: Record<number,string>, keepColor?: number[], captions: Record<number,Record<string,string>>,
 *   box: string[], charts: Record<number,object>, ticketBox?: string }} o
 *   text: 본문 요소 순번 → 글 · captions: 표 순번 → "행,칸" → 글 · box: 맺음 상자의 문단들 · charts: 그래프 번호(1~23) → docx-chart 의 spec
 *   keepColor: 글자색을 틀 그대로 두는 순번(파란 큰 제목) · ticketBox: 3쪽 오른쪽 아래 두 그래프 위의 머리글
 *   insert: 끼워 넣을 것들 — { after: 순번, like: 본뜰 문단 순번, text, pageBreak? } 또는 { after, table: 본뜰 표 순번, captions, charts: [새 그래프 번호…] }
 */
export function buildMonitorDocx(o) {
  const zip = unzipSync(readFileSync(o.template));
  const get = (name) => strFromU8(zip[name]);
  const docXml = get("word/document.xml");
  const bodyStart = docXml.indexOf("<w:body>") + 8, bodyEnd = docXml.lastIndexOf("</w:body>");
  const kids = childrenOf(docXml.slice(bodyStart, bodyEnd), ["w:p", "w:tbl", "w:sectPr", "w:bookmarkStart", "w:bookmarkEnd"]);
  if (kids.length !== 60) throw new Error("틀 문서의 구조가 예상과 다르다: " + kids.length);
  FOOTNOTE_RUN = childrenOf(kids[7].xml.slice(kids[7].xml.indexOf("</w:pPr>") + 8), ["w:r"]).find((r) => r.xml.includes("w:footnoteReference")).xml;

  const out = kids.map((k) => k.xml);
  out[0] = out[0].replace(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g, (_, inner) => { const ps = childrenOf(inner, ["w:p"]); return `<w:txbxContent>${ps.map((p, i) => (i === 0 ? retext(p.xml, o.title) : p.xml)).join("")}</w:txbxContent>`; });
  const keep = new Set(o.keepColor ?? []);
  for (const [i, text] of Object.entries(o.text)) out[i] = retext(out[i], text, { keepColor: keep.has(Number(i)) });
  for (const [i, edits] of Object.entries(o.captions)) out[i] = tableText(out[i], edits);
  out[24] = dropRuns(out[24], /<wp:docPr id="2" name="TextBox 1"/);      // "지출액(만원)" 머리글 — 지출액은 그래프 항목 이름에 넣는다
  out[43] = dropRuns(out[43], /<wp:docPr id="1003047281" name="[^"]*"/);  // 손으로 그린 빨간 화살표
  if (o.ticketBox) out[34] = out[34].replace(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g, (_, inner) => `<w:txbxContent>${childrenOf(inner, ["w:p"]).map((p) => retext(p.xml, o.ticketBox)).join("")}</w:txbxContent>`);
  out[52] = boxText(out[52], o.box);
  // 맺음 상자는 높이가 고정이라 줄을 늘리면 잘린다 — o.boxGrowPt 만큼 상자(그림·대체 그림 모두)를 키운다
  if (o.boxGrowPt) {
    const m = [...out[52].matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].sort((x, y) => y[2] - x[2])[0];
    if (!m) throw new Error("맺음 상자 크기를 못 찾았다");
    const [cx, cy] = [m[1], +m[2]], grown = cy + Math.round(o.boxGrowPt * 12700), pt = (v) => (v / 12700).toFixed(2).replace(/\.?0+$/, "");
    const before = out[52];
    let vml = 0; // 대체 그림(VML)의 높이는 pt 로 반올림되어 있어 가까운 값을 찾는다
    out[52] = out[52].split(`cx="${cx}" cy="${cy}"`).join(`cx="${cx}" cy="${grown}"`).replace(/height:([\d.]+)pt/g, (all, h) => (Math.abs(+h - cy / 12700) < 0.05 ? (vml++, `height:${pt(grown)}pt`) : all));
    if (out[52] === before || !vml) throw new Error("맺음 상자 높이를 바꾸지 못했다: " + pt(cy));
  }
  for (const i of [25, 35, 45]) out[i] = out[i].replace("<w:pPr>", "<w:pPr><w:pageBreakBefore/>");  // 품목마다 새 쪽에서 시작
  out[44] = "";
  // 끼워 넣기 — 틀에 없는 문단·그래프 표를 틀의 요소를 본떠 만든다(순번은 틀 기준). 같은 자리에 여럿이면 적은 순서대로 놓인다
  const newCharts = [];
  let docPrSeq = 0;
  const fresh = (xml) => xml.replace(/ w14:(paraId|textId)="[^"]*"/g, "").replace(/<w:pageBreakBefore\/>/g, "");
  const added = {};
  for (const ins of o.insert ?? []) {
    let xml;
    if (ins.table !== undefined) {
      xml = tableText(fresh(kids[ins.table].xml), ins.captions);
      let k = 0;
      xml = xml.replace(/(<c:chart [^>]*r:id=")rId\d+(")/g, (_, a, b) => { const n = ins.charts[k++]; if (!n) throw new Error("끼워 넣는 표의 그래프 번호가 모자란다"); newCharts.push(n); return `${a}rIdChart${n}${b}`; });
      if (k !== ins.charts.length) throw new Error(`끼워 넣는 표의 그래프 수가 다르다: ${k} ≠ ${ins.charts.length}`);
      xml = xml.replace(/<wp:docPr id="\d+"/g, () => `<wp:docPr id="${990000 + docPrSeq++}"`);
    } else {
      xml = retext(fresh(kids[ins.like].xml), ins.text);
      if (ins.pageBreak) xml = xml.replace("<w:pPr>", "<w:pPr><w:pageBreakBefore/>");
    }
    added[ins.after] = (added[ins.after] ?? "") + xml;
  }
  for (const [i, xml] of Object.entries(added)) out[i] += xml;
  zip["word/document.xml"] = strToU8(docXml.slice(0, bodyStart) + out.join("") + docXml.slice(bodyEnd));
  // 꼬리말의 전체 쪽수("n/5")는 양식에 글자로 박혀 있다 — 쪽을 끼워 넣었으면 고친다
  if (o.bodyPages) { const f = get("word/footer1.xml"); if (!f.includes("<w:t>/5</w:t>")) throw new Error("꼬리말 쪽수 자리를 찾지 못했다"); zip["word/footer1.xml"] = strToU8(f.replace("<w:t>/5</w:t>", `<w:t>/${o.bodyPages}</w:t>`)); }

  // 그래프: 차트 XML 과 자료 엑셀을 새로 쓰고, 옛 그래프에 딸린 도형·색·양식 부품은 뺀다
  let rels = get("word/_rels/document.xml.rels");
  if (newCharts.length) {
    rels = rels.replace("</Relationships>", newCharts.map((n) => `<Relationship Id="rIdChart${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="charts/chart${n}.xml"/>`).join("") + "</Relationships>");
    zip["word/_rels/document.xml.rels"] = strToU8(rels);
  }
  const order = [...docXml.matchAll(/<c:chart [^>]*r:id="(rId\d+)"/g)].map((m) => rels.match(new RegExp(`Id="${m[1]}"[^>]*Target="charts/chart(\\d+)\\.xml"|Target="charts/chart(\\d+)\\.xml"[^>]*Id="${m[1]}"`))).map((m) => Number(m[1] ?? m[2]));
  if (order.length !== 23 || order.some((n, i) => n !== i + 1)) throw new Error("틀 문서의 그래프 순서가 예상과 다르다: " + order.join(","));
  for (let n = 1; n <= 23; n++) if (!o.charts[n]) throw new Error(`그래프 ${n} 이 없다`);
  for (const [n, c] of Object.entries(o.charts)) for (const s of c.series) if (!s.values.some(Number.isFinite)) throw new Error(`그래프 ${n} "${s.name}" 에 값이 없다`);
  for (const name of Object.keys(zip)) if (/^word\/(charts\/(colors|style)\d+\.xml|charts\/_rels\/|drawings\/|theme\/themeOverride|embeddings\/)/.test(name)) delete zip[name];
  for (const [n, spec] of Object.entries(o.charts)) {
    // 보조축 계열(막대·면적)을 선 뒤에 깔려면 그 묶음을 먼저 그린다
    const c = spec.axis2Back ? chartXml(spec).replace(/(<\/c:layout>)((?:<c:(?:areaChart|barChart|lineChart)>[\s\S]*?<\/c:(?:areaChart|barChart|lineChart)>)+)/, (_, lay, groups) => { const parts = groups.match(/<c:(areaChart|barChart|lineChart)>[\s\S]*?<\/c:\1>/g); const second = parts.filter((p) => p.includes('<c:axId val="5003"/>')), first = parts.filter((p) => !p.includes('<c:axId val="5003"/>')); return lay + second.join("") + first.join(""); }) : chartXml(spec);
    zip[`word/charts/chart${n}.xml`] = strToU8(c);
    zip[`word/charts/_rels/chart${n}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/package" Target="../embeddings/chart${n}.xlsx"/></Relationships>`);
    zip[`word/embeddings/chart${n}.xlsx`] = chartWorkbook(spec);
  }
  let types = get("[Content_Types].xml").replace(/<Override PartName="\/word\/(charts\/(colors|style)\d+\.xml|drawings\/[^"]+|theme\/themeOverride\d+\.xml)"[^>]*\/>/g, "");
  if (!/Extension="xlsx"/.test(types)) types = types.replace(/(<Types[^>]*>)/, `$1<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>`);
  for (const n of newCharts) if (!types.includes(`/word/charts/chart${n}.xml"`)) types = types.replace("</Types>", `<Override PartName="/word/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
  zip["[Content_Types].xml"] = strToU8(types);
  const ordered = Object.fromEntries([["[Content_Types].xml", zip["[Content_Types].xml"]], ...Object.entries(zip).filter(([k]) => k !== "[Content_Types].xml")]);
  // 글꼴 바꾸기(o.font) : 본문·머리말/꼬리말·각주·번호·스타일·그래프의 CJ ONLYONE NEW 계열을 한 글꼴로. 글꼴표(fontTable)는 그대로 둔다
  if (o.font) for (const k of Object.keys(ordered)) {
    if (!/^word\/(document|styles|numbering|footnotes|endnotes|header\d*|footer\d*|charts\/chart\d+|drawings\/drawing\d+)\.xml$/.test(k)) continue;
    ordered[k] = strToU8(strFromU8(ordered[k]).replace(/CJ ONLYONE NEW (본문|제목|body|title) (Light|Regular|Medium|Bold)/g, o.font));
  }
  writeFileSync(o.out, zipSync(ordered));
}
