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
