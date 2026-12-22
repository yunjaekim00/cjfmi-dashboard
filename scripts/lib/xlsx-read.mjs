// 작은 xlsx 읽개 — 바깥에서 받은 엑셀(뉴욕 연준 등)의 값만 읽는다(서식 · 수식은 보지 않는다)
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";

const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const colIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** { sheets: [{ name }], rows(시트 이름 또는 번호) → [[칸 값 …] …] } — 빈 칸은 undefined */
export function readXlsx(file) {
  const zip = unzipSync(readFileSync(file));
  const text = (name) => (zip[name] ? strFromU8(zip[name]) : "");
  const shared = [...text("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unescapeXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")));
  const rels = Object.fromEntries([...text("xl/_rels/workbook.xml.rels").matchAll(/<Relationship [^>]*>/g)].map((m) => [m[0].match(/Id="([^"]+)"/)[1], m[0].match(/Target="([^"]+)"/)[1]]));
  const sheets = [...text("xl/workbook.xml").matchAll(/<sheet [^>]*>/g)].map((m) => ({
    name: unescapeXml(m[0].match(/name="([^"]+)"/)[1]),
    path: `xl/${rels[m[0].match(/r:id="([^"]+)"/)[1]].replace(/^\/?xl\//, "")}`,
  }));
  const rows = (which) => {
    const sheet = typeof which === "number" ? sheets[which] : sheets.find((s) => s.name === which);
    if (!sheet) throw new Error(`${file}: 시트 "${which}" 가 없다 (${sheets.map((s) => s.name).join(", ")})`);
    const out = [];
    for (const rm of text(sheet.path).matchAll(/<row [^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = Number(rm[0].match(/ r="(\d+)"/)?.[1] ?? out.length + 1);
      const cells = [];
      for (const c of (rm[1] ?? "").matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = c[1].match(/r="([A-Z]+)\d+"/)?.[1];
        if (!ref) continue;
        const type = c[1].match(/ t="([^"]+)"/)?.[1];
        const v = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const inline = c[2]?.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1];
        cells[colIndex(ref)] = type === "s" ? shared[Number(v)] : type === "inlineStr" || type === "str" ? unescapeXml(inline ?? v ?? "") : v === undefined ? undefined : Number(v);
      }
      out[r - 1] = cells;
    }
    return out.map((r) => r ?? []);
  };
  return { sheets, rows };
}
