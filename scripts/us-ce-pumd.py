# 美 가계지출조사(BLS Consumer Expenditure Surveys) 마이크로데이터(PUMD) → 가구 특성별 · 항목별 평균 지출 (연간 · 월간)
#
#   python scripts/us-ce-pumd.py            → us_consumption/ce_pumd_tables.json
#
# 그 json 을 scripts/us-consumption.mjs 가 읽어 엑셀(us_consumption/US_consumption_raw.xlsx)의 "CE_…" 시트로 넣는다.
# 표준 라이브러리만 쓴다(pandas 없음).
#
# 원자료: us_consumption/pumd/ 에 사용자가 https://www.bls.gov/cex/pumd_data.htm 에서 직접 받아 둔 zip (bls.gov 는 자동 수집을 막는다)
#   intrvwYY.zip  면접조사 — fmli(가구) · mtbi(월별 지출) · itbi(소득 · 공제)        diaryYY.zip  일기조사 — fmld(가구) · expd(지출)
#   stubs.zip     항목 분류표(CE-HG-Integ-YYYY.txt) — 항목 나무와, 품목(UCC)마다 면접(I) · 일기(D) 어느 조사 값을 쓰는지
#
# 계산은 BLS 가 발표 표를 만드는 방식(통합 추정)을 따른다:
#   면접: 연 지출총액 = Σ FINLWT21 × COST (지출 연도 = 그 해),   가구 수 = Σ FINLWT21 × (MO_SCOPE ÷ 3) ÷ 4
#         MO_SCOPE = 그 면접의 3개월 조사 대상 기간 가운데 그 해에 드는 달 수 (첫 분기 파일: 면접월 − 1, 다음 해 1분기 파일: 4 − 면접월, 나머지 3)
#   일기: 연 지출총액 = Σ FINLWT21 × COST × 13 (한 주 → 한 분기),  가구 수 = Σ FINLWT21 ÷ 4
#   평균 = 면접 평균 + 일기 평균 (품목마다 분류표가 정한 조사 한쪽만)
# 월간은 발표되지 않는 값이라 직접 만든 추정이다:
#   면접: 그 달 지출(REF_MO) Σ FINLWT21 × COST ÷ 그 달을 조사 대상으로 삼은 면접(다음 세 달에 한 면접)의 Σ FINLWT21
#   일기: 그 달에 시작한 일기의 Σ FINLWT21 × COST ÷ Σ FINLWT21 × (그 달 날수 ÷ 7)

import calendar
import csv
import io
import json
import os
import re
import sys
import zipfile
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUMD = os.path.join(ROOT, "us_consumption", "pumd")
OUT = os.path.join(ROOT, "us_consumption", "ce_pumd_tables.json")
YEARS = list(range(2017, 2026))

# 세부 품목까지 다 싣는 분야(사용자 지시, 2026-12-10: 식생활 · 뷰티 · 여가) — 분류표의 묶음 코드. 나머지는 OTHER_MAX_LEVEL 단계까지만
DETAIL_ROOTS = {"FOODTO", "ALCBEV", "PERSCA", "ENTRTA", "READIN"}  # 식품 · 주류 · 개인 위생·미용 · 오락 · 독서 (묶음 코드 앞 6자)
OTHER_MAX_LEVEL = 5
# 월간 표를 만들 특성 (전부 만들면 표본이 너무 얇고 파일이 커진다)
MONTHLY_CHARS = {"all", "age", "income5", "size", "education", "occupation"}


def log(*args):
    print(*args, file=sys.stderr, flush=True)


sys.stderr.reconfigure(encoding="utf-8")


# ── 항목 분류표 ──
STUB_LINE = re.compile(r"^(\d)\s+(\d+)\s+(.*?)\s{2,}(\S+)\s+([A-Z])\s+(-?\d+)\s+(\S+)\s*$")


def read_stub(year):
    """그 해 통합 분류표의 지출 항목 나무: [{code, title, level, source, leaf}] (분류표 순서)"""
    with zipfile.ZipFile(os.path.join(PUMD, "stubs.zip")) as z:
        name = next((n for n in z.namelist() if n.endswith(f"CE-HG-Integ-{year}.txt")), None)
        if not name:
            return None
        text = z.read(name).decode("latin-1")
    nodes = []
    for raw in text.splitlines():
        line = raw.rstrip()
        if line.startswith("2") and nodes and nodes[-1].get("open"):
            nodes[-1]["title"] += " " + line[1:].strip()
            continue
        m = STUB_LINE.match(line)
        if not m:
            if nodes:
                nodes[-1]["open"] = False
            continue
        kind, level, title, code, source, factor, group = m.groups()
        node = {"code": code, "title": title.strip(), "level": int(level), "source": source, "factor": int(factor), "group": group, "open": True}
        nodes.append(node)
    out = [n for n in nodes if n["group"] in ("EXPEND", "FOOD")]
    seen = defaultdict(int)
    for n in out:
        n["leaf"] = n["code"].isdigit()
        n.pop("open", None)
        if not n["leaf"]:
            # 묶음 코드는 2021년 무렵까지 6자, 그 뒤 8자다(FOODTO → FOODTOTL) — 앞 6자로 맞춘다. 6자로 줄여 겹치는 것은 순번을 붙인다
            short = n["code"][:6]
            seen[short] += 1
            n["code"] = short if seen[short] == 1 else f"{short}#{seen[short]}"
    return out


def with_ancestors(nodes):
    """각 항목에 상위 묶음 코드 목록을 붙인다"""
    stack = []
    for n in nodes:
        while stack and stack[-1]["level"] >= n["level"]:
            stack.pop()
        n["path"] = [s["code"] for s in stack]
        if not n["leaf"]:
            stack.append(n)
    return nodes


# ── 가구 특성 → 집단 ──
def to_float(text):
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def groups_of(row, survey, year):
    """가구 한 곳이 특성마다 어느 집단에 드는지. 값이 없으면 그 특성은 뺀다"""
    out = {"all": "All consumer units"}
    age = to_float(row.get("AGE_REF"))
    if age is not None:
        out["age"] = (
            "Under 25" if age < 25 else "25-34" if age < 35 else "35-44" if age < 45 else "45-54" if age < 55 else "55-64" if age < 65 else "65-74" if age < 75 else "75 and older"
        )
        born = year - age
        out["generation"] = (
            "Born 1945 or earlier" if born <= 1945 else "Born 1946-1964" if born <= 1964 else "Born 1965-1980" if born <= 1980 else "Born 1981-1996" if born <= 1996 else "Born 1997 or later"
        )
    # INC_RANK 는 보정 전 소득(FINCBTAX)의 순위라 소득을 답하지 않은 가구가 맨 아래로 몰린다 — 보정 소득의 순위(INC_RNKM)를 쓴다 (2023년 2분기 파일로 확인: 1분위 평균 소득 46,913 → 15,284)
    rank = to_float(row.get("INC_RNKM"))
    if rank is None:
        rank = to_float(row.get("INC_RANK"))
    if rank is not None:
        out["income5"] = ["Lowest 20 percent", "Second 20 percent", "Third 20 percent", "Fourth 20 percent", "Highest 20 percent"][min(4, int(rank * 5))]
    size = to_float(row.get("FAM_SIZE"))
    if size is not None:
        out["size"] = ["One person", "Two people", "Three people", "Four people"][int(size) - 1] if size < 5 else "Five or more people"
    educ = (row.get("EDUC_REF") or "").strip()
    if educ:
        out["education"] = {
            "00": "Less than high school graduate", "10": "Less than high school graduate", "11": "Less than high school graduate",
            "12": "High school graduate", "13": "Some college, no degree", "14": "Associate's degree",
            "15": "Bachelor's degree", "16": "Master's, professional, doctoral degree",
        }.get(educ.zfill(2))
    # 직업 — 발표 표의 구분: 자영업 / 임금근로자(직종 다섯) / 은퇴 / 그 밖
    if survey == "I":
        occ, employer, why = row.get("OCCUCOD1"), row.get("INCOMEY1"), row.get("INCNONW1")
        wage = {"01": 0, "02": 0, "03": 0, "04": 1, "05": 1, "06": 1, "07": 1, "08": 2, "09": 2, "10": 2, "12": 3, "11": 4}
    else:
        occ, employer, why = row.get("OCCULIS1"), row.get("EMPLTYP1"), row.get("WHYNWRK1")
        wage = {"01": 0, "02": 0, "03": 0, "04": 1, "05": 1, "06": 1, "07": 1, "08": 2, "09": 2, "10": 2, "14": 3, "15": 3, "11": 4, "12": 4, "13": 4}
    occ, employer, why = (occ or "").strip().zfill(2), (employer or "").strip(), (why or "").strip()
    names = ["Managers and professionals", "Technical, sales, and clerical workers", "Service workers", "Construction workers and mechanics", "Operators, fabricators, and laborers"]
    if employer == "5":
        out["occupation"] = "Self-employed"
    elif occ in wage:
        out["occupation"] = "Wage and salary: " + names[wage[occ]]
    elif why == "1":
        out["occupation"] = "Retired"
    else:
        out["occupation"] = "All other, including not reporting"
    earners = to_float(row.get("NO_EARNR"))
    if earners is not None:
        out["earners"] = ["No earners", "One earner", "Two earners"][int(earners)] if earners < 3 else "Three or more earners"
    tenure = (row.get("CUTENURE") or "").strip()
    if tenure:
        out["tenure"] = {"1": "Homeowner with mortgage", "2": "Homeowner without mortgage", "3": "Homeowner, mortgage not reported", "4": "Renter"}.get(tenure, "Other (no cash rent, student housing)")
    region = (row.get("REGION") or "").strip()
    if region in ("1", "2", "3", "4"):
        out["region"] = {"1": "Northeast", "2": "Midwest", "3": "South", "4": "West"}[region]

    # 인종 · 히스패닉 — HISP_REF 1 = 히스패닉, REF_RACE 1 백인 · 2 흑인 · 4 아시아계 (히스패닉을 먼저 떼어 서로 겹치지 않게)
    race, hisp = (row.get("REF_RACE") or "").strip(), (row.get("HISP_REF") or "").strip()
    if race and hisp:
        out["race"] = "Hispanic or Latino" if hisp == "1" else {"1": "White, not Hispanic", "2": "Black, not Hispanic", "4": "Asian, not Hispanic"}.get(race, "Other races, not Hispanic")

    # ── 인구 · 가구 구조 분석용 (서로 겹치지 않는 묶음) ──
    # 가구 유형 — FAM_TYPE: 1 부부만 · 2~3 부부+미성년 자녀 · 4 부부+성인 자녀만 · 5 그 밖의 부부 가구 · 6~7 한부모+미성년 자녀 · 8 1인 · 9 그 밖
    fam = (row.get("FAM_TYPE") or "").strip()
    if fam and age is not None:
        old = age >= 65
        out["lifestage"] = (
            ("Single person, 65 and older" if old else "Single person, under 65") if fam == "8"
            else ("Married couple only, 65 and older" if old else "Married couple only, under 65") if fam == "1"
            else "Married couple with children under 18" if fam in ("2", "3")
            else "Married couple with adult children only" if fam == "4"
            else "Single parent with children under 18" if fam in ("6", "7")
            else "Other households"
        )
    # 은퇴 — 가구주가 일하지 않는 이유가 은퇴(1)
    if age is not None:
        out["retire"] = "Retired reference person" if why == "1" else "Not retired, 65 and older" if age >= 65 else "Not retired, under 65"
    # 결혼 · 출산 — 가구주 25~44세만: 혼인(MARITAL1 = 1) × 18세 미만 가구원
    marital, kids = (row.get("MARITAL1") or "").strip(), to_float(row.get("PERSLT18"))
    if age is not None and 25 <= age < 45 and marital and kids is not None:
        out["family2544"] = ("25-44: Married" if marital == "1" else "25-44: Not married") + (", with children under 18" if kids > 0 else ", no children under 18")
    # 성인 자녀 동거 — 가구원 파일에서 센 가구주의 자녀(18~24세 · 25~34세) 수
    if row.get("_C1824") is not None:
        out["adultchild"] = "With child aged 25-34 at home" if row["_C2534"] else "With child aged 18-24 at home" if row["_C1824"] else "No child aged 18-34 at home"
    # 연령 × 가구원수 × 점유형태 — 겹치는 효과를 한꺼번에 보려고 묶은 12칸
    if age is not None and size is not None and tenure:
        out["cross"] = " · ".join(("Under 35" if age < 35 else "35-64" if age < 65 else "65 and older", "One person" if size == 1 else "Two or more", "Owner" if tenure in ("1", "2", "3") else "Renter"))
    return {k: v for k, v in out.items() if v}


def member_counts(rows, code_name):
    """가구원 파일 → NEWID → [18~24세 가구원, 그중 가구주의 자녀, 25~34세 가구원, 그중 가구주의 자녀] (CU_CODE 3 = 가구주의 자녀)"""
    header = next(rows)
    i_id, i_code, i_age = header.index("NEWID"), header.index(code_name), header.index("AGE")
    out = {}
    for cells in rows:
        age = to_float(cells[i_age])
        slot = out.setdefault(cells[i_id], [0, 0, 0, 0])
        if age is None or not 18 <= age < 35:
            continue
        at = 0 if age < 25 else 2
        slot[at] += 1
        if cells[i_code].strip() == "3":
            slot[at + 1] += 1
    return out


CHAR_ORDER = {
    "all": ["All consumer units"],
    "age": ["Under 25", "25-34", "35-44", "45-54", "55-64", "65-74", "75 and older"],
    "income5": ["Lowest 20 percent", "Second 20 percent", "Third 20 percent", "Fourth 20 percent", "Highest 20 percent"],
    "size": ["One person", "Two people", "Three people", "Four people", "Five or more people"],
    "education": ["Less than high school graduate", "High school graduate", "Some college, no degree", "Associate's degree", "Bachelor's degree", "Master's, professional, doctoral degree"],
    "occupation": ["Self-employed", "Wage and salary: Managers and professionals", "Wage and salary: Technical, sales, and clerical workers", "Wage and salary: Service workers",
                   "Wage and salary: Construction workers and mechanics", "Wage and salary: Operators, fabricators, and laborers", "Retired", "All other, including not reporting"],
    "earners": ["No earners", "One earner", "Two earners", "Three or more earners"],
    "tenure": ["Homeowner with mortgage", "Homeowner without mortgage", "Homeowner, mortgage not reported", "Renter", "Other (no cash rent, student housing)"],
    "region": ["Northeast", "Midwest", "South", "West"],
    "generation": ["Born 1945 or earlier", "Born 1946-1964", "Born 1965-1980", "Born 1981-1996", "Born 1997 or later"],
    "race": ["White, not Hispanic", "Black, not Hispanic", "Asian, not Hispanic", "Hispanic or Latino", "Other races, not Hispanic"],
    "lifestage": ["Single person, under 65", "Single person, 65 and older", "Married couple only, under 65", "Married couple only, 65 and older", "Married couple with children under 18",
                  "Married couple with adult children only", "Single parent with children under 18", "Other households"],
    "retire": ["Retired reference person", "Not retired, 65 and older", "Not retired, under 65"],
    "family2544": ["25-44: Married, with children under 18", "25-44: Married, no children under 18", "25-44: Not married, with children under 18", "25-44: Not married, no children under 18"],
    "adultchild": ["With child aged 25-34 at home", "With child aged 18-24 at home", "No child aged 18-34 at home"],
    "cross": [" · ".join((a, s, t)) for a in ("Under 35", "35-64", "65 and older") for s in ("One person", "Two or more") for t in ("Owner", "Renter")],
}
# 가구 특성 평균(면접조사 가구 파일) — [이름, 변수]
CU_STATS = [("Income before taxes", "FINCBTXM"), ("Income after taxes", "FINATXEM"), ("Age of reference person", "AGE_REF"), ("People in consumer unit", "FAM_SIZE"),
            ("Children under 18", "PERSLT18"), ("Adults 65 and older", "PERSOT64"), ("Earners", "NO_EARNR"), ("Vehicles", "VEHQ"),
            # 가구원 파일에서 센 값(member_counts) — 둘을 나누면 그 나이대 가운데 부모(가구주) 집에 사는 사람의 비율
            ("People aged 18-24", "_P1824"), ("People aged 18-24 who are a child of the reference person", "_C1824"),
            ("People aged 25-34", "_P2534"), ("People aged 25-34 who are a child of the reference person", "_C2534")]


def open_csv(z, name):
    return csv.reader(io.TextIOWrapper(z.open(name), "latin-1", newline=""))


def survey_files(z, prefix):
    """zip 안의 fmli171x.csv 같은 파일을 분기 순서로: [(이름, 'YYQ')] — 같은 분기에 x 판이 있으면 그것을 쓴다"""
    found = {}
    for name in z.namelist():
        m = re.search(rf"/{prefix}(\d{{3}})(x?)\.csv$", name.lower())
        if m and (m.group(1) not in found or m.group(2)):
            found[m.group(1)] = name
    return sorted(found.items())


def process_year(year, stub):
    leaves = {n["code"].lstrip("0") or "0": n for n in stub if n["leaf"]}
    source_of = {code: n["source"] for code, n in leaves.items()}
    yy = year % 100
    agg = {"I": defaultdict(lambda: defaultdict(float)), "D": defaultdict(lambda: defaultdict(float))}  # 조사 → (특성, 집단) → 품목 → Σ w×지출
    pop = {"I": defaultdict(float), "D": defaultdict(float)}
    count = {"I": defaultdict(int), "D": defaultdict(int)}
    stats = defaultdict(lambda: defaultdict(float))  # (특성, 집단) → 변수 → Σ w×scope×값
    m_agg = {"I": defaultdict(lambda: defaultdict(float)), "D": defaultdict(lambda: defaultdict(float))}  # (특성, 집단, 월) → 품목
    m_pop = {"I": defaultdict(float), "D": defaultdict(float)}
    have_diary = False

    # ── 면접조사 ──
    # 그 해 표에는 분기 파일 다섯이 든다: 그 해 1~4분기 + 다음 해 1분기. 2020년 묶음부터는 그 해 1분기 파일이 빠져 있어 앞 해 묶음의 것을 쓴다
    # (intrvw20.zip 에는 fmli202 ~ fmli211 뿐 — fmli201 은 intrvw19.zip 에 있다)
    wanted = [f"{yy:02d}{q}" for q in "1234"] + [f"{(yy + 1) % 100:02d}1"]
    zips = {y: zipfile.ZipFile(os.path.join(PUMD, f"intrvw{y:02d}.zip")) for y in (yy, yy - 1) if os.path.exists(os.path.join(PUMD, f"intrvw{y:02d}.zip"))}

    def interview_files(prefix):
        own, earlier = dict(survey_files(zips[yy], prefix)), dict(survey_files(zips[yy - 1], prefix)) if yy - 1 in zips else {}
        out = []
        for quarter in wanted:
            if quarter in own:
                out.append((quarter, zips[yy], own[quarter]))
            elif quarter in earlier:
                out.append((quarter, zips[yy - 1], earlier[quarter]))
            else:
                raise RuntimeError(f"{year}: 면접조사 {prefix}{quarter} 파일이 없다")
        return out

    if True:
        cu = {}  # NEWID → (가중치, 집단들)
        members = {}
        for quarter, z, name in interview_files("memi"):
            members.update(member_counts(open_csv(z, name), "CU_CODE"))
        unmatched = 0
        for quarter, z, name in interview_files("fmli"):
            rows = open_csv(z, name)
            header = next(rows)
            col = {h: i for i, h in enumerate(header)}
            for cells in rows:
                row = {k: cells[col[k]] for k in ("NEWID", "FINLWT21", "QINTRVMO", "QINTRVYR", "AGE_REF", "INC_RANK", "INC_RNKM", "FAM_SIZE", "EDUC_REF", "OCCUCOD1", "INCOMEY1", "INCNONW1",
                                                   "NO_EARNR", "CUTENURE", "REGION", "FINCBTXM", "FINATXEM", "PERSLT18", "PERSOT64", "VEHQ", "FAM_TYPE", "MARITAL1", "REF_RACE", "HISP_REF") if k in col}
                if row["NEWID"] in members:
                    row["_P1824"], row["_C1824"], row["_P2534"], row["_C2534"] = members[row["NEWID"]]
                else:
                    unmatched += 1
                w = to_float(row["FINLWT21"])
                month, iyear = int(row["QINTRVMO"]), int(row["QINTRVYR"])
                if not w:
                    continue
                scope = month - 1 if quarter == wanted[0] else 4 - month if quarter == wanted[4] else 3
                groups = groups_of(row, "I", iyear)
                cu[row["NEWID"]] = (w, groups)
                for key in groups.items():
                    pop["I"][key] += w * scope / 3 / 4
                    if scope:
                        count["I"][key] += 1
                    for label, var in CU_STATS:
                        value = to_float(row.get(var))
                        if value is not None:
                            stats[key][label] += w * scope * value
                            stats[key][label + "#w"] += w * scope
                # 월간: 이 면접이 조사 대상으로 삼는 세 달
                for back in (1, 2, 3):
                    m, y = month - back, iyear
                    if m < 1:
                        m, y = m + 12, y - 1
                    if y == year:
                        for char, group in groups.items():
                            if char in MONTHLY_CHARS:
                                m_pop["I"][(char, group, m)] += w
        for prefix, c_ucc, c_cost, c_mo, c_yr, c_flag in (("mtbi", "UCC", "COST", "REF_MO", "REF_YR", "PUBFLAG"), ("itbi", "UCC", "VALUE", "REFMO", "REFYR", "PUBFLAG")):
            for quarter, z, name in interview_files(prefix):
                rows = open_csv(z, name)
                header = next(rows)
                i_id, i_ucc, i_cost, i_mo, i_yr, i_flag = (header.index(h) for h in ("NEWID", c_ucc, c_cost, c_mo, c_yr, c_flag))
                for cells in rows:
                    if cells[i_flag] != "2" or int(cells[i_yr]) != year:
                        continue
                    ucc = cells[i_ucc].lstrip("0") or "0"
                    if source_of.get(ucc) != "I" or cells[i_id] not in cu:
                        continue
                    w, groups = cu[cells[i_id]]
                    amount = w * float(cells[i_cost]) * leaves[ucc]["factor"]
                    month = int(cells[i_mo])
                    for key in groups.items():
                        agg["I"][key][ucc] += amount
                        if key[0] in MONTHLY_CHARS:
                            m_agg["I"][(key[0], key[1], month)][ucc] += amount
        log(f"  {year} 면접: 가구·분기 {len(cu):,}" + (f" (가구원 파일에 없는 가구 {unmatched:,})" if unmatched else ""))
    for z in zips.values():
        z.close()

    # ── 일기조사 ──
    path = os.path.join(PUMD, f"diary{yy:02d}.zip")
    if not os.path.exists(path):
        # 브라우저가 같은 이름을 두 번 받으면 "diary19 (1).zip" 처럼 붙인다 — 그것도 찾는다
        others = sorted(f for f in os.listdir(PUMD) if re.fullmatch(rf"diary{yy:02d} \(\d+\)\.zip", f))
        if others:
            path = os.path.join(PUMD, others[-1])
    if os.path.exists(path):
        have_diary = True
        with zipfile.ZipFile(path) as z:
            cu = {}
            members = {}
            for quarter, name in survey_files(z, "memd"):
                members.update(member_counts(open_csv(z, name), "CU_CODE1"))
            for quarter, name in survey_files(z, "fmld"):
                rows = open_csv(z, name)
                header = next(rows)
                col = {h: i for i, h in enumerate(header)}
                for cells in rows:
                    row = {k: cells[col[k]] for k in ("NEWID", "FINLWT21", "AGE_REF", "INC_RANK", "INC_RNKM", "FAM_SIZE", "EDUC_REF", "OCCULIS1", "EMPLTYP1", "WHYNWRK1", "NO_EARNR", "CUTENURE", "REGION",
                                                       "STRTMNTH", "STRTYEAR", "FAM_TYPE", "MARITAL1", "PERSLT18", "REF_RACE", "HISP_REF") if k in col}
                    if row["NEWID"] in members:
                        row["_P1824"], row["_C1824"], row["_P2534"], row["_C2534"] = members[row["NEWID"]]
                    w = to_float(row["FINLWT21"])
                    if not w:
                        continue
                    groups = groups_of(row, "D", year)
                    start = (int(row["STRTYEAR"]), int(row["STRTMNTH"])) if (row.get("STRTYEAR") or "").strip() and (row.get("STRTMNTH") or "").strip() else None
                    cu[row["NEWID"]] = (w, groups, start)
                    for key in groups.items():
                        pop["D"][key] += w / 4
                        count["D"][key] += 1
                        if start and start[0] == year and key[0] in MONTHLY_CHARS:
                            m_pop["D"][(key[0], key[1], start[1])] += w
            for quarter, name in survey_files(z, "expd"):
                rows = open_csv(z, name)
                header = next(rows)
                i_id, i_ucc, i_cost, i_flag = (header.index(h) for h in ("NEWID", "UCC", "COST", "PUB_FLAG"))
                for cells in rows:
                    if cells[i_flag] != "2":
                        continue
                    ucc = cells[i_ucc].lstrip("0") or "0"
                    if source_of.get(ucc) != "D" or cells[i_id] not in cu:
                        continue
                    w, groups, start = cu[cells[i_id]]
                    amount = w * float(cells[i_cost]) * leaves[ucc]["factor"]
                    for key in groups.items():
                        agg["D"][key][ucc] += amount * 13
                        if start and start[0] == year and key[0] in MONTHLY_CHARS:
                            m_agg["D"][(key[0], key[1], start[1])][ucc] += amount * calendar.monthrange(year, start[1])[1] / 7
            log(f"  {year} 일기: 가구·주 {len(cu):,}")
            if not cu:
                # CSV 가 아닌 묶음(SAS · STATA 판)을 넣으면 파일을 하나도 못 읽는다 — 일기 없이 계산한 값이 총지출로 나가지 않게 막는다
                have_diary = False
                log(f"  ⚠ {year}: diary{yy:02d}.zip 에 CSV 파일(fmld · expd)이 없다 — CSV 판을 받아야 한다. 일기조사 품목이 든 항목은 비운다")
    else:
        log(f"  ⚠ {year}: diary{yy:02d}.zip 이 없다 — 일기조사 품목이 든 항목은 비운다")

    # ── 항목 값: 품목 평균을 상위 묶음으로 더한다 ──
    def node_means(key_of_agg, pops, aggs, need_diary_ok):
        """(조사 → 품목 합, 조사 → 가구 수) → 항목코드 → 평균. 일기 품목이 든 항목인데 일기 자료가 없으면 None"""
        mean = defaultdict(float)
        diary_inside = set()
        for code, n in leaves.items():
            src = n["source"]
            if src == "D":
                diary_inside.add(n["code"])
                diary_inside.update(n["path"])
            p = pops[src]
            if not p:
                continue
            v = aggs[src].get(code, 0.0) / p
            mean[n["code"]] += v
            for anc in n["path"]:
                mean[anc] += v
        out = {}
        for n in stub:
            if not need_diary_ok and n["code"] in diary_inside:
                out[n["code"]] = None
            else:
                out[n["code"]] = round(mean.get(n["code"], 0.0), 2)
        return out

    annual, monthly, cu_rows = {}, {}, {}
    for char, order in CHAR_ORDER.items():
        for group in order:
            key = (char, group)
            if not pop["I"].get(key):
                continue
            annual[f"{char}|{group}"] = node_means(key, {"I": pop["I"][key], "D": pop["D"].get(key, 0)}, {"I": agg["I"][key], "D": agg["D"].get(key, {})}, have_diary)
            info = {"Consumer units (thousands)": round(pop["I"][key] / 1000, 1), "Sample: interviews (CU-quarters)": count["I"][key], "Sample: diaries (CU-weeks)": count["D"].get(key, 0)}
            for label, _ in CU_STATS:
                if stats[key].get(label + "#w"):
                    info[label] = round(stats[key][label] / stats[key][label + "#w"], 4 if label.startswith("People aged") else 2)  # 가구원 파일에서 센 값은 작아서(가구당 0.2명 안팎) 자릿수를 더 둔다
            cu_rows[f"{char}|{group}"] = info
            if char in MONTHLY_CHARS:
                for month in range(1, 13):
                    mk = (char, group, month)
                    if not m_pop["I"].get(mk):
                        continue
                    diary_ok = have_diary and m_pop["D"].get(mk, 0) > 0
                    monthly[f"{char}|{group}|{year}-{month:02d}"] = node_means(mk, {"I": m_pop["I"][mk], "D": m_pop["D"].get(mk, 0)}, {"I": m_agg["I"][mk], "D": m_agg["D"].get(mk, {})}, diary_ok)
    return annual, monthly, cu_rows


def main():
    stubs = {}
    for year in YEARS:
        stub = read_stub(year)
        if not stub:
            raise RuntimeError(f"{year}: 통합 분류표가 stubs.zip 에 없다")
        stubs[year] = with_ancestors(stub)

    # 여러 해의 항목을 한 목록으로 — 가장 최근 해 순서를 뼈대로, 다른 해에만 있는 항목은 그 해에서 바로 앞에 있던 항목 뒤에 끼운다
    master = [dict(n) for n in stubs[YEARS[-1]]]
    for year in reversed(YEARS[:-1]):
        position = {n["code"]: i for i, n in enumerate(master)}
        previous = None
        for n in stubs[year]:
            if n["code"] in position:
                previous = n["code"]
                continue
            at = position[previous] + 1 if previous in position else len(master)
            master.insert(at, dict(n))
            position = {m["code"]: i for i, m in enumerate(master)}
            previous = n["code"]
    items = []
    for n in master:
        detailed = n["code"] in DETAIL_ROOTS or any(p in DETAIL_ROOTS for p in n["path"])
        if detailed or n["level"] <= OTHER_MAX_LEVEL:
            items.append({"code": n["code"], "title": n["title"], "level": n["level"], "source": n["source"] if n["leaf"] else "", "detailed": detailed})
    keep = {i["code"] for i in items}
    log(f"항목 {len(master)}개 가운데 {len(items)}개를 싣는다 (세부 분야 {sum(i['detailed'] for i in items)}개)")

    annual, monthly, cu_rows = {}, {}, {}
    for year in YEARS:
        log(f"{year} …")
        a, m, c = process_year(year, stubs[year])
        for key, values in a.items():
            annual.setdefault(key, {})[str(year)] = {code: v for code, v in values.items() if code in keep}
        for key, values in m.items():
            monthly[key] = {code: v for code, v in values.items() if code in keep}
        for key, values in c.items():
            cu_rows.setdefault(key, {})[str(year)] = values

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"years": YEARS, "items": items, "chars": CHAR_ORDER, "cuStats": [s[0] for s in CU_STATS], "annual": annual, "monthly": monthly, "cu": cu_rows}, f, ensure_ascii=False)
    total = annual["all|All consumer units"]
    root = items[0]["code"]
    log("전체 가구 연평균 총지출:", {y: total[y].get(root) for y in total})
    log("→", OUT)


if __name__ == "__main__":
    main()
