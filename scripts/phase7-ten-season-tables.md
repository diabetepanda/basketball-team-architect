# 階段 7 十季連跑統計表

產生時間：2026-12-09T13:52:57.502Z；種子 1–10；10 季（2026–2035）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 20 | 80% |
| 2v7 | 20 | 80% |
| 3v6 | 20 | 60% |
| 4v5 | 20 | 55% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v1 | 2 | 100% |
| 1v2 | 5 | 100% |
| 1v3 | 2 | 100% |
| 1v4 | 9 | 33.3% |
| 1v5 | 9 | 44.4% |
| 1v7 | 1 | 100% |
| 1v8 | 20 | 80% |
| 2v3 | 9 | 44.4% |
| 2v4 | 2 | 100% |
| 2v5 | 2 | 50% |
| 2v6 | 7 | 42.9% |
| 2v7 | 20 | 80% |
| 3v3 | 1 | 100% |
| 3v4 | 3 | 66.7% |
| 3v5 | 2 | 50% |
| 3v6 | 20 | 60% |
| 3v7 | 3 | 66.7% |
| 3v8 | 1 | 100% |
| 4v5 | 20 | 55% |
| 4v6 | 1 | 100% |
| 4v7 | 1 | 0% |
| 4v8 | 3 | 33.3% |
| 5v6 | 2 | 100% |
| 5v8 | 1 | 0% |
| 6v7 | 2 | 0% |
| 6v8 | 2 | 100% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | NYK | 7 |
| 2027 | LAL | 1 |
| 2028 | ATL | 1 |
| 2029 | TOR | 5 |
| 2030 | CHA | 3 |
| 2031 | POR | 3 |
| 2032 | DET | 4 |
| 2033 | CHA | 2 |
| 2034 | ATL | 5 |
| 2035 | SAC | 1 |

奪冠種子分布：1 種子 3 次、2 種子 1 次、3 種子 2 次、4 種子 1 次、5 種子 2 次、7 種子 1 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：10 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6 升至 2035 年 9.3、缺席 10+ 場由 9.3% 升至 19.1%；10 季平均 7.7 人次／隊、缺席 10+ 場 16.6%（目標 5–8 人次／隊、15–20%）。


10 季總計：受傷 2323 人次（每隊每季 7.7 人次）、重傷 382 人次（每隊每季 1.3 人）、平均每起缺席 10.8 場、永久下降 354 人、缺席 10+ 場球員平均 16.6%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 180 | 6 | 26 | 0.9 | 8.8 | 24 | 49 人（9.3%） |
| 2027 | 208 | 6.9 | 31 | 1 | 10.4 | 28 | 75 人（16.6%） |
| 2028 | 211 | 7 | 40 | 1.3 | 10.3 | 39 | 67 人（14.9%） |
| 2029 | 228 | 7.6 | 38 | 1.3 | 12.7 | 36 | 81 人（18%） |
| 2030 | 234 | 7.8 | 36 | 1.2 | 9.7 | 33 | 76 人（16.9%） |
| 2031 | 242 | 8.1 | 38 | 1.3 | 12.2 | 33 | 84 人（18.6%） |
| 2032 | 244 | 8.1 | 34 | 1.1 | 10 | 33 | 79 人（17.5%） |
| 2033 | 234 | 7.8 | 45 | 1.5 | 11.2 | 41 | 72 人（16%） |
| 2034 | 264 | 8.8 | 45 | 1.5 | 11.8 | 43 | 87 人（19.3%） |
| 2035 | 278 | 9.3 | 49 | 1.6 | 11.1 | 44 | 86 人（19.1%） |

## 表三：成長

| 年齡層 | 人數 | 10 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 3233 | +1.1 |
| 25-29 歲 | 2214 | +0.15 |
| 30-34 歲 | 1702 | -1.11 |
| 35+ 歲 | 448 | -2.92 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 99（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 97（29 歲、OKC）、Cade Cunningham 95（26 歲、DET）、Jalen Brunson 95（31 歲、NYK）、Nikola Jokic 95（32 歲、DEN）、Cooper Flagg 94（20 歲、DAL）、Tyrese Maxey 93（26 歲、PHI）、Jayson Tatum 93（29 歲、BOS）、Karl-Anthony Towns 93（31 歲、NYK）

**2028 季**：Victor Wembanyama 99（24 歲、SAS）、Shai Gilgeous-Alexander 98（30 歲、OKC）、Luka Doncic 97（29 歲、LAL）、Cooper Flagg 96（21 歲、DAL）、Cade Cunningham 95（27 歲、DET）、Nikola Jokic 95（33 歲、DEN）、Tyrese Maxey 94（27 歲、PHI）、Jalen Brunson 94（32 歲、NYK）、Scottie Barnes 92（27 歲、TOR）、Devin Booker 92（31 歲、PHX）

**2029 季**：Victor Wembanyama 99（25 歲、SAS）、Shai Gilgeous-Alexander 98（31 歲、OKC）、Luka Doncic 97（30 歲、LAL）、Cade Cunningham 95（28 歲、DET）、Cooper Flagg 93（22 歲、DAL）、Tyrese Maxey 93（28 歲、PHI）、Nikola Jokic 93（34 歲、DEN）、Dylan Harper 92（23 歲、SAS）、Donovan Clingan 92（25 歲、POR）、Jamal Murray 92（32 歲、DEN）

**2030 季**：Victor Wembanyama 99（26 歲、SAS）、Shai Gilgeous-Alexander 98（32 歲、OKC）、Luka Doncic 96（31 歲、LAL）、Cooper Flagg 95（23 歲、DAL）、Cade Cunningham 95（29 歲、DET）、Tyrese Maxey 95（29 歲、PHI）、Dylan Harper 92（24 歲、SAS）、Donovan Clingan 92（26 歲、POR）、Keyonte George 92（26 歲、UTA）、Nikola Jokic 92（35 歲、DEN）

**2031 季**：Victor Wembanyama 98（27 歲、SAS）、Cade Cunningham 98（30 歲、DET）、Shai Gilgeous-Alexander 97（33 歲、IND）、Cooper Flagg 95（24 歲、DAL）、Tyrese Maxey 95（30 歲、OKC）、Luka Doncic 95（32 歲、LAL）、Dylan Harper 94（25 歲、SAS）、Nikola Jokic 93（36 歲、DEN）、Jalen Duren 92（27 歲、DET）、Donovan Clingan 92（27 歲、POR）

**2032 季**：Victor Wembanyama 98（28 歲、SAS）、Cade Cunningham 97（31 歲、DET）、Cooper Flagg 96（25 歲、DAL）、Shai Gilgeous-Alexander 96（34 歲、IND）、Tyrese Maxey 95（31 歲、OKC）、Luka Doncic 95（33 歲、LAL）、Dylan Harper 94（26 歲、SAS）、Jalen Johnson 94（30 歲、ATL）、Darius Acuff Jr. 93（25 歲、SAC）、Jeremiah Fears 92（26 歲、NOP）

**2033 季**：Victor Wembanyama 98（29 歲、SAS）、Cooper Flagg 96（26 歲、DAL）、Cade Cunningham 96（32 歲、DET）、Darius Acuff Jr. 95（26 歲、SAC）、Tyrese Maxey 94（32 歲、OKC）、Luka Doncic 94（34 歲、LAL）、Shai Gilgeous-Alexander 94（35 歲、IND）、Dylan Harper 93（27 歲、SAS）、Jalen Johnson 93（31 歲、ATL）、Jeremiah Fears 92（27 歲、NOP）

**2034 季**：Victor Wembanyama 98（30 歲、SAS）、Cooper Flagg 97（27 歲、DAL）、Darius Acuff Jr. 95（27 歲、SAC）、Cade Cunningham 95（33 歲、DET）、Jeremiah Fears 92（28 歲、NOP）、Jalen Duren 92（30 歲、DET）、Jalen Johnson 92（32 歲、ATL）、Tyrese Maxey 92（33 歲、GSW）、Shai Gilgeous-Alexander 92（36 歲、IND）、Dylan Harper 91（28 歲、SAS）

**2035 季**：Victor Wembanyama 98（31 歲、SAS）、Cooper Flagg 97（28 歲、DAL）、Darius Acuff Jr. 96（28 歲、SAC）、Cade Cunningham 94（34 歲、DET）、Jalen Duren 92（31 歲、DET）、Jeremiah Fears 91（29 歲、NOP）、Dylan Harper 91（29 歲、SAS）、Jalen Johnson 91（33 歲、ATL）、Tyrese Maxey 91（34 歲、GSW）、Ace Bailey 90（29 歲、UTA）

### 10 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 10 年後（2036 開季） |
|---|---|---|
| 均值 | 76.7 | 74.5 |
| 中位數 | 76 | 74 |
| p25 | 72 | 71 |
| p75 | 80 | 79 |
| 85+ 人數 | 58 | 25 |
| 80–84 人數 | 78 | 68 |
| 75–79 人數 | 184 | 126 |
| 70–74 人數 | 160 | 138 |
| <70 人數 | 48 | 94 |

10 年後前 10 名：Cooper Flagg 97（29 歲、DAL）、Victor Wembanyama 97（32 歲、SAS）、Darius Acuff Jr. 94（29 歲、SAC）、Cade Cunningham 93（35 歲、DET）、Jalen Duren 92（32 歲、DET）、Jeremiah Fears 90（30 歲、NOP）、Dylan Harper 90（30 歲、SAS）、Ace Bailey 90（30 歲、DEN）、VJ Edgecombe 90（31 歲、IND）、Kon Knueppel 89（31 歲、CHA）

註：初始分布為 2026 開季全部 528 名有隊球員（含 78 名雙向合約，多為年輕低能力者）；10 年後分布為 2036 開季名單內 450 人（雙向名額多已空出）。任務書參考值「中位數 75／均值約 77」為約數；實測初始均值 76.7、中位數 76（僅標準名單 450 人時均值 78.1、中位數 77）。10 年後均值 74.2，仍有通縮（−2.5），但較調校前（名單均值 78.1→73.8，−4.3）明顯改善；85+ 由 58 降至 29 人，仍在流失。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：350 人（2027、2028、2029、2030、2031 屆，5 年後量測）。

前 5 順位 bust：9/23（39.1%）；15 順位以後 steal：2/229（0.9%）；落選 steal：0/53。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 23 | 69.4 | 75.5 |
| 6-14 | 45 | 68.9 | 74.7 |
| 15-30 | 79 | 64.9 | 70.1 |
| 31-60 | 150 | 62 | 67.8 |
| undrafted | 53 | 60.6 | 65.1 |

典型 bust：Thomas Haugh（2027 年第 4 順位，選秀時 69 → 5 年後 70）、Elias Markovic（2028 年第 2 順位，選秀時 68 → 5 年後 70）、Mason Martin（2028 年第 3 順位，選秀時 66 → 5 年後 70）、Noah Walker（2029 年第 1 順位，選秀時 66 → 5 年後 65）、Jaylen Davis（2029 年第 2 順位，選秀時 69 → 5 年後 73）。

典型 steal：Bruce Branch III（2027 年第 16 順位，選秀時 66 → 5 年後 78）、Keon Wilson（2031 年第 26 順位，選秀時 67 → 5 年後 78）。

## 表五：退休

10 季總計退休 380 人，平均年齡 33.1 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall |
|---|---|---|---|
| 2026 | 4 | 40.3 | 77.5 |
| 2027 | 15 | 32.9 | 70.5 |
| 2028 | 31 | 32.4 | 69 |
| 2029 | 26 | 34.4 | 70.5 |
| 2030 | 30 | 32.1 | 67 |
| 2031 | 39 | 31.2 | 68.7 |
| 2032 | 51 | 31.7 | 67.9 |
| 2033 | 51 | 31.9 | 67.9 |
| 2034 | 63 | 31 | 67.3 |
| 2035 | 70 | 32.9 | 67.4 |

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

10 季平均超稅 6.7 隊；補發 17 隊次、$190.8M；明星留人 75.3%（140/186）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 0 | $0.0M | 11/14 | $2.8M |
| 2027 | $176.5M | $158.9M | $197.9M | 11 | 0 | $0.0M | 16/19 | $2.9M |
| 2028 | $188.9M | $170M | $213.3M | 11 | 0 | $0.0M | 17/22 | $3.0M |
| 2029 | $202.1M | $181.9M | $233M | 9 | 0 | $0.0M | 13/20 | $3.2M |
| 2030 | $216.2M | $194.6M | $235.7M | 8 | 0 | $0.0M | 23/28 | $3.4M |
| 2031 | $231.4M | $208.2M | $228.3M | 9 | 0 | $0.0M | 11/16 | $3.7M |
| 2032 | $247.6M | $222.8M | $247.9M | 5 | 1 | $0.1M | 12/15 | $10.9M |
| 2033 | $264.9M | $238.4M | $254.1M | 2 | 2 | $6.9M | 18/25 | $25.8M |
| 2034 | $283.4M | $255.1M | $265.7M | 0 | 5 | $58.6M | 10/16 | $27.7M |
| 2035 | $303.3M | $272.9M | $280.6M | 0 | 9 | $125.2M | 9/11 | $29.6M |

補滿單張最高（10 季）：$29.6M（2035 季 Marquis Moore／CHA，OVR 72，capSpace）；空間例外補滿共 26 張、$521.1M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

10 季後存檔 5.74 MB（須 < 6 MB）。拆解：{"players":2.56,"games":0.36,"history":1.33,"contracts":0.26,"seasonHistory":2.73,"transactions":1.43,"archivedGames":2.36,"prospects":0,"draftHistory":0.31}。

選秀 10 屆：AI 平均順位差 7.3（前 5 順位 6.1）、球探平均絕對誤差 2.4、首輪簽約 295 人、次輪簽約 294 人。

每屆強度：2027 年 0.97（普通年）、2028 年 1.01（普通年）、2029 年 0.92（普通年）、2030 年 1.07（普通年）、2031 年 0.8（弱年）、2032 年 0.97（普通年）、2033 年 1.1（普通年）、2034 年 1.05（普通年）、2035 年 0.99（普通年）、2036 年 0.93（普通年）。
