# 匯入格式（階段 1）

遊戲內建 2026-27 名單；也可以用自己的檔案覆蓋／匯入。兩種格式，欄位意義相同。

## JSON（建議）

頂層：
```json
{
  "meta": { "leagueName": "NBA", "season": 2026, "exportedAt": "2026-12-07", "source": "Basketball-Reference / Spotrac" },
  "teams": [
    { "id": "LAL", "name": "Los Angeles Lakers", "nameZh": "洛杉磯湖人", "abbreviation": "LAL", "conference": "West", "division": "Pacific", "city": "Los Angeles" }
  ],
  "players": [
    {
      "id": "LAL-luka-doncic", "teamId": "LAL", "name": "Luka Doncic", "nameZh": "盧卡·唐西奇",
      "position": "PG", "secondaryPositions": ["SG"], "jersey": 77,
      "age": 27, "heightCm": 201, "weightKg": 104, "wingspanCm": null,
      "hand": "R", "nationality": "Slovenia",
      "draftYear": 2018, "draftPick": 3, "yearsInTeam": 1,
      "salary2026_27": 46000000, "contractYearsRemaining": 2,
      "playerOption": false, "teamOption": false, "noTradeClause": false, "guaranteed": true,
      "stats2025_26": { "gp": 76, "mpg": 35.0, "ppg": 28.0, "rpg": 8.0, "apg": 8.0, "spg": 1.0, "bpg": 0.5, "fgPct": 0.45, "threePct": 0.35, "ftPct": 0.78 },
      "ratings": null
    }
  ]
}
```

規則：
- `id` 全聯盟唯一，建議 `{TEAM}-{英文名小寫連字號}`。
- `position` 只能是 `PG / SG / SF / PF / C`；`secondaryPositions` 可空。
- `age` 是開季日（每年 10/1）的年齡；`salary2026_27` 是 2026-27 賽季年薪（USD 整數）。
- `ratings` 可省略或 null：省略時由 `stats2025_26` 依 `src/lib/ratings.ts` 換算（全部標「估算」）；有給時直接採用，但至少要給 10 項以上，缺的項由換算補齊。
- 查不到的數字填 `null`，不要編數字；驗證器會把 `salary2026_27: null` 記為 warning，匯入後以底薪估算並標示 unknown。
- 命中率一律 0–1 小數（例如 0.45），不是百分比。

## CSV（每行一位球員）

表頭（逗號分隔，順序固定）：
```
id,teamId,name,nameZh,position,secondaryPositions,jersey,age,heightCm,weightKg,wingspanCm,hand,nationality,draftYear,draftPick,yearsInTeam,salary2026_27,contractYearsRemaining,playerOption,teamOption,noTradeClause,guaranteed,gp,mpg,ppg,rpg,apg,spg,bpg,fgPct,threePct,ftPct
```
- `secondaryPositions` 用 `|` 分隔，例如 `SG|SF`；沒有就留空。
- 布林用 `true / false`；未知數字留空（= null）。
- 球隊基本資料（30 隊名稱／分區）CSV 不帶，用內建 `src/config.ts` 的 TEAMS_META；CSV 只匯球員。

## 驗證

匯入前一定先跑驗證（`src/lib/validate.ts` 的 `validateRosterImport`），錯誤清單：
- error：球員 id 重複、teamId 不存在、位置不在五種內、年齡 18–45 外、身高 160–230cm 外、年薪 <0 或 >$80M、能力值不在 0–99、命中率不在 0–1、單隊超過 15 人 → 拒絕匯入。
- warning：球隊不是 30 隊、單隊少於 8 人、年薪未知、體重異常 → 可以匯入，但畫面會標示。

## 能力值換算（摘要，完整公式見 src/lib/ratings.ts）

沒有官方能力值來源，全部用 2025-26 真實場均數據換算，畫面一律標「估算」：
- 得分看 ppg＋命中率；三分看 threePct；罰球看 ftPct；組織看 apg；籃板看 rpg；抄截／阻攻看 spg／bpg；體能／耐久看出賽（gp）與上場時間（mpg）。
- 出賽樣本小（gp < 20 或 mpg < 10）時數據權重打折，往位置平均靠攏。
- 防守細項、速度、力量等沒有公開逐項數據，改用位置先驗＋抄截／阻攻，明確標為先驗估算。
- Overall = 六大類（得分／組織／防守／籃板／身體／心理）依位置加權平均；Potential = Overall＋年齡成長空間（≤21 歲 +12、22–24 歲 +7、25–29 歲 +3、30 歲以上 +0）。

## 薪資帽（2026-27，官方公布）

- 薪資帽 $164,961,000；奢侈稅線 $200,428,000；最低薪資線 $148,465,000（帽 × 90%）。
- 來源：NBA 官方公布，經 Hoopswire、Hoops Rumors、Bleacher Report 交叉確認。
- 本遊戲不做 apron（第一／第二 apron $209,015,000／$221,686,000 僅留作參考）。
