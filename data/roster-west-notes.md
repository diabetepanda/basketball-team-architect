# 西區 15 隊名單查證筆記（2026-27 賽季）

> 查證快照日：2026-12-07。名單以**當日現況**為準，不是 2026-10 開季日名單——
> 2026-27 賽季進行中已有季中交易（例如 Jalen Green ↔ Dejounte Murray 於 2026-12-02/03 互換、
> Nique Clifford 於 2026-11-08 被交易），若主程式要的是開季名單，需按各隊 notes 把這幾人換回。
> 薪資一律以 Basketball-Reference 薪資表為準，Spotrac／其他來源有出入時以 BRef 為準、差異記在各隊 notes。
> 數據為 2025-26 賽季；跨隊者多半用兩隊合計，方法見各隊 notes。
> **全體共通缺口**：`wingspanCm` 全部 225 人皆 null（無可靠來源，未編造）；`noTrade` 全部填 false，
> 僅表示「未查到 no-trade 條款」，未逐人核實；`hand` 有 54 人 null；`tsPct` 只填有明確來源者。
> 37 人 2025-26 數據全 null（2026 新秀、整季報銷者、海外回歸者及少數未查到者）。
> 6 人年薪 null（皆為雙向合約球員：Tshiebwe、Broome、Spencer、Tonje、Cardwell、Jones García）。
> 雙向合約球員原則上未列入，只有湊不滿 15 人時才補 1 名雙向（DEN Whitmore、MIN Broome、PHX Spencer、POR Tonje、SAS Jones García）。

---

## A 組：DAL／DEN／GSW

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

## B 組：HOU／LAC／LAL

# west-b 備註 — HOU / LAC / LAL（2026-27 賽季）

查核日期：2026-12-07。資料基準為 2026-27 開季名單（Basketball-Reference 2027 隊頁，2026-12-07 抓取）。

## 來源連結

- 名單／身高體重／生日／位置：Basketball-Reference 各隊 2026-27 頁
  - https://www.basketball-reference.com/teams/HOU/2027.html
  - https://www.basketball-reference.com/teams/LAC/2027.html
  - https://www.basketball-reference.com/teams/LAL/2027.html
- 2026-27 年薪／未來年度／保障狀態：Basketball-Reference 各隊 payroll（主要薪資來源）
  - https://www.basketball-reference.com/contracts/HOU.html
  - https://www.basketball-reference.com/contracts/LAC.html
  - https://www.basketball-reference.com/contracts/LAL.html
- 2025-26 數據：RealGM 各隊 2026 Stats Averages（單隊）＋ Basketball-Reference 球員 splits（跨隊合計）＋ StatMuse／landofbasketball（跨隊合計與 TS%）
  - https://basketball.realgm.com/nba/teams/Houston-Rockets/10/Stats/2026/Averages
  - https://basketball.realgm.com/nba/teams/Los-Angeles-Clippers/12/Stats/2026/Averages
  - https://basketball.realgm.com/nba/teams/Los-Angeles-Lakers/13/Stats/2026/Averages
- 合約選項（球員／球隊選項年）：RealGM 各隊 2026-27 roster（Free Agent Info 欄，如 PO-2027、TO-2029）
  - https://basketball.realgm.com/nba/teams/Houston-Rockets/10/Rosters/Current/2027
  - https://basketball.realgm.com/nba/teams/Los-Angeles-Lakers/13/rosters
  - LAC 的 RealGM roster 頁以站內搜尋結果為準（同上 Free Agent Info 欄位）
- 輔助對照（薪資差異見下）：https://nbasalaries.com/teams/houston-rockets/、https://clutchpoints.com/nba/houston-rockets/roster、https://clutchpoints.com/nba/los-angeles-clippers/roster、https://clutchpoints.com/nba/los-angeles-lakers/roster

## 每隊人數與取捨

- HOU：15 人。BRef 名單共 17 人（14 標準合約＋3 雙向：Quadir Copeland、Julian Phillips、Oscar Tshiebwe）。取 14 標準＋Tshiebwe（雙向中唯一進 15 人者）；排除 Copeland、Phillips（皆雙向、無 2026-27 出賽紀錄可考）。
- LAC：15 人。BRef 名單共 19 人（16 標準＋3 雙向：Cam Christie、Nick Martinelli、Jalen Pickett）。取 15 名標準合約球員；排除新秀 Baba Miller（2026 第 36 順位，輪替外）與 3 名雙向。
- LAL：15 人。BRef 名單共 19 人（含 3 雙向：Carson Cooper、Chris Manon、Arthur Kaluma，及無背號的 Nick Smith Jr.）。取 15 名標準合約球員；排除 Nick Smith Jr.（BRef 無背號、payroll 無薪資，合約狀態未確認）與 3 名雙向。另有 Lawson Lovering 曾在 2026-27 出賽 2 場，但無合約紀錄，排除。
- 總計 45 人。

## 查不到的欄位（JSON 填 null）

- wingspanCm：全部 45 人皆 null。未找到可靠統一來源，不編造。
- stats2025_26 全部 null：Fred VanVleet（2025-26 整季 ACL 報銷，BRef 註明 Did not play - injury）、Bruce Thornton、Keaton Wagler、Cameron Carr（皆 2026 新秀，上季無 NBA 數據）。
- stats2025_26 部分 null：Kevon Looney（鵜鶘 21 場，spg/bpg/ftPct/tsPct 查不到可靠值）、Oscar Tshiebwe（爵士 19 場，threePct 0 出手故 null、tsPct 未驗證故 null）、Steven Adams／Clint Capela 的 threePct（0 出手或極少出手，RealGM 顯示 .000/.500 屬樣本噪音，改 null）。
- Tshiebwe 雙向合約：salary2026_27 與 yearsRemaining 皆 null（BRef payroll 空白）。
- Nicolas Batum、Jordan Miller：jersey null（BRef 2027 名單未列背號，未另採信其他來源的猜測值）。
- hand null 者：Isaiah Crawford、Bruce Thornton、Oscar Tshiebwe、Keaton Wagler、Yanic Konan Niederhauser、Kobe Sanders、Cameron Carr、Jarred Vanderbilt、Adou Thiero（慣用手未查證，不猜）。
- noTrade：全部填 false；未查到任何一人有不可交易條款的可靠紀錄。

## 不確定的名單變動／數據（未寫進 JSON 當事實，僅列於此）

- LeBron James 不在 LAL：2026 休賽期成為自由球員後與費城 76 人簽約（Wikipedia 2026-27 Lakers season 頁）。故 LAL 名單無 LeBron。
- LAL 大換血：2026 休賽期新加入者為 Walker Kessler（爵士）、Quentin Grimes（76 人）、Collin Sexton（黃蜂／公牛）、Jaden Hardy（獨行俠／巫師，Ayton 交易案）、Sandro Mamukelashvili（暴龍）、Kevon Looney（鵜鶘）、Ziaire Williams（籃網）、Matisse Thybulle（拓荒者）；離隊者含 Deandre Ayton、Marcus Smart（轉 HOU）、Rui Hachimura（轉 LAC）、Dalton Knecht（BRef payroll 仍列為待處理／非現役名單，排除）。
- LAC 大換血：新加入 Darius Garland（季中由騎士交易，2025-26 共 45 場）、Brandon Ingram（暴龍）、Max Strus（騎士）、Rui Hachimura（湖人）、Gradey Dick（暴龍）、Isaiah Jackson（季中由溜馬交易，2025-26 共 55 場）；離隊者含 Kawhi Leonard、James Harden、Ivica Zubac、John Collins、Bennedict Mathurin（皆不在 2026-27 名單）。
- HOU：Kevin Durant 為 2025 休賽期交易加入，2026-27 為第 2 年；Marcus Smart、Bogdan Bogdanovic、Clint Capela（回歸）為 2026 休賽期新加入。
- 2026 選秀新秀已含：HOU Bruce Thornton（第 31 順位）、LAC Keaton Wagler（第 5 順位）、LAL Cameron Carr（第 24 順位）。未入名單的選秀權：HOU Jack Kayil（39）、Ugonna Onyenso（53）；LAC Henri Veesaar（52）；LAL Sergio de Larrea（25，留歐未簽約）。
- 雙向合約球員（皆排除，僅 Tshiebwe 例外列入 HOU 第 15 人）：HOU Copeland／Phillips；LAC Christie／Martinelli／Pickett；LAL Cooper／Manon／Kaluma。
- Nick Smith Jr.（LAL）：2025-26 曾為湖人出賽 30 場，但 BRef 2026-27 名單無背號、payroll 無薪資，現況未確認，排除。

## 薪資來源差異（以 BRef payroll 為準）

- Luka Doncic：BRef $49,800,000；HoopsMatic 列 $51,033,600，另有報導稱 $49.5M。採 BRef。
- Bogdan Bogdanovic（HOU）：BRef $2,449,421；nbasalaries／ClutchPoints 列 $3,524,115。採 BRef。
- Tari Eason：BRef $14,051,724；nbasalaries 列 $14,053,356（差 $1,632）。採 BRef。
- Bradley Beal（LAC）：BRef $6,424,800（2027-28 $6,746,040 球員選項）；ClutchPoints 列 $19,383,010，與 BRef 嚴重不符，疑為舊約殘值，採 BRef。
- Fred VanVleet：2026-27 為已執行的球員選項（BRef payroll notes），故 yearsRemaining 0、playerOption false。

## 方法與慣例說明

- 年齡：以 2026-10-01 為準，由 BRef 出生日期推算。
- 身高體重：採 BRef 2026-27 名單值換算（英呎英吋→cm、磅→kg，四捨五入整數）。注意 BRef 與 Wikipedia／RealGM 個別球員體重有出入（如 Amen Thompson BRef 200 磅 vs Wikipedia 227 磅；Bruce Thornton BRef 6-2/215 磅 vs Wikipedia 6-0/229 磅；Walker Kessler BRef 7-2 vs Wikipedia 7-1），一律採 BRef。
- tsPct：有 BRef／StatMuse 直接值者用直接值（Doncic .616、Reaves .641、Garland .582、Grimes .585、Sexton .615、Mamukelashvili .637、Kessler .786、Thybulle .600、Strus .609、Pickett 不適用、Jackson .653、Durant .641、Sengun .569、Thompson .594、Adams .535）；其餘以 RealGM 每場 FGA／FTA 用公式 TS% = PPG / (2 × (FGA + 0.44 × FTA)) 計算，四捨五入至小數 3 位。
- stats2025_26 跨隊合計：Garland（騎士 26 場＋快艇 19 場＝45 場）、Sexton（黃蜂 42 場＋公牛 26 場＝68 場）、Hardy（獨行俠 34 場＋巫師 23 場＝57 場）、Isaiah Jackson（溜馬 38 場＋快艇 17 場＝55 場）用合計；Smart 用湖人單隊（62 場）、Bogdanovic 用快艇單隊（23 場）、Hachimura 用湖人單隊（68 場）、Tshiebwe 用爵士單隊（19 場）。
- draftYear：落選球員填參與選秀年份、draftPick null（如 VanVleet 2016、Tate 2018、Reaves 2021、Strus 2019、Derrick Jones Jr. 2016、Crawford 2024、Tshiebwe 2023）。
- yearsInTeam：到 2026-27 為止在該隊的第幾年（現役連續年資）。Capela 填 2（現役回歸年資；另有 2014-20 前段效力未計入）、Batum 填 3（現役回歸年資；另有 2020-23 前段效力未計入）、Steven Adams 填 4（含 2023-24 受傷未出賽但在隊的一季）。
- 國籍：Mamukelashvili 填 Georgia（代表喬治亞國家隊；出生於美國紐約）；Thybulle 填 United States（出生於美國；國際賽代表澳洲）；Sengun 填 Turkey。
- position：以 BRef 2026-27 名單位置為主；Amen Thompson 主位置填 SF（BRef），副位置 PG／SG。

## C 組：MEM／MIN／NOP

# west-c notes — MEM / MIN / NOP（2026-27 賽季，查核日 2026-12-07）

> 重要：本檔名單以 **2026-12-07 當下**的 Basketball-Reference 薪資頁與 ClutchPoints 名單為準，
> 不是開季第一天的名單。任務簡述中的兩處前提與查到的來源不符，詳見下方「與任務簡述的出入」。

## 來源連結

- Basketball-Reference 薪資（2026-27 年薪、合約年限）：MEM https://www.basketball-reference.com/contracts/MEM.html ；MIN https://www.basketball-reference.com/contracts/MIN.html ；NOP https://www.basketball-reference.com/contracts/NOP.html
- Basketball-Reference 2025-26 MEM 隊頁（per-game）：https://www.basketball-reference.com/teams/MEM/2026.html
- ClutchPoints 各隊 2026-27 名單（球衣、身高、體重）：https://clutchpoints.com/nba/memphis-grizzlies/roster 、https://clutchpoints.com/nba/minnesota-timberwolves/roster 、https://clutchpoints.com/nba/new-orleans-pelicans/roster
- Spotrac MEM 多年表：https://www.spotrac.com/nba/memphis-grizzlies/yearly/_/sort/cap_total/view/roster
- 2025-26 數據交叉來源：RealGM 各隊 2025-26 stats、Land of Basketball 各隊 2025-26 per-game、StatMuse（MIN/NOP 2025-26 領先者）、CraftedNBA、askscores NOP 深度圖（含 2025-26 合計）、StatsCrew（Dosunmu 合計 69 場）
- 交易新聞：Morant 交易 https://my-sports.org/2026/12/06/ja-morant-vs-grizzlies-102-88-nba-cup-quarterfinal-spurs-semifinal/ ；LaMelo 交易 https://www.hoopsrumors.com/2026/07/wolves-hornets-nets-bulls-finalize-four-team-trade.html ；Murray/Green 交易 https://www.espn.ph/nba/story/_/id/50670615/sources-suns-trading-jalen-green-pels-dejounte-murray

## 與任務簡述的出入（已按查到的來源處理，JSON 內不含以下已離隊球員）

1. **Ja Morant 不在 Memphis**：多家來源一致——2026-06-29 灰熊把 Morant 交易到 Portland，換回 Jerami Grant 與 Kris Murray。另 Jaren Jackson Jr. 於 2026-02 交易到 Utah、Santi Aldama 在六隊交易中去 Dallas。任務簡述「Ja Morant 仍在 Memphis」與 2026-12-07 的來源不符，故 JSON 的 MEM 名單沒有 Morant、Jackson、Aldama。
2. **Desmond Bane 交易的回報球員也不在 MEM 名單內**：BRef MEM 薪資頁把 Kentavious Caldwell-Pope（$17,744,971）、Cole Anthony（$3,700,000）、Walter Clayton Jr.（$4,190,520）、D'Angelo Russell、Jordan Hawkins、Micah Peavy 列在斜體／分隔線下（疑似已離隊／dead money），ClutchPoints 現役名單也沒有他們，故未列入 JSON。KCP 等人是否為 waived/dead cap 未完全確認，見下。
3. **MIN：Julius Randle、Naz Reid 已離隊**。2026-07 四隊交易：MIN 得到 LaMelo Ball＋Josh Green，送出 Randle（去 Brooklyn）與 Reid（去 Charlotte）。Josh Green 雖在交易中來到 MIN，但 BRef MIN 薪資頁與 ClutchPoints 名單都沒有他（可能之後又被交易／裁掉，未查到明確去向），故未列入。MIN 另有 Jonathan Kuminga、Ayo Dosunmu（5 年 $112M 延長約，見 SI）、Cody Williams、Trey Lyles、Isaiah Evans 等新面孔。
4. **NOP：Dejounte Murray 已不在隊上**。2026-12-03（查核前 4 天）鵜鶘把 Murray 交易到 Phoenix 換 Jalen Green。JSON 採用 12-07 當下名單，列 Jalen Green、不列 Murray；若母任務要的是「開季名單」，需把 Green 換回 Murray（Murray 2026-27 年薪 $32,785,071、2025-26 NOP 14 場 16.7 分 5.4 籃板 6.4 助攻）。
5. **Fears／Queen 是 2025 選秀**，不是 2026 選秀：Fears 2025 年第 7 順位、Queen 2025 年第 13 順位，2026-27 是他們的第 2 年。BRef NOP 薪資頁註明 Fears 2025-07-05 簽新秀約。任務簡述寫「2026 選秀」有誤，已按 2025 填寫。
6. **Cameron Boozer 是 2026 年第 3 順位**（MEM），Karim Lopez 第 21 順位（MEM）；Joan Beringer 2026 年第 17 順位（MIN）、Isaiah Evans 第 33 順位（MIN）、Johni Broome 第 35 順位（MIN，雙向）。

## 每隊人數

- MEM 15 人（標準合約 15 人；另有雙向 Javon Small、Jahmai Mashack、Richie Saunders 與 Lawson Lovering 未列入）
- MIN 15 人（標準合約 14 人＋雙向 Johni Broome 1 人；另有雙向 Zyon Pullin、Rocco Zikarsky 未列入）
- NOP 15 人（標準合約 15 人；另有雙向 Jaron Pierre Jr.、Julian Reese、Malik Dia 未列入）
- 合計 45 人。

## 查不到／填 null 的欄位（全隊共通）

- **wingspanCm**：全部 null，沒有可靠的逐人臂展來源。
- **tsPct**：除少數有 StatMuse／DeepMetric 來源者（Edwards .617、Gobert .664、McDaniels .611、DiVincenzo .567、Clark .534、Hyland .599、Shannon .597、Zion .644、Green .516、Poole .530、Murphy .613、Jones .491、Jordan .671）外全部 null；BRef per-game 表不含 TS%，未自行計算。
- **hand**：除 Zion Williamson（左手）外皆填 R，但多數球員的慣用手未逐人查證，僅為常規假設；如需嚴格，請視為未驗證。
- **noTrade**：全部填 false，未逐人查證 no-trade 條款。
- **yearsInTeam**：為按加盟時間推算的「第幾年」，中段加盟／雙向轉正的球員可能差 1 年（見下）。

## 各隊不確定項

### MEM
- KCP／Cole Anthony／Walter Clayton Jr.／D'Angelo Russell／Jordan Hawkins／Micah Peavy 在 BRef 薪資頁斜體區，ClutchPoints 名單無，推測已離隊或為 dead money，但未查到逐人裁掉／交易的確認報導。
- Jerami Grant 2025-26（POR）數據：FantasyData 與另一來源給 57 場 18.6 分，但有來源給 13.4 分／84 場（場數超過 82，明顯可疑），採用 18.6 分版本；mpg 29.0 取自同一 FantasyData 列，欄位對應未完全確認。
- Ty Jerome 2025-26：BRef MEM 隊頁為 MEM 效力線 15 場 19.7 分；另有來源給 25 場 11.8 分（疑為合計或他隊線），JSON 用 BRef MEM 線。
- Isaiah Stewart 2025-26（DET）：只查到 79 場 8.1 分 4.1 籃板 0.9 助攻，命中率／抄截／阻攻 null。
- Quinten Post 2025-26（GSW）：只查到 7.7 分 4.0 籃板 1.4 助攻、三分 33.6%，場數／分鐘／其他命中率 null。
- Kris Murray 2025-26（POR）數據未查到，全 null；球衣號碼來源衝突（ClutchPoints 寫 24 號，與 Cam Spencer 重號；另一深度圖寫 17 號），JSON 填 null。
- Olivier-Maxence Prosper、GG Jackson 的 2025-26 命中率未查到（GG 只查到 RealGM 的 55 場 21.4 分鐘 12.5 分等）；Pippen Jr. 只查到 11.4 分 2.2 籃板 4.7 助攻、三分 31.3%，場數／分鐘 null。BRef MEM 隊頁後半段（480 行之後）因 browser 429 未能讀取，上述缺口未能補上。
- Jaylen Wells 體重：ClutchPoints 該欄空白，填 null。
- Edey 身高體重用 BRef 2025-26 名單（7-3、305 磅）；ClutchPoints 2026-27 名單漏列 Edey。
- Boozer／Lopez 的出生年份與年齡（皆 19 歲）取自 ClutchPoints 年齡欄，未逐人查出生日。
- Grant 的 2027-28 年 $36,413,790 在 BRef 欄位中出現，nbasalaries 標為 PO，故 playerOption=true；Stewart 的 2027-28 $15,000,000 標為 TO（另一來源），故 teamOption=true。Jerome 2027-28 標為 PO。

### MIN
- Jonathan Kuminga 年薪來源衝突：BRef MIN 薪資頁 $6,064,000（2027-28 $6,367,200），另有來源寫 $24,300,000；JSON 採用 BRef。球衣：ClutchPoints 與 DiVincenzo 同為 0 號，FantasyData 深度圖寫 24 號，JSON 用 24。
- Cody Williams 年薪 BRef $6,015,600；球衣 ClutchPoints 與 Edwards 同為 5 號，另一來源寫 9 號，JSON 用 9。
- Cody Williams、Kuminga 的 2025-26 數據只查到場均得分／籃板／助攻（Williams 8.8／3.0／2.0；Kuminga 12.2／5.6／2.3），場數／分鐘／命中率 null。
- Ayo Dosunmu 2025-26：StatsCrew 合計 69 場 27.3 分鐘 14.8 分（CHI＋MIN），MIN 單隊線為 24 場 14.4 分；JSON 用合計，spg／bpg／tsPct 因合計值未查到而 null。
- Trey Lyles：只查到 2024-25（SAC）6.5 分 4.6 籃板 1.2 助攻，2025-26 無 NBA 出賽線，stats 全 null。
- Joan Beringer、Isaiah Evans、Johni Broome 為 2026 新秀，2025-26 無 NBA 數據，全 null。Broome 為雙向合約，年薪／yearsRemaining 查不到，填 null，guaranteed=false。
- Bones Hyland 的身高體重（6-2、170 磅）未出現在 ClutchPoints MIN 名單表，取自一般登錄值，未逐項查證；yearsInTeam=3 為 2025-02 中段加盟起算，含 2024-25 半季。
- Jaylen Clark 為 2023 落選，draftYear=2023、draftPick=null；yearsInTeam=4 含 2023-24 報銷季。
- Josh Green 去向不明（見上），未列入；Enrique Freeman、John Konchar 在 BRef 薪資頁斜體區，未列入。
- Isaiah Evans 年齡：ClutchPoints 寫 20、BRef 薪資頁寫 21，JSON 用 21（2005-07 出生推算）。

### NOP
- Bennedict Mathurin 2025-26：ESPN 領先者表給 LAC 線 54 場 30.0 分鐘 17.6 分 5.4 籃板 2.4 助攻，另有來源給 IND 線 26 場 17.4 分；JSON 用 LAC 線，三分命中率 null（合計值未查到）。
- Jeremiah Fears／Derik Queen／Yves Missi／Bryce McGowens／Trendon Watford／Karlo Matkovic 的 2025-26 數據用 askscores 的合計值（Fears 82 場 14.3 分、Queen 81 場 11.7 分、Missi 66 場 5.7 分、McGowens 42 場 8.1 分、Watford 53 場 6.5 分、Matkovic 62 場 5.7 分）；其中多個來源把 2026-27 開季數據誤標為 2025-26，已排除。上述 6 人的罰球／抄截／阻攻／TS% 未查到，填 null。
- AJ Johnson 2025-26 數據未查到（2025-26 效力 MIL／MEM，2026-09-08 才交易到 NOP），全 null。
- DeAndre Jordan 2025-26 為 NOP 線 12 場 4.4 分 6.3 籃板；三分 0 出手，threePct=null。
- Zion 體重：ClutchPoints 277 磅（JSON 用此值，126kg），BRef 2025-26 名單寫 284 磅，兩來源不一致。
- Mathurin 球衣：ClutchPoints 寫 9 號，另一深度圖寫 24 號，JSON 用 9。Watford 球衣：ClutchPoints 寫 12 號，另一深度圖寫 9 號，JSON 用 12。
- McGowens 的 yearsInTeam=2 未完全確認（2025-26 合計 42 場是否全在 NOP 不確定）；Watford 的 yearsInTeam=1（2025-26 合計線主要在 PHI）。
- Taj Gibson 在 BRef NOP 薪資頁為 $148,828 dead money（2026-09-09 被裁），未列入。

## 其他方法說明

- 年齡為 2026-10-01 時年齡，以出生日期推算；無出生日期者以 BRef 薪資頁／ClutchPoints 年齡欄為準，10–12 月出生者可能差 1 歲。
- 身高體重以 ClutchPoints 2026-27 名單為主（英呎英吋→cm、磅→kg，四捨五入整數），MEM 的 Edey／GG Jackson 取自 BRef 2025-26 名單。
- 合約 yearsRemaining＝2026-27 之後薪資表上還有的年份數（含選項年）；球員／球隊選項依 BRef 薪資頁標示與 nbasalaries／Spotrac 交叉判斷，Post 的 2027-28／2028-29 為非保障年，仍計入 yearsRemaining。
- 2025-26 數據優先用 Basketball-Reference 隊頁（MEM）與 RealGM／Land of Basketball／StatMuse（MIN、NOP）；多隊效力者用合計值並已在上方註明，否則為該隊效力線。

## D 組：OKC／PHX／POR

# west-d 查核筆記（OKC / PHX / POR，2026-27 賽季）

查核日期：2026-12-07。名單基準：以 2026-12-07 當下 Basketball-Reference 各隊 2026-27 roster 為準（開季名單＋季中交易後現況，見下方 PHX 說明）。

## 來源連結

- 名單／身高體重／生日／國籍：https://www.basketball-reference.com/teams/OKC/2027.html
- 名單／身高體重／生日／國籍：https://www.basketball-reference.com/teams/PHO/2027.html
- 名單／身高體重／生日／國籍：https://www.basketball-reference.com/teams/POR/2027.html
- 2025-26 場均數據：https://www.basketball-reference.com/leagues/NBA_2026_per_game.html
- 薪資／合約年限：https://www.basketball-reference.com/contracts/OKC.html
- 薪資／合約年限：https://www.basketball-reference.com/contracts/PHO.html
- 薪資／合約年限：https://www.basketball-reference.com/contracts/POR.html
- Spotrac（經 SI 轉載，僅作交叉比對；Spotrac 原站多數頁面當日無法直接讀取）：https://www.spotrac.com/nba/phoenix-suns/yearly
- OKC 薪資交叉比對：https://www.si.com/nba/thunder/onsi/2026-27-okc-thunder-roster-contracts-salaries-options-and-depth-chart
- PHX 薪資交叉比對：https://nbasalaries.com/teams/phoenix-suns/
- POR 薪資交叉比對：https://www.si.com/nba/trailblazers/onsi/ranking-every-blazers-contract-from-best-to-worst
- PHX 開季名單：https://www.si.com/nba/suns/onsi/phoenix-suns-finalize-2026-27-regular-season-roster
- Jalen Green 交易：https://www.azcentral.com/story/sports/nba/suns/2026/12/02/devin-booker-confirms-suns-trading-jalen-green-to-pelicans-for-dejuounte-murray/93064084007/
- Koa Peat 選秀（2026 #30）：https://www.si.com/nba/suns/onsi/grading-phoenix-suns-selection-koa-peat-2026-nba-draft
- Bennett Stirtz 選秀（2026 #16，灰熊選後交易至 OKC）：https://www.hoopsrumors.com/2026/07/thunder-sign-mara-stirtz-three-two-way-players.html
- John Tonje 選秀（2025 #53，爵士）：https://en.wikipedia.org/wiki/John_Tonje
- OKC 雙向合約名單：https://www.hoopsrumors.com/2026/07/thunder-sign-mara-stirtz-three-two-way-players.html

## 各隊人數

- OKC：15 人（標準合約 15 人，剛好湊滿；另有 3 名雙向合約未列入：Brooks Barnhizer、Josh Dix、Micah Peavy，Otega Oweh 亦為雙向，見 SI 名單）。
- PHX：15 人（標準合約 14 人＋雙向 Pat Spencer 1 人補滿 15 人；另有雙向 Duop Reath、Drew Timme 未列入）。
- POR：15 人（標準合約 14 人＋雙向 John Tonje 1 人補滿 15 人；另有雙向 Jayson Kent、Chris Youngblood 未列入）。
- 總計：45 人。

## 重要名單變動（已反映在 JSON，不確定的寫在這裡）

### PHX — Jalen Green 已不在隊上（最大不確定項）
- 開季名單確實有 Jalen Green（先發，2025-26 在 PHX 出賽 32 場、場均 17.8 分）。
- 2026-12-02/03 太陽把 Jalen Green 交易到紐奧良鵜鶘，換回 Dejounte Murray＋2033 次輪籤＋2032 次輪互換權，太陽另付 $3M 現金（azcentral、ESPN/Shams 報導，太陽 12-03 官方宣布）。
- 因此 JSON 採用 2026-12-07 現況：列入 Dejounte Murray（穿 4 號，沿用 Green 的號碼），不列 Jalen Green。Green 的 2025-26 數據（PHX，32 場，17.8 分）未寫入 JSON；若上游要的是「開季名單」，需把 Murray 換回 Green。
- 附帶：Grayson Allen、Royce O'Neale 已不在 2026-27 太陽名單（休賽期離隊）；Bradley Beal 為買斷死錢（$19,383,010，2026-27 仍計入薪資帽），未列入球員名單。

### OKC — 2026 休賽期大換血
- Luguentz Dort、Aaron Wiggins、Isaiah Joe 已不在 2026-27 名單（Hoops Rumors 2026 休賽期回顧：Dort、Wiggins 交易至老鷹）；Jared McCain 季中由費城交易至 OKC（2025-26 數據用兩隊合計：67 場）；Nique Clifford 2025-26 在國王（75 場），2026 休賽期加盟 OKC。
- 2026 選秀：Aday Mara #12、Bennett Stirtz #16（灰熊選後交易至 OKC，Stirtz 不是落選新秀）、Ebuka Okorie #17 選秀權被交易走（換 Stirtz），Ryan Conwell #37 選秀權交易走（換 Otega Oweh #41＋現金）。
- Thomas Sorber 為 2025 #15 新秀，但 2025-26 在 BRef 場均表查無出賽紀錄，stats 全 null（推測整季報銷，原因未查證，不寫入 JSON）。

### POR — Ja Morant、Jrue Holiday 為 2026 休賽期新援
- Ja Morant 由灰熊交易加盟（BRef 薪資表註記 2026-06-29 交易）；Jerami Grant 已不在名單（應為交易 Morant 的籌碼之一，未逐項查證）。
- Jrue Holiday 2025-26 已在 POR（53 場），故 yearsInTeam 計為 2。
- Damian Lillard 2026 年回歸 POR（3 年約），2025-26 整季未出賽（BRef 場均表無紀錄），stats 全 null；yearsInTeam 以本次回歸計為 1（2012-2023 前段效力未計入）。
- Jeremy Sochan 出現在 SI 的 POR 薪資表（$2,449,421），但 BRef 2026-12-07 名單與薪資表皆無此人，故未列入；可能為 SI 列表過時或後續被裁，需再確認。
- Kris Murray 在 2026 選秀後名單，2026-12-07 的 BRef 名單已無此人，未列入。

## 查不到／以 null 處理的欄位

- wingspanCm：全部 45 人皆 null（無可靠統一來源）。
- 雙向合約球員年薪：Pat Spencer、John Tonje 的 2026-27 年薪查不到（BRef 薪資表雙向欄位空白），salary2026_27、yearsRemaining 皆 null。
- 2025-26 stats 全 null 者（上季未打 NBA）：Aday Mara、Bennett Stirtz、Thomas Sorber（2025-26 無出賽紀錄）、Koa Peat（2026 新秀）、Damian Lillard（2025-26 未出賽）。
- Mark Williams 的 threePct 為 null：BRef 場均表三分出手 0.0 次但三分命中率欄顯示 1.000，屬數據異常，寧可留空。
- nameZh 為 null 者：Bennett Stirtz、Jamaree Bouyea、John Tonje（無把握的標準譯名，不編）。
- Isaiah Hartenstein 的 nationality 填 Germany：BRef 出生地為美國，RealGM 標註 United States / Germany，他代表德國國家隊出賽；採 Germany 並在此註明雙重背景。

## 薪資／合約的來源衝突（JSON 採 BRef 2026-12-07 薪資表為準）

- OKC 的 Jalen Williams、Chet Holmgren：BRef 為 $41,500,000；SI 與 nbasalaries 為 $41,240,250，相差 $259,750／人。
- OKC 的 Kenrich Williams：BRef 為新約 $5,000,000；季前舊資料為 $7,163,000／$7.2M 球隊選項（應為重簽降薪）。
- PHX 的 Dillon Brooks：BRef 為 $19,992,727；季前 Spotrac 轉載表為 $20,992,727，相差 $1,000,000（疑似休賽期續約改動）。
- PHX 的 Jalen Green（未列入，僅供對照）：$36,251,166（Spotrac／USA Today）；Dejounte Murray：BRef $32,785,071。
- POR 的 Robert Williams：BRef $13,968,254；SI 表 $14,000,000（取整差異）。Damian Lillard：BRef $13,398,800；SI 表 $13,398,000。

## 選項／保障狀態的判斷方式與不確定處

- playerOption／teamOption 以 BRef 薪資表未來年份＋RealGM 自由球員資訊交叉判定；BRef 表格以顏色標示選項，純文字抓取無法直接讀取顏色，故以下為推斷，需再驗證：
  - 幾乎可確定：SGA 球員選項（RealGM：PO-2030）、Booker 球員選項（PO-2029）、Murray 球員選項（2027-28，$30,751,504）、Holiday 球員選項（2027-28，$37,200,000）、Lillard 球員選項（2027-28，$14,104,000）；新秀 scale 球隊選項：Mara、Stirtz（Hoops Rumors 明確：前兩年保障、後兩年球隊選項）、Sorber、Clifford、Peat、Maluach（BRef 註記 2027-28、2028-29 皆球隊選項）、Dunn（2027-28）、Clingan（2027-28）、Hansen（TO-2028）、Ighodaro（2027-28 球隊選項，BRef 註記）。
  - 不確定：Cason Wallace 延長合約（2027-28 起年薪跳升至 $23,965,517）有無選項未查到，JSON 填 false；Mark Williams、Collin Gillespie、Jordan Goodwin、Miles Bridges、Dillon Brooks、Shaedon Sharpe、Toumani Camara 的新約有無選項未逐項查證，JSON 填 false。
  - Robert Williams 2027-28（$14,666,667）與 2028-29（$15,365,079）在 BRef 為斜體（非全額保障），JSON 的 guaranteed 填 false、teamOption 填 false，後兩年性質（球隊選項或非保障）未定。
  - Ajay Mitchell（2026-27 $2,850,000 斜體、部分保障）、Vít Krejčí、Sidy Cissoko（2026-27 非保障）的 guaranteed 填 false。
  - noTrade：45 人皆填 false，未逐項查證有無交易否決權（Beal 式條款）；無人已知持有。
- yearsRemaining＝2026-27 賽季結束後合約剩餘年數，按 BRef 薪資表未來有數字的年份數計算（含選項年）；合約到期者填 0。
- yearsInTeam＝到 2026-27 賽季為止在該隊的第幾年；季中轉隊者以首次加入該隊的賽季起算。以下為推斷值：Sidy Cissoko 填 2（2025-26 已在 POR 出賽 75 場，2024-25 是否短暫效力 POR 未確認）；Jamaree Bouyea 填 2（2025-26 在 PHX 出賽 46 場）；Collin Gillespie 填 3（2024-25 雙向加入 PHX，未逐場查證）。

## 數據處理說明

- stats2025_26 全部取自 BRef 2025-26 場均表；多隊效力者用合計（2TM）列：Jared McCain（PHI＋OKC，67 場）、Luke Kennard（ATL＋LAL，78 場）、Vít Krejčí（ATL＋POR，65 場）。其餘球員上季只效力一隊。
- tsPct 非 BRef 直接讀取，係以場均表之 FGA／FTA／PTS 按 TS%＝PTS／(2×(FGA＋0.44×FTA)) 換算（場均數值已四捨五入，故與 BRef 進階表可能有 ±0.003 誤差）。
- 年齡為 2026-10-01 時年齡，由出生日期換算；身高體重為 BRef 官方登錄值換算（英呎英吋→cm、磅→kg，四捨五入整數）。
- hand（慣用手）：僅 Luke Kennard 確認為左手（L）；其餘填 R，未逐人查證，視為低可信度欄位。
- position 以 BRef 2026-27 名單位置為主，secondaryPositions 為依 2025-26 場均表位置與常識補充，未逐項查證。
- Thomas Sorber 球衣號碼：BRef 名單空白，採 RealGM 的 12 號。
- Mark Williams 球衣號碼：BRef 名單空白，採太陽開季名單公布的 25 號。
- Dejounte Murray 球衣號碼：採 azcentral 報導的 4 號。
- Shaedon Sharpe 球衣號碼：BRef 名單空白，採 17 號（RealGM／nbagameshub）。

## E 組：SAC／SAS／UTA

# west-e 備註（SAC / SAS / UTA，2026-27 賽季）

查核日期：2026-12-07。名單基準：2026-27 賽季進行中（12 月初）的現役名單，非開季日名單；季中交易已反映（見下）。
年齡皆為 2026-10-01 時年齡；身高體重取 Basketball-Reference 2026-27 名單登錄值換算（四捨五入整數）。
`tsPct`：Basketball-Reference splits 有直接給的用該值（Hunter .545、Harris .574、Jackson Jr. .576、Vincent .511、Green .644、Hayes .758、Thomas .530、Okogie .544）；
其餘用 BRef 場均 FGA/FTA/PTS 以 TS% = PTS / (2 × (FGA + 0.44 × FTA)) 計算，取 3 位小數。

## 資料來源

- 名單／身高體重／生日／2025-26 數據（球隊頁）：
  - SAC：https://www.basketball-reference.com/teams/SAC/2026.html（2025-26）、https://www.basketball-reference.com/teams/SAC/2027.html（2026-27 名單）
  - SAS：https://www.basketball-reference.com/teams/SAS/2026.html、https://www.basketball-reference.com/teams/SAS/2027.html
  - UTA：https://www.basketball-reference.com/teams/UTA/2026.html、https://www.basketball-reference.com/teams/UTA/2027.html
  - 各隊 Wikipedia 2026–27 賽季頁（交叉核對名單、球衣號碼、雙向合約標記）：
    https://en.wikipedia.org/wiki/2026%E2%80%9327_Sacramento_Kings_season
    https://en.wikipedia.org/wiki/2026%E2%80%9327_San_Antonio_Spurs_season
    https://en.wikipedia.org/wiki/2026%E2%80%9327_Utah_Jazz_season
  - RealGM 各隊 2026-27 名單頁（選秀順位、雙向／自由球員狀態交叉核對）
- 薪資／合約年限（以 Basketball-Reference 各隊 payroll 為主）：
  - https://www.basketball-reference.com/contracts/SAC.html
  - https://www.basketball-reference.com/contracts/SAS.html
  - https://www.basketball-reference.com/contracts/UTA.html
  - 選項年（球員／球隊選項）另參 RealGM 自由球員資訊欄與 SI 爵士合約表（https://www.si.com/nba/jazz/onsi/2026-27-utah-jazz-roster-contracts-starting-lineup-depth-chart）、Spotrac 馬刺多年度表（https://www.spotrac.com/nba/san-antonio-spurs/danny-green/，見薪資差異段）。
- 多隊合計 2025-26 數據：BRef 各球員 splits 頁（Hunter、Harris、Jackson Jr.、Vincent、Green、Hayes、Thomas、Okogie）。

## 重要更正：任務提示的前提與查證結果不符（以查證為準，已寫入 JSON）

1. **Dennis Schroder 不在 2026-27 國王名單**。他 2025 年 7 月與國王簽 3 年 $44.4M，
   2026 年 2 月 1 日在三方交易中被送到騎士（國王換回 De'Andre Hunter，另送出 Keon Ellis、Dario Saric），
   2026 年 8 月又被交易到黃蜂。2026-27 他在夏洛特，不在 SAC。JSON 未收錄他。
2. **Dylan Harper 不是 2026 梯榜眼，是 2025 梯榜眼**。多個來源一致：2025 年選秀第 2 順位（RealGM、BRef 2025-26 新秀年、2026-27 為第 2 年），
   JSON 用 draftYear 2025、draftPick 2。
3. **Ace Bailey 不是 2026 梯第 5 順位，是 2025 梯第 5 順位**（同上，2026-27 為第 2 年），JSON 用 draftYear 2025、draftPick 5。
4. **2026 選秀真正的新秀**：SAC — Darius Acuff Jr. #7、Alex Karaban #29、Emanuel Sharp #45；
   SAS — Jayden Quaintance #20、Tarris Reed Jr. #26（金塊選下後交易選秀權至馬刺）、Ja'Kobi Gillespie #42（雙向）、Maliq Brown #44（雙向）；
   UTA — Darryn Peterson #2（榜眼）。

## Sacramento Kings（15 人，標準合約 15 人）

收錄：LaVine、Sabonis、Hunter、Murray、Monk、Acuff Jr.、Achiuwa、Raynaud、Karaban、Sharp、Plowden、Plumlee、Vincent、Simmons、Cardwell。
未收錄：雙向合約 Leaky Black、Jonathan Mogbo、Sean Pedulla（Wikipedia/BRef 標 TW）；
Nique Clifford（開季在隊，2026-11-08 交易至雷霆換兩個次輪籤，已排除）；
Killian Hayes（2025-26 季末在隊，2026-06-29 國王拒絕球隊選項成為自由球員，11 月簽約巴塞隆納，已排除；BRef 2026-27 名單頁仍列他但薪資欄空白，視為殘留資料）；
DeMar DeRozan（2026-07-06 被裁，薪資拉伸為死錢 $3,333,334，不在名單）；
Russell Westbrook、Drew Eubanks、Doug McDermott、Patrick Baldwin Jr.、Isaiah Stevens（2025-26 季後離隊）。

- Ben Simmons：2025-26 整季未打 NBA（休養復健），故 stats2025_26 全 null；2026 年 9 月與國王簽 1 年約，
  2026-10-18 練習中右腳阿基里斯腱撕裂，整季報銷。薪資 BRef 列 $2,449,421（斜體＝未全額保障）；
  另有多家報導稱合約總值 $3.5M，JSON 採 BRef 數字，guaranteed=false。
- Gabe Vincent：2025-26 合計 LAL 29 場＋ATL 24 場＝53 場（JSON 用合計值，BRef splits）；bpg 0.1 為 3 次阻攻／53 場四捨五入。
- De'Andre Hunter：2025-26 合計 CLE 43 場＋SAC 2 場＝45 場（JSON 用合計值）；他在國王僅打 2 場即因視網膜剝離手術賽季報銷。
- Mason Plumlee：2025-26 僅查到馬刺 6 場（7.8 分鐘、0.8 分），樣本極小，tsPct 0.926 為公式計算值，參考性低。
- LaVine：2025-26 國王 39 場（BRef 國王隊頁）；是否另有效力他隊未再查證，JSON 採國王隊頁數字。
  另據報導 LaVine 於 2026-06-29 執行球員選項（最後一年 $48,967,380），故 playerOption=false、yearsRemaining=0。
- Dylan Cardwell：薪資查不到（BRef payroll 無此人），salary2026_27=null；yearsRemaining=2、teamOption=true 依 RealGM（TO-2028、UFA-2029），
  guaranteed 查不到＝null。另有一說（Hoops Rumors，Clifford 交易報導）稱交易後國王只剩 13 張標準合約，
  與本檔 15 張標準合約的計數衝突，未能解決——可能為該報導計數時點或 Cardwell 合約性質認定不同，列此存疑。
- Achiuwa、Plowden 的 2027-28 年是否為球隊選項查不到，teamOption=null。
- yearsInTeam 採「含部分賽季在內的在隊賽季數」（如 Hunter 2025-26 季中加入＋2026-27＝2；Sabonis 2021-22 季中加入起算＝6）。

## San Antonio Spurs（15 人：標準合約 14 人＋雙向 1 人）

收錄：Fox、Vassell、Johnson、Wembanyama、Harris、Champagnie、Harper、Kornet、Castle、Barnes、Bryant、Quaintance、Reed Jr.、McLaughlin、Jones García（雙向）。
馬刺 2026-27 只有 14 張標準合約（BRef payroll 14 個薪資列），湊 15 人補進雙向合約的 David Jones García（2025-26 曾為馬刺出賽 11 場，三名雙向中唯一有上季 NBA 出賽者）；
另兩名雙向 Ja'Kobi Gillespie（2026 #42）、Maliq Brown（2026 #44）未收錄。
2025-26 在隊但已離隊者未收錄：Jeremy Sochan、Kelly Olynyk、Bismack Biyombo、Harrison Ingram（2026-27 轉至爵士雙向）、Lindy Waters III、Riley Minix、Stanley Umude、Mason Plumlee（轉至國王）。

- Jayden Quaintance：球衣號碼查不到＝null；2026 年 7 月半月板手術，報導稱預計缺席新秀賽季大部分或全部比賽。
  身高 BRef 2026-27 名單列 6-10（208cm），Wikipedia 列 6-9（206cm），採 BRef。
- Tarris Reed Jr.：2026 #26（金塊選下，選秀權交易至馬刺），4 年新秀合約、前兩年保障、第 3、4 年球隊選項（Hoops Rumors）；
  身高 BRef 列 6-11（211cm），Yardbarker 稱 6-10／270 磅，採 BRef（265 磅＝120kg）。
- Tobias Harris：2026 休賽期自由球員加盟；球衣號碼 Wikipedia 與 RealGM 皆為 23，ClutchPoints 列 12，採 23。
  2025-26 數據為活塞 63 場。
- Dylan Harper：見上方更正，2025 #2，非 2026 梯。
- 薪資差異（BRef payroll vs Spotrac 多年度表）：Fox $49,800,000 vs $49,500,000；Vassell $27,000,000 vs $27,500,000；
  Keldon Johnson $17,500,000 vs $18,000,000。JSON 採 BRef，差異列此。
- Wembanyama：2031-32 年為球員選項（RealGM 標 PO-2031），playerOption=true、yearsRemaining=5。
- Luke Kornet：2025-26 三分 0 出手，threePct=null；2028-29 年 $9,350,000 為球隊選項（Hoops Rumors／BRef 標示），teamOption=true。
- David Jones García：雙向合約，薪資、剩餘年限、保障與選項皆查不到＝null；國籍多明尼加。
- Champagnie yearsInTeam=5：2022-23 季中自費城轉至馬刺雙向起算，含部分賽季；若只計完整賽季為 4，定義見國王段。

## Utah Jazz（15 人，標準合約 15 人）

收錄：Jackson Jr.、Markkanen、Green、Peterson、Nurkić、Bailey、George、Okogie、Hayes、Sensabaugh、Mykhailiuk、Bamba、Filipowski、Collier、Thomas。
未收錄：雙向合約 Jonas Aidoo、Kobe Bufkin、Harrison Ingram；Tony Bradley（2026-10-17 認領，11-30 被裁，BRef 列死錢，排除）；
John Konchar、Vince Williams Jr.、Kyle Anderson、Walter Clayton Jr.、Taylor Hendricks 等人皆在 2026-02-03 Jaren Jackson Jr. 交易案中被送往灰熊（另含選秀權），
Walker Kessler 亦在該交易中離隊（爵士取得其交易特例），故皆不在 2026-27 名單；Cody Williams、Kevin Love、Oscar Tshiebwe 等 2025-26 在隊者亦已離隊。

- Darryn Peterson：2026 榜眼（#2），新秀，stats 全 null。
- Ace Bailey：見上方更正，2025 #5，非 2026 梯。
- Jaren Jackson Jr.：2025-26 合計 MEM 45 場＋UTA 3 場＝48 場（JSON 用合計值）；2026-02-03 自灰熊交易至爵士。
  2029-30 年為球員選項，playerOption=true、yearsRemaining=3。
- Jusuf Nurkić：2025-26 為爵士首季，41 場皆為爵士出賽（非多隊合計）。薪資差異：BRef $10,576,923，
  Hoops Rumors 稱本季 $11.5M、2027-28 $10.5M（2 年 $22M 總額一致，分年不同），nbasalaries 列 $11,458,333；JSON 採 BRef。
  身高 BRef 列 6-11（211cm），Wikipedia 列 7-0，採 BRef。
- Josh Green：2025-26 為黃蜂 58 場；Josh Okogie：2025-26 為火箭 78 場；Jaxson Hayes：2025-26 為湖人 66 場。
- Cam Thomas：2025-26 合計 BKN 24 場＋MIL 18 場＝42 場（JSON 用合計值）；2027-28 年是否為球隊選項查不到，teamOption=null。
- Mo Bamba：2025-26 僅查到爵士 2 場（BRef 爵士隊頁：19.0 分鐘、5.0 分、10.0 籃板）；是否另有效力他隊未確認，JSON 採爵士 2 場數字並列此存疑；
  三分與罰球皆 0 出手，threePct/ftPct=null。
- Jaxson Hayes：2025-26 三分 3 投 3 中，threePct=1.0（樣本極小）。
- Keyonte George：2026-27 年薪 $6,563,925 為新秀合約最後一年，2026 年 9 月簽的延長合約自 2027-28 起跳（$28.7M），yearsRemaining=5。
- Svi Mykhailiuk、Kyle Filipowski、Cam Thomas：BRef 薪資斜體＝未全額保障，guaranteed=false。
- Okogie、Hayes、Mykhailiuk、Bamba 的 2027-28 年球隊選項依 SI 爵士合約表（標 TO）；Collier、Filipowski 依 RealGM（TO-2027）。
- George 身高 BRef 列 6-4（193cm），Wikipedia 列 6-5，採 BRef；Mykhailiuk BRef 列 6-7（201cm），Wikipedia 列 6-6，採 BRef。

## 查不到的欄位（全隊共通）

- wingspanCm：全部 null，未找到可靠來源，未編造。
- hand：除 Ben Simmons 為左手（L）外皆填 R；未對每名球員逐一核對慣用手（新秀尤其如此），如有誤以官方資料為準。
- nameZh：部分較不知名／新秀球員（Acuff Jr.、Karaban、Sharp、Plowden、Cardwell、Quaintance、Reed Jr.、Jones García、Peterson 中文名已填寫者除外）留 null，未編譯名。
  Emanuel Sharp 另有美國／以色列雙重背景，JSON 國籍填 United States。
- yearsInTeam：以「在隊賽季數（含季中加入的部分賽季）」計；Champagnie（5）、Fox（3）、McLaughlin（3）、Hunter（2）、Sabonis（6）等含部分賽季者已在各隊段註明定義。
- 雙向合約球員的薪資皆為 null（雙向薪資非標準合約年薪，BRef payroll 亦無數字）。
