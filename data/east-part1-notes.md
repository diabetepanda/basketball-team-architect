# east-part1 筆記（ATL / BOS / BKN，2026-27 賽季）

查核日期：2026-12-07（賽季進行中，戰績 ATL 14-8、BOS 15-8、BKN 6-15，皆以當日 Basketball-Reference 名單為準）。
年齡皆為 2026-10-01 時年齡；身高體重由 Basketball-Reference 的呎吋／磅換算（cm/kg 四捨五入）。

## 資料來源

### 共通
- 各隊 2026-27 名單（球衣、位置、身高、體重、出生日、國籍）：Basketball-Reference 各隊 2027 頁
  - https://www.basketball-reference.com/teams/ATL/2027.html
  - https://www.basketball-reference.com/teams/BOS/2027.html
  - https://www.basketball-reference.com/teams/BRK/2027.html
- 2025-26 例行賽數據：Basketball-Reference 各隊 2026 頁（ATL、BOS 直接取自該頁 per-game 表；BKN 該頁因請求限流未讀到，改用 CraftedNBA / RealGM / StatMuse / Land of Basketball 交叉核對）
  - https://www.basketball-reference.com/teams/ATL/2026.html
  - https://www.basketball-reference.com/teams/BOS/2026.html
  - https://Craftednba.com/teams/brooklyn/2025-26
  - https://www.landofbasketball.com/stats_by_team/2025_2026_nets_rs.htm
- 薪資與合約年限：Basketball-Reference 各隊 payroll 頁（contracts）＋ Spotrac 經 SI 轉載
  - https://www.basketball-reference.com/contracts/BRK.html
  - https://www.basketball-reference.com/contracts/BOS.html
  - ATL：SI〈Updated Salary Cap/Roster Outlook For The Atlanta Hawks After Dorian Finney-Smith Trade〉https://www.si.com/nba/hawks/onsi/updated-salary-cap-roster-outlook-for-the-atlanta-hawks-after-dorian-finney-smith-trade-01m35j93d819
  - BOS：SI〈Celtics Roster, Financial Breakdown After Jaylen Brown Trade〉https://www.si.com/nba/celtics/onsi/celtics-roster-financial-breakdown-after-jaylen-brown-trade-mitchell-robinson-deal-01kwys0pqp2t ；另有 https://www.celticscrew.com/contracts 交叉核對
  - BKN：https://www.salaryswish.com/teams/nets（另有 HoopsJunkie / ClutchPoints 名單交叉核對）

### 關鍵交易查核
- Trae Young：2026-01-07（季中）由 ATL 交易至 WAS，換 CJ McCollum＋Corey Kispert；2026-27 不在 ATL。來源：https://www.espn.com（經 Fox News / ClutchPoints 轉載，見搜尋紀錄）。
- Kristaps Porzingis：2025 夏由 BOS 交易至 ATL；2026-02-05（季中）再由 ATL 交易至 GSW，換 Jonathan Kuminga＋Buddy Hield；2026-27 不在 ATL 也不在 BOS。來源：https://bleacherreport.com/articles/25223905-warriors-trade-kristaps-porzingis-hawks-get-jonathan-kuminga-buddy-hield-deadline
- Zaccharie Risacher：2026-07-19 由 ATL 交易至 DAL（三方交易換回 Luguentz Dort＋Ryan Nembhard）；2026-27 不在 ATL。來源：https://basketball.realgm.com/nba/teams/Atlanta-Hawks/1/offseason
- Jonathan Kuminga：ATL 於 2026-06 拒絕其 $24.3M 球隊選項，之後簽約 MIN；不在 ATL。Buddy Hield 季後交易至 CHA。來源同上。
- Jaylen Brown：2026-07-01 由 BOS 交易至 PHI，換 Paul George＋2 首輪＋2 次輪；2026-27 不在 BOS。來源：https://www.nbcsportsboston.com/nba/boston-celtics/updated-roster-depth-chart-contracts-jaylen-brown-trade/794057/
- Jayson Tatum：仍在 BOS。2025-26 僅出賽 16 場（阿基里斯腱傷後季末復出）。
- Julius Randle：2026-07-10 由 MIN 交易至 BKN。2025-26 數據為 MIN 時期（79 場）。
- 2026 選秀：ATL Kingston Flemings #8、Zuby Ejiofor #23、Henri Veesaar #52；BOS Chris Cenac Jr. #27、Dillon Mitchell #40；BKN Mikel Brown Jr. #6、Isaiah Evans #33（未在開季名單上，未收錄）、Tyler Bilodeau #43。

## 每隊人數
- ATL：18 人（15 名標準合約＋3 名雙向：RayJ Dennis、Jalen Wilson、Rafael Castro）
- BOS：17 人（14 名標準合約＋3 名雙向：Devin Carter、Dillon Mitchell、Amari Williams）
- BKN：18 人（15 名標準合約＋3 名雙向：Chaney Johnson、Grant Nelson、Tyler Bilodeau）
- 合計 53 人。三隊皆超過目標 15 人，因名單完整且皆已查證，故全數收錄。

## 查不到的欄位（JSON 填 null）
- `wingspanCm`：全部 53 人皆 null（未逐一查證臂展）。
- `hand`（慣用手）：全部 53 人皆 null（未逐一查證）。
- `nameZh`：全部 null（未翻譯）。
- `tsPct`：僅以下 11 人有來源數值，其餘 null（Basketball-Reference 球隊 per-game 表不含 TS%）：
  Randle .585、Paul George .570、Mitchell Robinson .676、Michael Porter Jr. .595、Noah Clowney .554、Egor Demin .561、Nolan Traore .479、Day'Ron Sharpe .638、Dorian Finney-Smith .452、Devin Carter .508、Mike Conley .517。
- 2025-26 數據全為 null 者（新秀／未出賽 NBA 例行賽）：
  ATL Flemings、Ejiofor、Veesaar、Rafael Castro；BOS Cenac Jr.、Dillon Mitchell（2024 年選秀，2025-26 在大學打球）；BKN Mikel Brown Jr.、Joshua Jefferson、Tyler Bilodeau。
  另 Moritz Wagner 2025-26 數據全 null：僅在一個 on/off 統計表看到他 2025-26 為 ORL 出賽 35 場，未取得完整場均數據，故不填。
- 雙向合約年薪 null 者：ATL Rafael Castro、BKN Chaney Johnson、Grant Nelson、Tyler Bilodeau（未查到個別雙向薪資；BOS 三名雙向皆為 $678,882，有 CelticsCrew 來源）。
- `yearsRemaining` null 者（合約剩餘年限未確認）：ATL Finney-Smith、Gueye、Veesaar；BOS Jordan Walsh；BKN Moritz Wagner、Josh Minott。
- 球衣號碼 null 者：ATL Gueye、Veesaar、Wilson、Castro；BOS Amari Williams；BKN Tyler Bilodeau（BRef 2027 名單未列號碼）。
- RayJ Dennis 的 `ftPct` 為 null：2025-26 僅 3 場且無罰球出手。

## 不確定的名單變動／數據備註（未寫進 JSON 或需留意）
- 季中轉隊球員的 2025-26 數據採用「該隊時期」場均（Basketball-Reference 球隊頁），非全季合計：ATL McCollum（41 場）、Kispert（39 場）、Landale（23 場）；BKN Josh Minott（16 場，BKN 時期；另有 MIN 時期未合併）。Keon Ellis 則採用全季合計（SAC 43 場＋CLE 29 場＝72 場，RealGM All Teams 行）。
- Dorian Finney-Smith 2025-26 在 HOU（非 LAL）：37 場，3.3 分；2026-09 經 CHA 交易至 ATL。
- Devin Carter 2025-26 在 SAC（38 場）；2026-06-30 交易至 ATL，2026-09 被 ATL 釋出，之後以雙向合約加入 BOS。
- Jayson Tatum 2025-26 僅 16 場，數據樣本極小。
- 薪資數字歧異（JSON 採用第一個來源，另一數字列於此）：
  - ATL Okongwu：SI $16,100,000；另有來源 $16,120,000。
  - ATL Dort：SI $17,722,222；另有來源 $18.2M（應為四捨五入／不同口徑）。
  - ATL Landale：SI／Hoopshype $14,000,000；另有來源 $14,100,000。
  - BOS Paul George：Spotrac／BRef 基本薪 $54,126,380；NBC Sports Boston 稱含 15% 交易補償金後約 $57.7M。JSON 用 $54,126,380。
  - BOS Queta：2026-27 薪資僅 $2,667,944（部分保障），4 年 $56M 延長合約自 2027-28 起算；`yearsRemaining` 填 5（含延長合約）。
  - BKN Michael Porter Jr.：2026-27 薪資 $40,806,150，但僅 $12,000,000 受保障（部分保障），JSON `guaranteed` 填 true 並在此註明。
  - BKN Noah Clowney 體重：BRef 2027 頁為 210 磅（JSON 用 95kg），RealGM 列 240 磅，兩來源不一致。
  - BKN Ben Saraf 國籍：BRef 出生地代碼為 ZA（南非），一般報導列為以色列籍；JSON 國籍填 ZAF（依 BRef 出生地），請視需要改為 ISR。
  - BKN Joshua Jefferson 選秀順位：RealGM 列 2026 年首輪第 28 順位，但 BKN 2026 選秀官方紀錄僅 3 人（Brown #6、Evans #33、Bilodeau #43），未見 Jefferson；JSON `draftPick` 填 null、`draftYear` 填 2026。
  - BOS Jordan Walsh 合約年限：NBC 稱 2026-27 後到期（剩 1 年），SI 則列球隊選項至 2029、2030 到期；兩說衝突，JSON 填 null。
  - BKN Isaiah Evans（2026 #33）未出現在 BRef 開季名單上，未收錄；若後續簽約需補。
- BOS Dalano Banton 曾在 2026-07 的薪資清單上（$2.8M 非保障），但不在 2026-12-07 的 BRef 名單上，未收錄。
- ATL Keshon Gilbert、Isaac McKneely 等訓練營球員未進開季名單，未收錄。
- `secondaryPositions` 全部填 []（未逐一查證副位置，不編造）。
- `yearsInTeam` 為「含 2026-27 在內的效力季數」（如 Tatum 第 10 季、Sharpe 第 6 季）。
