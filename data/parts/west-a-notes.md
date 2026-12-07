# west-a 備註（DAL / DEN / GSW，2026-27 賽季）

查核日期：2026-12-07。資料來源以 Basketball-Reference（2025-26 數據、2026-27 薪資表）為主，輔以 RealGM（名單／選秀順位／球隊選項）、StatMuse／BRef splits（個別球員 2025-26 數據）。

## 來源連結

### 名單（2026-27）
- DAL：https://www.basketball-reference.com/teams/DAL/2027.html
- DAL：https://en.wikipedia.org/wiki/2026%E2%80%9327_Dallas_Mavericks_season
- DAL：https://basketball.realgm.com/nba/teams/Dallas-Mavericks/6/rosters
- DEN：https://www.basketball-reference.com/teams/DEN/2027.html
- DEN：https://en.wikipedia.org/wiki/2026%E2%80%9327_Denver_Nuggets_season
- DEN：https://basketball.realgm.com/nba/teams/Denver-Nuggets/7/Rosters/Regular/2020&
- GSW：https://www.basketball-reference.com/teams/GSW/2027.html
- GSW：https://en.wikipedia.org/wiki/2026%E2%80%9327_Golden_State_Warriors_season
- GSW：http://basketball.realgm.com/nba/teams/Golden-State-Warriors/9/Rosters

### 2025-26 數據
- DAL：https://www.basketball-reference.com/teams/DAL/2026.html（本頁擷取未含 per-game 表，DAL 個別球員數據改用 BRef splits／StatMuse／RealGM 逐人查證）
- DEN：https://www.basketball-reference.com/teams/DEN/2026.html（per-game 表）
- GSW：https://www.basketball-reference.com/teams/GSW/2026.html（per-game 表）
- 個別 splits 例：https://www.basketball-reference.com/players/f/flaggco01/splits/2026、https://www.basketball-reference.com/players/a/aldamsa01/splits/2026、https://www.basketball-reference.com/players/w/whitmca01/splits/2026、https://www.basketball-reference.com/players/b/baglema01/splits/2026

### 薪資／合約（2026-27）
- DAL：https://www.basketball-reference.com/contracts/DAL.html
- DEN：https://www.basketball-reference.com/contracts/DEN.html
- GSW：https://www.basketball-reference.com/contracts/GSW.html
- DAL 另參：https://dallassportsjournal.com/salary-cap/?league=nba&team=6（Spotrac 快照）
- DEN 另參：https://www.spotrac.com/nba/denver-nuggets/cap/_/year/2026
- GSW 另參：https://www.spotrac.com/nba/golden-state-warriors/cash

## 各隊人數

- DAL：15 人（標準合約 15 人；另有 3 名雙向合約未列入：Walter Clayton Jr.、Jett Howard、Tobi Lawal，見下）
- DEN：15 人（標準合約 14 人＋雙向 Cam Whitmore 1 人；另有雙向 Ryan Nembhard、Bryce Hopkins 未列入）
- GSW：15 人（標準合約 15 人；另有 3 名雙向合約未列入：LJ Cryer、Graham Ike、Malevy Leons，見下）
- 合計：45 人

## 查不到的欄位（全隊共通）

- `wingspanCm`：全部 null，未找到可靠官方臂展來源，未編造。
- `hand`：全部 null，慣用手未逐人查證，未編造。
- `noTrade`：全部填 false，但未逐人查證是否含不可交易條款；此欄可信度低，僅表示「無查到 no-trade 條款」。
- `tsPct`：僅部分球員有查證值（Flagg、Aldama、Risacher、Marshall、Christie、Lively、Sasser、Cisse、Martin、Washington、Gafford、DeRozan、Whitmore、Bagley、Brandon Williams）；其餘填 null，未自行推算。
- `yearsInTeam`：以「自加入該隊起算，2026-27 為第幾個賽季」計（含中途加入的半季），非官方數據；個別算法見下。

## DAL 不確定項

- 雙向合約 3 人未列入 JSON：Walter Clayton Jr.（#1，2025 首輪 18 順位）、Jett Howard（#9，TW）、Tobi Lawal（#33，2026 次輪 48 順位，TW）。若需湊滿 18 人可再補。
- Kyrie Irving 2025-26 數據全 null：多家報導指他因 ACL 傷勢缺席整個 2025-26 賽季（2026-27 才復出），故無上季 NBA 數據。
- Morez Johnson Jr.、Sergio de Larrea：2026 選秀新秀，上季無 NBA 數據，全 null。de Larrea 上季在西班牙打球，Biberovic 上季在歐洲（Fenerbahce／EuroLeague），兩人 NBA 數據皆 null。
- Tarik Biberovic：2023 年次輪 56 順位被灰熊選中，2026 年才加盟 DAL；球衣 #13。
- Moussa Cisse：2025 年落選，2025-26 已在 DAL 打 38 場（4.5 分／5.7 籃板）；2026-27 薪資 $2,185,116 為部分保障（僅 $1,092,558 保障），故 `guaranteed` 填 false；2027-28 $2,571,895 為無保障。
- Caleb Martin 薪資取 BRef 薪資表 cap hit $10,001,493（底薪 $8,963,901＋ unlikely incentives $1,344,585）；2027-28 球員選項 $9,371,351。
- Zaccharie Risacher：BRef 薪資表列 2027-28 $17,434,637，RealGM 註明 2026-27／2027-28 為球隊選項；`yearsRemaining` 填 1（僅計已列出的 2027-28 年）。
- P.J. Washington 身高：BRef 2026-27 名單列 6-7，Wikipedia 列 6-6，JSON 取 6-7（201cm）。
- Cooper Flagg 身高：BRef 2025-26 列 6-9，2026-27 名單／Wikipedia 列 6-10，JSON 取 6-10（208cm）。
- Sergio de Larrea 選秀：RealGM 列 2026 首輪 25 順位（原湖人籤）；BRef 2026-27 名單未列球衣，Wikipedia 列 #55。
- Lively 2025-26 僅打 7 場（16.4 分鐘，4.3 分）；2026-27 仍在養右腳傷，季初未出賽。`yearsRemaining` 0（2027 年成受限自由球員）。
- Sasser 薪資 $5,198,983 為 2026-27 最後一年（2025-26 在活塞，38 場）。
- 2026 休賽期 DAL 大變動已反映：Anthony Davis、Klay Thompson、D'Angelo Russell、Jaden Hardy 等已不在名單（Thompson 薪資列為 dead money，未列入）；新加入 Aldama（灰熊交易，2026-07-08）、Risacher（老鷹交易，2026-07-19）、Sasser、Biberovic。

## DEN 不確定項

- 雙向合約 2 人未列入 JSON：Ryan Nembhard（#9，TW，2025 落選，上季在 DAL 打 60 場）、Bryce Hopkins（#13，2026 次輪 49 順位，TW）。Whitmore 雖也是雙向，但因是主要輪替而列入 15 人內。
- Cam Whitmore 年薪：BRef 薪資表雙向欄位空白；JSON 的 $678,882 取自 HoopsMatic 雙向合約金額，`guaranteed` 填 false。Whitmore 上季在巫師僅打 21 場（深靜脈血栓），數據為 WAS 時期。
- Tyus Jones 2025-26 數據：JSON 採用 BRef DEN 頁面的 11 場（8.4 分鐘，2.2 分），為 2026 年 3 月買斷加盟 DEN 後的數字；他上季前半段是否另有他隊出賽未合併查證，gp 可能不是全季合計。
- Marvin Bagley III 2025-26 數據為兩隊合計：巫師 38 場＋獨行俠 22 場＝60 場（20.0 分鐘，10.5 分，6.1 籃板，TS .661）。
- Alpha Diallo 2025-26 數據全 null：上季無 NBA 出賽（在摩納哥打 EuroLeague／法甲），2026 年 7 月才加盟 DEN。BRef 薪資表金額 $1,357,763 為斜體（未完全保障），故 `guaranteed` 填 false。
- Trevon Brazile：2026 次輪 35 順位新秀，上季無 NBA 數據，全 null；合約為 4 年約（RealGM 註 TO-2029）。
- DaRon Holmes II：2024 年選秀後因阿基里斯腱傷缺席 2024-25，2025-26 才是新秀年（25 場）；`yearsInTeam` 按加入年資填 3。
- 薪資來源歧異（JSON 一律取 BRef 薪資表，歧異數值記於此）：
  - Aaron Gordon：BRef $33,658,037；nbasalaries 寫 $31,978,037。
  - Cameron Johnson：BRef $23,062,500；nbasalaries 寫 $22,500,000。
  - DeMar DeRozan：BRef $2,449,421（老將底薪；國王將其剩餘薪資 stretch 後 DEN 以底薪簽下）；另有來源寫 $25,740,000（舊約）或 $3,876,529，皆未採用。
  - Marvin Bagley III：BRef $2,449,421；nbasalaries 寫 $3,506,659。
  - Tyus Jones：BRef $2,449,421（底薪）。
- Jokic 2027-28 為球員選項（$62,841,702），`yearsRemaining` 填 1；Gordon 2028-29 為球員選項，`yearsRemaining` 填 2；Nnaji 2027-28 為球員選項，填 1。
- Cameron Johnson、DeRozan、Tyus Jones、Bagley、Diallo、Strawther 2026-27 為合約最後一年，`yearsRemaining` 填 0。
- 2026 休賽期 DEN 大變動已反映：Michael Porter Jr.、Peyton Watson、Jonas Valanciunas、Bruce Brown、Tim Hardaway Jr.、Jalen Pickett 等已不在名單；新加入 DeRozan、Bagley、Diallo、Brazile、Whitmore。

## GSW 不確定項

- 雙向合約 3 人未列入 JSON：LJ Cryer（#18，TW，2025 落選）、Graham Ike（#45，TW，2026 落選）、Malevy Leons（#33，TW）。若需湊滿 18 人可再補。
- Georges Niang 2025-26 數據全 null：多家報導指他因左腳蹠骨 stress reaction 缺席整個 2025-26 賽季（2026 年 2 月被爵士交易至灰熊後遭釋出），2026 休賽期才加盟 GSW。BRef 薪資表金額 $2,449,421 為斜體（未完全保障），故 `guaranteed` 填 false。
- Yaxel Lendeborg：2026 首輪 11 順位新秀，上季無 NBA 數據，全 null；國籍填 Dominican Republic（另有美國籍，RealGM 列 United States）。
- Kristaps Porzingis：2025-26 在 GSW 僅打 15 場（BRef GSW 頁面數據）；2026-27 仍在傷兵名單（Not With Team／受傷）。薪資歧異：BRef $19,512,195；nbasalaries／Legion 寫 $20,000,000，JSON 取 BRef。
- 薪資來源歧異（JSON 一律取 BRef 薪資表）：
  - De'Anthony Melton：BRef $5,477,000；Spotrac cash 表寫 $3,451,779（cash 與 cap hit 口徑不同）。
  - Al Horford：BRef $6,822,000；Spotrac cash 表寫 $5,969,250。
  - Gary Payton II：BRef $2,449,421；nbasalaries 寫 $3,876,529。
  - Brandon Williams：BRef $2,449,421（斜體，未完全保障，`guaranteed` 填 false）；nbasalaries 寫 $2,625,627。
- Brandon Williams 2025-26 數據為 DAL 時期（66 場，13.0 分，生涯新高）。
- Charles Bassey 2025-26 在 GSW 僅打 5 場（10.6 分／7.2 籃板，小樣本）；身高體重取 2026-27 名單（6-9，244 磅），與 2025-26 頁面（6-10，230 磅）不同。
- Gary Payton II `yearsInTeam` 填 5：按 2023 年 2 月重返 GSW 起連續計算（2022-23 至 2026-27）；他另有 2021-22 賽季效力 GSW 的前期，不計入。
- Stephen Curry 2027-28 $55,700,000、2028-29 $60,156,000（球員選項），`yearsRemaining` 填 2；Jimmy Butler、Draymond Green 2026-27 為合約最後一年，填 0（Green 為 2026 年 7 月簽的 1 年 $28M 約）。
- Gui Santos 2028-29 為球員選項（$5,370,370），`yearsRemaining` 填 2；Horford 2027-28 為球員選項（$7,163,100），填 1。
- Will Richard 2027-28 $2,525,901 為無保障（斜體），2028-29 $2,735,698，`yearsRemaining` 填 2。
- 2026 休賽期 GSW 大變動已反映：Jonathan Kuminga、Buddy Hield、Trayce Jackson-Davis、Quinten Post、Seth Curry、Pat Spencer 等已不在名單；新加入 Porzingis（2025-26 季中已在隊）、Horford、Niang、Brandon Williams、Lendeborg。

## 其他說明

- 年齡皆為 2026-10-01 時年齡，依出生日期計算；Gafford 生日恰為 10-01，當天滿 28 歲。
- 身高體重取 2026-27 名單官方登錄值換算（1 呎＝30.48cm、1 磅＝0.4536kg，四捨五入整數）；同一球員在 2025-26 與 2026-27 名單登錄值不同時（如 Flagg、Curry、Green、Bassey），以 2026-27 名單為準。
- `draftYear`／`draftPick`：落選球員填選秀年份、順位 null；選秀順位以 RealGM 為主。
- `contract.yearsRemaining` 定義為 2026-27 賽季結束後還剩的合約年數（含選項年），以 BRef 薪資表未來年度欄位計；選項歸屬（球員／球隊）以 BRef payroll notes 與 RealGM Free Agent Info 交叉查核，未查到選項者填 false。
