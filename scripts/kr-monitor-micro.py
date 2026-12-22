# 가계동향조사 분기 마이크로데이터(비농림어가 1인 이상, 2022~) → 집단별 가중평균. 표준 라이브러리만 쓴다.
# 사용: python scripts/kr-monitor-micro.py <연도별 csv 가 든 폴더> <결과 json>
import csv, json, sys, os

src, out = sys.argv[1], sys.argv[2]
FIRST, LAST = 119, 270          # 소득 ~ 비영리단체이전지출 (금액 열)
C_T, C_AGE, C_W, C_Q5 = 0, 12, 105, 106
C_INC, C_EXP, C_CONS, C_NONC = 119, 149, 150, 263

def groups(row, inc, bal):
    age = int(row[C_AGE]); q5 = row[C_Q5].strip()
    g = ["전체", "분위" + q5]
    if q5 != "1": g.append("분위2~5")
    a3 = "30대 이하" if age < 40 else ("4050대" if age < 60 else "60대 이상")
    g.append(a3)
    g.append("소득 ~200만원" if inc < 2_000_000 else ("소득 ~900만원" if inc < 9_000_000 else "소득 900만원~"))
    if age < 40:
        g.append("30대 이하·~400만원" if inc < 4_000_000 else ("30대 이하·400~600만원" if inc < 6_000_000 else "30대 이하·600만원~"))
    g.append("적자 가구" if bal < 0 else "흑자 가구")
    return g

names = None; acc = {}
for year in sorted(f for f in os.listdir(src) if f.endswith(".csv")):
    with open(os.path.join(src, year), encoding="cp949", newline="") as f:
        r = csv.reader(f); head = next(r)
        if names is None: names = head[FIRST:LAST + 1]
        elif [h.replace("쥬스", "주스") for h in head[FIRST:LAST + 1]] != [h.replace("쥬스", "주스") for h in names]: raise SystemExit(year + ": 열 구성이 다르다")
        for row in r:
            t = row[C_T]; q = t[:4] + "Q" + t[4]
            w = float(row[C_W]); vals = [float(x) if x else 0.0 for x in row[FIRST:LAST + 1]]
            inc = vals[C_INC - FIRST]; bal = inc - vals[C_NONC - FIRST] - vals[C_CONS - FIRST]
            for g in groups(row, inc, bal):
                a = acc.setdefault(g, {}).setdefault(q, [0, 0.0, [0.0] * (len(vals) + 1)])
                a[0] += 1; a[1] += w; s = a[2]
                for i, v in enumerate(vals): s[i] += w * v
                s[-1] += w * bal
names = [n.replace("쥬스", "주스") for n in names] + ["흑자액(처분가능소득−소비지출)"]
res = {"cols": names, "groups": {g: {q: {"n": a[0], "w": a[1], "mean": [x / a[1] for x in a[2]]} for q, a in sorted(qs.items())} for g, qs in acc.items()}}
json.dump(res, open(out, "w", encoding="utf-8"), ensure_ascii=False)
print(len(names), "열", {g: len(v) for g, v in res["groups"].items()})
