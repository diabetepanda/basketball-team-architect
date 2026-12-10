# 階段 7 第二輪修正（7c）十季連跑統計表

產生時間：2026-12-10T10:08:21.425Z；種子 1–10；10 季（2026–2035）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 20 | 85% |
| 2v7 | 20 | 65% |
| 3v6 | 20 | 60% |
| 4v5 | 20 | 55% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v1 | 2 | 100% |
| 1v2 | 6 | 33.3% |
| 1v3 | 5 | 80% |
| 1v4 | 11 | 90.9% |
| 1v5 | 8 | 75% |
| 1v6 | 3 | 66.7% |
| 1v7 | 2 | 50% |
| 1v8 | 20 | 85% |
| 2v2 | 1 | 100% |
| 2v3 | 7 | 57.1% |
| 2v4 | 2 | 0% |
| 2v5 | 1 | 0% |
| 2v6 | 6 | 66.7% |
| 2v7 | 21 | 66.7% |
| 3v5 | 3 | 66.7% |
| 3v6 | 20 | 60% |
| 3v7 | 5 | 60% |
| 4v5 | 20 | 55% |
| 5v7 | 2 | 100% |
| 5v8 | 3 | 100% |
| 6v7 | 2 | 0% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | ORL | 4 |
| 2027 | DET | 5 |
| 2028 | CHA | 2 |
| 2029 | OKC | 1 |
| 2030 | OKC | 1 |
| 2031 | DAL | 2 |
| 2032 | ATL | 1 |
| 2033 | OKC | 1 |
| 2034 | ATL | 1 |
| 2035 | MEM | 3 |

奪冠種子分布：1 種子 5 次、2 種子 2 次、3 種子 1 次、4 種子 1 次、5 種子 1 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：10 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6.2 升至 2035 年 7.3、缺席 10+ 場由 10.2% 升至 15%；10 季平均 7 人次／隊、缺席 10+ 場 14.3%（目標 5–8 人次／隊、15–20%）。


10 季總計：受傷 2100 人次（每隊每季 7 人次）、重傷 342 人次（每隊每季 1.1 人）、平均每起缺席 11 場、永久下降 313 人、缺席 10+ 場球員平均 14.3%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 185 | 6.2 | 27 | 0.9 | 8.9 | 25 | 54 人（10.2%） |
| 2027 | 225 | 7.5 | 38 | 1.3 | 12.7 | 35 | 82 人（17%） |
| 2028 | 194 | 6.5 | 33 | 1.1 | 10.6 | 32 | 65 人（13.4%） |
| 2029 | 209 | 7 | 37 | 1.2 | 11.1 | 34 | 64 人（13.5%） |
| 2030 | 229 | 7.6 | 34 | 1.1 | 9.1 | 32 | 72 人（15.3%） |
| 2031 | 225 | 7.5 | 36 | 1.2 | 11.8 | 32 | 73 人（15.5%） |
| 2032 | 195 | 6.5 | 31 | 1 | 10.2 | 26 | 66 人（14%） |
| 2033 | 211 | 7 | 29 | 1 | 10.8 | 26 | 68 人（14.3%） |
| 2034 | 207 | 6.9 | 33 | 1.1 | 12.3 | 30 | 69 人（14.5%） |
| 2035 | 220 | 7.3 | 44 | 1.5 | 12 | 41 | 72 人（15%） |

## 表三：成長

| 年齡層 | 人數 | 10 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 2314 | +1.67 |
| 25-29 歲 | 1730 | +0.45 |
| 30-34 歲 | 1269 | -1.09 |
| 35+ 歲 | 289 | -2.74 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 99（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 97（29 歲、OKC）、Cooper Flagg 95（20 歲、DAL）、Cade Cunningham 95（26 歲、DET）、Tyrese Maxey 95（26 歲、PHI）、Anthony Edwards 95（26 歲、MIN）、Jayson Tatum 95（29 歲、BOS）、Giannis Antetokounmpo 95（32 歲、MIA）、Nikola Jokic 95（32 歲、DEN）

**2028 季**：Cooper Flagg 99（21 歲、DAL）、Victor Wembanyama 99（24 歲、SAS）、Shai Gilgeous-Alexander 97（30 歲、OKC）、Luka Doncic 96（29 歲、LAL）、Cade Cunningham 95（27 歲、DET）、Tyrese Maxey 95（27 歲、PHI）、Anthony Edwards 95（27 歲、MIN）、Jayson Tatum 94（30 歲、BOS）、Giannis Antetokounmpo 94（33 歲、MIA）、Nikola Jokic 94（33 歲、DEN）

**2029 季**：Cooper Flagg 99（22 歲、DAL）、Victor Wembanyama 99（25 歲、SAS）、Shai Gilgeous-Alexander 97（31 歲、OKC）、Luka Doncic 96（30 歲、LAL）、Cade Cunningham 95（28 歲、DET）、Tyrese Maxey 94（28 歲、PHI）、Jayson Tatum 94（31 歲、PHX）、Scottie Barnes 93（28 歲、TOR）、Giannis Antetokounmpo 93（34 歲、MIA）、Darius Acuff Jr. 92（22 歲、SAC）

**2030 季**：Cooper Flagg 99（23 歲、DAL）、Victor Wembanyama 99（26 歲、SAS）、Shai Gilgeous-Alexander 96（32 歲、OKC）、Cade Cunningham 95（29 歲、DET）、Luka Doncic 95（31 歲、LAL）、Cameron Boozer 94（23 歲、MEM）、Tyrese Maxey 94（29 歲、PHI）、Amen Thompson 93（27 歲、HOU）、Alperen Sengun 93（28 歲、HOU）、Darius Acuff Jr. 92（23 歲、SAC）

**2031 季**：Cooper Flagg 99（24 歲、DAL）、Victor Wembanyama 99（27 歲、SAS）、Alperen Sengun 95（29 歲、HOU）、Cade Cunningham 95（30 歲、DET）、Luka Doncic 95（32 歲、LAL）、Shai Gilgeous-Alexander 95（33 歲、OKC）、Cameron Boozer 94（24 歲、MEM）、Darius Acuff Jr. 94（24 歲、SAC）、Tyrese Maxey 94（30 歲、PHI）、AJ Dybantsa 92（24 歲、WAS）

**2032 季**：Cooper Flagg 99（25 歲、DAL）、Victor Wembanyama 99（28 歲、SAS）、Cameron Boozer 95（25 歲、MEM）、Darius Acuff Jr. 94（25 歲、SAC）、Alperen Sengun 94（30 歲、HOU）、Cade Cunningham 94（31 歲、DET）、Tyrese Maxey 94（31 歲、PHI）、Luka Doncic 94（33 歲、LAL）、Shai Gilgeous-Alexander 94（34 歲、OKC）、Kon Knueppel 93（27 歲、CHA）

**2033 季**：Cooper Flagg 99（26 歲、DAL）、Cameron Boozer 95（26 歲、MEM）、Alperen Sengun 94（31 歲、HOU）、Tyrese Maxey 93（32 歲、PHI）、AJ Dybantsa 92（26 歲、WAS）、Stephon Castle 92（28 歲、SAS）、Donovan Clingan 92（29 歲、POR）、Scottie Barnes 92（32 歲、DEN）、Luka Doncic 92（34 歲、LAL）、Shai Gilgeous-Alexander 92（35 歲、OKC）

**2034 季**：Cooper Flagg 98（27 歲、DAL）、Cameron Boozer 96（27 歲、MEM）、Dylan Harper 93（28 歲、SAS）、Alperen Sengun 93（32 歲、HOU）、AJ Dybantsa 92（27 歲、WAS）、Kon Knueppel 92（29 歲、CHA）、Stephon Castle 92（29 歲、SAS）、Tyrese Maxey 92（33 歲、PHI）、Joan Beringer 91（27 歲、TOR）、Scottie Barnes 91（33 歲、DEN）

**2035 季**：Cooper Flagg 99（28 歲、DAL）、Cameron Boozer 96（28 歲、MEM）、AJ Dybantsa 93（28 歲、WAS）、Dylan Harper 92（29 歲、SAS）、Stephon Castle 92（30 歲、SAS）、Joan Beringer 91（28 歲、TOR）、Kon Knueppel 91（30 歲、CHA）、Alperen Sengun 91（33 歲、HOU）、Tyrese Maxey 91（34 歲、PHI）、Darryn Peterson 90（28 歲、UTA）

### 10 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 10 年後（2036 開季） |
|---|---|---|
| 均值 | 76.7 | 75.1 |
| 中位數 | 76 | 75 |
| p25 | 72 | 71 |
| p75 | 80 | 79 |
| 85+ 人數 | 58 | 39 |
| 80–84 人數 | 78 | 79 |
| 75–79 人數 | 184 | 125 |
| 70–74 人數 | 160 | 149 |
| <70 人數 | 48 | 84 |

10 年後前 10 名：Cooper Flagg 99（29 歲、DAL）、Cameron Boozer 96（29 歲、MEM）、AJ Dybantsa 93（29 歲、WAS）、Stephon Castle 92（31 歲、SAS）、Joan Beringer 91（29 歲、TOR）、Darryn Peterson 91（29 歲、UTA）、Nolan Traore 90（30 歲、LAC）、Dylan Harper 90（30 歲、SAS）、Kon Knueppel 90（31 歲、CHA）、Tyrese Maxey 90（35 歲、PHI）

### 逐季聯盟平均 OVR、85+ 與 90+ 人數（開季）

| 賽季 | 平均 OVR | 85+ 人數 | 90+ 人數 |
|---|---|---|---|
| 2026 | 76.7 | 58 | 27 |
| 2027 | 77 | 63 | 26 |
| 2028 | 77 | 60 | 27 |
| 2029 | 77 | 62 | 27 |
| 2030 | 77 | 60 | 24 |
| 2031 | 76.8 | 62 | 25 |
| 2032 | 76.7 | 60 | 20 |
| 2033 | 76.2 | 58 | 17 |
| 2034 | 75.9 | 50 | 13 |
| 2035 | 75.5 | 46 | 10 |

註：初始分布為 2026 開季全部 528 名有隊球員；10 年後分布為 2036 開季名單內 476 人。均值由 76.7 變為 75.1（差 -1.6，目標：10 季後與開局相差 1 以內）；85+ 由 58 變為 39 人（目標：每季約 40–60 人）。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：350 人（2027、2028、2029、2030、2031 屆，5 年後量測）。

前 5 順位 bust：5/24（20.8%）；15 順位以後 steal：6/228（2.6%）；落選 steal：0/53。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 24 | 69.7 | 78.3 |
| 6-14 | 45 | 68.7 | 77.9 |
| 15-30 | 78 | 65.1 | 71.2 |
| 31-60 | 150 | 61.9 | 68.8 |
| undrafted | 53 | 60.7 | 62.9 |

典型 bust：Caleb Brooks（2028 年第 4 順位，選秀時 66 → 5 年後 70）、Elias Markovic（2028 年第 5 順位，選秀時 68 → 5 年後 69）、Tyrese Lewis（2030 年第 3 順位，選秀時 71 → 5 年後 72）、Chris Baker（2031 年第 3 順位，選秀時 66 → 5 年後 70）、Diego Fernandez（2031 年第 4 順位，選秀時 67 → 5 年後 70）。

典型 steal：Jaden Allen（2030 年第 21 順位，選秀時 66 → 5 年後 81）、Sayon Keita（2027 年第 22 順位，選秀時 63 → 5 年後 79）、Andrej Stojakovic（2027 年第 19 順位，選秀時 69 → 5 年後 78）、Quentin Martin（2029 年第 17 順位，選秀時 67 → 5 年後 78）、Darius Carter（2030 年第 23 順位，選秀時 67 → 5 年後 78）。

## 表五：退休

10 季總計退休 692 人，平均年齡 27.5 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall | 聯盟球員總數 |
|---|---|---|---|---|
| 2026 | 13 | 29 | 69.2 | 528 |
| 2027 | 68 | 27.1 | 69.5 | 585 |
| 2028 | 80 | 28 | 69.2 | 587 |
| 2029 | 85 | 27.8 | 69.9 | 577 |
| 2030 | 76 | 26.2 | 68.9 | 562 |
| 2031 | 71 | 26.8 | 68.1 | 556 |
| 2032 | 73 | 25.2 | 69.7 | 555 |
| 2033 | 67 | 26.8 | 68.7 | 552 |
| 2034 | 88 | 29.1 | 69.1 | 555 |
| 2035 | 71 | 29 | 69.5 | 537 |

10 季退休原因合計：能力下滑 34 人、年齡偏大、能力下滑 42 人、年滿 40 歲且能力低於輪替水準 5 人、長期無合約，離開聯盟（海外） 594 人、重傷後退化（生涯 2 次以上重傷） 17 人。

### 每季最年輕的 5 位退休者

**2026 季**：Malachi Clark 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Mason Anderson 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Pryce Sandfort 22 歲、OVR 67（長期無合約，離開聯盟（海外））、Joseph Tugler 22 歲、OVR 62（長期無合約，離開聯盟（海外））、Milan Momcilovic 22 歲、OVR 62（長期無合約，離開聯盟（海外））

**2027 季**：Tomas Szabo 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Kevin Hall 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Chris Adams 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Anthony Wright 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Chris Anderson 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2028 季**：Andre Murphy 18 歲、OVR 63（長期無合約，離開聯盟（海外））、Malik Harris 19 歲、OVR 63（長期無合約，離開聯盟（海外））、Zoran Okafor 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Jalen Thompson 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Xavier Nelson 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2029 季**：Ethan Garcia 18 歲、OVR 64（長期無合約，離開聯盟（海外））、Jalen Martin 18 歲、OVR 64（長期無合約，離開聯盟（海外））、Julian Williams 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Dante Harris 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Jaden Thompson 18 歲、OVR 60（長期無合約，離開聯盟（海外））

**2030 季**：Terrence Scott 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Jonas Mensah 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Anthony Morgan 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Logan Thompson 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Max Kovac 19 歲、OVR 70（長期無合約，離開聯盟（海外））

**2031 季**：Mateo Markovic 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Jordan Garcia 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Andre Cook 19 歲、OVR 62（長期無合約，離開聯盟（海外））、Tariq Murphy 19 歲、OVR 62（長期無合約，離開聯盟（海外））、Moussa Bergstrom 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2032 季**：Desmond Johnson 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Isaiah Moore 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Terrence Thomas 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Tyrese Adams 19 歲、OVR 67（長期無合約，離開聯盟（海外））、Desmond Davis 19 歲、OVR 66（長期無合約，離開聯盟（海外））

**2033 季**：Quentin Davis 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Mateo Okafor 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Austin Martin 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Emil Kovac 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Cole Walker 19 歲、OVR 70（長期無合約，離開聯盟（海外））

**2034 季**：Andre Martin 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Emil Weber 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Xavier Brown 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Devon Harris 19 歲、OVR 68（長期無合約，離開聯盟（海外））、Ethan Anderson 19 歲、OVR 66（長期無合約，離開聯盟（海外））

**2035 季**：Chris Jackson 19 歲、OVR 65（長期無合約，離開聯盟（海外））、Tariq Baker 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Jordan Murphy 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Marcus King 20 歲、OVR 66（長期無合約，離開聯盟（海外））、Austin Thompson 20 歲、OVR 63（長期無合約，離開聯盟（海外））

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

10 季平均超稅 7.4 隊；補發 6 隊次、$20.6M；明星留人 88.5%（170/192）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 0 | $0.0M | 13/17 | $3.0M |
| 2027 | $176.5M | $158.9M | $197.8M | 12 | 0 | $0.0M | 19/21 | $3.0M |
| 2028 | $188.9M | $170M | $214.3M | 11 | 0 | $0.0M | 15/17 | $3.8M |
| 2029 | $202.1M | $181.9M | $222.7M | 7 | 0 | $0.0M | 20/21 | $3.3M |
| 2030 | $216.2M | $194.6M | $231.9M | 8 | 0 | $0.0M | 19/21 | $3.7M |
| 2031 | $231.4M | $208.2M | $255M | 8 | 0 | $0.0M | 19/21 | $3.9M |
| 2032 | $247.6M | $222.8M | $267.6M | 8 | 1 | $0.6M | 14/19 | $4.6M |
| 2033 | $264.9M | $238.4M | $257M | 5 | 1 | $3.2M | 24/25 | $4.5M |
| 2034 | $283.4M | $255.1M | $274.1M | 2 | 0 | $0.0M | 14/16 | $22.6M |
| 2035 | $303.3M | $272.9M | $287.2M | 1 | 4 | $16.8M | 13/14 | $29.6M |

補滿單張最高（10 季）：$29.6M（2035 季 Julian Strawther／HOU，OVR 71，capSpace）；空間例外補滿共 8 張、$129.1M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

10 季後存檔 5.8 MB（須 < 6 MB）。拆解：{"players":2.53,"games":0.36,"history":1.48,"contracts":0.27,"seasonHistory":2.71,"transactions":1.63,"archivedGames":2.35,"prospects":0,"draftHistory":0.3}。

選秀 10 屆：AI 平均順位差 7.3（前 5 順位 6）、球探平均絕對誤差 2.4、首輪簽約 295 人、次輪簽約 297 人。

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
| 9 | 2027 | Jalen Wilson | 27 | CHI | defensiveRebound | +4 | +2 |
| 10 | 2027 | Jalen Wilson | 27 | CHI | offensiveRebound | +4 | +2 |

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
| 10 | 2027 | Derrick White | 34 | OKC | acceleration | -4 | -2 |

OVR 單季上升最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2027 | Kingston Flemings | 21 | ATL | +5 | age |
| 2 | 2027 | Ebuka Okorie | 21 | FA | +5 | age |
| 3 | 2027 | AJ Johnson | 23 | FA | +5 | age |
| 4 | 2027 | Sayon Keita | 20 | CLE | +5 | age |
| 5 | 2027 | Devon Rivera | 21 | MIA | +5 | training |
| 6 | 2027 | Cheickh Niang | 20 | CLE | +5 | age |
| 7 | 2027 | Michael Ruzic | 20 | CLE | +5 | age |
| 8 | 2027 | Dylan Mingo | 20 | CLE | +5 | breakout |
| 9 | 2027 | Malachi Clark | 19 | FA | +5 | breakout |
| 10 | 2028 | Zvonimir Ivisic | 24 | FA | +5 | breakout |

OVR 單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2031 | Tobias Harris | 40 | FA | -6 | decline |
| 2 | 2030 | Damian Lillard | 41 | FA | -5 | decline |
| 3 | 2031 | Kyrie Irving | 40 | FA | -5 | decline |
| 4 | 2032 | Kristaps Porzingis | 38 | FA | -5 | decline |
| 5 | 2034 | Julius Randle | 40 | FA | -5 | decline |
| 6 | 2027 | James Harden | 39 | HOU | -4 | decline |
| 7 | 2027 | DeMar DeRozan | 39 | FA | -4 | decline |
| 8 | 2027 | Draymond Green | 38 | FA | -4 | injury |
| 9 | 2028 | James Harden | 40 | FA | -4 | decline |
| 10 | 2028 | Nikola Vucevic | 38 | FA | -4 | decline |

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
| 2028 | James Harden | 39 | 77 | HOU |
| 2029 | Stephen Curry | 41 | 85 | GSW |
| 2034 | Karl-Anthony Towns | 38 | 81 | MIN |

## 表十一：聯盟人口（逐季開季快照＋休賽期流出）

目標：10 季內每季總人數維持在開局人數 ±5% 內（開局 528 人 → 501–555 人），每季退休人數大約等於新進人數。10 季新進 591 人、退休＋離開 692 人（其中長期無約離開聯盟（海外）594 人）。流量恆等式 total(S+1) ＝ total(S) ＋ newEntrants(S+1) － retired(S)：有不符（見下表）。

| 賽季 | 總人數 | 有合約 | 自由球員 | G League 池 | 雙向 | 新進（本屆選秀） | 其中已簽約 | 退休＋離開（本季後休賽期） | 其中海外 | 存檔 |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026 | 528 | 528 | 0 | 0 | 90 | 40 | 40 | 13 | 7 | 2.19 MB |
| 2027 | 585 | 481 | 104 | 0 | 31 | 63 | 44 | 68 | 60 | 2.8 MB |
| 2028 | 587 | 484 | 103 | 0 | 34 | 62 | 44 | 80 | 71 | 3.41 MB |
| 2029 | 577 | 473 | 104 | 0 | 23 | 60 | 41 | 85 | 78 | 4.02 MB |
| 2030 | 562 | 470 | 92 | 0 | 20 | 60 | 38 | 76 | 68 | 4.37 MB |
| 2031 | 556 | 470 | 86 | 0 | 20 | 61 | 42 | 71 | 68 | 4.7 MB |
| 2032 | 555 | 470 | 85 | 0 | 20 | 61 | 37 | 73 | 61 | 5 MB |
| 2033 | 552 | 476 | 76 | 0 | 26 | 60 | 40 | 67 | 57 | 5.27 MB |
| 2034 | 555 | 476 | 79 | 0 | 26 | 62 | 46 | 88 | 70 | 5.53 MB |
| 2035 | 537 | 481 | 56 | 0 | 31 | 62 | 50 | 71 | 54 | 5.8 MB |

註：總人數＝聯盟內未退休球員（有合約＋自由球員＋G League 池＋簽約權持有者）；開局 528 人全為有隊球員（標準 438＋雙向 90），名單檔的自由球員池 36 人＋G League 池 21 人不在開局聯盟內。2026 季新進 40 人為開局名單內的 2026 屆新秀（已計入開局總人數）。雙向人數為各隊 twoWayIds 合計（上限 3 人／隊、共 90 人）。

## 表十二：Stephen Curry 逐季

目標上場時間＝輪替決定的計畫分鐘；是否先發以 defaultRotation 先發名單為準（與表十同口徑）。

| 賽季 | 年齡 | Overall | 球隊 | 目標上場時間 | 先發 |
|---|---|---|---|---|---|
| 2026 | 38 | 95 | GSW | 32 | 是 |
| 2027 | 39 | 92 | GSW | 34 | 是 |
| 2028 | 40 | 89 | GSW | 34 | 是 |
| 2029 | 41 | 85 | GSW | 32 | 是 |
| 2030 | 42 | 已退休 | — | — | — |
| 2031 | 43 | 已退休 | — | — | — |
| 2032 | 44 | 已退休 | — | — | — |
| 2033 | 45 | 已退休 | — | — | — |
| 2034 | 46 | 已退休 | — | — | — |
| 2035 | 47 | 已退休 | — | — | — |
