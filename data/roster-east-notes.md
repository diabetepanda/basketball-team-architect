# 東區名單查核筆記（2026-27 賽季）

合併檔：`roster-east-raw.json`（228 人，15 隊）。本檔由 5 組分工筆記合併而成，各組原始檔為 `east-part1-notes.md` ~ `east-part5-notes.md`。

## 總覽

| 隊 | 人數 | 備註 |
|---|---|---|
| ATL 老鷹 | 18 | 15 標準＋3 雙向 |
| BOS 塞爾提克 | 17 | 14 標準＋3 雙向 |
| BKN 籃網 | 18 | 15 標準＋3 雙向 |
| CHA 黃蜂 | 15 | 標準合約滿編 |
| CHI 公牛 | 14 | 缺 1（標準合約僅 14 人） |
| CLE 騎士 | 14 | 缺 1（標準合約僅 14 人） |
| DET 活塞 | 15 | 標準合約 15 人 |
| IND 溜馬 | 15 | 14 標準＋1 雙向（Kobe Brown） |
| MIA 熱火 | 15 | 14 標準＋1 雙向（Keshad Johnson） |
| MIL 公鹿 | 15 | 標準合約 15 人 |
| NYK 尼克 | 15 | 14 標準＋1 雙向（Dalton Knecht） |
| ORL 魔術 | 15 | 標準合約 15 人 |
| PHI 76人 | 14 | 缺 1（標準合約僅 14 人） |
| TOR 暴龍 | 14 | 缺 1（標準合約僅 14 人） |
| WAS 巫師 | 14 | 缺 1（標準合約僅 14 人） |
| **合計** | **228** | |

注意：part1（ATL/BOS/BKN）把雙向合約球員也寫進 JSON，導致該 3 隊超過 15 人；part3/part4 各含 1 名雙向球員。匯入主程式時若只要 15 人標準名單，需再過濾雙向球員（年薪為 null 的 7 人皆為雙向：Rafael Castro、Chaney Johnson、Grant Nelson、Tyler Bilodeau、Kobe Brown、Keshad Johnson、Dalton Knecht）。

## 抽查核實（合併者執行，2026-12-07）

以下三筆最重磅的 2026 休賽期交易，經 browser.search 以 Reuters / ESPN / USA Today / AP 報導交叉確認屬實，非編造：

- Giannis Antetokounmpo＋Bobby Portis → 熱火（2026-07-06 正式生效），公鹿換回 Tyler Herro、Kel'el Ware、Jaime Jaquez Jr.、Kasparas Jakucionis、2026 #13 籤（Nate Ament）＋2031/2033 首輪＋2030 換籤權＋2033 次輪。來源：https://www.reuters.com/sports/giannis-antetokounmpo-trade-heat-becomes-official--flm-2026-07-06/
- Jaylen Brown → 76人（2026-07-01），塞爾提克換回 Paul George＋2028 首輪（可轉換籤權）＋2031 無保護首輪＋2 個次輪。來源：https://www.nbcsportsphiladelphia.com/nba/philadelphia-76ers/sixers-trade-jaylen-brown-send-paul-george-and-picks-celtics-in-massive-trade/740307/
- LeBron James → 76人，2 年約 $8M 老將底薪、第二年球員選項（2026-27 年薪 $3,876,529）。來源：https://www.espn.ph/nba/story/_/id/49227450/lebron-james-signs-philadelphia-76ers-grades-reaction-lakers-contract

其餘各組回報的大交易（Trae Young→巫師、Kawhi Leonard→暴龍、James Harden→騎士、LaMelo Ball→灰狼、Damian Lillard 被裁後未在任何一隊等）未逐一再查，詳見各組筆記與其來源連結；主程式匯入前建議再抽查。

## 全區共通的查不到／未填欄位

- `wingspanCm`、`hand`（慣用手）、`nameZh`：全部 228 人皆為 null，未查到可靠數據，不編造。
- `tsPct`：部分為公式換算值（由 BRef 場均投籃數推算，與官方可能差 ±0.001），各組筆記有註明哪些人是直接來源、哪些是換算。
- 無 2025-26 NBA 出賽紀錄者共 26 人（2026 新秀、雙向球員、海外回歸者等），`stats2025_26` 全為 null。
- 年薪為 null 者 7 人，皆為雙向合約球員。
- 老將底薪有「實際年薪」與「薪資帽計入額」兩種口徑，各組採用值不一致（見各組筆記第 2、3、4 組），匯入時若以薪資帽計算為準，需統一口徑。
- 季中轉隊球員的 2025-26 數據口徑不統一：有的用全季合計（TOT 線），有的用新東家時期場均，見各組筆記。

---

---

## Part 1 原始筆記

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


---

## Part 2 原始筆記

# east-part2 來源與不確定項筆記（查核日：2026-12-07）

## 人數
- CHA：15 人（標準合約滿編）
- CHI：14 人，缺 1 人（標準合約只有 14 人，見下）
- CLE：14 人，缺 1 人（標準合約只有 14 人，見下）
- 總計：43 人

## 資料來源（每隊至少一個已查證來源）
- 名單／身高體重／生日／球衣：Basketball-Reference 2026-27 各隊頁、Wikipedia 2026-27 各隊賽季頁、RealGM 2026-27 名單、SI 賽季指南。
  - https://www.basketball-reference.com/teams/CHO/2027.html
  - https://www.basketball-reference.com/teams/CHI/2027.html
  - https://www.basketball-reference.com/teams/CLE/2027.html
  - https://en.wikipedia.org/wiki/2026%E2%80%9327_Charlotte_Hornets_season
  - https://en.wikipedia.org/wiki/2026%E2%80%9327_Chicago_Bulls_season
  - https://en.wikipedia.org/wiki/2026%E2%80%9327_Cleveland_Cavaliers_season
  - https://basketball.realgm.com/nba/teams/Charlotte-Hornets-1988/31/rosters
  - https://basketball.realgm.com/nba/teams/Chicago-Bulls/4/Rosters/Current/2027
  - https://basketball.realgm.com/nba/teams/Cleveland-Cavaliers/5/Rosters/Current/2027
- 2025-26 數據：Land of Basketball 各隊 2025-26 球員數據頁（與 Basketball-Reference／StatMuse／CBS 交叉核對過主要球員），例如：
  - https://www.landofbasketball.com/stats_by_team/2025_2026_hornets_rs.htm
  - https://www.landofbasketball.com/stats_by_team/2025_2026_bulls_rs.htm
  - https://www.landofbasketball.com/stats_by_team/2025_2026_cavaliers_rs.htm
  - https://www.landofbasketball.com/stats_by_team/2025_2026_timberwolves_rs.htm （Naz Reid、Leonard Miller 前半季）
  - https://www.landofbasketball.com/stats_by_team/2025_2026_suns_rs.htm （Grayson Allen、Royce O'Neale）
  - https://www.landofbasketball.com/stats_by_team/2025_2026_kings_rs.htm （Dennis Schröder 前半季）
  - https://www.landofbasketball.com/stats_by_team/2025_2026_clippers_rs.htm （James Harden 前半季）
  - https://www.landofbasketball.com/stats_by_team/2025_2026_nets_rs.htm （Nic Claxton）
  - https://www.landofbasketball.com/stats_by_team/2025_2026_warriors_rs.htm （Buddy Hield）
  - https://www.landofbasketball.com/stats_by_team/2025_2026_heat_rs.htm （Norman Powell）
  - https://www.landofbasketball.com/stats_by_team/2025_2026_nuggets_rs.htm （Peyton Watson）
- 薪資／合約：Basketball-Reference 各隊 payroll 頁、Spotrac（經由 SI／nbasalaries／Legion Report／AskScores／cavsdatabase 轉載核對）、Hoops Rumors。
  - https://www.basketball-reference.com/contracts/CHI.html （Giddey $25M、Claxton $23,147,727、Powell $21.5M 等；BRef 開頁一度 429，數字以後續搜尋結果交叉核對）
  - https://www.spotrac.com/nba/cleveland-cavaliers/yearly
  - https://nbasalaries.com/teams/charlotte-hornets/ 、https://nbasalaries.com/teams/chicago-bulls/
  - https://legionreport.com/hornets-payroll/
  - https://www.si.com/nba/bulls/onsi/chicago-bulls-roster-every-player-s-salary-cap-sheet-future-flexibility-more-6
  - https://www.cavsdatabase.com/vs/orlando-magic （騎士 cap sheet）
  - https://www.askscores.com/nba/team/cleveland-cavaliers/payroll
  - https://www.hoopsrumors.com/2026/11/bulls-waive-orlando-robinson.html 、https://www.hoopsrumors.com/2026/11/bulls-to-sign-orlando-robinson.html

## 計算方式（非直接來源數字，已在 JSON 內標註來源邏輯）
- `yearsInTeam`：含 2026-27 賽季在內、為該隊出賽過的賽季數（例如 Mitchell 2022-23 起算＝5）。
- `age`：2026-10-01 時年齡，依出生日推算。
- 季中轉隊球員的 2025-26 數據為兩隊加權合併（以四捨五入後的場均數推算總數再平均，末位小數可能與 Basketball-Reference 官方合計差 ±0.01）：
  - Coby White：公牛 29 場＋黃蜂 21 場＝50 場。
  - Dennis Schröder：國王 40 場＋騎士 30 場＝70 場。
  - James Harden：快艇 44 場＋騎士 26 場＝70 場。
  - Leonard Miller：灰狼 19 場＋公牛 27 場＝46 場。
- `tsPct`：除 Miller（.574）、Knueppel（.633）、Giddey（.562）、Buzelis（.586）、Mitchell（.613）、Mobley（.596）、Collins（.666）為 StatMuse／BRef 直接數值外，其餘皆以公式 PTS／(2×(FGA＋0.44×FTA)) 由已查證的場均投籃數推算，取 3 位小數；無 2025-26 NBA 數據者為 null。Essengue 2 場得 0 分，TS 記 0.0。
- `hand`：除 Harden 為左手（L）外皆記 R；未逐人查證，僅依一般認知填寫。
- 身高體重以 Basketball-Reference／Wikipedia 2026-27 名單為主；少數球員各來源差 1 吋或數磅（見下）。

## 查不到的欄位（皆記 null，未編造）
- 全部 43 人的 `wingspanCm`（臂展）：未系統性查證。
- 全部 43 人的 `nameZh`：未翻譯。
- 無 2025-26 NBA 出賽紀錄者的整組 `stats2025_26`：Steinbach、Christian Anderson（2026 新秀）、Caleb Wilson、Dailyn Swain（2026 新秀）、Meleek Thomas（2026 落選新秀）、Khalifa Diop（2022 選秀，2025-26 在海外）、Mario Hezonja（2025-26 在歐洲打球，睽違 NBA 多年回歸）。
- 落選球員的 `draftYear`／`draftPick`：Naz Reid、Royce O'Neale、Nae'Qwan Tomlin、Craig Porter Jr.、Meleek Thomas（皆 undrafted）。
- Noa Essengue 的 `ftPct`：2025-26 僅 2 場、無罰球出手，記 null。

## 不確定的名單變動（未寫進 JSON 者）
- **CHI 缺第 15 人**：Orlando Robinson 2026-11-13 簽非保障底薪補滿 15 人，但 2026-11-23 即被裁（未曾為公牛出賽），之後公牛只剩 14 名標準合約；未再查到 12 月初有新簽約，故 CHI 只列 14 人。
- **CLE 缺第 15 人**：騎士標準合約 14 人；2026 選秀第 29 順位 Alex Karaban 未出現在 12 月名單上（未確認是否簽約／留隊），未列入。
- **雙向合約（皆未列入 JSON）**：CHA—Michael Ajayi、Kylan Boswell、PJ Hall；CHI—Tobe Awaka、Jordan Hawkins、Jaylin Sellers；CLE—Norchad Omier、Zack Austin、Ernest Udeh Jr.。
- **Rob Dillingham**：2025-26 先後效力灰狼、公牛，2026 休賽期到黃蜂後 9 月被裁（黃蜂死錢名單上有他），目前不在任何一隊名單上，未列入。
- **騎士離隊者**：Darius Garland、Max Strus、De'Andre Hunter、Lonzo Ball 等 2025-26 騎士球員已不在 2026-27 名單（Garland、Strus、Schröder 為 Harden 交易包裹）；**黃蜂離隊者**：LaMelo Ball（2026-07-10 交易至灰狼）、Miles Bridges（2026-07-13 交易至太陽）。

## 薪資／合約不確定項
- **James Harden 年薪有衝突**：BRef／Spotrac／AskScores 皆為 $42,317,307（1 年，球員選項年），已採用；但 cavsdatabase 的騎士 cap sheet 列 Harden 為 $30,647,619、總薪資 $209.0M，若以後者為準騎士總薪資會低約 $11.7M。原因未明（可能為重簽／網站錯誤），待父代理人決定是否複查。
- **Donovan Mitchell 剩餘年限**：Spotrac 舊表顯示 2027-28 為 $53,817,156 球員選項；但 2026-07-09 他簽了 4 年 $273M 延長合約，AskScores／BRef 7 月 30 日存檔顯示 2027-28 起約 $60.9M，2030-31 為球員選項。故 JSON 記 yearsRemaining 5、playerOption true；2027-28 之後各年精確數字未寫入（不在本任務欄位內）。
- **騎士 Hezonja／Diop 年薪為「排除法」歸屬**：cavsdatabase 騎士 cap sheet 有兩行 $2,449,421（其一為 Bryant，已另有 AskScores 佐證）與兩行 $1,357,763（其一為 Thomas，已有 AskScores 佐證），剩餘各一行分別歸給 Hezonja（$2,449,421）與 Diop（$1,357,763），未見直接點名來源；若複查發現歸屬相反，兩人年薪需對調。
- **Peyton Watson 年薪 $20,465,116、剩 4 年**：僅見於 cavsdatabase（球迷 cap 站），未見 BRef／Spotrac 直接佐證。
- **Brandon Miller 延長合約**：nbasalaries 顯示簽到 2031-32（記 6 年），但「OPT」為球員或球隊選項未查明，JSON 兩種選項皆記 false。
- **Dailyn Swain 球隊選項**：SI 薪資表上其 2027-28 之後年份未標星號（與 Wilson 等新秀不同），故 teamOption 記 false；新秀合約常理應有球隊選項，此處存疑。
- **Jalen Smith 年薪**：BRef $9,428,571 vs SI $9,428,471（差 $100），採用 BRef。
- **Coby White 年薪 $26,811,593、簽到 2028-29**：採用 nbasalaries／Legion Report／NC Sports Network 一致數字；其新合約細節（是否含選項）未查到，選項皆記 false。
- **Leonard Miller 保證狀態**：BRef 註明 2026-27 薪資非保障，guaranteed 記 false；其餘球員皆記 true（未逐人查證非保障條款）。

## 身高體重來源出入（JSON 採用的值，括號為另一來源）
- Coby White：採 6-5／210 磅（SI）；BRef 2026-27 名單列 6-4／195 磅，RealGM 列 6-5／206 磅。
- Christian Anderson Jr.：採 6-1／165 磅（Wikipedia／SI）；BRef 列 6-3／180 磅。
- Hannes Steinbach：採 6-10／248 磅（Wikipedia／SI）；BRef 列 6-11／248 磅。
- Naz Reid：採 6-9／264 磅（Wikipedia／SI）；ClutchPoints 列 241 磅。
- Josh Giddey：採 BRef 6-7／214 磅；Wikipedia 列 6-8。
- Buddy Hield：採 BRef 6-4／220 磅；Wikipedia 列 6-5。
- Isaac Okoro：採 BRef 6-4／225 磅；Wikipedia 列 6-6。
- Jalen Smith：採 BRef 6-8／244 磅；Wikipedia 列 6-9。
- Matas Buzelis：採 BRef 6-8／196 磅；RealGM／Wikipedia 列 6-9。
- Noa Essengue：採 BRef 6-8／194 磅；Wikipedia 列 6-9。
- Royce O'Neale 背號為 00、Naz Reid 為 0：JSON jersey 皆記 0（數字欄位無法區分 0 與 00）。
- Craig Porter Jr. 的 2026-27 年為球隊選項年（nbacaptracker 標 Club Option），teamOption 記 true。


---

## Part 3 原始筆記

# East Part 3 — DET / IND / MIA 資料來源與不確定項（2026-12-07 查核）

## 通用說明
- stats2025_26 為 2025-26 例行賽全季合計（季中換隊者用 TOT 全季線，非單一球隊片段），除非另註。
- TS% 來源：StatMuse / Basketball-Reference splits 直接給出的用原值；其餘用公式 PTS / (2 × (FGA + 0.44 × FTA)) 由 BRef 每場 FGA/FTA 計算。
- salary2026_27 為球員實際年薪（美元）；老將底薪球員括號註明球隊實際 cap hit（聯盟補助差額）。
- wingspanCm 全數為 null（無可靠來源）；hand 全為 "R"（這 45 人中無已知左撇子）；nameZh 全為 null（不亂翻）。
- yearsInTeam = 截至 2025-26 賽季結束（含部分賽季）在該隊效力過的賽季數。
- 查核日期：2026-12-07。期間 browser.open 遇 429 限流，後續以 browser.search 查證為主。

## DET — Detroit Pistons（15 人，標準合約 15 人全數收錄）

### 來源
- Basketball-Reference 2026-27 名單與 2025-26 數據：basketball-reference.com/teams/DET/2027.html、/teams/DET/2026.html
- Basketball-Reference 合約：basketball-reference.com/contracts/DET.html
- Wikipedia 2026–27 Detroit Pistons season：en.wikipedia.org/wiki/2026–27_Detroit_Pistons_season
- RealGM 名單：basketball.realgm.com/nba/teams/Detroit-Pistons/8/rosters
- Hoops Rumors 2026 休賽期檢查（DET，2026 年 9 月）
- Spotrac / nbasalaries.com / ShamSports 薪資交叉比對；Land of Basketball、StatMuse 季中換隊者全季數據

### 查不到 / 以 null 處理的欄位
- Ebuka Okorie（2026 選秀 #17 新秀）：2025-26 無 NBA 數據，stats 全 null。
- Jalen Duren、Tolu Smith：2025-26 無三分出手，threePct null。
- 全隊 wingspanCm null（見通用說明）。

### 不確定的名單變動（未寫入 JSON）
- 雙向合約 3 人未收錄：Elijah Harkless #94 SG、Isaac Jones #13 PF、Ugonna Onyenso #34 C（Harkless 2025-26 在 UTA：26 場、6.8 分）。
- Karim López（2026 選秀 #21）：選秀夜權利被交易至 MEM，換回 Okorie 的權利（#17）+ 選秀權；不在 DET 名單，未收錄。
- Gary Harris：出現在 HoopsMatic 的 DET 薪資表（$3,815,861），但 BRef / Wikipedia / Sportradar 名單皆無此人，未收錄（疑似資料錯誤，與 Taurean Prince 同額薪資混淆）。
- 已離隊未收錄：Tobias Harris、Jaden Ivey、Isaiah Stewart（交易至 MEM）、Marcus Sasser、Caris LeVert。
- Onyenso 出生日期衝突：BRef 2003-09-25、Wikipedia 2004-09-25（年齡 22 vs 23）；RealGM 顯示 22 歲，JSON 未收錄此人故無影響，僅記錄。
- Paul Reed 出生日期：BRef 1999-06-14、Wikipedia 1999-06-26；年齡皆 27 歲，無影響。
- Chaz Lanier 身高：BRef 2026 頁 6-3、2027 名單 6-4，採用 193cm。

### 薪資／合約不確定項
- Kevin Huerter：BRef 底薪 $8,333,333（3 年 $27M，2028-29 球隊選項），但 ShamSports / nbasalaries 的 cap hit 為 $9,507,042（含舊合約 stretch provision 的攤提）。JSON 採 BRef 底薪 $8,333,333。
- John Collins：3 年 $51M，但僅 2026-27 的 $17M 有保障，後兩年非保障；JSON guaranteed=true 僅指本季。
- Duncan Robinson：2026-27 $15,992,957 僅 $2M 有保障，2027-28 $15,151,222 全非保障；JSON guaranteed=false。
- Taurean Prince：2026-27 為球員選項，已於 2026-06-29 執行，故 playerOption=false；JSON yearsRemaining=1。
- Tolu Smith：2026-27 為已執行的球隊選項年，teamOption=false。
- Chaz Lanier：2027-28 $2,525,901 非保障、2028-29 $2,735,698 球隊選項。
- Ausar Thompson：2026-27 為新秀合約最後一年 $11,117,925；5 年 $155M 延長合約自 2027-28 起（$26,724,138），故 yearsRemaining=6。
- Jalen Duren：5 年 $200M 延長合約 2026-10-02 簽署，2026-27 $40,160,643，yearsRemaining=5。
- Kevin Huerter 2025-26 數據為全季合計（CHI 44 場 + DET 25 場），非僅 DET 片段。

## IND — Indiana Pacers（15 人：標準合約 14 人 + 雙向 Kobe Brown）

### 來源
- Basketball-Reference 2025-26 數據：basketball-reference.com/teams/IND/2026.html；2026-27 名單：/teams/IND/2027.html
- ESPN Pacers 2026-27 賽季預覽：espn.ph/nba/story/_/id/49880687/indiana-pacers-2026-27-season-preview-stats-roster-tyrese-haliburton
- SI Pacers 2026-27 薪資表：si.com/nba/pacers/onsi/breaking-down-the-indiana-pacers-cap-sheet-for-the-2026-27-season-01kzgj5z4r9d
- SI 簽約報導（Nance Jr. / Brown 簽約、Potter 被裁）：si.com/nba/pacers/onsi/pacers-make-nance-jr-and-brown-signings-official-waive-potter-01kx4af9n4va
- Hoops Rumors 2026 休賽期檢查（IND，2026 年 9 月）；nbacaptracker.com/teams/indiana-pacers；nbasalaries.com；ShamSports
- Bennedict Mathurin 交易：en.wikipedia.org/wiki/Bennedict_Mathurin；indystar.com（2026-08-26）

### Haliburton 傷勢與 2026-27 狀態
- 2025 年總決賽第 7 戰右腳阿基里斯腱撕裂，缺席整個 2025-26 賽季（溜馬 19-63）。JSON stats2025_26 全 null、gp=0。
- 2026-27 開季已復出，報導稱無上場時間限制（傷後約 16 個月）。2026 年 11 月下旬有報導稱他打 4 場後因腿筋傷缺陣、預計 11 月 22 日回歸——此為開季後動態，未寫入 JSON，僅記錄於此。

### 查不到 / 以 null 處理的欄位
- Tyrese Haliburton：2025-26 整季缺陣，stats 全 null（gp=0）。
- Ivica Zubac、Kobe Brown：無三分出手紀錄，threePct null（Zubac 2025-26 全季 0 次三分出手）。
- 全隊 wingspanCm null（見通用說明）。

### 不確定的名單變動（未寫入 JSON）
- 雙向合約未收錄：Ethan Thompson #55 SG（2025-26 雙向延續）、Braden Smith #3 PG（2026 選秀 #38，雙向合約）。
- Jalen Slawson #18 SF：2025-26 在 IND 出賽 13 場，但 Hoops Rumors 指出 IND 僅 14 張標準合約 + 3 張雙向（Smith、E. Thompson、K. Brown），Slawson 不在 2026-27 名單內；狀態未確認，未收錄。
- Bennedict Mathurin：2026-02-05 與 Isaiah Jackson + 2 首輪 + 1 次輪交易至 LAC 換 Zubac + Kobe Brown；2026 年 9 月與紐奧良鵜鶘簽 2 年約 $16M。已離隊，未收錄。
- Kam Jones：交易換回選秀權（用於選 Braden Smith #38）；Micah Potter：2026-07-09 被裁。皆未收錄。

### 薪資／合約不確定項
- Pascal Siakam：nbacaptracker 標示 2027-28（$52,298,736）為球員選項，SI 薪資表未提及選項；JSON playerOption=true，標示為「僅 nbacaptracker 來源、未經第二來源確認」。
- Tyrese Haliburton：nbacaptracker 標示 2028-29 為球隊選項，同樣未經第二來源確認；JSON teamOption=false，僅記錄此說法。
- Jarace Walker（$8,478,541）、Ben Sheppard（$5,031,668）：2026-27 為已執行的新秀合約第 4 年球隊選項年，季後成為受限自由球員；JSON teamOption=false、yearsRemaining=1。
- Quenton Jackson：$2,584,539，BRef 標示非保障；JSON guaranteed=false，yearsRemaining=2（2027-28 $2,934,742）。
- Larry Nance Jr.：實際年薪 $3,876,529（老將底薪），球隊 cap hit $2,449,421（聯盟補助差額）；JSON 採實際年薪。
- Jay Huff：2027-28 $3,005,085 全非保障；JSON guaranteed=true 僅指 2026-27。
- T.J. McConnell：2027-28 $11.8M 僅 $5M 部分保障、2028-29 $11.8M 全非保障；JSON guaranteed=true 僅指 2026-27。
- Ivica Zubac：2026-27 薪資 $20,342,140 為 cap hit，底薪 $19,550,160；JSON 採 cap hit 數字（與 SI 薪資表一致）。
- Kobe Brown：2026-07-10 重簽雙向合約（約 $675K，SI 報導），JSON salary2026_27=null（雙向合約不計入標準薪資），yearsRemaining=1。2025-26 數據為全季合計（LAC 34 場 + IND 27 場）。
- Ivica Zubac 2025-26 數據為全季合計（LAC 43 場 + IND 5 場），非僅 IND 的 5 場片段。

## MIA — Miami Heat（15 人：標準合約 14 人 + 雙向 Keshad Johnson）

### 來源
- Basketball-Reference 2026-27 名單與合約：basketball-reference.com/teams/MIA/2027.html、basketball-reference.com/contracts/MIA.html
- Basketball-Reference 2025-26 數據（MIA 頁無每場數據表，改用 StatMuse / Land of Basketball / CBS / StatsCrew）
- Wikipedia 2026–27 Miami Heat season：en.wikipedia.org/wiki/2026–27_Miami_Heat_season
- RealGM 名單：basketball.realgm.com/nba/teams/Miami-Heat/15/Rosters/Regular/
- Hoops Rumors 2026 休賽期檢查（MIA，2026 年 9 月）；nbasalaries.com/teams/miami-heat/；ClutchPoints 名單頁（球衣號碼有誤，僅供薪資參考）
- Giannis 交易（2026-07-06）與 Klay Thompson 簽約（2026 年 8 月）：多家報導交叉確認

### 查不到 / 以 null 處理的欄位
- Ryan Conwell（2026 選秀 #37 新秀）、Tre Donaldson（未收錄）：2025-26 無 NBA 數據，stats 全 null（Conwell 已收錄，Donaldson 未收錄）。
- Bobby Portis：未取得 2025-26 每場 FGA/FTA，tsPct=null（其餘數據齊全）。
- 全隊 wingspanCm null（見通用說明）。

### 不確定的名單變動（未寫入 JSON）
- 雙向合約未收錄：Tre Donaldson #24 PG、Vladislav Goldin #50 C（Goldin 2025-26 在 MIA 出賽 9 場，場均 0.8 分）。
- Jahmir Young：出現在 BRef 2026-27 MIA 名單，但不在 Sportradar 17 人名單內，狀態不確定，未收錄。
- Nate Ament（2026 選秀 #13）與 Otega Oweh（#41）：為 MIA 選秀權，但不在 2026-27 名單內（Ament 的選秀權在 Giannis 交易中已送至 MIL）；未收錄。
- 已離隊未收錄：Tyler Herro、Norman Powell、Kel'el Ware、Jaime Jaquez Jr.、Kasparas Jakučionis（皆在 Giannis 交易中送至 MIL）。
- Klay Thompson 2025-26 出賽數：StatMuse / fantasydata 為 69 場（21.7 分鐘、11.7 分），ESPN 賽季領袖頁曾顯示 64 場（應為季中快照）；JSON 採 69 場。

### 薪資／合約不確定項
- Bam Adebayo：Spotrac / nbasalaries 為 $49,488,300，BRef 合約頁為 $49,800,000；JSON 採 $49,488,300（兩來源一致）。2028-29 為球員選項，playerOption=true。
- Nick Richards：2026-08-27 簽 1 年老將底薪，實際年薪 $3,066,143（nbasalaries / Fanspo / interestingfootball 一致），BRef 薪資表列 $2,449,421 為 cap hit；JSON 採 $3,066,143。合約非保障（開幕戰留在名單即轉全保障），JSON guaranteed=false。
- Nick Richards 2025-26 數據為全季合計（PHX 28 場 + CHI 20 場；2026-02-06 自 PHX 交易至 CHI，2026 年 8 月以自由球員身分簽 MIA）。
- Pelle Larsson：2026-09-22 簽 4 年 $60M 延長合約（自 2027-28 起：$13,392,857 / $14,464,286 / $15,535,714 / $16,607,143），2030-31 為共同選項（mutual option，球員+球隊）；2026-27 $2,296,271 為已執行的球隊選項年。JSON yearsRemaining=5、playerOption=true、teamOption=true。
- Andrew Wiggins：2026 年休賽期簽 2 年 $33,830,356 延長合約（自 2027-28 起，第 2 年為球員選項）；JSON yearsRemaining=3、playerOption=true。
- Klay Thompson：2026 年 8 月與獨行俠談妥買斷後簽約 MIA，$7,660,317，2027-28 為球員選項；JSON yearsRemaining=2、playerOption=true。
- Myron Gardner：$2,150,917，僅 $500K 部分保障；JSON guaranteed=false、yearsRemaining=2。
- Ryan Conwell：2028-29 為球隊選項；JSON teamOption=true、yearsRemaining=3。
- Dru Smith：2027-28 $2,934,742 球隊選項；JSON teamOption=true。
- Giannis Antetokounmpo：2027-28 $62,786,682 球員選項；JSON playerOption=true、yearsRemaining=2。交易日期 2026-07-06（連同 Bobby Portis 自 MIL 來投）。
- Bobby Portis：2027-28 球員選項；JSON playerOption=true、yearsRemaining=2。
- Keshad Johnson：雙向合約，JSON salary2026_27=null、yearsRemaining=1。
- ClutchPoints MIA 名單球衣號碼有誤（如 Richards #13 與 Adebayo 重複、Klay #31），JSON 球衣號碼以 BRef / Wikipedia 為準。


---

## Part 4 原始筆記

# east-part4 備註（MIL / NYK / ORL，2026-27 賽季）

查核日期：2026-12-07。資料快照以當日可查到的最新名單為準。

## 人數

| 隊 | 人數 | 備註 |
|---|---|---|
| MIL Milwaukee Bucks | 15 | 標準合約 15 人全數列入；雙向合約 3 人未列（見下） |
| NYK New York Knicks | 15 | 標準合約 14 人＋雙向 Dalton Knecht 1 人（標準合約只有 14 人，補 1 名雙向湊 15） |
| ORL Orlando Magic | 15 | 標準合約 15 人全數列入；雙向合約 3 人未列（見下） |
| **合計** | **45** | 無缺人 |

## 來源連結

- 名單／身高體重／生日／位置（2026-27）：
  - https://www.basketball-reference.com/teams/MIL/2027.html
  - https://www.basketball-reference.com/teams/NYK/2027.html
  - https://www.basketball-reference.com/teams/ORL/2027.html
  - https://en.wikipedia.org/wiki/2026%E2%80%9327_Milwaukee_Bucks_season
  - https://en.wikipedia.org/wiki/2026%E2%80%9327_New_York_Knicks_season
  - https://en.wikipedia.org/wiki/2026%E2%80%9327_Orlando_Magic_season
  - https://basketball.realgm.com/nba/teams/Milwaukee-Bucks/16/Rosters/Regular/2027
  - https://basketball.realgm.com/nba/teams/Orlando-Magic/21/Rosters/Regular/2027
- 2025-26 例行賽數據（Basketball-Reference 各隊 2026 頁）：
  - https://www.basketball-reference.com/teams/MIL/2026.html
  - https://www.basketball-reference.com/teams/NYK/2026.html
  - https://www.basketball-reference.com/teams/ORL/2026.html
  - 轉隊球員 2025-26 數據另查：邁阿密熱火（Herro / Jaquez / Ware / Jakucionis，CraftedNBA、StatMuse）、底特律活塞（LeVert，StatMuse／BRef splits）、芝加哥公牛＋波士頓塞爾提克合計（Vucevic，BRef splits／StatMuse TOT 行）、費城 76ers（Drummond，BRef splits）、紐奧良鵜鶘＋尼克合計（Alvarado，BRef splits／landofbasketball TOT 行）、印第安納溜馬（Wiseman，StatMuse／Wikipedia，僅 4 場）、洛杉磯湖人（Knecht，BRef splits）
- 薪資／合約年限（以 Basketball-Reference 合約表為主，Spotrac／ClutchPoints／Yardbarker 交叉核對）：
  - http://www.basketball-reference.com/contracts/MIL.html
  - https://www.basketball-reference.com/contracts/ORL.html
  - https://www.basketball-reference.com/contracts/NYK.html（查詢時遇限流未直接開啟，改用下列來源交叉核對）
  - https://clutchpoints.com/nba/milwaukee-bucks/roster
  - https://clutchpoints.com/nba/new-york-knicks/roster
  - https://clutchpoints.com/nba/orlando-magic/roster
  - https://www.spotrac.com/nba/milwaukee-bucks/cash/（注意：此頁快照仍含 Giannis，交易前舊資料，僅作 Turner／Kuzma 等未交易球員的對照）
  - https://knicksxfactor.com/info/salaries/
  - https://legionreport.com/bucks-payroll/、https://legionreport.com/knicks-payroll/
  - https://www.yardbarker.com/nba/articles/2026_27_orlando_magic_roster_contracts_salaries_options_and_depth_chart/s1_17411_44147406
  - https://www.yardbarker.com/nba/articles/orlando_magics_updated_cap_sheet_after_signing_kevin_porter_jr/s1_17411_44623668
  - https://www.reedrosenbacher.com/cap-sheets/milwaukee-bucks（Markovic 合約細節）
- Giannis 交易：
  - https://www.reuters.com/sports/giannis-antetokounmpo-trade-heat-becomes-official--flm-2026-07-06/
  - https://www.jsonline.com/story/sports/nba/bucks/2026/07/06/giannis-antetokounmpo-milwaukee-bucks-trade-miami-heat-complete/90820446007/

## 重大名單變動（2026 休賽期，已查證）

- **Giannis Antetokounmpo 不在公鹿**：2026 年 7 月 6 日正式交易到邁阿密熱火，公鹿同時送走 Bobby Portis；換回 Tyler Herro、Jaime Jaquez Jr.、Kel'el Ware、Kasparas Jakucionis、2026 年第 13 順位選秀權（Nate Ament）、2030 首輪互換權、2031／2033 無保護首輪、2033 次輪。**JSON 內沒有 Giannis、沒有 Portis。**
- **Damian Lillard 不在任何一隊名單**：2025 年被公鹿裁掉並 stretch（跟腱傷勢），2026-27 公鹿帳上仍有 $22,516,603 死錢（dead money），不列入球員名單。
- **Myles Turner 在公鹿**（2025 年夏天從溜馬加盟，2025-26 已效力公鹿一季）。
- **Desmond Bane 在魔術**（2025 年夏天交易自灰熊，2025-26 已效力魔術一季）。
- **Nikola Vucevic 回魔術**：2025-26 季中由公牛交易到塞爾提克（48 場公牛＋16 場塞爾提克，合計 64 場），2026 夏天以底薪重返魔術。
- **Kevin Porter Jr. 由公鹿轉魔術**：2025-26 效力公鹿（38 場），2026 夏天以底薪加盟魔術。
- **尼克 2025-26 冠軍班底多數留隊**，但 Mitchell Robinson、Guerschon Yabusele、Ariel Hukporti、Jeremy Sochan、Kevin McCullar Jr.、Tosan Evbuomwan、Trey Jemison、Dillon Jones 已不在 2026-27 名單；新加入 Andre Drummond、James Wiseman、Jose Alvarado（季中交易自鵜鶘）、Dalton Knecht（雙向，湖人買斷／釋出後加入）。
- **公鹿 2025-26 舊將離隊**：除 Giannis／Portis／Lillard 外，Gary Harris、Taurean Prince、Cole Anthony、Cam Thomas、Amir Coffey、Andre Jackson Jr.、Thanasis／Alex Antetokounmpo、Mark Sears 等皆不在 2026-27 名單。
- **魔術 2025-26 舊將離隊**：Tyus Jones、Moritz Wagner、Jett Howard、Orlando Robinson 不在 2026-27 名單。

## 未列入 JSON 的球員（雙向合約／未確認者）

- MIL 雙向（3 人）：Pete Nance（PF）、Kam Jones（SG）、Cormac Ryan（SG）。
- NYK 雙向（未列入的 2 人）：Jaden Akins（SG）、Tyler Nickel（SF）；Dalton Knecht 雖也是雙向，但因標準合約僅 14 人，已列入湊滿 15 人，薪資填 null。
- ORL 雙向（3 人）：Colin Castleton（C）、Alex Morales（G）、Izaiyah Nelson（PF，2026 年第 51 順位新秀）。
- 尼克 2026 年選秀權 Cameron Carr（第 24 順位）、Bruce Thornton（第 31 順位）、Nick Martinelli（第 55 順位）未出現在開季名單上，未列入。

## 查不到／填 null 的欄位

- **wingspanCm**：全部球員皆 null（未逐一查證可靠臂展數據，不編造）。
- **hand（慣用手）**：全部球員皆 null（未逐一查證）。
- **nameZh**：全部 null（不亂翻中文譯名）。
- **stats2025_26 全 null**（新秀，無 NBA 例行賽數據）：MIL Brayden Burries、Nate Ament、Bogoljub Markovic。
- **contract.salary2026_27 = null**：NYK Dalton Knecht（雙向合約，無標準薪資）。
- **threePct = null**：MIL Jericho Sims（2025-26 三分 0 出手）、NYK James Wiseman（0 出手）。
- **draftPick = null**：落選秀 MIL AJ Green、ORL Jamal Cain、NYK Jose Alvarado（draftYear 填選秀年，順位 null）。

## 薪資／合約數字有出入之處（已選定一個版本，另一版本列於此）

- **MIL Kuzma**：Basketball-Reference、ClutchPoints、Spotrac 皆為 $20,345,152；nbasalaries.com 寫 $19,431,819。採用 $20,345,152。
- **MIL 全隊薪資合計**：本檔 15 人合計 $160,247,370；Legion Report／SalarySwish 寫 $160,392,370，相差 $145,000，未能定位是哪一位球員的差額，待覆核。
- **NYK Drummond／Clarkson／Wiseman**：ClutchPoints 列 $2,449,421，那是老將底薪的「薪資帽計入額」（聯盟補助差額後球隊帳面數字）；nbasalaries.com 列實際年薪 Drummond $3,876,529、Clarkson $3,876,529、Wiseman $3,066,143。本檔採用實際年薪；若匯入系統以薪資帽計入額為準，需改回 $2,449,421。本檔尼克合計 $223,869,115，比 BRef 球隊總額 $220,398,177 高出 $3,470,938，差額正好等於上述三人的實際薪資與帽計入額之差。
- **NYK Shamet**：ClutchPoints／Knicks X-Factor 為 $5,357,143；nbasalaries.com 為 $5,490,967。採用 $5,357,143。
- **NYK Diawara**：Knicks X-Factor 薪資表為 $2,232,143（4 年合計 $10,000,000，與各年數字吻合）；The Kot Show 寫 $2,622,139。採用 $2,232,143。
- **NYK Shamet 合約年限**：多來源確認 2026-27 後仍有 3 年（至 2029-30），但 2029-30 是否為球員選項說法不一；本檔 yearsRemaining=4、playerOption=false，並標示未確認。
- **NYK Dadiet 合約**：RealGM 寫 UFA-2027（即 2026-27 為最後一年），但 armchairgm／BRef 薪資表顯示 2027-28 有 $5.4M 球隊選項；本檔 yearsRemaining=2、teamOption=true，待覆核。
- **ORL Banchero**：Basketball-Reference 為 $41,500,000；Yardbarker（引 Spotrac）為 $41,240,250。採用 $41,500,000。
- **ORL Isaac**：Basketball-Reference 薪資表列 $10,449,421，實為 $8,000,000 被裁舊約死錢＋新底薪 $2,449,421 之和；本檔 salary2026_27 填球員本人新約 $2,449,421。本檔魔術合計 $212,556,840，比 BRef 球隊總額 $220,556,840 少正好 $8,000,000（死錢部分）。
- **ORL da Silva 2027-28**：BRef 薪資表列 $6,138,466 且無選項標記，是否為球隊選項未確認；本檔 teamOption=false，待覆核。
- **ORL Bitadze 體重**：Wikipedia 名單 235 lb（107 kg），Basketball-Reference 2026-27 名單 250 lb；本檔用 107 kg。
- **ORL Anthony Black 體重**：Basketball-Reference 2026-27 名單 200 lb（91 kg），Wikipedia 212 lb；本檔用 91 kg。
- **ORL Vucevic 身高**：Wikipedia 名單 6-11（211 cm），Basketball-Reference 2026-27 名單寫 6-9；本檔用 211 cm。
- **MIL Turner 交易補充條款**：合約含 15% 交易補償金（trade kicker），noTrade 仍填 false（非不可交易條款），特此註明。
- **MIL Markovic 合約**：2027-28 部分保障（$1,147,185）、2028-29 無保障、2029-30 球隊選項；本檔 yearsRemaining=4、teamOption=true、guaranteed=true（僅指 2026-27 本季）。

## tsPct 說明

- Herro .602、Jaquez .570、Ware .616、Jakucionis .614、LeVert .518、Vucevic .574、Drummond .539、Alvarado .543、Wiseman .597、Knecht .568：取自 StatMuse／Basketball-Reference splits 的官方 TS%。
- 其餘球員的 tsPct 是用 BRef 場均 FGA／FTA／PTS 以公式 PTS ÷ (2 × (FGA + 0.44 × FTA)) 計算（四捨五入至小數 3 位），與官方以總數計算的結果可能有 ±0.001 誤差。
- 轉隊球員的 stats2025_26 採整季合計（TOT 行）：Alvarado 為鵜鶘 41 場＋尼克 28 場合計 69 場；Vucevic 為公牛 48 場＋塞爾提克 16 場合計 64 場；其餘轉隊球員當季只效力一隊。

## yearsInTeam 計算方式

含 2026-27 在內的效力季數（季中加盟亦計一季）。例如：MIL AJ Green 2022-23 起效力＝5 季；NYK Josh Hart 2023 年 2 月加盟＝5 季；ORL Wendell Carter Jr. 2021 年 3 月加盟＝7 季；ORL Jonathan Isaac 2017 年選秀加盟＝10 季。

## 其他不確定項

- 公鹿總教練為 Taylor Jenkins、尼克為 Mike Brown、魔術為 Sean Sweeney（皆為 2026-27 新任或續任，僅供參考，未寫入 JSON）。
- NYK 2026-27 標準合約僅 14 人（聯盟最少之一），第 15 個名額以雙向 Knecht 補齊；若匯入系統要求 15 人皆為標準合約，需另行決定是否改列 Jaden Akins 或 Tyler Nickel。
- 尼克 BRef 合約表在查核當日因限流（429）未能直接開啟，尼克薪資以 ClutchPoints、Knicks X-Factor、Legion Report、nbasalaries、armchairgm 多方交叉核對，但未逐項對上 BRef 合約表原文。


---

## Part 5 原始筆記

# east-part5 notes（PHI / TOR / WAS，2026-27 賽季）

查核日期：2026-12-07。資料來源以查核當日 Basketball-Reference（BRef）為主，StatMuse / RealGM / Spotrac 衍生站為輔。

## 人數

| 隊 | JSON 人數 | 標準合約人數（BRef 薪資表） | 缺額 |
|---|---|---|---|
| PHI 76ers | 14 | 14 | 缺 1（湊不到 15） |
| TOR Raptors | 14 | 14 | 缺 1（湊不到 15） |
| WAS Wizards | 14 | 14 | 缺 1（湊不到 15） |
| 合計 | **42** | — | — |

三隊的標準合約都只有 14 人，剩下的都是雙向合約（見「未寫入 JSON 的名單」），故每隊 14 人、非 15 人。未編造任何球員。

## 來源連結

### 名單（2026-27）
- PHI：https://www.basketball-reference.com/teams/PHI/2027.html ；https://en.wikipedia.org/wiki/2026%E2%80%9327_Philadelphia_76ers_season ；https://basketball.realgm.com/nba/teams/Philadelphia-Sixers/22/Rosters/Regular/2027
- TOR：https://www.basketball-reference.com/teams/TOR/2027.html ；https://en.wikipedia.org/wiki/2026%E2%80%9327_Toronto_Raptors_season ；https://basketball.realgm.com/nba/teams/Toronto-Raptors/28/Rosters/Current/
- WAS：https://www.basketball-reference.com/teams/WAS/2027.html ；https://en.wikipedia.org/wiki/2026%E2%80%9327_Washington_Wizards_season ；https://basketball.realgm.com/nba/teams/Washington-Wizards/30/Rosters/Regular/2027

### 2025-26 數據（Basketball-Reference 各隊頁）
- PHI：https://www.basketball-reference.com/teams/PHI/2026.html
- TOR：https://www.basketball-reference.com/teams/TOR/2026.html
- WAS：https://www.basketball-reference.com/teams/WAS/2026.html
- 轉隊球員舊東家頁：BOS（Jaylen Brown、Anfernee Simons）、LAL（LeBron James、Deandre Ayton）、CLE（Dean Wade）、NYK（Ariel Hukporti），皆為 https://www.basketball-reference.com/teams/{BOS,LAL,CLE,NYK}/2026.html
- 其餘轉隊球員 2025-26 全季數據以 StatMuse 查詢為準：Kawhi Leonard（LAC）、Anthony Davis（DAL）、Trae Young（ATL+WAS 合計）、Kyle Anderson（UTA+MEM+MIN 合計）、Trayce Jackson-Davis（GSW+TOR 合計）、Tre Mann（CHA）、Kentavious Caldwell-Pope（MEM）。

### 薪資／合約（2026-27）
- PHI：https://www.basketball-reference.com/contracts/PHI.html
- TOR：https://www.basketball-reference.com/contracts/TOR.html
- WAS：https://www.basketball-reference.com/contracts/WAS.html
- 選項細節輔以 RealGM 各隊名單頁（TO/PO/UFA 標示）與 Spotrac 衍生報導（nbasalaries.com、hoopsnightly.com、SI 暴龍合約文）交叉確認。

## 查不到的欄位（全隊統一填 null）

- `wingspanCm`：全部球員皆未查到可靠公開臂展數據 → null。
- `hand`（慣用手）：未逐一查證 → 全部 null（未憑印象填寫）。
- `nameZh`：全部 null（未亂翻）。
- 新秀 2025-26 數據：Labaron Philon Jr.（PHI）、Allen Graves（TOR）、Jaden Bradley（TOR）、AJ Dybantsa（WAS）2025-26 皆無 NBA 出賽，`stats2025_26` 全部欄位 null。
- 落選球員的選秀欄位：Dean Wade、Dominick Barlow、Justin Edwards、Jamison Battle、Justin Champagnie、Anthony Gill 為落選秀，`draftYear` / `draftPick` 為 null。
- `threePct` 為 null 者：Jakob Poeltl（2025-26 三分 0 出手）、Deandre Ayton（0 出手）。
- `tsPct` 計算方式：StatMuse 有直接給的 7 人（Leonard .629、Davis .551、Young .612、Anderson .573、Jackson-Davis .578、Mann .462、Caldwell-Pope .533）採用 StatMuse 數值；其餘球員由 BRef 場均 PTS / FGA / FTA 以公式 TS% = PTS / (2 × (FGA + 0.44 × FTA)) 換算、四捨五入至 3 位小數，非編造但為衍生值。2026-27 新秀 tsPct 為 null。

## 未寫入 JSON 的名單（雙向合約／未確認者）

依任務規則，雙向合約球員不寫進 JSON，列於此：

- PHI 雙向：Tacko Fall（C, #99）、Caleb Love（G, #8）、Rayan Rupert（G/F, #12）。另 BRef 薪資表上三人 2026-27 薪資欄為空白。
- TOR 雙向：Nate Bittle（C, #12）、Kevin McCullar Jr.（G, #11）、Malachi Smith（G, #18）。
- WAS 雙向／薪資空白：Felix Okpara（C, #34）、Reece Beekman（G, #26）、Jamir Watkins（G/F, #5）。另 Tristan Vukcevic（C, #00）在 BRef 薪資表上薪資欄空白、RealGM 標示 2027-28 球隊選項，合約狀態未確認，故未寫入 JSON。

## 主要不確定項

1. **76ers 薪資兩種版本**：BRef 薪資表 Embiid $58,100,000、Jaylen Brown $57,078,728；Spotrac 衍生站（nbasalaries / Liberty Ballers）為 Embiid $57,985,752、Brown $57,736,350（差額疑為激勵獎金是否計入）。JSON 採用 BRef 薪資表數字、整隊一致；若匯入系統以 Spotrac 為準，Embiid 與 Brown 兩筆需改。
2. **KCP 薪資**：BRef 薪資表 $2,449,421（老將底薪 cap hit）；FantasyData 報導稱其與 76ers 簽 1 年 $3.9M。JSON 用 BRef 數字，實際領薪可能為 $3.88M。
3. **KCP 球衣號碼**：BRef 2026-27 名單為 #1，ClutchPoints 寫 #3；JSON 用 BRef 的 #1。
4. **Philon 球衣**：BRef 記為 #00，JSON `jersey` 填 0（數字欄位無法區分 0 與 00）。
5. **LeBron James 的 no-trade**：JSON `noTrade` 填 false，但其過往合約曾有不可交易條款，2026 年 2 年老將底薪合約是否附帶未查到明文，標示不確定。
6. **Poeltl 的球員選項**：多家來源稱其 2026-27 年薪 $19.5M 本身就是球員選項（已執行），故 JSON `playerOption` 填 false；2029-30 年 $27.3M 為非全額保障（BRef 斜體，僅 $5M 保障），`guaranteed` 填 true 係指 2026-27 當季薪資。
7. **Jaden Bradley 合約**：BRef 顯示 2027-28、2028-29 為非全額保障（斜體），RealGM 標示 2029-30 球隊選項；JSON `teamOption` 填 true、`yearsRemaining` 填 4，細節未完全確認。
8. **Khris Middleton 合約**：BRef 2027-28、2028-29 為非全額保障（斜體），保證總額欄 $6,499,000；JSON `guaranteed` 填 true 係指 2026-27 當季，`yearsRemaining` 填 3。
9. **Trae Young / Anthony Davis 2025-26 數據**：Young 用 ATL+WAS 全季合計（15 場，17.9 分 8.0 助攻）；Davis 2025-26 只在 DAL 出賽 20 場、交易到 WAS 後未再出賽，故數據即 DAL 的 20 場（20.4 分 11.1 籃板）。
10. **Trayce Jackson-Davis 2025-26 數據**：用 GSW+TOR 全季合計（53 場，3.4 分 2.7 籃板），非僅 TOR 的 17 場。Kyle Anderson 同理用三隊合計（43 場）。
11. **76ers 離隊舊將未列入**：Paul George、Quentin Grimes、Kelly Oubre Jr.、Jared McCain、Andre Drummond 等 2025-26 的 76ers 球員已不在 2026-27 名單上，未寫入。暴龍方面 Brandon Ingram、Gradey Dick 已在 Kawhi 交易中離隊，未寫入；巫師方面 CJ McCollum、Corey Kispert、Cam Whitmore 等亦已離隊，未寫入。
12. **yearsInTeam 定義**：以「現階段效力（含 2026-27 在內）的連續賽季數」計。Poeltl 計 5（2022-23 回歸起算，不含 2016-18 首次效力）；Davis、Young 計 2（2025-26 季中交易加入＋2026-27）；Jackson-Davis 計 2（2025-26 季中加入＋2026-27）；Middleton 計 3（2024-25 季中加入起算）。
13. **巫師總教練異動**：2026-27 賽季中 Brian Keefe 在前 20 場後被解雇、Adam Caporn 代理，與球員資料無關，僅備註。
14. **身高／體重**：取自 BRef 2026-27 名單（英呎／磅換算：1 呎 = 30.48 cm、1 磅 = 0.454 kg，四捨五入至整數）。Edgecombe BRef 2025-26 頁為 6-4、2026-27 頁亦為 6-4，JSON 用 193 cm；部分來源寫 6-5，差 3 cm，未確認。
15. **Edgecombe 國籍**：BRef 出生地為巴哈馬（BS），RealGM 標示美國／巴哈馬雙重；JSON 填 "Bahamas"。

