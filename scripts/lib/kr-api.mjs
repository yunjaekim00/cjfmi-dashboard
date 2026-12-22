// 국내 통계 API 도우미 — 국가데이터처 KOSIS · 한국은행 ECOS. 인증키는 .env.local(KOSIS_API_KEY · ECOS_API_KEY)에서 읽고 화면에 찍지 않는다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
function envKey(name) {
  if (process.env[name]) return process.env[name].trim();
  const text = readFileSync(path.join(ROOT, ".env.local"), "utf8");
  const m = text.match(new RegExp(`^${name}\\s*=\\s*(.+)$`, "m"));
  if (!m) throw new Error(`.env.local 에 ${name} 가 없다`);
  return m[1].trim().replace(/^["']|["']$/g, "");
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(40_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return JSON.parse((await res.text()).replace(/^\uFEFF/, ""));
    } catch (error) {
      last = error;
      await sleep(800 * (i + 1));
    }
  }
  throw last;
}

/** KOSIS 통계표 값. objs = [분류1 코드들, 분류2 코드들 …] ("ALL" 가능), prdSe = M · Q · Y */
export async function kosis({ orgId = "101", tblId, itmId = "ALL", objs = [["ALL"]], prdSe = "M", start, end }) {
  const obj = Array.from({ length: 8 }, (_, i) => `&objL${i + 1}=${(objs[i] ?? []).map(encodeURIComponent).join("+")}`).join("");
  const url = `https://kosis.kr/openapi/Param/statisticsParameterData.do?method=getList&apiKey=${encodeURIComponent(envKey("KOSIS_API_KEY"))}&orgId=${orgId}&tblId=${tblId}&itmId=${Array.isArray(itmId) ? itmId.join("+") : itmId}${obj}&format=json&jsonVD=Y&prdSe=${prdSe}&startPrdDe=${start}&endPrdDe=${end}`;
  const json = await getJson(url);
  if (!Array.isArray(json)) throw new Error(`KOSIS ${tblId} ${json.err ?? ""}: ${json.errMsg ?? JSON.stringify(json).slice(0, 120)}`);
  return json;
}
/** KOSIS 통계표의 분류 · 항목 목록 */
export async function kosisMeta(tblId, orgId = "101") {
  const json = await getJson(`https://kosis.kr/openapi/statisticsData.do?method=getMeta&type=ITM&apiKey=${encodeURIComponent(envKey("KOSIS_API_KEY"))}&orgId=${orgId}&tblId=${tblId}&format=json&jsonVD=Y`);
  if (!Array.isArray(json)) throw new Error(`KOSIS meta ${tblId}: ${json.errMsg ?? JSON.stringify(json).slice(0, 120)}`);
  return json;
}
/** KOSIS 통합검색 */
export async function kosisSearch(word, count = 20) {
  const json = await getJson(`https://kosis.kr/openapi/statisticsSearch.do?method=getList&apiKey=${encodeURIComponent(envKey("KOSIS_API_KEY"))}&searchNm=${encodeURIComponent(word)}&resultCount=${count}&format=json&jsonVD=Y`);
  return Array.isArray(json) ? json : [];
}
/** ECOS 통계 값. cycle = M · Q · A · D, items = 항목코드 1~4 */
export async function ecos({ stat, cycle = "M", start, end, items = [] }) {
  const url = `https://ecos.bok.or.kr/api/StatisticSearch/${envKey("ECOS_API_KEY")}/json/kr/1/10000/${stat}/${cycle}/${start}/${end}/${items.map((x) => x || "?").join("/")}`;
  const json = await getJson(url);
  if (!json.StatisticSearch) throw new Error(`ECOS ${stat}: ${json.RESULT?.MESSAGE ?? JSON.stringify(json).slice(0, 120)}`);
  return json.StatisticSearch.row;
}
/** ECOS 통계표의 항목 목록 */
export async function ecosItems(stat) {
  const json = await getJson(`https://ecos.bok.or.kr/api/StatisticItemList/${envKey("ECOS_API_KEY")}/json/kr/1/2000/${stat}`);
  return json.StatisticItemList?.row ?? [];
}
/** ECOS 통계표 목록 검색(이름에 낱말이 든 것) */
export async function ecosTables() {
  const json = await getJson(`https://ecos.bok.or.kr/api/StatisticTableList/${envKey("ECOS_API_KEY")}/json/kr/1/2000`);
  return json.StatisticTableList?.row ?? [];
}
