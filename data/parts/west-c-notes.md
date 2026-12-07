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
