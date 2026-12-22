import { readFile } from "node:fs/promises";
import path from "node:path";

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

import type {
  ReportChart,
  ReportTile,
  WeeklyReport,
} from "@/lib/consumption-brief-types";

/*
 * 주간 소비동향 보고서 한 장을 워드 파일로 만든다. (서버 전용)
 *
 * 사용자가 쓰는 보고서 파일("[미경연] 소비동향 모니터링")을 양식으로 삼아 글과 그래프만 갈아 끼운다 —
 * 쪽 설정·글꼴·번호 매기기·상자·표 모양은 양식 파일(documents/consumption-report-template.docx)의 것을 그대로 쓴다.
 *   제목 상자            그대로
 *   날짜 · 작성 부서     날짜만 내려받는 날로
 *   요약 상자            [카드소비] · (식생활) · (의류·신발) · (소비 여건) · [공식통계] 다섯 줄
 *   지표 그림 둘         카드 이용금액 · 4주 평균의 최근 6주 막대 — 양식에는 화면을 캡처한 그림이 들어 있던 자리. 차트로 바꿔 넣는다
 *   품목별 그래프 여섯   월간 전년동월비 선 그래프(공식 통계 · 카드 월간환산), 최근 25개월
 * 그래프는 모두 워드의 기본 차트(엑셀 차트)이고, 차트마다 자료가 든 엑셀이 들어 있어 워드에서 "데이터 편집"으로 열 수 있다.
 * 양식 파일을 바꾸면 아래의 "양식에 든 글"을 찾는 부분(요약 상자, 날짜, 그림)도 함께 맞춰야 한다.
 */

const TEMPLATE = path.join(
  process.cwd(),
  "documents",
  "consumption-report-template.docx",
);

const FONT = "CJ ONLYONE 300";
/** 양식의 색 — 머리말 파랑, 수치 강조 빨강 */
const BLUE = "0000FF";
const RED = "EE0000";
const BLACK = "000000";
/** 그래프 색(양식 그대로) — 공식 통계 파랑, 실질 초록 점선, 카드 진빨강 */
const C_OFFICIAL = "0000CC";
const C_REAL = "00B050";
const C_CARD = "C00000";
const C_CARD_SOFT = "E06666";

const esc = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const fin = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

// ───────────────────────── 본문 글 ─────────────────────────

/** 본문 글자 한 조각 — 굵게 13pt 가 기본, small 이면 보통 굵기 11pt (양식의 괄호 안 보충 수치) */
function run(text: string, color: string, small = false): string {
  if (!text) return "";
  const size = small ? 22 : 26;
  return (
    `<w:r><w:rPr><w:rFonts w:ascii="${FONT}" w:eastAsia="${FONT}" w:hAnsi="${FONT}" w:hint="eastAsia"/>` +
    (small ? "" : "<w:b/><w:bCs/>") +
    `<w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>` +
    `<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`
  );
}

/** 한 문장 → 글자 조각들. {{수치}} 는 빨강, 괄호 안은 작은 글씨 */
function sentenceRuns(text: string): string {
  return text
    .split(/(\{\{[\s\S]*?\}\})/)
    .map((part) => {
      const highlight = /^\{\{([\s\S]*)\}\}$/.exec(part);
      if (highlight) return run(highlight[1], RED);
      return part
        .split(/(\([^()]*\))/)
        .map((piece) => run(piece, BLACK, /^\([^()]*\)$/.test(piece)))
        .join("");
    })
    .join("");
}

/** 문단의 글만 바꾼다 — 여는 태그와 문단 서식(pPr)은 양식 것을 둔다 */
function withRuns(paragraph: string, runs: string): string {
  const open = /^<w:p\b[^>]*>/.exec(paragraph)?.[0] ?? "<w:p>";
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(paragraph)?.[0] ?? "";
  return `${open}${pPr}${runs}</w:p>`;
}

/** 요약 상자 — 문단 다섯 개의 글을 바꾼다 */
function fillSummaryBox(box: string, report: WeeklyReport): string {
  const lines = [
    run(`[${report.weekLabel.replace(/차$/, "")}] `, BLUE) + sentenceRuns(report.lines.card),
    run("(식생활) ", BLUE) + sentenceRuns(report.lines.food),
    run("(의류·신발) ", BLUE) + sentenceRuns(report.lines.fashion),
    run("(소비 여건) ", BLUE) + sentenceRuns(report.lines.context),
    run("[공식통계] ", BLUE) + sentenceRuns(report.lines.official),
  ];
  let index = 0;
  return box.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (paragraph) => {
    const runs = lines[index];
    index += 1;
    return runs === undefined ? "" : withRuns(paragraph, runs);
  });
}

const REL_TILE = ["rIdTile1", "rIdTile2"];
/** 표 안 그래프의 크기와 칸 안에서의 자리(EMU) — 칸은 폭 5280twip(3,352,800) · 높이 2438twip(1,548,130) */
const CHART_BOX = {
  left: 10_000,
  top: 15_000,
  width: 3_290_000,
  height: 1_510_000,
};

/** 캡처 그림이 있던 자리에 넣을 차트 둘 — 그림의 위치 정보(anchor)를 본떠 좌우로 나눈다 */
function tileAnchors(pictureAnchor: string): string {
  const top = Number(
    /<wp:positionV[^>]*><wp:posOffset>(-?\d+)/.exec(pictureAnchor)?.[1] ?? 0,
  );
  const left = Number(
    /<wp:positionH[^>]*><wp:posOffset>(-?\d+)/.exec(pictureAnchor)?.[1] ?? 0,
  );
  const width = Number(
    /<wp:extent cx="(\d+)"/.exec(pictureAnchor)?.[1] ?? 6_967_220,
  );
  const height = Number(
    /<wp:extent cx="\d+" cy="(\d+)"/.exec(pictureAnchor)?.[1] ?? 951_865,
  );
  const gap = 120_000;
  const inset = 50_000;
  const each = Math.round((width - inset * 2 - gap) / 2);
  return REL_TILE.map(
    (rel, i) =>
      `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${251_700_000 + i}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
      `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${left + inset + i * (each + gap)}</wp:posOffset></wp:positionH>` +
      `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${top}</wp:posOffset></wp:positionV>` +
      `<wp:extent cx="${each}" cy="${height}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
      `<wp:docPr id="${990_001 + i}" name="지표 차트 ${i + 1}"/><wp:cNvGraphicFramePr/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">` +
      `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${rel}"/>` +
      `</a:graphicData></a:graphic></wp:anchor>`,
    // 그림(drawing) 하나에 위치 정보는 하나만 들어간다 — 둘째 차트는 새 글자 조각에 넣는다
  ).join("</w:drawing></w:r><w:r><w:rPr><w:noProof/></w:rPr><w:drawing>");
}

function fillDocument(
  xml: string,
  report: WeeklyReport,
  today: string,
): string {
  // 옛 Word 용 대체 그림(VML)에는 요약문이 한 벌 더 들어 있다 — 갈아 끼울 곳을 하나로 줄이려고 뺀다
  let doc = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");

  // 요약 상자 = 글 상자 가운데 "카드소비" 가 든 것
  let filled = false;
  doc = doc.replace(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g, (box) => {
    if (!box.includes("카드소비")) return box;
    filled = true;
    return fillSummaryBox(box, report);
  });
  if (!filled)
    throw new Error("양식에서 요약 상자([카드소비])를 찾지 못했습니다.");

  // 날짜 — 양식에는 "2026. 12. " + "22" + "." 세 조각으로 들어 있다
  const [year, month, day] = today.split("-");
  const date = /<w:t xml:space="preserve">\d{4}\. \d{1,2}\. <\/w:t>/.exec(doc);
  if (date) {
    const head = doc.slice(0, date.index);
    const tail = doc
      .slice(date.index)
      .replace(
        date[0],
        `<w:t xml:space="preserve">${year}. ${Number(month)}. ${Number(day)}.</w:t>`,
      )
      .replace(/<w:t>\d{1,2}<\/w:t>/, "<w:t></w:t>")
      .replace("<w:t>.</w:t>", "<w:t></w:t>");
    doc = head + tail;
  }

  // 표 안의 그래프 여섯 개 — 양식에서는 크기와 자리가 조금씩 달라 축이 어긋난다. 모두 같은 크기로, 칸의 같은 자리에 놓는다.
  // 첫 그래프는 양식에서 제목 칸("전체")에 매여 있어 다른 그래프처럼 아래 칸으로 옮긴다.
  doc = doc.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/, (table) => {
    if (!table.includes("<c:chart ")) return table;
    let out = table;
    const firstRowEnd = out.indexOf("</w:tr>");
    const chartAt = out.indexOf("<c:chart ");
    if (chartAt >= 0 && chartAt < firstRowEnd) {
      const runStart = Math.max(
        out.lastIndexOf("<w:r>", chartAt),
        out.lastIndexOf("<w:r ", chartAt),
      );
      const runEnd = out.indexOf("</w:r>", chartAt) + "</w:r>".length;
      const moved = out.slice(runStart, runEnd);
      out = out.slice(0, runStart) + out.slice(runEnd);
      const rowEnd = out.indexOf("</w:tr>");
      const target = out.indexOf("</w:p>", out.indexOf("<w:tc>", rowEnd));
      out = out.slice(0, target) + moved + out.slice(target);
    }
    return out.replace(/<wp:anchor\b[\s\S]*?<\/wp:anchor>/g, (anchor) =>
      anchor.includes("<c:chart ")
        ? anchor
            .replace(
              /(<wp:positionH[^>]*><wp:posOffset>)-?\d+/,
              `$1${CHART_BOX.left}`,
            )
            .replace(
              /(<wp:positionV[^>]*><wp:posOffset>)-?\d+/,
              `$1${CHART_BOX.top}`,
            )
            .replace(
              /<wp:extent cx="\d+" cy="\d+"\/>/,
              `<wp:extent cx="${CHART_BOX.width}" cy="${CHART_BOX.height}"/>`,
            )
        : anchor,
    );
  });

  // 캡처 그림 → 차트 둘
  const blip = doc.indexOf("<a:blip ");
  if (blip < 0) throw new Error("양식에서 지표 그림 자리를 찾지 못했습니다.");
  const start = doc.lastIndexOf("<wp:anchor", blip);
  const end = doc.indexOf("</wp:anchor>", blip) + "</wp:anchor>".length;
  doc =
    doc.slice(0, start) + tileAnchors(doc.slice(start, end)) + doc.slice(end);

  return doc;
}

// ───────────────────────── 차트 ─────────────────────────

const NS_CHART =
  'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const font = `<a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/>`;
const fill = (hex: string) =>
  `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const txPr = (size: number, color: string, bold = false, rot?: number) =>
  `<c:txPr><a:bodyPr${rot === undefined ? "" : ` rot="${rot}" vert="horz"`}/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}" i="0" u="none">${fill(color)}${font}</a:defRPr></a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>`;
const NO_LINE = "<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>";
const show = (on: boolean) =>
  `<c:showLegendKey val="0"/><c:showVal val="${on ? 1 : 0}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;
const colName = (index: number) => String.fromCharCode(65 + index);
/** 증감률 표기 — 감소는 세모(△), 그림의 꼬리표는 증가에 + 를 붙인다 */
const FMT_SIGNED = '"+"0.0;"△"0.0;0.0';
/** 세로축 눈금은 양식처럼 "-" 로 적는다 (사용자 지시, 2026-12-22) */
const FMT_AXIS = "0;-0";

type Series = { name: string; values: Array<number | null> };

function strCache(values: string[]): string {
  return `<c:strCache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("")}</c:strCache>`;
}
function numCache(values: Array<number | null>): string {
  return `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${values.length}"/>${values.map((v, i) => (fin(v) ? `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>` : "")).join("")}</c:numCache>`;
}
/** 계열의 이름·항목·값 — 내장 엑셀(Sheet1: A열 항목, B열부터 계열)을 가리킨다 */
function seriesRefs(
  cats: string[],
  series: Series,
  index: number,
): { tx: string; cat: string; val: string } {
  const col = colName(index + 1);
  const last = cats.length + 1;
  return {
    tx: `<c:tx><c:strRef><c:f>Sheet1!$${col}$1</c:f>${strCache([series.name])}</c:strRef></c:tx>`,
    cat: `<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$${last}</c:f>${strCache(cats)}</c:strRef></c:cat>`,
    val: `<c:val><c:numRef><c:f>Sheet1!$${col}$2:$${col}$${last}</c:f>${numCache(series.values)}</c:numRef></c:val>`,
  };
}

/**
 * 값이 다 들어가는 보기 좋은 눈금 — 간격은 5·10·20·25·50 … 가운데 눈금 칸이 다섯을 넘지 않는 가장 작은 것.
 * 수치 꼬리표가 축 글자나 범례와 겹치지 않게 위아래로 값 범위의 12%만큼 여유를 둔다.
 */
function niceScale(values: number[]): {
  min: number;
  max: number;
  step: number;
} {
  const span = Math.max(...values, 0) - Math.min(...values, 0) || 1;
  const low = Math.min(0, ...values) - span * 0.12;
  const high = Math.max(0, ...values) + span * 0.12;
  for (const step of [5, 10, 20, 25, 50, 100, 200, 500]) {
    const min = Math.floor(low / step) * step;
    const max = Math.ceil(high / step) * step;
    if ((max - min) / step <= 5)
      return { min, max: max === min ? min + step : max, step };
  }
  return {
    min: Math.floor(low / 1000) * 1000,
    max: Math.ceil(high / 1000) * 1000 || 1000,
    step: 1000,
  };
}

function lastIndex(values: Array<number | null>): number {
  for (let i = values.length - 1; i >= 0; i -= 1) if (fin(values[i])) return i;
  return -1;
}

/** 그래프 안쪽(선이 그려지는 자리)의 위치 — 차트 크기에 대한 비율 */
const PLOT = { x: 0.125, y: 0.1, w: 0.715, h: 0.73 };
/** 양식의 차트 크기(pt) — 글 상자의 폭·높이를 어림하는 데 쓴다 */
const CHART_PT = { w: 261, h: 120 };

type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * 품목별 월간 그래프 — 선 두세 개. 공식 통계의 마지막 달과 카드의 최근 두 달에 표식과 수치를 붙인다.
 * 카드 선은 공식 통계가 발표된 달까지 실선, 그 뒤는 점선(화면의 월간환산 그래프와 같다).
 * 범례 대신 선 가까이에 선과 같은 색의 이름을 글 상자로 적는다(양식과 같다) — 자리는 선과 겹치지 않는 곳을 찾아 정한다.
 */
function lineChart(chart: ReportChart): { xml: string; shapes: string } {
  const cats = chart.months.map(
    (p) => `${p.slice(2, 4)}.${Number(p.slice(5, 7))}`,
  );
  const n = cats.length;
  const all = chart.series.flatMap((s) => s.values.filter(fin));
  let scale = niceScale(all);
  if (chart.clip && all.length >= 10) {
    // 혼자 튀는 값(가운데 90% 범위에서 그 폭의 1/4 넘게 벗어난 값)은 축 범위에서 뺀다 — 축을 줄이고, 선이 넘어간 자리엔 물결 표시
    const sorted = [...all].sort((a, b) => a - b);
    const q = (at: number) => sorted[Math.round(at * (sorted.length - 1))];
    const spread = q(0.95) - q(0.05);
    const inside = all.filter(
      (v) => v <= q(0.95) + spread * 0.25 && v >= q(0.05) - spread * 0.25,
    );
    if (inside.length < all.length) {
      const base = niceScale(inside);
      const cutHigh = Math.max(...all) > Math.max(...inside);
      const cutLow = Math.min(...all) < Math.min(...inside);
      // 잘린 쪽은 남은 값 바로 위(아래)의 5 단위까지만 — 양식의 음식료품 그래프(-40 ~ 35)와 같은 방식
      scale = {
        min: cutLow ? Math.floor(Math.min(...inside) / 5) * 5 : base.min,
        max: cutHigh ? Math.ceil(Math.max(...inside) / 5) * 5 : base.max,
        step: base.step,
      };
    }
  }
  const card = chart.series.find((s) => s.role === "card");
  const cardLast = card ? lastIndex(card.values) : -1;
  const official = chart.series.find((s) => s.role === "official");
  const officialLast = official ? lastIndex(official.values) : -1;
  const colorOf = (role: string) =>
    role === "card" ? C_CARD : role === "real" ? C_REAL : C_OFFICIAL;
  const widthOf = (role: string) =>
    role === "card" ? 22225 : role === "real" ? 9525 : 12700;

  // 수치 꼬리표는 차트의 데이터 레이블 대신 글 상자로 놓는다 — 선·표식·다른 글자와 안 겹치는 자리를 직접 고른다
  type Want = { index: number; value: number; color: string; bold: boolean; prefer: number; rank: number };
  const wants: Want[] = [];
  /** 표식이 찍히는 점 */
  const dots: Array<{ index: number; value: number }> = [];

  const sers = chart.series.map((series, i) => {
    const refs = seriesRefs(cats, series, i);
    const color = colorOf(series.role);
    const stroke = (dash: boolean) =>
      `<a:ln w="${widthOf(series.role)}" cap="rnd">${fill(color)}${dash ? '<a:prstDash val="sysDash"/>' : ""}<a:round/></a:ln>`;
    // 점마다의 모양 — 표식(채움·빈 원)과 그 점으로 들어오는 선의 점선 여부
    const marks = new Map<number, { hollow?: boolean; dash?: boolean }>();
    const last = lastIndex(series.values);
    if (series.role === "card" && last >= 1) {
      if (officialLast >= 0)
        for (let k = officialLast + 1; k <= last; k += 1)
          marks.set(k, { dash: true });
      // 직전 달은 속이 빈 표식과 옅은 수치, 최근 달은 채운 표식과 굵은 수치.
      // 공식 통계가 직전 달까지 나와 있으면 수치가 겹치므로 직전 달 수치는 뺀다
      const previous = series.values[last - 1];
      if (fin(previous)) {
        marks.set(last - 1, { ...marks.get(last - 1), hollow: true });
        dots.push({ index: last - 1, value: previous });
        if (officialLast < last - 1)
          wants.push({ index: last - 1, value: previous, color: C_CARD_SOFT, bold: false, prefer: previous >= (series.values[last] as number) ? 1 : 2, rank: 3 });
      }
      marks.set(last, { ...marks.get(last), hollow: false });
      dots.push({ index: last, value: series.values[last] as number });
      wants.push({ index: last, value: series.values[last] as number, color, bold: true, prefer: 0, rank: 0 });
    } else if (series.role !== "card" && last >= 0) {
      // 같은 달의 다른 선(카드 · 명목/실질)보다 위에 있으면 수치를 위에, 아래면 아래에
      const mine = series.values[last] as number;
      dots.push({ index: last, value: mine });
      marks.set(last, { hollow: false });
      wants.push({ index: last, value: mine, color, bold: true, prefer: series.role === "real" ? 2 : 1, rank: series.role === "real" ? 2 : 1 });
    }
    const points = [...marks]
      .sort((a, b) => a[0] - b[0])
      .map(
        ([index, mark]) =>
          `<c:dPt><c:idx val="${index}"/>` +
          (mark.hollow === undefined
            ? ""
            : `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${fill(mark.hollow ? "FFFFFF" : color)}<a:ln w="9525">${fill(color)}</a:ln></c:spPr></c:marker>`) +
          `<c:bubble3D val="0"/><c:spPr>${stroke(Boolean(mark.dash) || series.role === "real")}</c:spPr></c:dPt>`,
      )
      .join("");
    return (
      `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${refs.tx}<c:spPr>${stroke(series.role === "real")}</c:spPr><c:marker><c:symbol val="none"/></c:marker>${points}` +
      `<c:dLbls>${show(false)}</c:dLbls>${refs.cat}${refs.val}<c:smooth val="0"/></c:ser>`
    );
  });

  const axes =
    `<c:catAx><c:axId val="5001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/>` +
    `<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:noFill/><a:ln w="9525">${fill(BLACK)}</a:ln></c:spPr>${txPr(1000, BLACK, false, 0)}` +
    `<c:crossAx val="5002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:tickLblSkip val="12"/><c:tickMarkSkip val="12"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
    `<c:valAx><c:axId val="5002"/><c:scaling><c:orientation val="minMax"/><c:max val="${scale.max}"/><c:min val="${scale.min}"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>` +
    `<c:numFmt formatCode="${esc(FMT_AXIS)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${NO_LINE}${txPr(1000, BLACK)}` +
    `<c:crossAx val="5001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/><c:majorUnit val="${scale.step}"/></c:valAx>`;

  const xml =
    `${XML_HEAD}<c:chartSpace ${NS_CHART}><c:date1904 val="0"/><c:lang val="ko-KR"/><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea>` +
    `<c:layout><c:manualLayout><c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${PLOT.x}"/><c:y val="${PLOT.y}"/><c:w val="${PLOT.w}"/><c:h val="${PLOT.h}"/></c:manualLayout></c:layout>` +
    `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers.join("")}<c:marker val="1"/><c:axId val="5001"/><c:axId val="5002"/></c:lineChart>${axes}${NO_LINE}</c:plotArea>` +
    `<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>${NO_LINE}` +
    `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr>${font}</a:defRPr></a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>` +
    `<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData><c:userShapes r:id="rId2"/></c:chartSpace>`;

  // ── 선 이름 글 상자 ──
  const yOf = (value: number) =>
    PLOT.y +
    PLOT.h *
      (1 -
        (Math.min(scale.max, Math.max(scale.min, value)) - scale.min) /
          (scale.max - scale.min));
  /** 차트의 가로 위치 x 에서 그 선의 세로 위치 — 점 사이는 곧게 잇는다. 값이 없으면 null */
  const lineAt = (values: Array<number | null>, x: number): number | null => {
    const at = ((x - PLOT.x) / PLOT.w) * n - 0.5;
    const a = Math.max(0, Math.min(n - 1, Math.floor(at)));
    const b = Math.max(0, Math.min(n - 1, Math.ceil(at)));
    const va = values[a];
    const vb = values[b];
    if (!fin(va) || !fin(vb)) return null;
    return yOf(a === b ? va : va + (vb - va) * (at - a));
  };
  const textWidth = (text: string, size: number) =>
    [...text].reduce(
      (sum, ch) => sum + (ch === "△" ? size * 0.95 : ch.charCodeAt(0) > 0x2e7f ? size : ch === " " ? size * 0.35 : ch === "." ? size * 0.3 : size * 0.58),
      0,
    );
  // 수치 꼬리표가 붙는 오른쪽 끝(공식 통계의 마지막 달 앞)은 비워 둔다
  const rightLimit =
    PLOT.x +
    (PLOT.w *
      (Math.max(
        0,
        Math.min(officialLast < 0 ? n : officialLast, cardLast) - 2,
      ) +
        0.5)) /
      n;
  const placed: Box[] = [];
  const shapes: string[] = [];
  // 워드는 글 상자 안의 글자를 상자 가운데보다 4pt 남짓 아래에 그린다(PDF 로 재 본 값) — 그만큼 상자를 올려 적는다
  const TEXT_DROP = 0.036;
  const textBox = (id: number, box: Box, paragraphs: string) =>
    `<cdr:relSizeAnchor xmlns:cdr="http://schemas.openxmlformats.org/drawingml/2006/chartDrawing"><cdr:from><cdr:x>${box.x0.toFixed(4)}</cdr:x><cdr:y>${Math.max(0, box.y0 - TEXT_DROP).toFixed(4)}</cdr:y></cdr:from><cdr:to><cdr:x>${box.x1.toFixed(4)}</cdr:x><cdr:y>${(box.y1 - TEXT_DROP).toFixed(4)}</cdr:y></cdr:to>` +
    `<cdr:sp macro="" textlink=""><cdr:nvSpPr><cdr:cNvPr id="${id}" name="TextBox ${id}"/><cdr:cNvSpPr txBox="1"/></cdr:nvSpPr>` +
    `<cdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></cdr:spPr>` +
    `<cdr:txBody><a:bodyPr vertOverflow="overflow" horzOverflow="overflow" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"/><a:lstStyle/>${paragraphs}</cdr:txBody></cdr:sp></cdr:relSizeAnchor>`;

  // ── 물결 자리 — 축 밖으로 넘어간 점. 먼저 잡아 두어 글자가 피하게 한다.
  // 선은 그림 영역 끝에서 잘리는데 굵기만큼 조금 더 나오므로, 물결을 바깥쪽으로 치우쳐 놓아 선 끝을 덮는다
  const xOf = (index: number) => PLOT.x + (PLOT.w * (index + 0.5)) / n;
  const waves: Box[] = [];
  for (const series of chart.series)
    series.values.forEach((value, index) => {
      if (!fin(value) || (value <= scale.max && value >= scale.min)) return;
      const up = value > scale.max;
      const y = up ? PLOT.y : PLOT.y + PLOT.h;
      waves.push({ x0: xOf(index) - 0.03, x1: xOf(index) + 0.03, y0: y - (up ? 0.045 : 0.012), y1: y + (up ? 0.012 : 0.045) });
    });
  placed.push(...waves);

  // ── 수치 꼬리표 — 점 둘레의 자리(오른쪽·위·아래·왼쪽·대각선, 세 가지 거리) 가운데 선·표식·다른 글자와 안 겹치는 곳
  type Seg = { x0: number; y0: number; x1: number; y1: number };
  const segments: Seg[] = chart.series.flatMap((series) =>
    series.values.flatMap((value, index) => {
      const next = series.values[index + 1];
      return fin(value) && fin(next) ? [{ x0: xOf(index), y0: yOf(value), x1: xOf(index + 1), y1: yOf(next) }] : [];
    }),
  );
  // 가로축(0 선)
  if (scale.min <= 0 && scale.max >= 0) segments.push({ x0: PLOT.x, y0: yOf(0), x1: PLOT.x + PLOT.w, y1: yOf(0) });
  const crosses = (seg: Seg, box: Box): boolean => {
    let t0 = 0;
    let t1 = 1;
    const dx = seg.x1 - seg.x0;
    const dy = seg.y1 - seg.y0;
    for (const [p, q] of [
      [-dx, seg.x0 - box.x0],
      [dx, box.x1 - seg.x0],
      [-dy, seg.y0 - box.y0],
      [dy, box.y1 - seg.y0],
    ]) {
      if (p === 0) {
        if (q < 0) return false;
      } else if (p < 0) {
        if (q / p > t1) return false;
        t0 = Math.max(t0, q / p);
      } else {
        if (q / p < t0) return false;
        t1 = Math.min(t1, q / p);
      }
    }
    return true;
  };
  const hitsOf = (box: Box): number => {
    const wide: Box = { x0: box.x0 - 0.008, x1: box.x1 + 0.008, y0: box.y0 - 0.015, y1: box.y1 + 0.015 };
    let hits = segments.filter((seg) => crosses(seg, wide)).length;
    for (const dot of dots) {
      const x = xOf(dot.index);
      const y = yOf(dot.value);
      if (x > box.x0 - 0.016 && x < box.x1 + 0.016 && y > box.y0 - 0.04 && y < box.y1 + 0.04) hits += 1;
    }
    for (const p of placed) if (box.x0 < p.x1 + 0.004 && box.x1 > p.x0 - 0.004 && box.y0 < p.y1 + 0.004 && box.y1 > p.y0 - 0.004) hits += 5;
    return hits;
  };
  wants
    .sort((a, b) => a.rank - b.rank)
    .forEach((want, k) => {
      const text = `${want.value < 0 ? "△" : ""}${Math.abs(want.value).toFixed(1)}`;
      const size = want.bold ? 10.5 : 9.5;
      const w = textWidth(text, size) / CHART_PT.w + 0.008;
      const h = (size * 1.15) / CHART_PT.h;
      const px = xOf(want.index);
      const py = yOf(want.value);
      let best: { box: Box; hits: number; cost: number } | null = null;
      [1, 1.8, 2.6, 3.4].forEach((far, ring) => {
        const gx = 0.02 * far;
        const gy = 0.055 * far;
        // 오른쪽 · 위 · 아래 · 왼쪽 · 오른쪽 위 · 오른쪽 아래 · 왼쪽 위 · 왼쪽 아래
        const spots: Array<[number, number]> = [
          [px + gx, py - h / 2],
          [px - w / 2, py - gy - h],
          [px - w / 2, py + gy],
          [px - gx - w, py - h / 2],
          [px + gx * 0.7, py - gy * 0.7 - h],
          [px + gx * 0.7, py + gy * 0.7],
          [px - gx * 0.7 - w, py - gy * 0.7 - h],
          [px - gx * 0.7 - w, py + gy * 0.7],
        ];
        spots.forEach(([x0, y0], dir) => {
          const box: Box = { x0, y0, x1: x0 + w, y1: y0 + h };
          if (box.x0 < PLOT.x + 0.005 || box.x1 > 0.995 || box.y0 < TEXT_DROP + 0.004 || box.y1 > PLOT.y + PLOT.h + 0.01) return;
          const hits = hitsOf(box);
          const cost = ring * 8 + (dir === want.prefer ? 0 : dir + 1);
          if (!best || hits < best.hits || (hits === best.hits && cost < best.cost)) best = { box, hits, cost };
        });
      });
      const found = best as { box: Box; hits: number; cost: number } | null;
      // 옅은 직전 달 수치는 빈자리가 없으면 적지 않는다(표식은 남는다)
      if (!found || (!want.bold && found.hits > 0)) return;
      placed.push(found.box);
      shapes.push(
        textBox(
          40 + k,
          found.box,
          `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${size * 100}" b="${want.bold ? 1 : 0}">${fill(want.color)}${font}</a:rPr><a:t>${esc(text)}</a:t></a:r></a:p>`,
        ),
      );
    });

  // 굵은 카드 선의 이름부터 자리를 잡는다
  const order = [...chart.series].sort(
    (a, b) => (a.role === "card" ? -1 : 0) - (b.role === "card" ? -1 : 0),
  );
  order.forEach((series, k) => {
    const cut = series.name.indexOf("(");
    const main = cut < 0 ? series.name : series.name.slice(0, cut);
    const small = cut < 0 ? "" : series.name.slice(cut);
    // 괄호 안이 길면 양식처럼 아랫줄로 내린다
    const search = (twoLines: boolean): { box: Box; score: number } | null => {
      const w =
        (twoLines
          ? Math.max(textWidth(main, 10), textWidth(small, 8))
          : textWidth(main, 10) + textWidth(small, 8)) /
          CHART_PT.w +
        0.02;
      const h = (twoLines ? 25 : 14) / CHART_PT.h;
      let best: { box: Box; score: number } | null = null;
      // 그림 영역 위 여백부터 — 좌표가 음수가 되면 워드가 글 상자를 모두 버리므로 올려 적는 만큼은 남긴다
      for (let y0 = TEXT_DROP + 0.004; y0 + h <= PLOT.y + PLOT.h + 1e-9; y0 += 0.01) {
        for (let x0 = PLOT.x + 0.01; x0 + w <= rightLimit; x0 += 0.01) {
          const box: Box = { x0, y0, x1: x0 + w, y1: y0 + h };
          const middle = (box.y0 + box.y1) / 2;
          let own = Infinity;
          let other = Infinity;
          for (let x = box.x0; x <= box.x1 + 1e-9; x += 0.01) {
            for (const line of chart.series) {
              const y = lineAt(line.values, x);
              if (y === null) continue;
              const gap = Math.abs(y - middle);
              if (line === series) own = Math.min(own, gap);
              else other = Math.min(other, gap);
            }
          }
          // 선(가로축 포함)·표식·먼저 놓은 글자와 겹치는 수
          const hits = hitsOf(box);
          if (!Number.isFinite(own)) own = 1;
          // 안 겹치는 것이 먼저, 그다음 제 선에 가깝고 다른 선보다 제 선에 더 가까운 자리
          const score = hits * 10 + own + (other < own ? 0.5 : 0);
          if (!best || score < best.score) best = { box, score };
        }
      }
      return best;
    };
    // 한 줄로 선과 안 겹치는 자리가 없으면(점수 10 이상 = 겹침) 괄호를 아랫줄로 내려 좁은 자리를 찾는다
    let twoLines = small.length > 5;
    let best = search(twoLines);
    if (!twoLines && small && (!best || best.score >= 10)) {
      const narrow = search(true);
      if (narrow && (!best || narrow.score < best.score - 5)) {
        best = narrow;
        twoLines = true;
      }
    }
    const h0 = 14 / CHART_PT.h;
    const box = best?.box ?? {
      x0: PLOT.x + 0.02,
      y0: PLOT.y + k * h0,
      x1: PLOT.x + 0.3,
      y1: PLOT.y + (k + 1) * h0,
    };
    placed.push(box);
    const color = colorOf(series.role);
    const runOf = (text: string, size: number, bold: boolean) =>
      `<a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${size}" b="${bold ? 1 : 0}">${fill(color)}${font}</a:rPr><a:t>${esc(text)}</a:t></a:r>`;
    const paragraphs = twoLines
      ? `<a:p><a:pPr algn="ctr"/>${runOf(main, 1000, true)}</a:p><a:p><a:pPr algn="ctr"/>${runOf(small, 800, false)}</a:p>`
      : `<a:p>${runOf(main, 1000, true)}${small ? runOf(small, 800, false) : ""}</a:p>`;
    shapes.push(textBox(k + 2, box, paragraphs));
  });

  // 축 밖으로 넘어간 점마다 물결 표시(양식의 "천공 테이프" 도형) — 선이 잘린 자리를 덮는다
  waves.forEach((box, k) => {
    shapes.push(
      `<cdr:relSizeAnchor xmlns:cdr="http://schemas.openxmlformats.org/drawingml/2006/chartDrawing"><cdr:from><cdr:x>${box.x0.toFixed(4)}</cdr:x><cdr:y>${box.y0.toFixed(4)}</cdr:y></cdr:from><cdr:to><cdr:x>${box.x1.toFixed(4)}</cdr:x><cdr:y>${box.y1.toFixed(4)}</cdr:y></cdr:to>` +
        `<cdr:sp macro="" textlink=""><cdr:nvSpPr><cdr:cNvPr id="${21 + k}" name="물결 ${21 + k}"/><cdr:cNvSpPr/></cdr:nvSpPr>` +
        `<cdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="flowChartPunchedTape"><a:avLst/></a:prstGeom>${fill("FFFFFF")}<a:ln w="6350">${fill("7F7F7F")}</a:ln></cdr:spPr>` +
        `<cdr:txBody><a:bodyPr vertOverflow="clip"/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR" altLang="en-US"/></a:p></cdr:txBody></cdr:sp></cdr:relSizeAnchor>`,
    );
  });

  return {
    xml,
    shapes: `${XML_HEAD}<c:userShapes xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${shapes.join("")}</c:userShapes>`,
  };
}

const C_TILE_BAR = "CFE2F8";
const C_TILE_BAR_LAST = "2E96F0";
const C_TILE_BORDER = "9FB3CC";
const C_UP = "E03131";
const C_DOWN = "1C64F2";
const C_MUTED = "555555";

/** 지표 그림 — 둥근 테두리 안에 왼쪽 글(이름 · 큰 수치 · 주차), 오른쪽 최근 6주 막대 */
function tileChartXml(tile: ReportTile): string {
  const series: Series = { name: `${tile.label}(%, YoY)`, values: tile.values };
  const refs = seriesRefs(tile.periods, series, 0);
  const lastAt = tile.values.length - 1;
  const low = Math.min(0, ...tile.values);
  const high = Math.max(0, ...tile.values);
  const pad = Math.max((high - low) * 0.3, 0.5);
  const bars = tile.values
    .map(
      (_, i) =>
        `<c:dPt><c:idx val="${i}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>${fill(i === lastAt ? C_TILE_BAR_LAST : C_TILE_BAR)}</c:spPr></c:dPt>`,
    )
    .join("");
  const labelStyle = (bold: boolean) =>
    `<c:numFmt formatCode="${esc(FMT_SIGNED)}" sourceLinked="0"/>${NO_LINE}${txPr(bold ? 900 : 800, bold ? BLACK : "333333", bold)}<c:dLblPos val="outEnd"/>${show(true)}`;
  return (
    `${XML_HEAD}<c:chartSpace ${NS_CHART}><c:date1904 val="0"/><c:lang val="ko-KR"/><c:roundedCorners val="1"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea>` +
    `<c:layout><c:manualLayout><c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="0.42"/><c:y val="0.1"/><c:w val="0.56"/><c:h val="0.66"/></c:manualLayout></c:layout>` +
    `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>` +
    `<c:ser><c:idx val="0"/><c:order val="0"/>${refs.tx}<c:spPr>${fill(C_TILE_BAR)}<a:ln><a:noFill/></a:ln></c:spPr><c:invertIfNegative val="0"/>${bars}` +
    `<c:dLbls><c:dLbl><c:idx val="${lastAt}"/>${labelStyle(true)}</c:dLbl>${labelStyle(false)}</c:dLbls>${refs.cat}${refs.val}</c:ser>` +
    `<c:gapWidth val="45"/><c:axId val="5001"/><c:axId val="5002"/></c:barChart>` +
    `<c:catAx><c:axId val="5001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/>` +
    `<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:noFill/><a:ln w="9525">${fill("C5CEDB")}</a:ln></c:spPr>${txPr(800, C_MUTED, false, 0)}` +
    `<c:crossAx val="5002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:tickLblSkip val="1"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
    `<c:valAx><c:axId val="5002"/><c:scaling><c:orientation val="minMax"/><c:max val="${(high + pad).toFixed(2)}"/><c:min val="${(low - pad).toFixed(2)}"/></c:scaling><c:delete val="1"/><c:axPos val="l"/>` +
    `<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="none"/><c:crossAx val="5001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>` +
    `${NO_LINE}</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr>${fill("FFFFFF")}<a:ln w="15875">${fill(C_TILE_BORDER)}</a:ln></c:spPr>` +
    `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr>${font}</a:defRPr></a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>` +
    `<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData><c:userShapes r:id="rId2"/></c:chartSpace>`
  );
}

/** 지표 그림 왼쪽의 글 — 차트 위에 얹는 글 상자 셋(차트와 한 몸이라 함께 움직인다) */
function tileShapesXml(tile: ReportTile, weekLabel: string): string {
  const signed = `${tile.value > 0 ? "+" : tile.value < 0 ? "△" : ""}${Math.abs(tile.value).toFixed(1)}%`;
  const tone = tile.value > 0 ? C_UP : tile.value < 0 ? C_DOWN : C_MUTED;
  const box = (
    id: number,
    y0: number,
    y1: number,
    text: string,
    size: number,
    color: string,
    bold: boolean,
  ) =>
    `<cdr:relSizeAnchor xmlns:cdr="http://schemas.openxmlformats.org/drawingml/2006/chartDrawing"><cdr:from><cdr:x>0.04</cdr:x><cdr:y>${y0}</cdr:y></cdr:from><cdr:to><cdr:x>0.42</cdr:x><cdr:y>${y1}</cdr:y></cdr:to>` +
    `<cdr:sp macro="" textlink=""><cdr:nvSpPr><cdr:cNvPr id="${id}" name="TextBox ${id}"/><cdr:cNvSpPr txBox="1"/></cdr:nvSpPr>` +
    `<cdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></cdr:spPr>` +
    `<cdr:txBody><a:bodyPr vertOverflow="overflow" horzOverflow="overflow" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"/><a:lstStyle/>` +
    `<a:p><a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${size}" b="${bold ? 1 : 0}">${fill(color)}${font}</a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></cdr:txBody></cdr:sp></cdr:relSizeAnchor>`;
  return (
    `${XML_HEAD}<c:userShapes xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    box(2, 0.14, 0.36, tile.label, 950, "222222", true) +
    box(3, 0.36, 0.7, signed, 1900, tone, false) +
    box(4, 0.7, 0.9, `${weekLabel} · YoY`, 800, C_MUTED, false) +
    `</c:userShapes>`
  );
}

/** 차트 자료가 든 작은 엑셀 — A열 항목, B열부터 계열. 워드에서 "데이터 편집"을 누르면 열린다 */
function chartWorkbook(
  title: string,
  cats: string[],
  series: Series[],
): Uint8Array {
  const cell = (ref: string, value: string | number | null) =>
    typeof value === "string"
      ? `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`
      : fin(value)
        ? `<c r="${ref}"><v>${value}</v></c>`
        : "";
  const rows = [
    `<row r="1">${cell("A1", title)}${series.map((s, i) => cell(`${colName(i + 1)}1`, s.name)).join("")}</row>`,
  ];
  cats.forEach((cat, r) =>
    rows.push(
      `<row r="${r + 2}">${cell(`A${r + 2}`, cat)}${series.map((s, i) => cell(`${colName(i + 1)}${r + 2}`, s.values[r])).join("")}</row>`,
    ),
  );
  const files: Record<string, string> = {
    "[Content_Types].xml": `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML_HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${XML_HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="10"/><name val="맑은 고딕"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${XML_HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="5" width="22" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData></worksheet>`,
  };
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [name, strToU8(text)]),
    ),
  );
}

// ───────────────────────── 조립 ─────────────────────────

const REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT_CHART =
  "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
const CT_SHAPES =
  "application/vnd.openxmlformats-officedocument.drawingml.chartshapes+xml";

/**
 * 주간 소비동향 워드 보고서 (요약 다섯 줄 + 지표 그림 둘 + 품목별 그래프 여섯)
 * @param today 보고서 날짜 "YYYY-MM-DD" (내려받는 날, KST)
 */
export async function buildConsumptionReport(
  report: WeeklyReport,
  today: string,
): Promise<Uint8Array> {
  if (report.charts.length !== 6 || report.tiles.length !== 2)
    throw new Error(
      "보고서 자료가 양식과 맞지 않습니다(그래프 6개 · 지표 그림 2개).",
    );
  const files = unzipSync(new Uint8Array(await readFile(TEMPLATE)));
  const text = (name: string) => strFromU8(files[name]);

  files["word/document.xml"] = strToU8(
    fillDocument(text("word/document.xml"), report, today),
  );

  // 양식의 차트 부속(원본 엑셀 연결 · 차트 위 글 상자 · 스타일)과 캡처 그림은 모두 뺀다 — 새로 만들어 넣는다
  for (const name of Object.keys(files)) {
    if (/^word\/(charts|drawings|media|embeddings)\//.test(name))
      delete files[name];
  }

  const chartRels = (shapes: string | null, workbook: string) =>
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${REL}/package" Target="../embeddings/${workbook}"/>` +
    (shapes
      ? `<Relationship Id="rId2" Type="${REL}/chartUserShapes" Target="../drawings/${shapes}"/>`
      : "") +
    `</Relationships>`;

  // 품목별 그래프 — 양식의 chart1~6 자리(표 안의 위치는 document.xml 에 그대로 있다)
  report.charts.forEach((chart, i) => {
    const n = i + 1;
    const cats = chart.months.map(
      (p) => `${p.slice(2, 4)}.${Number(p.slice(5, 7))}`,
    );
    const built = lineChart(chart);
    files[`word/charts/chart${n}.xml`] = strToU8(built.xml);
    files[`word/drawings/drawing${n}.xml`] = strToU8(built.shapes);
    files[`word/charts/_rels/chart${n}.xml.rels`] = strToU8(
      chartRels(`drawing${n}.xml`, `chart${n}.xlsx`),
    );
    files[`word/embeddings/chart${n}.xlsx`] = new Uint8Array(
      chartWorkbook(`${chart.title} (%, YoY)`, cats, chart.series),
    );
  });
  // 지표 그림 — chart7 · chart8
  report.tiles.forEach((tile, i) => {
    const n = 7 + i;
    files[`word/charts/chart${n}.xml`] = strToU8(tileChartXml(tile));
    files[`word/drawings/drawing${n}.xml`] = strToU8(
      tileShapesXml(tile, report.weekLabel),
    );
    files[`word/charts/_rels/chart${n}.xml.rels`] = strToU8(
      chartRels(`drawing${n}.xml`, `chart${n}.xlsx`),
    );
    files[`word/embeddings/chart${n}.xlsx`] = new Uint8Array(
      chartWorkbook(`${tile.label} (%, YoY)`, tile.periods, [
        { name: `${tile.label}(%, YoY)`, values: tile.values },
      ]),
    );
  });

  // 문서의 연결 — 그림 연결을 빼고 지표 차트 둘을 더한다
  files["word/_rels/document.xml.rels"] = strToU8(
    text("word/_rels/document.xml.rels")
      .replace(/<Relationship [^>]*relationships\/image"[^>]*\/>/g, "")
      .replace(
        "</Relationships>",
        `${REL_TILE.map((id, i) => `<Relationship Id="${id}" Type="${REL}/chart" Target="charts/chart${7 + i}.xml"/>`).join("")}</Relationships>`,
      ),
  );

  // 부속 파일 종류
  let types = text("[Content_Types].xml")
    .replace(
      /<Override PartName="\/word\/(?:charts|drawings)\/[^"]*"[^>]*\/>/g,
      "",
    )
    .replace(/<Default Extension="png"[^>]*\/>/, "");
  if (!types.includes('Extension="xlsx"')) {
    types = types.replace(
      "<Default ",
      '<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/><Default ',
    );
  }
  const overrides =
    Array.from(
      { length: 8 },
      (_, i) =>
        `<Override PartName="/word/charts/chart${i + 1}.xml" ContentType="${CT_CHART}"/>`,
    ).join("") +
    Array.from(
      { length: 8 },
      (_, i) =>
        `<Override PartName="/word/drawings/drawing${i + 1}.xml" ContentType="${CT_SHAPES}"/>`,
    ).join("");
  files["[Content_Types].xml"] = strToU8(
    types.replace("</Types>", `${overrides}</Types>`),
  );

  // 편집 이력 번호(rsid) 목록은 내용과 무관하고 크기만 키운다
  if (files["word/settings.xml"]) {
    files["word/settings.xml"] = strToU8(
      text("word/settings.xml").replace(/<w:rsids>[\s\S]*?<\/w:rsids>/, ""),
    );
  }

  return zipSync(files, { level: 6 });
}
