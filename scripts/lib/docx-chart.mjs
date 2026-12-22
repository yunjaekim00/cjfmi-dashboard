// 워드 문서에 넣는 차트(chartN.xml)와 그 자료가 든 엑셀(내장 통합문서)을 만든다.
//   모양은 2023년 정기 모니터링 보고서의 그래프를 따른다: 제목은 굵은 밑줄 9pt, 선 1.75pt + 흰 원 표식, 눈금선 없음.
import { strToU8, zipSync } from "fflate";

const FONT = "CJ ONLYONE NEW 본문 Regular";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i) => { let s = ""; i++; while (i > 0) { s = String.fromCharCode(65 + ((i - 1) % 26)) + s; i = Math.floor((i - 1) / 26); } return s; };
const fin = (v) => Number.isFinite(v);

const font = `<a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/>`;
const fill = (hex) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const txPr = ({ sz = 850, b = 0, color = "000000", rot } = {}) =>
  `<c:txPr><a:bodyPr${rot === undefined ? "" : ` rot="${rot}" vert="horz"`}/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="${b}" i="0" u="none">${fill(color)}${font}</a:defRPr></a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>`;
const noLine = `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>`;
const NEG = `0.0;"△"0.0`;

/**
 * spec = { title, unit, cats, series: [{ name, values, color, kind: "line"|"col"|"area", axis: 1|2, labels: "last"|"all"|"none"|[순번…],
 *          marker, width, dash, labelPos, labelColor }], fmt, axisFmt, axis2Fmt, min, max, min2, max2, major, major2,
 *          legend: "t"|"b"|"r"|false, skip, barDir: "col"|"bar", gap, overlap, labelSize, catSize, plot: {x,y,w,h}, legendBox }
 */
export function chartXml(spec) {
  const { cats, series } = spec;
  const n = cats.length;
  const fmt = spec.fmt ?? NEG;
  const labelSize = spec.labelSize ?? 900;
  const hasAxis2 = series.some((s) => s.axis === 2);
  const AX = { cat: 5001, val: 5002, cat2: 5003, val2: 5004 };

  const cache = (values, kind) =>
    kind === "str"
      ? `<c:strCache><c:ptCount val="${n}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("")}</c:strCache>`
      : `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${n}"/>${values.map((v, i) => (fin(v) ? `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>` : "")).join("")}</c:numCache>`;
  const catRef = `<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$${n + 1}</c:f>${cache(cats, "str")}</c:strRef></c:cat>`;

  const lastIdx = (values) => { for (let i = values.length - 1; i >= 0; i--) if (fin(values[i])) return i; return -1; };
  const show = (val) => `<c:showLegendKey val="0"/><c:showVal val="${val}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;

  const dLbls = (s, kind) => {
    const mode = s.labels ?? "none";
    const color = s.labelColor ?? (kind === "line" ? s.color : "000000");
    const pos = kind === "area" ? "" : `<c:dLblPos val="${s.labelPos ?? (kind === "line" ? "r" : "outEnd")}"/>`;
    const style = `<c:numFmt formatCode="${esc(s.fmt ?? fmt)}" sourceLinked="0"/>${noLine}${txPr({ sz: s.labelSize ?? labelSize, b: kind === "line" || s.labelBold ? 1 : 0, color })}`;
    if (mode === "none") return `<c:dLbls>${show(0)}</c:dLbls>`;
    if (mode === "all") return `<c:dLbls>${style}${pos}${show(1)}</c:dLbls>`;
    const picks = mode === "last" ? [lastIdx(s.values)] : mode;
    return `<c:dLbls>${picks.filter((i) => i >= 0).map((i) => `<c:dLbl><c:idx val="${i}"/>${style}${pos}${show(1)}</c:dLbl>`).join("")}${show(0)}</c:dLbls>`;
  };

  const ser = (s, idx, kind) => {
    const col = colName(idx + 1);
    const tx = `<c:tx><c:strRef><c:f>Sheet1!$${col}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${esc(s.name)}</c:v></c:pt></c:strCache></c:strRef></c:tx>`;
    const val = `<c:val><c:numRef><c:f>Sheet1!$${col}$2:$${col}$${n + 1}</c:f>${cache(s.values, "num")}</c:numRef></c:val>`;
    const head = `<c:idx val="${idx}"/><c:order val="${idx}"/>${tx}`;
    if (kind === "line") {
      const ln = `<a:ln w="${s.width ?? 22225}" cap="rnd">${fill(s.color)}${s.dash ? `<a:prstDash val="${s.dash}"/>` : ""}<a:round/></a:ln>`;
      const marker = s.marker === false ? `<c:marker><c:symbol val="none"/></c:marker>` : `<c:marker><c:symbol val="circle"/><c:size val="${s.markerSize ?? 5}"/><c:spPr>${fill("FFFFFF")}<a:ln w="9525">${fill(s.color)}</a:ln></c:spPr></c:marker>`;
      return `<c:ser>${head}<c:spPr>${ln}</c:spPr>${marker}${dLbls(s, kind)}${catRef}${val}<c:smooth val="0"/></c:ser>`;
    }
    if (kind === "area") return `<c:ser>${head}<c:spPr>${fill(s.color)}<a:ln><a:noFill/></a:ln></c:spPr>${dLbls(s, kind)}${catRef}${val}</c:ser>`;
    const points = (s.pointColors ?? []).map((c, i) => (c ? `<c:dPt><c:idx val="${i}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>${fill(c)}</c:spPr></c:dPt>` : "")).join("");
    return `<c:ser>${head}<c:spPr>${fill(s.color)}<a:ln><a:noFill/></a:ln></c:spPr><c:invertIfNegative val="0"/>${points}${dLbls(s, kind)}${catRef}${val}</c:ser>`;
  };

  const group = (axis) => {
    const list = series.map((s, i) => ({ s, i })).filter(({ s }) => (s.axis ?? 1) === axis);
    const ids = axis === 1 ? `<c:axId val="${AX.cat}"/><c:axId val="${AX.val}"/>` : `<c:axId val="${AX.cat2}"/><c:axId val="${AX.val2}"/>`;
    const of = (kind) => list.filter(({ s }) => (s.kind ?? spec.kind ?? "line") === kind);
    let out = "";
    if (of("area").length) out += `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${of("area").map(({ s, i }) => ser(s, i, "area")).join("")}${ids}</c:areaChart>`;
    if (of("col").length) out += `<c:barChart><c:barDir val="${spec.barDir ?? "col"}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${of("col").map(({ s, i }) => ser(s, i, "col")).join("")}<c:gapWidth val="${spec.gap ?? 80}"/><c:overlap val="${spec.overlap ?? -10}"/>${ids}</c:barChart>`;
    if (of("line").length) out += `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${of("line").map(({ s, i }) => ser(s, i, "line")).join("")}<c:marker val="1"/>${ids}</c:lineChart>`;
    return out;
  };

  const scaling = (min, max) => `<c:scaling><c:orientation val="minMax"/>${fin(max) ? `<c:max val="${max}"/>` : ""}${fin(min) ? `<c:min val="${min}"/>` : ""}</c:scaling>`;
  const axisLine = `<c:spPr><a:noFill/><a:ln w="9525">${fill("595959")}</a:ln></c:spPr>`;
  const horizontal = spec.barDir === "bar";
  const catAx = (id, cross, deleted) =>
    `<c:catAx><c:axId val="${id}"/>${scaling()}<c:delete val="${deleted ? 1 : 0}"/><c:axPos val="${horizontal ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${axisLine}${txPr({ sz: spec.catSize ?? 850, rot: 0 })}<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>${spec.skip ? `<c:tickLblSkip val="${spec.skip}"/><c:tickMarkSkip val="${spec.skip}"/>` : ""}<c:noMultiLvlLbl val="0"/></c:catAx>`;
  const valAx = (id, cross, second) => {
    const hide = second ? spec.hideAxis2 : spec.hideAxis;
    return `<c:valAx><c:axId val="${id}"/>${scaling(second ? spec.min2 : spec.min, second ? spec.max2 : spec.max)}<c:delete val="${hide && !second ? 1 : 0}"/><c:axPos val="${second ? (horizontal ? "t" : "r") : horizontal ? "b" : "l"}"/><c:numFmt formatCode="${esc((second ? spec.axis2Fmt : spec.axisFmt) ?? `#,##0;"△"#,##0`)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="${hide && second ? "none" : "nextTo"}"/>${noLine}${txPr({ sz: 850 })}<c:crossAx val="${cross}"/><c:crosses val="${second ? "max" : "autoZero"}"/><c:crossBetween val="between"/>${fin(second ? spec.major2 : spec.major) ? `<c:majorUnit val="${second ? spec.major2 : spec.major}"/>` : ""}</c:valAx>`;
  };

  const run = (text, { sz = 900, b = 1, u = "sng" } = {}) => `<a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${sz}" b="${b}" u="${u}">${fill("000000")}${font}</a:rPr><a:t>${esc(text)}</a:t></a:r>`;
  const title = `<c:title><c:tx><c:rich><a:bodyPr rot="0" vert="horz"/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="1"/></a:pPr>${run(spec.title)}${spec.unit ? run(` ${spec.unit}`, { sz: 800, b: 0, u: "none" }) : ""}</a:p></c:rich></c:tx><c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${spec.titleX ?? 0.02}"/><c:y val="${spec.titleY ?? 0}"/></c:manualLayout></c:layout><c:overlay val="1"/>${noLine}</c:title>`;

  const legendOn = spec.legend !== false && (spec.legend || series.length > 1);
  const plot = spec.plot ?? { x: hasAxis2 ? 0.09 : 0.09, y: legendOn && (spec.legend ?? "t") === "t" ? 0.27 : 0.17, w: hasAxis2 ? 0.8 : 0.82, h: legendOn && (spec.legend ?? "t") === "t" ? 0.56 : 0.66 };
  const layout = `<c:layout><c:manualLayout><c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${plot.x}"/><c:y val="${plot.y}"/><c:w val="${plot.w}"/><c:h val="${plot.h}"/></c:manualLayout></c:layout>`;
  const nameLen = series.reduce((s, x) => s + x.name.length + 3, 0);
  const lb = spec.legendBox ?? (nameLen > 16 ? { x: 0.06, y: 0.115, w: 0.93, h: 0.13 } : { x: 0.3, y: 0.115, w: 0.68, h: 0.13 });
  const legend = legendOn
    ? `<c:legend><c:legendPos val="${spec.legend && spec.legend !== true ? spec.legend : "t"}"/>${(spec.legend ?? "t") === "t" || spec.legend === true ? `<c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${lb.x}"/><c:y val="${lb.y}"/><c:w val="${lb.w}"/><c:h val="${lb.h}"/></c:manualLayout></c:layout>` : ""}<c:overlay val="1"/>${noLine}${txPr({ sz: spec.legendSize ?? (nameLen > 30 ? 700 : 800) })}</c:legend>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:date1904 val="0"/><c:lang val="ko-KR"/><c:roundedCorners val="0"/><c:chart>${title}<c:autoTitleDeleted val="0"/><c:plotArea>${layout}${group(1)}${hasAxis2 ? group(2) : ""}${catAx(AX.cat, AX.val, false)}${valAx(AX.val, AX.cat, false)}${hasAxis2 ? catAx(AX.cat2, AX.val2, true) + valAx(AX.val2, AX.cat2, true) : ""}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr></c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr>${font}</a:defRPr></a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr><c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`;
}

/** 차트 자료가 든 작은 엑셀 — A열 항목, B열부터 계열. 워드에서 "데이터 편집"을 누르면 열린다. */
export function chartWorkbook(spec) {
  const { cats, series } = spec;
  const cell = (ref, v) => (typeof v === "string" ? `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>` : fin(v) ? `<c r="${ref}"><v>${v}</v></c>` : "");
  const rows = [`<row r="1">${cell("A1", spec.title + (spec.unit ? " " + spec.unit : ""))}${series.map((s, i) => cell(`${colName(i + 1)}1`, s.name)).join("")}</row>`];
  cats.forEach((c, r) => rows.push(`<row r="${r + 2}">${cell(`A${r + 2}`, String(c))}${series.map((s, i) => cell(`${colName(i + 1)}${r + 2}`, s.values[r])).join("")}</row>`));
  const X = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
  const files = {
    "[Content_Types].xml": `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${X}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="10"/><name val="맑은 고딕"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${X}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="22" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

/** 마지막 값 꼬리표가 서로 겹치지 않게 위·아래로 벌린다 */
export function spreadLabels(series) {
  const lines = series.filter((s) => (s.kind ?? "line") === "line" && s.labels === "last" && (s.axis ?? 1) === 1);
  const all = lines.flatMap((s) => s.values.filter(Number.isFinite)); if (!all.length) return series;
  const range = Math.max(...all) - Math.min(...all) || 1;
  const last = (s) => s.values.filter(Number.isFinite).at(-1);
  const sorted = [...lines].sort((x, y) => last(y) - last(x));
  sorted.forEach((s, i) => { const up = i > 0 && last(sorted[i - 1]) - last(s) < 0.16 * range, down = i < sorted.length - 1 && last(s) - last(sorted[i + 1]) < 0.16 * range; s.labelPos = down && !up ? "t" : up && !down ? "b" : up && down ? "r" : "r"; });
  return series;
}
