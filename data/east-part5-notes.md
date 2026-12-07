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
