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
