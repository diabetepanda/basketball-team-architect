# 階段 7 十季連跑統計表

產生時間：2026-12-09T14:52:18.730Z；種子 1–10；10 季（2026–2035）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 20 | 90% |
| 2v7 | 20 | 50% |
| 3v6 | 20 | 50% |
| 4v5 | 20 | 65% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v1 | 4 | 100% |
| 1v2 | 5 | 80% |
| 1v3 | 5 | 80% |
| 1v4 | 12 | 66.7% |
| 1v5 | 7 | 85.7% |
| 1v6 | 1 | 100% |
| 1v7 | 4 | 50% |
| 1v8 | 20 | 90% |
| 2v3 | 4 | 50% |
| 2v6 | 7 | 57.1% |
| 2v7 | 20 | 50% |
| 3v4 | 1 | 0% |
| 3v5 | 1 | 100% |
| 3v6 | 20 | 50% |
| 3v7 | 6 | 66.7% |
| 4v5 | 20 | 65% |
| 4v6 | 3 | 33.3% |
| 4v7 | 1 | 0% |
| 4v8 | 2 | 0% |
| 6v7 | 5 | 40% |
| 6v8 | 2 | 100% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | NYK | 7 |
| 2027 | DET | 1 |
| 2028 | DET | 1 |
| 2029 | HOU | 8 |
| 2030 | DET | 1 |
| 2031 | SAS | 1 |
| 2032 | SAS | 2 |
| 2033 | SAC | 6 |
| 2034 | SAS | 1 |
| 2035 | BOS | 3 |

奪冠種子分布：1 種子 5 次、2 種子 1 次、3 種子 1 次、6 種子 1 次、7 種子 1 次、8 種子 1 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：10 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6 升至 2035 年 7.5、缺席 10+ 場由 9.3% 升至 17.5%；10 季平均 7 人次／隊、缺席 10+ 場 14.8%（目標 5–8 人次／隊、15–20%）。


10 季總計：受傷 2087 人次（每隊每季 7 人次）、重傷 329 人次（每隊每季 1.1 人）、平均每起缺席 11 場、永久下降 307 人、缺席 10+ 場球員平均 14.8%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 180 | 6 | 26 | 0.9 | 8.8 | 24 | 49 人（9.3%） |
| 2027 | 213 | 7.1 | 32 | 1.1 | 10.9 | 30 | 73 人（16.2%） |
| 2028 | 177 | 5.9 | 28 | 0.9 | 9.1 | 27 | 48 人（10.6%） |
| 2029 | 216 | 7.2 | 33 | 1.1 | 11.6 | 30 | 71 人（15.7%） |
| 2030 | 213 | 7.1 | 29 | 1 | 9.4 | 28 | 60 人（13.3%） |
| 2031 | 218 | 7.3 | 39 | 1.3 | 12 | 36 | 71 人（15.7%） |
| 2032 | 211 | 7 | 28 | 0.9 | 10.6 | 26 | 73 人（16.2%） |
| 2033 | 215 | 7.2 | 43 | 1.4 | 13.4 | 40 | 77 人（17.1%） |
| 2034 | 220 | 7.3 | 33 | 1.1 | 12.4 | 31 | 74 人（16.4%） |
| 2035 | 224 | 7.5 | 38 | 1.3 | 11.3 | 35 | 79 人（17.5%） |

## 表三：成長

| 年齡層 | 人數 | 10 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 3222 | +1.09 |
| 25-29 歲 | 2134 | +0.14 |
| 30-34 歲 | 1532 | -1.14 |
| 35+ 歲 | 361 | -3.02 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 98（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 96（29 歲、OKC）、Cade Cunningham 95（26 歲、DET）、Jalen Brunson 95（31 歲、NYK）、Nikola Jokic 95（32 歲、DEN）、Cooper Flagg 94（20 歲、DAL）、Jayson Tatum 93（29 歲、BOS）、Giannis Antetokounmpo 93（32 歲、MIA）、Alperen Sengun 92（25 歲、HOU）

**2028 季**：Cooper Flagg 98（21 歲、DAL）、Victor Wembanyama 97（24 歲、SAS）、Luka Doncic 97（29 歲、LAL）、Shai Gilgeous-Alexander 97（30 歲、OKC）、Cade Cunningham 95（27 歲、DET）、Nikola Jokic 94（33 歲、DEN）、Tyrese Maxey 93（27 歲、PHI）、Jalen Brunson 93（32 歲、NYK）、Giannis Antetokounmpo 92（33 歲、MIA）、Keyonte George 91（24 歲、UTA）

**2029 季**：Cooper Flagg 99（22 歲、DAL）、Victor Wembanyama 98（25 歲、SAS）、Cade Cunningham 98（28 歲、DET）、Luka Doncic 97（30 歲、LAL）、Shai Gilgeous-Alexander 96（31 歲、OKC）、Nikola Jokic 95（34 歲、DEN）、Stephon Castle 93（24 歲、SAS）、Tyrese Maxey 93（28 歲、PHI）、Jamal Murray 93（32 歲、DEN）、Scottie Barnes 92（28 歲、TOR）

**2030 季**：Victor Wembanyama 98（26 歲、SAS）、Cade Cunningham 98（29 歲、DET）、Luka Doncic 98（31 歲、LAL）、Cooper Flagg 96（23 歲、DAL）、Stephon Castle 95（25 歲、SAS）、Tyrese Maxey 95（29 歲、PHI）、Shai Gilgeous-Alexander 95（32 歲、MIL）、Nikola Jokic 93（35 歲、DEN）、Jalen Johnson 92（28 歲、ATL）、Jamal Murray 92（33 歲、DEN）

**2031 季**：Victor Wembanyama 98（27 歲、SAS）、Cade Cunningham 98（30 歲、DET）、Luka Doncic 98（32 歲、LAL）、Cooper Flagg 96（24 歲、DAL）、Stephon Castle 96（26 歲、SAS）、Tyrese Maxey 95（30 歲、PHI）、Shai Gilgeous-Alexander 94（33 歲、MIL）、Jalen Duren 91（27 歲、DET）、Jamal Murray 91（34 歲、GSW）、Donovan Clingan 90（27 歲、POR）

**2032 季**：Victor Wembanyama 98（28 歲、SAS）、Cooper Flagg 97（25 歲、DAL）、Stephon Castle 97（27 歲、SAS）、Cade Cunningham 97（31 歲、DET）、Luka Doncic 97（33 歲、LAL）、Tyrese Maxey 93（31 歲、PHI）、Donovan Clingan 92（28 歲、POR）、Shai Gilgeous-Alexander 92（34 歲、MIL）、Jalen Duren 91（28 歲、DET）、Josh Giddey 90（29 歲、CHI）

**2033 季**：Victor Wembanyama 98（29 歲、SAS）、Cooper Flagg 96（26 歲、DAL）、Stephon Castle 96（28 歲、SAS）、Cade Cunningham 96（32 歲、DET）、Luka Doncic 95（34 歲、LAL）、Jalen Duren 92（29 歲、DET）、Donovan Clingan 92（29 歲、POR）、Tyrese Maxey 92（32 歲、PHI）、Dylan Harper 90（27 歲、ATL）、Josh Giddey 90（30 歲、CHI）

**2034 季**：Victor Wembanyama 98（30 歲、SAS）、Cooper Flagg 96（27 歲、DAL）、Stephon Castle 96（29 歲、SAS）、Cade Cunningham 95（33 歲、DET）、Luka Doncic 93（35 歲、LAL）、Jalen Duren 92（30 歲、DET）、Donovan Clingan 92（30 歲、POR）、Tyrese Maxey 91（33 歲、PHI）、Josh Giddey 90（31 歲、CHI）、Chet Holmgren 90（32 歲、GSW）

**2035 季**：Cooper Flagg 98（28 歲、DAL）、Victor Wembanyama 98（31 歲、SAS）、Stephon Castle 95（30 歲、SAS）、Cade Cunningham 93（34 歲、SAC）、Donovan Clingan 91（31 歲、POR）、Jeremiah Fears 90（29 歲、NOP）、Jalen Duren 90（31 歲、DET）、Josh Giddey 90（32 歲、CHI）、Luka Doncic 90（36 歲、LAL）、Chet Holmgren 89（33 歲、GSW）

### 10 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 10 年後（2036 開季） |
|---|---|---|
| 均值 | 76.7 | 73.4 |
| 中位數 | 76 | 73 |
| p25 | 72 | 69 |
| p75 | 80 | 77 |
| 85+ 人數 | 58 | 24 |
| 80–84 人數 | 78 | 55 |
| 75–79 人數 | 184 | 116 |
| 70–74 人數 | 160 | 125 |
| <70 人數 | 48 | 131 |

10 年後前 10 名：Cooper Flagg 98（29 歲、DAL）、Victor Wembanyama 97（32 歲、SAS）、Stephon Castle 95（31 歲、SAS）、Jalen Duren 92（32 歲、NYK）、Donovan Clingan 91（32 歲、LAC）、Cade Cunningham 91（35 歲、SAC）、Jeremiah Fears 90（30 歲、NOP）、Josh Giddey 89（33 歲、CHI）、Chet Holmgren 88（34 歲、GSW）、Meleek Thomas 87（30 歲、MIA）

註：初始分布為 2026 開季全部 528 名有隊球員（含 78 名雙向合約，多為年輕低能力者）；10 年後分布為 2036 開季名單內 450 人（雙向名額多已空出）。任務書參考值「中位數 75／均值約 77」為約數；實測初始均值 76.7、中位數 76（僅標準名單 450 人時均值 78.1、中位數 77）。10 年後均值 74.2，仍有通縮（−2.5），但較調校前（名單均值 78.1→73.8，−4.3）明顯改善；85+ 由 58 降至 29 人，仍在流失。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：350 人（2027、2028、2029、2030、2031 屆，5 年後量測）。

前 5 順位 bust：10/23（43.5%）；15 順位以後 steal：4/230（1.7%）；落選 steal：0/53。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 23 | 69.4 | 75.2 |
| 6-14 | 44 | 68.6 | 73.7 |
| 15-30 | 80 | 65.1 | 69.8 |
| 31-60 | 150 | 61.9 | 67.4 |
| undrafted | 53 | 61 | 65.9 |

典型 bust：Caleb Gaskins（2027 年第 1 順位，選秀時 67 → 5 年後 70）、Thomas Haugh（2027 年第 4 順位，選秀時 69 → 5 年後 71）、Quentin Williams（2028 年第 1 順位，選秀時 72 → 5 年後 74）、Marquis Anderson（2028 年第 2 順位，選秀時 66 → 5 年後 69）、Jaylen Davis（2029 年第 2 順位，選秀時 69 → 5 年後 73）。

典型 steal：Jalen Moore（2030 年第 15 順位，選秀時 72 → 5 年後 79）、Ivan Kharchenkov（2027 年第 18 順位，選秀時 69 → 5 年後 78）、Malachi Scott（2029 年第 21 順位，選秀時 68 → 5 年後 78）、Cameron Thompson（2030 年第 16 順位，選秀時 72 → 5 年後 78）。

## 表五：退休

10 季總計退休 448 人，平均年齡 32.2 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall |
|---|---|---|---|
| 2026 | 5 | 37.8 | 77.4 |
| 2027 | 21 | 31.4 | 72.7 |
| 2028 | 41 | 32.2 | 70.4 |
| 2029 | 34 | 32.5 | 69.8 |
| 2030 | 41 | 31.3 | 70.5 |
| 2031 | 50 | 31.9 | 70.9 |
| 2032 | 47 | 30.9 | 70.1 |
| 2033 | 60 | 30.5 | 68.6 |
| 2034 | 63 | 31.1 | 68.3 |
| 2035 | 86 | 32.2 | 68.4 |

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

10 季平均超稅 5.3 隊；補發 43 隊次、$945.4M；明星留人 85.4%（135/158）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 0 | $0.0M | 12/14 | $3.0M |
| 2027 | $176.5M | $158.9M | $197.3M | 12 | 0 | $0.0M | 14/16 | $2.8M |
| 2028 | $188.9M | $170M | $212.7M | 9 | 0 | $0.0M | 13/13 | $3.0M |
| 2029 | $202.1M | $181.9M | $216.9M | 6 | 0 | $0.0M | 15/20 | $3.2M |
| 2030 | $216.2M | $194.6M | $229.3M | 5 | 1 | $3.4M | 17/19 | $3.4M |
| 2031 | $231.4M | $208.2M | $234.3M | 1 | 1 | $0.6M | 14/15 | $7.3M |
| 2032 | $247.6M | $222.8M | $237.3M | 4 | 4 | $32.4M | 16/19 | $17.4M |
| 2033 | $264.9M | $238.4M | $247.4M | 2 | 11 | $242.9M | 17/19 | $25.8M |
| 2034 | $283.4M | $255.1M | $258.6M | 1 | 12 | $177.4M | 8/11 | $27.7M |
| 2035 | $303.3M | $272.9M | $272.9M | 1 | 14 | $488.7M | 9/12 | $29.6M |

補滿單張最高（10 季）：$29.6M（2035 季 Cam Christie／CHI，OVR 72，capSpace）；空間例外補滿共 47 張、$978.1M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

10 季後存檔 5.75 MB（須 < 6 MB）。拆解：{"players":2.54,"games":0.36,"history":1.35,"contracts":0.26,"seasonHistory":2.71,"transactions":1.48,"archivedGames":2.35,"prospects":0,"draftHistory":0.31}。

選秀 10 屆：AI 平均順位差 7.8（前 5 順位 5）、球探平均絕對誤差 2.4、首輪簽約 295 人、次輪簽約 296 人。

每屆強度：2027 年 0.97（普通年）、2028 年 1.01（普通年）、2029 年 0.92（普通年）、2030 年 1.07（普通年）、2031 年 0.8（弱年）、2032 年 0.97（普通年）、2033 年 1.1（普通年）、2034 年 1.05（普通年）、2035 年 0.99（普通年）、2036 年 0.93（普通年）。
