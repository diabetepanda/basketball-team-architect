# 階段 7 第二輪修正（7c）十季連跑統計表

產生時間：2026-12-10T09:51:17.530Z；種子 1–10；10 季（2026–2035）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 20 | 80% |
| 2v7 | 20 | 90% |
| 3v6 | 20 | 75% |
| 4v5 | 20 | 55% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v1 | 2 | 100% |
| 1v2 | 6 | 16.7% |
| 1v3 | 5 | 100% |
| 1v4 | 10 | 80% |
| 1v5 | 7 | 42.9% |
| 1v7 | 1 | 100% |
| 1v8 | 20 | 80% |
| 2v2 | 1 | 100% |
| 2v3 | 13 | 61.5% |
| 2v4 | 4 | 0% |
| 2v5 | 5 | 80% |
| 2v6 | 5 | 60% |
| 2v7 | 20 | 90% |
| 3v6 | 20 | 75% |
| 3v7 | 2 | 0% |
| 4v5 | 21 | 57.1% |
| 4v6 | 1 | 100% |
| 4v7 | 1 | 0% |
| 4v8 | 2 | 100% |
| 5v6 | 1 | 100% |
| 5v7 | 1 | 0% |
| 5v8 | 2 | 100% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | ORL | 4 |
| 2027 | SAS | 2 |
| 2028 | ATL | 7 |
| 2029 | DEN | 4 |
| 2030 | PHI | 2 |
| 2031 | DET | 1 |
| 2032 | UTA | 2 |
| 2033 | DET | 1 |
| 2034 | DET | 1 |
| 2035 | CLE | 2 |

奪冠種子分布：1 種子 3 次、2 種子 4 次、4 種子 2 次、7 種子 1 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：10 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6.2 升至 2035 年 8.5、缺席 10+ 場由 10.2% 升至 13.9%；10 季平均 7.2 人次／隊、缺席 10+ 場 13.1%（目標 5–8 人次／隊、15–20%）。


10 季總計：受傷 2169 人次（每隊每季 7.2 人次）、重傷 343 人次（每隊每季 1.1 人）、平均每起缺席 10.8 場、永久下降 318 人、缺席 10+ 場球員平均 13.1%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 185 | 6.2 | 27 | 0.9 | 8.9 | 25 | 54 人（10.2%） |
| 2027 | 237 | 7.9 | 37 | 1.2 | 11.2 | 35 | 74 人（14.9%） |
| 2028 | 203 | 6.8 | 31 | 1 | 8.4 | 31 | 65 人（12.8%） |
| 2029 | 223 | 7.4 | 43 | 1.4 | 12 | 37 | 73 人（14%） |
| 2030 | 217 | 7.2 | 25 | 0.8 | 8 | 23 | 56 人（10.6%） |
| 2031 | 218 | 7.3 | 36 | 1.2 | 12.7 | 34 | 84 人（15.6%） |
| 2032 | 206 | 6.9 | 27 | 0.9 | 9.5 | 22 | 67 人（12.4%） |
| 2033 | 209 | 7 | 47 | 1.6 | 14.9 | 43 | 76 人（14%） |
| 2034 | 215 | 7.2 | 35 | 1.2 | 12.7 | 34 | 68 人（12.6%） |
| 2035 | 256 | 8.5 | 35 | 1.2 | 9.5 | 34 | 75 人（13.9%） |

## 表三：成長

| 年齡層 | 人數 | 10 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 3262 | +1.23 |
| 25-29 歲 | 2175 | +0.33 |
| 30-34 歲 | 1383 | -1.09 |
| 35+ 歲 | 362 | -2.72 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 99（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 97（29 歲、OKC）、Cooper Flagg 95（20 歲、DAL）、Cade Cunningham 95（26 歲、DET）、Tyrese Maxey 95（26 歲、PHI）、Anthony Edwards 95（26 歲、MIN）、Jayson Tatum 95（29 歲、BOS）、Giannis Antetokounmpo 95（32 歲、MIA）、Nikola Jokic 95（32 歲、DEN）

**2028 季**：Victor Wembanyama 99（24 歲、SAS）、Cooper Flagg 98（21 歲、DAL）、Luka Doncic 97（29 歲、LAL）、Shai Gilgeous-Alexander 97（30 歲、OKC）、Cade Cunningham 95（27 歲、DET）、Tyrese Maxey 95（27 歲、PHI）、Anthony Edwards 95（27 歲、MIN）、Jayson Tatum 95（30 歲、BOS）、Nikola Jokic 94（33 歲、DEN）、Stephon Castle 93（23 歲、SAS）

**2029 季**：Victor Wembanyama 99（25 歲、SAS）、Cooper Flagg 98（22 歲、DAL）、Luka Doncic 97（30 歲、LAL）、Shai Gilgeous-Alexander 97（31 歲、OKC）、Cade Cunningham 95（28 歲、DET）、Tyrese Maxey 95（28 歲、PHI）、Anthony Edwards 95（28 歲、MIN）、Stephon Castle 94（24 歲、SAS）、Jayson Tatum 94（31 歲、BOS）、Alperen Sengun 93（27 歲、HOU）

**2030 季**：Victor Wembanyama 99（26 歲、SAS）、Cooper Flagg 98（23 歲、DAL）、Luka Doncic 97（31 歲、LAL）、Shai Gilgeous-Alexander 96（32 歲、OKC）、Cade Cunningham 95（29 歲、DET）、Tyrese Maxey 95（29 歲、PHI）、Stephon Castle 94（25 歲、SAS）、Alperen Sengun 94（28 歲、HOU）、Anthony Edwards 94（29 歲、MIN）、Cameron Boozer 93（23 歲、MEM）

**2031 季**：Victor Wembanyama 99（27 歲、SAS）、Cooper Flagg 98（24 歲、DAL）、Stephon Castle 96（26 歲、SAS）、Luka Doncic 96（32 歲、LAL）、Cameron Boozer 95（24 歲、MEM）、Cade Cunningham 95（30 歲、DET）、Shai Gilgeous-Alexander 95（33 歲、OKC）、Kon Knueppel 94（26 歲、CHA）、Alperen Sengun 94（29 歲、HOU）、Tyrese Maxey 94（30 歲、PHI）

**2032 季**：Cooper Flagg 99（25 歲、DAL）、Victor Wembanyama 99（28 歲、SAS）、Cameron Boozer 96（25 歲、MEM）、Stephon Castle 96（27 歲、SAS）、Luka Doncic 96（33 歲、LAL）、Kon Knueppel 95（27 歲、CHA）、Cade Cunningham 95（31 歲、DET）、Dylan Harper 94（26 歲、SAS）、VJ Edgecombe 94（27 歲、PHI）、Alperen Sengun 94（30 歲、HOU）

**2033 季**：Cooper Flagg 99（26 歲、DAL）、Victor Wembanyama 99（29 歲、SAS）、Cameron Boozer 96（26 歲、MEM）、Kon Knueppel 96（28 歲、CHA）、Stephon Castle 96（28 歲、SAS）、Dylan Harper 95（27 歲、SAS）、Cade Cunningham 94（32 歲、DET）、Luka Doncic 94（34 歲、LAL）、VJ Edgecombe 93（28 歲、PHI）、Caleb Wilson 92（27 歲、CHI）

**2034 季**：Cooper Flagg 99（27 歲、DAL）、Victor Wembanyama 99（30 歲、SAS）、Cameron Boozer 96（27 歲、MEM）、Kon Knueppel 96（29 歲、CHA）、Stephon Castle 96（29 歲、SAS）、Dylan Harper 94（28 歲、SAS）、Matas Buzelis 92（29 歲、CHI）、VJ Edgecombe 92（29 歲、PHI）、Cade Cunningham 92（33 歲、DET）、Luka Doncic 92（35 歲、LAL）

**2035 季**：Cooper Flagg 99（28 歲、DAL）、Victor Wembanyama 99（31 歲、SAS）、Cameron Boozer 96（28 歲、MEM）、Kon Knueppel 96（30 歲、CHA）、Stephon Castle 96（30 歲、SAS）、Dylan Harper 93（29 歲、SAS）、Caleb Wilson 92（29 歲、CHI）、Matas Buzelis 91（30 歲、CHI）、VJ Edgecombe 91（30 歲、PHI）、Donovan Clingan 91（31 歲、POR）

### 10 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 10 年後（2036 開季） |
|---|---|---|
| 均值 | 76.7 | 73.5 |
| 中位數 | 76 | 74 |
| p25 | 72 | 69 |
| p75 | 80 | 77 |
| 85+ 人數 | 58 | 34 |
| 80–84 人數 | 78 | 57 |
| 75–79 人數 | 184 | 141 |
| 70–74 人數 | 160 | 169 |
| <70 人數 | 48 | 140 |

10 年後前 10 名：Cooper Flagg 99（29 歲、DAL）、Victor Wembanyama 98（32 歲、SAS）、Cameron Boozer 96（29 歲、MEM）、Kon Knueppel 95（31 歲、CHA）、Stephon Castle 95（31 歲、SAS）、Dylan Harper 92（30 歲、SAS）、Caleb Wilson 91（30 歲、CHI）、VJ Edgecombe 91（31 歲、PHI）、Donovan Clingan 91（32 歲、POR）、AJ Dybantsa 90（29 歲、WAS）

### 逐季聯盟平均 OVR、85+ 與 90+ 人數（開季）

| 賽季 | 平均 OVR | 85+ 人數 | 90+ 人數 |
|---|---|---|---|
| 2026 | 76.7 | 58 | 27 |
| 2027 | 76.7 | 63 | 25 |
| 2028 | 76.4 | 62 | 28 |
| 2029 | 76 | 58 | 25 |
| 2030 | 75.5 | 58 | 24 |
| 2031 | 74.9 | 59 | 23 |
| 2032 | 74.8 | 52 | 21 |
| 2033 | 74.5 | 50 | 18 |
| 2034 | 74.5 | 44 | 14 |
| 2035 | 73.8 | 37 | 11 |

註：初始分布為 2026 開季全部 528 名有隊球員；10 年後分布為 2036 開季名單內 541 人。均值由 76.7 變為 73.5（差 -3.2，目標：10 季後與開局相差 1 以內）；85+ 由 58 變為 34 人（目標：每季約 40–60 人）。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：350 人（2027、2028、2029、2030、2031 屆，5 年後量測）。

前 5 順位 bust：9/24（37.5%）；15 順位以後 steal：8/230（3.5%）；落選 steal：2/53。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 24 | 70.3 | 77 |
| 6-14 | 43 | 68.3 | 73.5 |
| 15-30 | 80 | 65.1 | 71 |
| 31-60 | 150 | 61.9 | 68.2 |
| undrafted | 53 | 60.7 | 66.4 |

典型 bust：Colben Landrew（2027 年第 1 順位，選秀時 68 → 5 年後 74）、Caleb Gaskins（2027 年第 3 順位，選秀時 67 → 5 年後 74）、Elias Markovic（2028 年第 2 順位，選秀時 68 → 5 年後 69）、Tristan Nelson（2028 年第 4 順位，選秀時 68 → 5 年後 69）、Andre Williams（2028 年第 5 順位，選秀時 66 → 5 年後 67）。

典型 steal：Tariq White（2029 年第 26 順位，選秀時 68 → 5 年後 83）、Adonis Ratliff（2027 年第 15 順位，選秀時 68 → 5 年後 82）、Sayon Keita（2027 年第 22 順位，選秀時 63 → 5 年後 79）、Max Kovac（2030 年第 19 順位，選秀時 68 → 5 年後 79）、Kevin Martin（2029 年第 22 順位，選秀時 67 → 5 年後 78）。

## 表五：退休

10 季總計退休 487 人，平均年齡 32.7 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall | 聯盟球員總數 |
|---|---|---|---|---|
| 2026 | 6 | 38.5 | 78 | 528 |
| 2027 | 9 | 35.6 | 74.1 | 592 |
| 2028 | 32 | 32.1 | 70.5 | 653 |
| 2029 | 40 | 33.8 | 72.4 | 691 |
| 2030 | 50 | 33 | 70.9 | 721 |
| 2031 | 59 | 31.1 | 70.7 | 741 |
| 2032 | 52 | 30.8 | 70.2 | 752 |
| 2033 | 69 | 30.8 | 69.9 | 770 |
| 2034 | 91 | 30.7 | 69.1 | 771 |
| 2035 | 79 | 31 | 69.4 | 750 |

10 季退休原因合計：能力下滑 37 人、年齡偏大、能力下滑 31 人、年滿 40 歲且能力低於輪替水準 9 人、無合約且低於輪替水準 88 人、長期無合約，離開聯盟（海外） 310 人、重傷後退化（生涯 2 次以上重傷） 12 人。

### 每季最年輕的 5 位退休者

**2026 季**：Norman Powell 34 歲、OVR 83（能力下滑）、Mason Plumlee 37 歲、OVR 72（年齡偏大、能力下滑）、Nicolas Batum 38 歲、OVR 73（年齡偏大、能力下滑）、DeAndre Jordan 39 歲、OVR 74（年齡偏大、能力下滑）、Al Horford 41 歲、OVR 76（年滿 40 歲且能力低於輪替水準）

**2027 季**：Jonathan Isaac 30 歲、OVR 72（無合約且低於輪替水準）、Cormac Ryan 30 歲、OVR 70（無合約且低於輪替水準）、Svi Mykhailiuk 31 歲、OVR 71（無合約且低於輪替水準）、Kyle Anderson 35 歲、OVR 70（無合約且低於輪替水準）、CJ McCollum 37 歲、OVR 79（年齡偏大、能力下滑）

**2028 季**：Joseph Tugler 24 歲、OVR 66（無合約且低於輪替水準）、Zvonimir Ivisic 24 歲、OVR 63（無合約且低於輪替水準）、Milan Momcilovic 24 歲、OVR 63（無合約且低於輪替水準）、Andre Davis 24 歲、OVR 63（無合約且低於輪替水準）、Johni Broome 27 歲、OVR 73（長期無合約，離開聯盟（海外））

**2029 季**：PJ Haggerty 25 歲、OVR 62（無合約且低於輪替水準）、Taylor Hendricks 26 歲、OVR 74（重傷後退化（生涯 2 次以上重傷））、Zeke Nnaji 29 歲、OVR 72（長期無合約，離開聯盟（海外））、Zack Austin 29 歲、OVR 71（長期無合約，離開聯盟（海外））、RayJ Dennis 29 歲、OVR 70（長期無合約，離開聯盟（海外））

**2030 季**：Xavier Johnson 23 歲、OVR 67（無合約且低於輪替水準）、Christian Anderson Jr. 25 歲、OVR 74（重傷後退化（生涯 2 次以上重傷））、Labaron Philon Jr. 25 歲、OVR 74（長期無合約，離開聯盟（海外））、Jaden Hardy 29 歲、OVR 73（長期無合約，離開聯盟（海外））、Khalifa Diop 29 歲、OVR 72（長期無合約，離開聯盟（海外））

**2031 季**：Owen Bailey 22 歲、OVR 77（重傷後退化（生涯 2 次以上重傷））、Kevin Bell 24 歲、OVR 69（無合約且低於輪替水準）、Keon Clark 24 歲、OVR 66（無合約且低於輪替水準）、Quentin Miller 24 歲、OVR 65（無合約且低於輪替水準）、Max Jankovic 25 歲、OVR 70（無合約且低於輪替水準）

**2032 季**：Jaden Moore 22 歲、OVR 74（長期無合約，離開聯盟（海外））、Noa Silva 24 歲、OVR 67（無合約且低於輪替水準）、Andre Williams 25 歲、OVR 67（長期無合約，離開聯盟（海外））、Keon Lewis 25 歲、OVR 65（長期無合約，離開聯盟（海外））、Rashad Bell 25 歲、OVR 63（長期無合約，離開聯盟（海外））

**2033 季**：Xavier Thompson 25 歲、OVR 69（無合約且低於輪替水準）、Andre Robinson 25 歲、OVR 68（無合約且低於輪替水準）、Derek Allen 25 歲、OVR 65（無合約且低於輪替水準）、Tristan Rivera 25 歲、OVR 61（無合約且低於輪替水準）、Tyrese Brown 25 歲、OVR 60（無合約且低於輪替水準）

**2034 季**：Jaylen Harris 24 歲、OVR 63（無合約且低於輪替水準）、Isaiah Thompson 25 歲、OVR 63（長期無合約，離開聯盟（海外））、Dario Diallo 25 歲、OVR 60（長期無合約，離開聯盟（海外））、Brandon Murphy 26 歲、OVR 73（長期無合約，離開聯盟（海外））、Keon Bell 26 歲、OVR 73（長期無合約，離開聯盟（海外））

**2035 季**：Ethan Young 22 歲、OVR 70（重傷後退化（生涯 2 次以上重傷））、Tyrese Miller 24 歲、OVR 66（無合約且低於輪替水準）、Rashad Murphy 24 歲、OVR 61（無合約且低於輪替水準）、Quentin Thompson 25 歲、OVR 69（無合約且低於輪替水準）、Andre Murphy 25 歲、OVR 68（無合約且低於輪替水準）

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

10 季平均超稅 6.2 隊；補發 20 隊次、$102.9M；明星留人 83.4%（151/181）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 1 | $1.0M | 12/17 | $2.7M |
| 2027 | $176.5M | $158.9M | $203.4M | 12 | 0 | $0.0M | 18/21 | $2.8M |
| 2028 | $188.9M | $170M | $205.4M | 11 | 0 | $0.0M | 17/18 | $3.0M |
| 2029 | $202.1M | $181.9M | $221.1M | 8 | 0 | $0.0M | 16/20 | $3.2M |
| 2030 | $216.2M | $194.6M | $222.8M | 7 | 0 | $0.0M | 18/21 | $3.4M |
| 2031 | $231.4M | $208.2M | $236M | 4 | 0 | $0.0M | 17/18 | $3.7M |
| 2032 | $247.6M | $222.8M | $240.5M | 4 | 5 | $19.0M | 16/19 | $15.8M |
| 2033 | $264.9M | $238.4M | $254.1M | 1 | 2 | $4.3M | 15/18 | $19.1M |
| 2034 | $283.4M | $255.1M | $265.5M | 2 | 5 | $33.8M | 12/15 | $27.7M |
| 2035 | $303.3M | $272.9M | $279.8M | 1 | 7 | $44.8M | 10/14 | $29.6M |

補滿單張最高（10 季）：$29.6M（2035 季 Tariq Adams／MIL，OVR 73，capSpace）；空間例外補滿共 22 張、$316.7M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

10 季後存檔 5.96 MB（須 < 6 MB）。拆解：{"players":2.58,"games":0.36,"history":1.51,"contracts":0.31,"seasonHistory":2.72,"transactions":1.69,"archivedGames":2.35,"prospects":0,"draftHistory":0.3}。

選秀 10 屆：AI 平均順位差 7.3（前 5 順位 4.7）、球探平均絕對誤差 2.4、首輪簽約 295 人、次輪簽約 296 人。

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
| 7 | 2027 | Henri Veesaar | 24 | CLE | defensiveRebound | +4 | +2 |
| 8 | 2027 | Henri Veesaar | 24 | CLE | offensiveRebound | +4 | +2 |
| 9 | 2027 | Jalen Wilson | 27 | OKC | defensiveRebound | +4 | +2 |
| 10 | 2027 | Jalen Wilson | 27 | OKC | offensiveRebound | +4 | +2 |

單一能力單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | 能力 | 變化 | 該季 OVR 變化 |
|---|---|---|---|---|---|---|---|
| 1 | 2027 | CJ McCollum | 37 | FA | acceleration | -4 | -2 |
| 2 | 2027 | CJ McCollum | 37 | FA | speed | -4 | -2 |
| 3 | 2027 | CJ McCollum | 37 | FA | vertical | -4 | -2 |
| 4 | 2027 | Dorian Finney-Smith | 35 | FA | acceleration | -4 | -2 |
| 5 | 2027 | Dorian Finney-Smith | 35 | FA | lateralQuickness | -4 | -2 |
| 6 | 2027 | Dorian Finney-Smith | 35 | FA | speed | -4 | -2 |
| 7 | 2027 | Paul George | 38 | PHX | acceleration | -4 | -3 |
| 8 | 2027 | Paul George | 38 | PHX | ballHandle | -4 | -3 |
| 9 | 2027 | Paul George | 38 | PHX | block | -4 | -3 |
| 10 | 2027 | Derrick White | 34 | MIN | acceleration | -4 | -2 |

OVR 單季上升最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2035 | Terrence Thompson | 20 | DAL | +6 | age |
| 2 | 2027 | Kingston Flemings | 21 | ATL | +5 | age |
| 3 | 2027 | Ebuka Okorie | 21 | FA | +5 | age |
| 4 | 2027 | AJ Johnson | 23 | LAC | +5 | age |
| 5 | 2027 | Sayon Keita | 20 | CLE | +5 | age |
| 6 | 2027 | Michael Ruzic | 20 | MIA | +5 | age |
| 7 | 2027 | Dylan Mingo | 20 | MIA | +5 | breakout |
| 8 | 2027 | Malachi Clark | 19 | CHI | +5 | breakout |
| 9 | 2028 | Brady Koehler | 22 | DEN | +5 | breakout |
| 10 | 2028 | Tomas Petrovic | 22 | LAC | +5 | training |

OVR 單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2030 | Kawhi Leonard | 40 | FA | -5 | injury |
| 2 | 2030 | Damian Lillard | 41 | FA | -5 | decline |
| 3 | 2033 | Joel Embiid | 40 | FA | -5 | decline |
| 4 | 2034 | Derrick White | 41 | FA | -5 | decline |
| 5 | 2035 | Dejounte Murray | 40 | FA | -5 | decline |
| 6 | 2027 | James Harden | 39 | FA | -4 | decline |
| 7 | 2027 | DeMar DeRozan | 39 | FA | -4 | decline |
| 8 | 2027 | Draymond Green | 38 | FA | -4 | injury |
| 9 | 2028 | James Harden | 40 | FA | -4 | decline |
| 10 | 2028 | Jimmy Butler | 40 | SAS | -4 | decline |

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
| 2029 | Paul George | 39 | 75 | SAS |
| 2035 | Jalen Brunson | 39 | 77 | LAC |
| 2035 | Jaylen Brown | 38 | 74 | NOP |

## 表十一：聯盟人口（逐季開季快照＋休賽期流出）

目標：10 季內每季總人數維持在開局人數 ±5% 內（開局 528 人 → 501–555 人），每季退休人數大約等於新進人數。10 季新進 670 人、退休＋離開 487 人（其中長期無約離開聯盟（海外）310 人）。流量恆等式 total(S+1) ＝ total(S) ＋ newEntrants(S+1) － retired(S)：全部通過。

| 賽季 | 總人數 | 有合約 | 自由球員 | G League 池 | 雙向 | 新進（本屆選秀） | 其中已簽約 | 退休＋離開（本季後休賽期） | 其中海外 | 存檔 |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026 | 528 | 528 | 0 | 0 | 90 | 40 | 40 | 6 | 0 | 2.2 MB |
| 2027 | 592 | 495 | 97 | 0 | 45 | 70 | 52 | 9 | 0 | 2.8 MB |
| 2028 | 653 | 507 | 146 | 0 | 57 | 70 | 50 | 32 | 14 | 3.43 MB |
| 2029 | 691 | 521 | 170 | 0 | 71 | 70 | 48 | 40 | 18 | 4.06 MB |
| 2030 | 721 | 530 | 191 | 0 | 80 | 70 | 46 | 50 | 34 | 4.42 MB |
| 2031 | 741 | 540 | 201 | 0 | 90 | 70 | 54 | 59 | 38 | 4.79 MB |
| 2032 | 752 | 541 | 211 | 0 | 90 | 70 | 52 | 52 | 37 | 5.08 MB |
| 2033 | 770 | 541 | 229 | 0 | 90 | 70 | 61 | 69 | 47 | 5.39 MB |
| 2034 | 771 | 541 | 230 | 0 | 90 | 70 | 54 | 91 | 77 | 5.67 MB |
| 2035 | 750 | 541 | 209 | 0 | 90 | 70 | 58 | 79 | 45 | 5.96 MB |

註：總人數＝聯盟內未退休球員（有合約＋自由球員＋G League 池＋簽約權持有者）；開局 528 人全為有隊球員（標準 438＋雙向 90），名單檔的自由球員池 36 人＋G League 池 21 人不在開局聯盟內。2026 季新進 40 人為開局名單內的 2026 屆新秀（已計入開局總人數）。雙向人數為各隊 twoWayIds 合計（上限 3 人／隊、共 90 人）。

## 表十二：Stephen Curry 逐季

目標上場時間＝輪替決定的計畫分鐘；是否先發以 defaultRotation 先發名單為準（與表十同口徑）。

| 賽季 | 年齡 | Overall | 球隊 | 目標上場時間 | 先發 |
|---|---|---|---|---|---|
| 2026 | 38 | 95 | GSW | 32 | 是 |
| 2027 | 39 | 92 | GSW | 34 | 是 |
| 2028 | 40 | 89 | GSW | 33 | 是 |
| 2029 | 41 | 已退休 | — | — | — |
| 2030 | 42 | 已退休 | — | — | — |
| 2031 | 43 | 已退休 | — | — | — |
| 2032 | 44 | 已退休 | — | — | — |
| 2033 | 45 | 已退休 | — | — | — |
| 2034 | 46 | 已退休 | — | — | — |
| 2035 | 47 | 已退休 | — | — | — |
