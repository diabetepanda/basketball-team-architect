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
