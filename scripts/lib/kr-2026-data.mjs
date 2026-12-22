// 한국 소비 2026년 분석용 자료 읽기 — kr_consumption/data2026/*.json (scripts/kr-2026-fetch.mjs 가 받은 것)
//   계열은 Map(시점 → 값). 월은 "202610", 분기는 "2026Q3".
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const growth = (before, now) => (Number.isFinite(before) && Number.isFinite(now) && before !== 0 ? 100 * (now / before - 1) : NaN);
const mean = (list) => (list.length && list.every(Number.isFinite) ? list.reduce((a, b) => a + b, 0) / list.length : NaN);
const mm = (y, m) => `${y}${String(m).padStart(2, "0")}`;

/** 월 계열 도구 */
export const mo = {
  /** y년 1~last월 평균 */
  avg: (s, y, last, first = 1) => mean(Array.from({ length: last - first + 1 }, (_, i) => s?.get(mm(y, first + i)))),
  /** 1~last월 평균의 전년 동기비(%) */
  g: (s, y, last, first = 1) => growth(mo.avg(s, y - 1, last, first), mo.avg(s, y, last, first)),
  /** 전년 동월비(%) */
  yoy: (s, t) => growth(s?.get(`${Number(t.slice(0, 4)) - 1}${t.slice(4)}`), s?.get(t)),
  last: (s) => [...(s?.keys() ?? [])].sort().at(-1),
};
/** 분기 계열 도구 */
export const qt = {
  sum: (s, y, last, first = 1) => {
    const list = Array.from({ length: last - first + 1 }, (_, i) => s?.get(`${y}Q${first + i}`));
    return list.every(Number.isFinite) ? list.reduce((a, b) => a + b, 0) : NaN;
  },
  g: (s, y, last, first = 1) => growth(qt.sum(s, y - 1, last, first), qt.sum(s, y, last, first)),
  yoy: (s, t) => growth(s?.get(`${Number(t.slice(0, 4)) - 1}${t.slice(4)}`), s?.get(t)),
  last: (s) => [...(s?.keys() ?? [])].sort().at(-1),
};

function index(rows, keyOf) {
  const out = new Map();
  const names = new Map();
  for (const r of rows ?? []) {
    const key = keyOf(r);
    if (!out.has(key)) out.set(key, new Map());
    out.get(key).set(r.t, r.v);
    names.set(key, r);
  }
  return { get: (key) => out.get(key), keys: () => [...out.keys()], row: (key) => names.get(key) };
}

export function loadKr(dir) {
  const read = (name) => {
    const file = path.join(dir, `${name}.json`);
    if (!existsSync(file)) throw new Error(`${file} 이 없다 — node scripts/kr-2026-fetch.mjs 를 먼저 실행`);
    return JSON.parse(readFileSync(file, "utf8"));
  };
  const raw = Object.fromEntries(["retail", "channel", "service", "online", "cpi", "cpiKind", "jobs", "gdp", "hhcons", "csi", "finance", "oil"].map((n) => [n, read(n)]));
  const byItm = (rows) => index(rows, (r) => `${r.c1}|${r.itm}`);
  const retail = byItm(raw.retail.rows), channel = byItm(raw.channel.rows), service = byItm(raw.service.rows);
  const online = index(raw.online.rows, (r) => `${r.c1}|${r.c2}`);
  const cpi = index(raw.cpi.rows, (r) => r.c2);
  const cpiName = new Map(raw.cpi.rows.map((r) => [r.n2.trim(), r.c2]));
  const cpiKind = index(raw.cpiKind.rows, (r) => r.c2);
  const jobs = index(raw.jobs.rows, (r) => r.c2);
  const e1 = (rows) => index(rows, (r) => r.c1);
  const gdp = { realNsa: e1(raw.gdp.realNsa), realSa: e1(raw.gdp.realSa), nomNsa: e1(raw.gdp.nomNsa) };
  const hh = { purposeNom: e1(raw.hhcons.purposeNom), purposeReal: e1(raw.hhcons.purposeReal), typeNom: e1(raw.hhcons.typeNom), typeReal: e1(raw.hhcons.typeReal) };
  const csi = index(raw.csi.rows, (r) => `${r.c1}|${r.c2}`);
  const fin = Object.fromEntries(Object.entries(raw.finance).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, index(v, (r) => [r.c1, r.c2].filter(Boolean).join("|"))]));
  const oil = new Map(raw.oil.POILDUBUSDM.map((r) => [r.t.slice(0, 7).replace("-", ""), r.v]));
  return {
    raw,
    /** 소매판매액지수 — kind "T1" 경상 · "T2" 불변 */
    retail: (code, kind = "T1") => retail.get(`${code}|${kind}`),
    channel: (code, kind = "T1") => channel.get(`${code}|${kind}`),
    service: (code, kind = "T1") => service.get(`${code}|${kind}`),
    retailRows: raw.retail.rows, channelRows: raw.channel.rows, serviceRows: raw.service.rows,
    /** 온라인쇼핑 거래액(백만원) — media "00" 계 · "10" 모바일 */
    online: (code, media = "00") => online.get(`${code}|${media}`),
    onlineName: (code) => online.row(`${code}|00`)?.n1,
    cpi: (code) => cpi.get(code),
    cpiCode: (name) => cpiName.get(name),
    cpiNameOf: (code) => cpi.row(code)?.n2,
    cpiCodes: cpi.keys,
    cpiKind: (code) => cpiKind.get(code),
    jobs: (age) => jobs.get(age),
    gdp, hh,
    csi: (code, group = "99988") => csi.get(`${code}|${group}`),
    fin,
    oil,
  };
}

/** 가계동향조사 마이크로데이터 집계(data/household/<분기>.json 의 raw) */
export function loadHousehold(file) {
  const raw = JSON.parse(readFileSync(file, "utf8")).raw;
  const itemAt = new Map(raw.items.map((it, i) => [it.name, i]));
  const qAt = new Map(raw.quarters.map((q, i) => [q, i]));
  // values[집단][항목 순번][분기 순번] — 가구당 월평균(원)
  const v = (group, item, q) => raw.values[group]?.[itemAt.get(item)]?.[qAt.get(q)] ?? NaN;
  return {
    raw,
    quarters: raw.quarters,
    groups: raw.groups,
    items: raw.items,
    v,
    /** y년 first~last 분기 평균(가구당 월평균 원) */
    avg: (group, item, y, last, first = 1) => mean(Array.from({ length: last - first + 1 }, (_, i) => v(group, item, `${y}Q${first + i}`))),
    g(group, item, y, last, first = 1) {
      return growth(this.avg(group, item, y - 1, last, first), this.avg(group, item, y, last, first));
    },
  };
}
