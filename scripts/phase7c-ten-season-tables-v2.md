# 階段 7 第二輪修正（7c）十季連跑統計表

產生時間：2026-12-10T10:00:30.751Z；種子 1–10；10 季（2026–2035）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 20 | 95% |
| 2v7 | 20 | 80% |
| 3v6 | 20 | 65% |
| 4v5 | 20 | 60% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v2 | 3 | 0% |
| 1v3 | 3 | 0% |
| 1v4 | 13 | 38.5% |
| 1v5 | 7 | 42.9% |
| 1v6 | 3 | 66.7% |
| 1v8 | 20 | 95% |
| 2v3 | 12 | 50% |
| 2v4 | 4 | 0% |
| 2v5 | 1 | 0% |
| 2v6 | 6 | 50% |
| 2v7 | 20 | 80% |
| 3v4 | 4 | 75% |
| 3v5 | 5 | 60% |
| 3v6 | 20 | 65% |
| 3v7 | 2 | 50% |
| 4v4 | 1 | 100% |
| 4v5 | 20 | 60% |
| 4v6 | 1 | 100% |
| 4v7 | 1 | 100% |
| 5v7 | 1 | 100% |
| 5v8 | 1 | 100% |
| 6v7 | 2 | 50% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | ORL | 4 |
| 2027 | DET | 5 |
| 2028 | OKC | 5 |
| 2029 | DEN | 4 |
| 2030 | ATL | 2 |
| 2031 | UTA | 3 |
| 2032 | PHI | 3 |
| 2033 | LAC | 4 |
| 2034 | TOR | 2 |
| 2035 | ATL | 3 |

奪冠種子分布：2 種子 2 次、3 種子 3 次、4 種子 3 次、5 種子 2 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：10 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6.2 升至 2035 年 7.8、缺席 10+ 場由 10.2% 升至 15.3%；10 季平均 7.3 人次／隊、缺席 10+ 場 14.6%（目標 5–8 人次／隊、15–20%）。


10 季總計：受傷 2185 人次（每隊每季 7.3 人次）、重傷 345 人次（每隊每季 1.2 人）、平均每起缺席 11 場、永久下降 317 人、缺席 10+ 場球員平均 14.6%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 185 | 6.2 | 27 | 0.9 | 8.9 | 25 | 54 人（10.2%） |
| 2027 | 225 | 7.5 | 38 | 1.3 | 12.7 | 35 | 82 人（17%） |
| 2028 | 208 | 6.9 | 30 | 1 | 9.9 | 25 | 61 人（12.6%） |
| 2029 | 228 | 7.6 | 41 | 1.4 | 12.4 | 39 | 74 人（15.5%） |
| 2030 | 223 | 7.4 | 30 | 1 | 10.6 | 27 | 70 人（14.6%） |
| 2031 | 227 | 7.6 | 31 | 1 | 11.6 | 26 | 78 人（16.2%） |
| 2032 | 219 | 7.3 | 34 | 1.1 | 9.8 | 31 | 72 人（14.9%） |
| 2033 | 224 | 7.5 | 42 | 1.4 | 12.6 | 40 | 76 人（15.4%） |
| 2034 | 212 | 7.1 | 36 | 1.2 | 11.6 | 34 | 70 人（13.9%） |
| 2035 | 234 | 7.8 | 36 | 1.2 | 10.3 | 35 | 78 人（15.3%） |

## 表三：成長

| 年齡層 | 人數 | 10 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 2514 | +1.65 |
| 25-29 歲 | 1808 | +0.41 |
| 30-34 歲 | 1262 | -1.07 |
| 35+ 歲 | 305 | -2.73 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 99（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 97（29 歲、OKC）、Cooper Flagg 95（20 歲、DAL）、Cade Cunningham 95（26 歲、DET）、Tyrese Maxey 95（26 歲、PHI）、Anthony Edwards 95（26 歲、MIN）、Jayson Tatum 95（29 歲、BOS）、Giannis Antetokounmpo 95（32 歲、MIA）、Nikola Jokic 95（32 歲、DEN）

**2028 季**：Cooper Flagg 99（21 歲、DAL）、Victor Wembanyama 99（24 歲、SAS）、Shai Gilgeous-Alexander 97（30 歲、OKC）、Luka Doncic 96（29 歲、LAL）、Cade Cunningham 95（27 歲、DET）、Tyrese Maxey 95（27 歲、PHI）、Anthony Edwards 95（27 歲、MIN）、Jayson Tatum 94（30 歲、BOS）、Giannis Antetokounmpo 94（33 歲、MIA）、Nikola Jokic 94（33 歲、DEN）

**2029 季**：Cooper Flagg 99（22 歲、DAL）、Victor Wembanyama 99（25 歲、SAS）、Luka Doncic 96（30 歲、LAL）、Shai Gilgeous-Alexander 96（31 歲、OKC）、Cade Cunningham 95（28 歲、DET）、Tyrese Maxey 95（28 歲、PHI）、Anthony Edwards 95（28 歲、MIN）、Jayson Tatum 94（31 歲、IND）、Giannis Antetokounmpo 93（34 歲、MIA）、Nikola Jokic 93（34 歲、DEN）

**2030 季**：Cooper Flagg 99（23 歲、DAL）、Victor Wembanyama 99（26 歲、SAS）、Luka Doncic 96（31 歲、LAL）、Shai Gilgeous-Alexander 96（32 歲、OKC）、Tyrese Maxey 95（29 歲、PHI）、Cade Cunningham 94（29 歲、DET）、Anthony Edwards 94（29 歲、MIN）、Amen Thompson 93（27 歲、HOU）、Jayson Tatum 93（32 歲、IND）、Darius Acuff Jr. 92（23 歲、SAC）

**2031 季**：Cooper Flagg 99（24 歲、DAL）、Victor Wembanyama 99（27 歲、SAS）、Tyrese Maxey 95（30 歲、PHI）、Luka Doncic 95（32 歲、LAL）、Shai Gilgeous-Alexander 95（33 歲、OKC）、Darius Acuff Jr. 94（24 歲、SAC）、Amen Thompson 94（28 歲、HOU）、Cade Cunningham 94（30 歲、DET）、AJ Dybantsa 92（24 歲、WAS）、Stephon Castle 92（26 歲、SAS）

**2032 季**：Cooper Flagg 99（25 歲、DAL）、Victor Wembanyama 99（28 歲、SAS）、Darius Acuff Jr. 95（25 歲、SAC）、Tyrese Maxey 95（31 歲、PHI）、Luka Doncic 95（33 歲、LAL）、Amen Thompson 94（29 歲、HOU）、Shai Gilgeous-Alexander 94（34 歲、OKC）、Caleb Wilson 93（26 歲、CHI）、Cade Cunningham 93（31 歲、DET）、AJ Dybantsa 92（25 歲、WAS）

**2033 季**：Cooper Flagg 99（26 歲、DAL）、Victor Wembanyama 99（29 歲、SAS）、Darius Acuff Jr. 95（26 歲、SAC）、Amen Thompson 94（30 歲、HOU）、Tyrese Maxey 94（32 歲、PHI）、Luka Doncic 93（34 歲、LAL）、AJ Dybantsa 92（26 歲、WAS）、Caleb Wilson 92（27 歲、CHI）、Stephon Castle 92（28 歲、SAS）、Keyonte George 92（29 歲、UTA）

**2034 季**：Cooper Flagg 99（27 歲、DAL）、Victor Wembanyama 99（30 歲、SAS）、Darius Acuff Jr. 95（27 歲、SAC）、Amen Thompson 94（31 歲、HOU）、Caleb Wilson 93（28 歲、CHI）、Tyrese Maxey 93（33 歲、DEN）、AJ Dybantsa 92（27 歲、WAS）、Stephon Castle 92（29 歲、SAS）、Keyonte George 92（30 歲、UTA）、Cameron Boozer 91（27 歲、MEM）

**2035 季**：Cooper Flagg 99（28 歲、DAL）、Victor Wembanyama 99（31 歲、SAS）、Darius Acuff Jr. 95（28 歲、SAC）、Amen Thompson 94（32 歲、HOU）、Caleb Wilson 92（29 歲、CHI）、Tyrese Maxey 92（34 歲、DEN）、AJ Dybantsa 91（28 歲、WAS）、Dylan Harper 91（29 歲、SAS）、Stephon Castle 91（30 歲、SAS）、Keyonte George 91（31 歲、UTA）

### 10 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 10 年後（2036 開季） |
|---|---|---|
| 均值 | 76.7 | 75.1 |
| 中位數 | 76 | 75 |
| p25 | 72 | 71 |
| p75 | 80 | 79 |
| 85+ 人數 | 58 | 39 |
| 80–84 人數 | 78 | 74 |
| 75–79 人數 | 184 | 156 |
| 70–74 人數 | 160 | 140 |
| <70 人數 | 48 | 89 |

10 年後前 10 名：Cooper Flagg 99（29 歲、DAL）、Victor Wembanyama 98（32 歲、SAS）、Amen Thompson 93（33 歲、HOU）、Caleb Wilson 92（30 歲、CHI）、AJ Dybantsa 91（29 歲、WAS）、Dylan Harper 90（30 歲、SAS）、Stephon Castle 90（31 歲、SAS）、Keyonte George 90（32 歲、UTA）、Tyrese Maxey 90（35 歲、DEN）、Cameron Boozer 89（29 歲、MEM）

### 逐季聯盟平均 OVR、85+ 與 90+ 人數（開季）

| 賽季 | 平均 OVR | 85+ 人數 | 90+ 人數 |
|---|---|---|---|
| 2026 | 76.7 | 58 | 27 |
| 2027 | 77 | 63 | 26 |
| 2028 | 76.9 | 60 | 27 |
| 2029 | 77.1 | 63 | 27 |
| 2030 | 77 | 67 | 26 |
| 2031 | 76.6 | 65 | 21 |
| 2032 | 76.6 | 60 | 20 |
| 2033 | 76 | 55 | 16 |
| 2034 | 75.7 | 53 | 12 |
| 2035 | 75.4 | 47 | 10 |

註：初始分布為 2026 開季全部 528 名有隊球員；10 年後分布為 2036 開季名單內 498 人。均值由 76.7 變為 75.1（差 -1.6，目標：10 季後與開局相差 1 以內）；85+ 由 58 變為 39 人（目標：每季約 40–60 人）。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：350 人（2027、2028、2029、2030、2031 屆，5 年後量測）。

前 5 順位 bust：5/24（20.8%）；15 順位以後 steal：7/230（3%）；落選 steal：1/53。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 24 | 69.7 | 78.6 |
| 6-14 | 43 | 68.6 | 77.9 |
| 15-30 | 80 | 65.2 | 72.1 |
| 31-60 | 150 | 61.8 | 68.5 |
| undrafted | 53 | 60.8 | 64.4 |

典型 bust：Caleb Brooks（2028 年第 4 順位，選秀時 66 → 5 年後 71）、Elias Markovic（2028 年第 5 順位，選秀時 68 → 5 年後 69）、Leo Costa（2030 年第 3 順位，選秀時 73 → 5 年後 74）、DeAndre Green（2030 年第 4 順位，選秀時 73 → 5 年後 74）、Chris Baker（2031 年第 4 順位，選秀時 66 → 5 年後 70）。

典型 steal：Sayon Keita（2027 年第 22 順位，選秀時 63 → 5 年後 79）、Cameron Thompson（2030 年第 15 順位，選秀時 72 → 5 年後 79）、Derek Martin（2030 年第 18 順位，選秀時 68 → 5 年後 79）、Ethan Walker（2031 年第 23 順位，選秀時 69 → 5 年後 79）、Cole Mitchell（2028 年第 17 順位，選秀時 70 → 5 年後 78）。

## 表五：退休

10 季總計退休 638 人，平均年齡 28 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall | 聯盟球員總數 |
|---|---|---|---|---|
| 2026 | 13 | 29 | 69.2 | 528 |
| 2027 | 56 | 27.3 | 69.7 | 585 |
| 2028 | 78 | 28.4 | 69.7 | 599 |
| 2029 | 74 | 28.2 | 69.3 | 591 |
| 2030 | 66 | 26.9 | 70.2 | 587 |
| 2031 | 83 | 28.2 | 69 | 591 |
| 2032 | 67 | 26.5 | 68.4 | 578 |
| 2033 | 62 | 29.1 | 70.1 | 581 |
| 2034 | 61 | 27.5 | 69.2 | 589 |
| 2035 | 78 | 28.8 | 69.4 | 598 |

10 季退休原因合計：能力下滑 41 人、年齡偏大、能力下滑 28 人、年滿 40 歲且能力低於輪替水準 9 人、長期無合約，離開聯盟（海外） 545 人、重傷後退化（生涯 2 次以上重傷） 15 人。

### 每季最年輕的 5 位退休者

**2026 季**：Malachi Clark 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Mason Anderson 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Pryce Sandfort 22 歲、OVR 67（長期無合約，離開聯盟（海外））、Joseph Tugler 22 歲、OVR 62（長期無合約，離開聯盟（海外））、Milan Momcilovic 22 歲、OVR 62（長期無合約，離開聯盟（海外））

**2027 季**：Tomas Szabo 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Kevin Hall 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Chris Adams 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Anthony Wright 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Chris Anderson 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2028 季**：Malik Harris 19 歲、OVR 63（長期無合約，離開聯盟（海外））、Chris Mitchell 19 歲、OVR 63（長期無合約，離開聯盟（海外））、Jalen Thompson 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Xavier Nelson 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Devon Green 20 歲、OVR 67（長期無合約，離開聯盟（海外））

**2029 季**：Derek Moore 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Dante King 19 歲、OVR 63（長期無合約，離開聯盟（海外））、Devon Cook 19 歲、OVR 62（長期無合約，離開聯盟（海外））、Cameron Lewis 20 歲、OVR 69（長期無合約，離開聯盟（海外））、Owen Miller 20 歲、OVR 67（長期無合約，離開聯盟（海外））

**2030 季**：Terrence Scott 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Ethan Garcia 19 歲、OVR 68（長期無合約，離開聯盟（海外））、Chris Taylor 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Derek Brooks 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Owen Brown 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2031 季**：Emil Mensah 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Jordan Garcia 19 歲、OVR 62（長期無合約，離開聯盟（海外））、Tariq Murphy 19 歲、OVR 62（長期無合約，離開聯盟（海外））、Owen Bell 20 歲、OVR 66（長期無合約，離開聯盟（海外））、Julian Miller 20 歲、OVR 64（長期無合約，離開聯盟（海外））

**2032 季**：Desmond Johnson 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Yannick Kovacs 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Cameron Thomas 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Mateo Markovic 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Desmond Davis 19 歲、OVR 66（長期無合約，離開聯盟（海外））

**2033 季**：Emil Kovac 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Terrence Morgan 19 歲、OVR 68（長期無合約，離開聯盟（海外））、Austin Murphy 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Kevin Moore 20 歲、OVR 66（長期無合約，離開聯盟（海外））、Marcus Wilson 20 歲、OVR 63（長期無合約，離開聯盟（海外））

**2034 季**：Chris Jackson 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Emil Weber 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Zoran Markovic 19 歲、OVR 65（長期無合約，離開聯盟（海外））、Austin Mitchell 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Quentin Thomas 20 歲、OVR 69（長期無合約，離開聯盟（海外））

**2035 季**：Tyrese Harris 18 歲、OVR 64（長期無合約，離開聯盟（海外））、Andre Martin 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Cole Taylor 19 歲、OVR 65（長期無合約，離開聯盟（海外））、Keon Rivera 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Kevin Davis 19 歲、OVR 60（長期無合約，離開聯盟（海外））

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

10 季平均超稅 6.5 隊；補發 5 隊次、$50.9M；明星留人 84.5%（169/200）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 0 | $0.0M | 13/17 | $3.0M |
| 2027 | $176.5M | $158.9M | $197.8M | 12 | 0 | $0.0M | 19/21 | $3.3M |
| 2028 | $188.9M | $170M | $218.4M | 9 | 0 | $0.0M | 15/17 | $3.5M |
| 2029 | $202.1M | $181.9M | $224.1M | 8 | 0 | $0.0M | 19/20 | $3.2M |
| 2030 | $216.2M | $194.6M | $246.6M | 10 | 0 | $0.0M | 18/22 | $3.4M |
| 2031 | $231.4M | $208.2M | $247.8M | 5 | 0 | $0.0M | 19/22 | $3.8M |
| 2032 | $247.6M | $222.8M | $266M | 4 | 0 | $0.0M | 20/24 | $4.1M |
| 2033 | $264.9M | $238.4M | $264.5M | 3 | 1 | $1.6M | 12/18 | $5.2M |
| 2034 | $283.4M | $255.1M | $278M | 1 | 1 | $4.7M | 19/21 | $13.8M |
| 2035 | $303.3M | $272.9M | $290.6M | 1 | 3 | $44.6M | 15/18 | $29.6M |

補滿單張最高（10 季）：$29.6M（2035 季 Tre Donaldson／ATL，OVR 72，capSpace）；空間例外補滿共 13 張、$159.0M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

10 季後存檔 5.85 MB（須 < 6 MB）。拆解：{"players":2.55,"games":0.36,"history":1.48,"contracts":0.29,"seasonHistory":2.73,"transactions":1.62,"archivedGames":2.36,"prospects":0,"draftHistory":0.3}。

選秀 10 屆：AI 平均順位差 7.2（前 5 順位 5.7）、球探平均絕對誤差 2.4、首輪簽約 295 人、次輪簽約 295 人。

每屆強度：2027 年 0.97（普通年）、2028 年 1.01（普通年）、2029 年 0.92（普通年）、2030 年 1.07（普通年）、2031 年 0.8（弱年）、2032 年 0.97（普通年）、2033 年 1.1（普通年）、2034 年 1.05（普通年）、2035 年 0.99（普通年）、2036 年 0.93（普通年）。

## 表九：單一能力與 OVR 單季變化極值（10 季彙總）

單一能力單季上限為 ±4 點（BALANCE.growth.maxSingleRatingDeltaPerSeason）；以下為 10 季中單一能力單季成長最大的 10 例。

| # | 賽季 | 球員 | 年齡 | 球隊 | 能力 | 變化 | 該季 OVR 變化 |
|---|---|---|---|---|---|---|---|
| 1 | 2027 | Jalen Johnson | 26 | ATL | block | +4 | +3 |
| 2 | 2027 | Jalen Johnson | 26 | ATL | interiorDefense | +4 | +3 |
| 3 | 2027 | Jalen Johnson | 26 | ATL | lateralQuickness | +4 | +3 |
| 4 | 2027 | Kingston Flemings | 21 | ATL | acceleration | +4 | +5 |
| 5 | 2027 | Kingston Flemings | 21 | ATL | ballHandle | +4 | +5 |
| 6 | 2027 | Kingston Flemings | 21 | ATL | block | +4 | +5 |
| 7 | 2027 | Henri Veesaar | 24 | IND | defensiveRebound | +4 | +2 |
| 8 | 2027 | Henri Veesaar | 24 | IND | offensiveRebound | +4 | +2 |
| 9 | 2027 | Jalen Wilson | 27 | CLE | defensiveRebound | +4 | +2 |
| 10 | 2027 | Jalen Wilson | 27 | CLE | offensiveRebound | +4 | +2 |

單一能力單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | 能力 | 變化 | 該季 OVR 變化 |
|---|---|---|---|---|---|---|---|
| 1 | 2027 | CJ McCollum | 37 | DEN | acceleration | -4 | -2 |
| 2 | 2027 | CJ McCollum | 37 | DEN | speed | -4 | -2 |
| 3 | 2027 | CJ McCollum | 37 | DEN | vertical | -4 | -2 |
| 4 | 2027 | Dorian Finney-Smith | 35 | FA | acceleration | -4 | -2 |
| 5 | 2027 | Dorian Finney-Smith | 35 | FA | lateralQuickness | -4 | -2 |
| 6 | 2027 | Dorian Finney-Smith | 35 | FA | speed | -4 | -2 |
| 7 | 2027 | Paul George | 38 | PHX | acceleration | -4 | -3 |
| 8 | 2027 | Paul George | 38 | PHX | ballHandle | -4 | -3 |
| 9 | 2027 | Paul George | 38 | PHX | block | -4 | -3 |
| 10 | 2027 | Derrick White | 34 | PHI | acceleration | -4 | -2 |

OVR 單季上升最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2033 | Quentin Robinson | 20 | LAL | +6 | breakout |
| 2 | 2027 | Kingston Flemings | 21 | ATL | +5 | age |
| 3 | 2027 | Ebuka Okorie | 21 | FA | +5 | age |
| 4 | 2027 | AJ Johnson | 23 | CHA | +5 | age |
| 5 | 2027 | Sayon Keita | 20 | CLE | +5 | age |
| 6 | 2027 | Devon Rivera | 21 | ORL | +5 | training |
| 7 | 2027 | Cheickh Niang | 20 | CLE | +5 | age |
| 8 | 2027 | Michael Ruzic | 20 | CLE | +5 | age |
| 9 | 2027 | Dylan Mingo | 20 | CLE | +5 | breakout |
| 10 | 2027 | Malachi Clark | 19 | FA | +5 | breakout |

OVR 單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2030 | Bogdan Bogdanovic | 39 | FA | -5 | decline |
| 2 | 2030 | Damian Lillard | 41 | FA | -5 | decline |
| 3 | 2031 | Kyrie Irving | 40 | NOP | -5 | decline |
| 4 | 2031 | Tobias Harris | 40 | FA | -5 | decline |
| 5 | 2032 | Kristaps Porzingis | 38 | FA | -5 | decline |
| 6 | 2034 | Pascal Siakam | 41 | FA | -5 | decline |
| 7 | 2034 | Zach LaVine | 40 | FA | -5 | decline |
| 8 | 2027 | James Harden | 39 | DEN | -4 | decline |
| 9 | 2027 | DeMar DeRozan | 39 | FA | -4 | decline |
| 10 | 2027 | Draymond Green | 38 | FA | -4 | injury |

## 表十：38 歲以上先發（10 季全部）

| 賽季 | 球員 | 年齡 | Overall | 球隊 |
|---|---|---|---|---|
| 2026 | LeBron James | 41 | 90 | PHI |
| 2026 | Stephen Curry | 38 | 95 | GSW |
| 2026 | Kevin Durant | 38 | 92 | HOU |
| 2026 | Brook Lopez | 38 | 79 | LAC |
| 2027 | James Harden | 38 | 81 | CLE |
| 2027 | Stephen Curry | 39 | 92 | GSW |
| 2027 | Kevin Durant | 39 | 90 | HOU |
| 2028 | Stephen Curry | 40 | 89 | GSW |
| 2029 | Kawhi Leonard | 38 | 84 | TOR |
| 2029 | Stephen Curry | 41 | 85 | GSW |
| 2030 | Stephen Curry | 42 | 82 | GSW |
| 2031 | Stephen Curry | 43 | 79 | SAS |
| 2032 | Joel Embiid | 38 | 79 | PHI |
| 2032 | Pascal Siakam | 38 | 74 | POR |
| 2033 | Giannis Antetokounmpo | 38 | 84 | MIA |
| 2034 | Giannis Antetokounmpo | 39 | 81 | MIA |
| 2034 | Karl-Anthony Towns | 38 | 79 | NYK |
| 2035 | Giannis Antetokounmpo | 40 | 77 | IND |
| 2035 | Devin Booker | 38 | 76 | DAL |

## 表十一：聯盟人口（逐季開季快照＋休賽期流出）

目標：10 季內每季總人數維持在開局人數 ±5% 內（開局 528 人 → 501–555 人），每季退休人數大約等於新進人數。10 季新進 619 人、退休＋離開 638 人（其中長期無約離開聯盟（海外）545 人）。流量恆等式 total(S+1) ＝ total(S) ＋ newEntrants(S+1) － retired(S)：有不符（見下表）。

| 賽季 | 總人數 | 有合約 | 自由球員 | G League 池 | 雙向 | 新進（本屆選秀） | 其中已簽約 | 退休＋離開（本季後休賽期） | 其中海外 | 存檔 |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026 | 528 | 528 | 0 | 0 | 90 | 40 | 40 | 13 | 7 | 2.19 MB |
| 2027 | 585 | 481 | 104 | 0 | 31 | 63 | 44 | 56 | 48 | 2.8 MB |
| 2028 | 599 | 485 | 114 | 0 | 35 | 63 | 45 | 78 | 69 | 3.43 MB |
| 2029 | 591 | 477 | 114 | 0 | 27 | 63 | 37 | 74 | 69 | 4.03 MB |
| 2030 | 587 | 479 | 108 | 0 | 29 | 66 | 50 | 66 | 56 | 4.35 MB |
| 2031 | 591 | 481 | 110 | 0 | 31 | 64 | 45 | 83 | 75 | 4.7 MB |
| 2032 | 578 | 484 | 94 | 0 | 34 | 64 | 42 | 67 | 55 | 4.99 MB |
| 2033 | 581 | 494 | 87 | 0 | 44 | 63 | 45 | 62 | 54 | 5.28 MB |
| 2034 | 589 | 502 | 87 | 0 | 52 | 66 | 52 | 61 | 50 | 5.56 MB |
| 2035 | 598 | 509 | 89 | 0 | 59 | 67 | 55 | 78 | 62 | 5.85 MB |

註：總人數＝聯盟內未退休球員（有合約＋自由球員＋G League 池＋簽約權持有者）；開局 528 人全為有隊球員（標準 438＋雙向 90），名單檔的自由球員池 36 人＋G League 池 21 人不在開局聯盟內。2026 季新進 40 人為開局名單內的 2026 屆新秀（已計入開局總人數）。雙向人數為各隊 twoWayIds 合計（上限 3 人／隊、共 90 人）。

## 表十二：Stephen Curry 逐季

目標上場時間＝輪替決定的計畫分鐘；是否先發以 defaultRotation 先發名單為準（與表十同口徑）。

| 賽季 | 年齡 | Overall | 球隊 | 目標上場時間 | 先發 |
|---|---|---|---|---|---|
| 2026 | 38 | 95 | GSW | 32 | 是 |
| 2027 | 39 | 92 | GSW | 34 | 是 |
| 2028 | 40 | 89 | GSW | 34 | 是 |
| 2029 | 41 | 85 | GSW | 32 | 是 |
| 2030 | 42 | 82 | GSW | 31 | 是 |
| 2031 | 43 | 79 | SAS | 30 | 是 |
| 2032 | 44 | 已退休 | — | — | — |
| 2033 | 45 | 已退休 | — | — | — |
| 2034 | 46 | 已退休 | — | — | — |
| 2035 | 47 | 已退休 | — | — | — |
