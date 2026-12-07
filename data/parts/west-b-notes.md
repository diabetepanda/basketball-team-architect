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
