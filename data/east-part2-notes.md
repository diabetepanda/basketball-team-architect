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
