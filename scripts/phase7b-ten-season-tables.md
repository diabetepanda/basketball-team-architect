# 階段 7 修正回合（7b）十季連跑統計表

產生時間：2026-12-10T07:45:43.406Z；種子 1–10；10 季（2026–2035）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 20 | 90% |
| 2v7 | 20 | 85% |
| 3v6 | 20 | 75% |
| 4v5 | 20 | 50% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v1 | 1 | 100% |
| 1v2 | 7 | 42.9% |
| 1v3 | 7 | 71.4% |
| 1v4 | 10 | 90% |
| 1v5 | 10 | 50% |
| 1v6 | 1 | 100% |
| 1v7 | 1 | 100% |
| 1v8 | 20 | 90% |
| 2v3 | 14 | 50% |
| 2v5 | 6 | 50% |
| 2v6 | 4 | 75% |
| 2v7 | 20 | 85% |
| 3v4 | 1 | 0% |
| 3v5 | 2 | 50% |
| 3v6 | 20 | 75% |
| 3v7 | 2 | 50% |
| 4v5 | 20 | 50% |
| 4v8 | 1 | 100% |
| 5v6 | 1 | 100% |
| 5v8 | 1 | 100% |
| 6v7 | 1 | 100% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | LAL | 2 |
| 2027 | LAL | 1 |
| 2028 | LAL | 1 |
| 2029 | DET | 2 |
| 2030 | DET | 1 |
| 2031 | LAL | 1 |
| 2032 | DAL | 4 |
| 2033 | SAS | 1 |
| 2034 | OKC | 5 |
| 2035 | POR | 2 |

奪冠種子分布：1 種子 5 次、2 種子 3 次、4 種子 1 次、5 種子 1 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：10 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6.1 升至 2035 年 6.5、缺席 10+ 場由 9.8% 升至 14.4%；10 季平均 7 人次／隊、缺席 10+ 場 14.6%（目標 5–8 人次／隊、15–20%）。


10 季總計：受傷 2088 人次（每隊每季 7 人次）、重傷 341 人次（每隊每季 1.1 人）、平均每起缺席 10.7 場、永久下降 324 人、缺席 10+ 場球員平均 14.6%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 182 | 6.1 | 26 | 0.9 | 8.8 | 24 | 52 人（9.8%） |
| 2027 | 215 | 7.2 | 33 | 1.1 | 12.5 | 33 | 81 人（18%） |
| 2028 | 192 | 6.4 | 30 | 1 | 8.1 | 30 | 58 人（12.9%） |
| 2029 | 228 | 7.6 | 40 | 1.3 | 11.3 | 37 | 70 人（15.6%） |
| 2030 | 217 | 7.2 | 32 | 1.1 | 9.6 | 29 | 60 人（13.3%） |
| 2031 | 212 | 7.1 | 31 | 1 | 12.4 | 31 | 71 人（15.8%） |
| 2032 | 229 | 7.6 | 38 | 1.3 | 9.2 | 37 | 68 人（15.1%） |
| 2033 | 206 | 6.9 | 36 | 1.2 | 12.4 | 34 | 74 人（16.4%） |
| 2034 | 212 | 7.1 | 36 | 1.2 | 12.1 | 33 | 66 人（14.7%） |
| 2035 | 195 | 6.5 | 39 | 1.3 | 10.6 | 36 | 65 人（14.4%） |

## 表三：成長

| 年齡層 | 人數 | 10 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 3253 | +1.58 |
| 25-29 歲 | 2411 | +0.43 |
| 30-34 歲 | 1701 | -1.08 |
| 35+ 歲 | 391 | -2.71 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 99（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 97（29 歲、OKC）、Cooper Flagg 95（20 歲、DAL）、Cade Cunningham 95（26 歲、DET）、Tyrese Maxey 95（26 歲、PHI）、Anthony Edwards 95（26 歲、MIN）、Jayson Tatum 95（29 歲、BOS）、Giannis Antetokounmpo 95（32 歲、MIA）、Nikola Jokic 95（32 歲、DEN）

**2028 季**：Victor Wembanyama 99（24 歲、SAS）、Cooper Flagg 98（21 歲、DAL）、Luka Doncic 97（29 歲、LAL）、Shai Gilgeous-Alexander 96（30 歲、OKC）、Cade Cunningham 95（27 歲、DET）、Tyrese Maxey 95（27 歲、PHI）、Anthony Edwards 95（27 歲、MIN）、Jayson Tatum 94（30 歲、BOS）、Jalen Brunson 94（32 歲、NYK）、Giannis Antetokounmpo 94（33 歲、MIA）

**2029 季**：Cooper Flagg 99（22 歲、DAL）、Victor Wembanyama 99（25 歲、SAS）、Luka Doncic 97（30 歲、LAL）、Stephon Castle 95（24 歲、SAS）、Cade Cunningham 95（28 歲、DET）、Tyrese Maxey 95（28 歲、PHI）、Shai Gilgeous-Alexander 95（31 歲、OKC）、Dylan Harper 94（23 歲、SAS）、Anthony Edwards 94（28 歲、MIN）、Jayson Tatum 94（31 歲、BOS）

**2030 季**：Cooper Flagg 99（23 歲、DAL）、Victor Wembanyama 99（26 歲、SAS）、Stephon Castle 97（25 歲、SAS）、Luka Doncic 97（31 歲、LAL）、Cade Cunningham 95（29 歲、DET）、Tyrese Maxey 95（29 歲、PHI）、Darius Acuff Jr. 94（23 歲、SAC）、Dylan Harper 94（24 歲、SAS）、Kon Knueppel 94（25 歲、CHA）、Anthony Edwards 94（29 歲、MIN）

**2031 季**：Cooper Flagg 99（24 歲、DAL）、Victor Wembanyama 99（27 歲、SAS）、Stephon Castle 97（26 歲、SAS）、Luka Doncic 97（32 歲、LAL）、Darius Acuff Jr. 95（24 歲、SAC）、Cade Cunningham 95（30 歲、DET）、Tyrese Maxey 95（30 歲、PHI）、Dylan Harper 94（25 歲、SAS）、Kon Knueppel 94（26 歲、CHA）、Anthony Edwards 94（30 歲、MIN）

**2032 季**：Cooper Flagg 99（25 歲、DAL）、Stephon Castle 99（27 歲、SAS）、Victor Wembanyama 99（28 歲、SAS）、Darius Acuff Jr. 95（25 歲、SAC）、Kon Knueppel 95（27 歲、CHA）、Cade Cunningham 95（31 歲、DET）、Luka Doncic 95（33 歲、LAL）、Tyrese Maxey 94（31 歲、PHI）、Anthony Edwards 94（31 歲、MIN）、AJ Dybantsa 93（25 歲、WAS）

**2033 季**：Cooper Flagg 99（26 歲、DAL）、Stephon Castle 99（28 歲、SAS）、Victor Wembanyama 99（29 歲、SAS）、Cameron Boozer 95（26 歲、MEM）、Darius Acuff Jr. 95（26 歲、SAC）、Kon Knueppel 94（28 歲、CHA）、Cade Cunningham 94（32 歲、DET）、Tyrese Maxey 94（32 歲、PHI）、AJ Dybantsa 93（26 歲、WAS）、Dylan Harper 93（27 歲、SAS）

**2034 季**：Cooper Flagg 99（27 歲、DAL）、Stephon Castle 99（29 歲、SAS）、Victor Wembanyama 99（30 歲、SAS）、Darius Acuff Jr. 96（27 歲、SAC）、Cameron Boozer 95（27 歲、MEM）、AJ Dybantsa 93（27 歲、WAS）、Dylan Harper 93（28 歲、SAS）、Cade Cunningham 93（33 歲、DET）、Tyrese Maxey 93（33 歲、PHI）、Darryn Peterson 92（27 歲、UTA）

**2035 季**：Cooper Flagg 99（28 歲、DAL）、Stephon Castle 99（30 歲、SAS）、Victor Wembanyama 99（31 歲、SAS）、Cameron Boozer 95（28 歲、MEM）、Darius Acuff Jr. 94（28 歲、SAC）、AJ Dybantsa 93（28 歲、WAS）、Dylan Harper 93（29 歲、SAS）、Darryn Peterson 92（28 歲、UTA）、Kon Knueppel 92（30 歲、CHA）、Derik Queen 92（30 歲、NOP）

### 10 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 10 年後（2036 開季） |
|---|---|---|
| 均值 | 76.7 | 76.6 |
| 中位數 | 76 | 77 |
| p25 | 72 | 74 |
| p75 | 80 | 80 |
| 85+ 人數 | 58 | 43 |
| 80–84 人數 | 78 | 84 |
| 75–79 人數 | 184 | 190 |
| 70–74 人數 | 160 | 71 |
| <70 人數 | 48 | 62 |

10 年後前 10 名：Cooper Flagg 99（29 歲、DAL）、Stephon Castle 99（31 歲、SAS）、Victor Wembanyama 97（32 歲、SAS）、Cameron Boozer 95（29 歲、MEM）、Darius Acuff Jr. 94（29 歲、SAC）、AJ Dybantsa 93（29 歲、WAS）、Darryn Peterson 92（29 歲、UTA）、Dylan Harper 92（30 歲、SAS）、Kon Knueppel 91（31 歲、CHA）、Keaton Wagler 90（29 歲、LAC）

### 逐季聯盟平均 OVR、85+ 與 90+ 人數（開季）

| 賽季 | 平均 OVR | 85+ 人數 | 90+ 人數 |
|---|---|---|---|
| 2026 | 76.7 | 58 | 27 |
| 2027 | 77.5 | 64 | 29 |
| 2028 | 77.5 | 63 | 26 |
| 2029 | 77.4 | 62 | 30 |
| 2030 | 77.7 | 65 | 26 |
| 2031 | 77.5 | 69 | 24 |
| 2032 | 77.2 | 72 | 23 |
| 2033 | 77.4 | 64 | 21 |
| 2034 | 77.3 | 58 | 16 |
| 2035 | 77 | 50 | 14 |

註：初始分布為 2026 開季全部 528 名有隊球員；10 年後分布為 2036 開季名單內 450 人。均值由 76.7 變為 76.6（差 -0.1，目標：10 季後與開局相差 1 以內）；85+ 由 58 變為 43 人（目標：每季約 40–60 人）。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：350 人（2027、2028、2029、2030、2031 屆，5 年後量測）。

前 5 順位 bust：0/23（0%）；15 順位以後 steal：16/230（7%）；落選 steal：2/53。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 23 | 70.3 | 81.1 |
| 6-14 | 44 | 68.2 | 77.6 |
| 15-30 | 80 | 64.9 | 73.1 |
| 31-60 | 150 | 62.1 | 70.1 |
| undrafted | 53 | 60.7 | 67.4 |

典型 steal：Julian Brooks（2031 年第 15 順位，選秀時 67 → 5 年後 80）、Sayon Keita（2027 年第 21 順位，選秀時 63 → 5 年後 79）、Owen Anderson（2030 年第 21 順位，選秀時 67 → 5 年後 79）、Darius Carter（2030 年第 26 順位，選秀時 67 → 5 年後 79）、Tariq Brooks（2031 年第 21 順位，選秀時 66 → 5 年後 79）。

## 表五：退休

10 季總計退休 349 人，平均年齡 34.3 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall | 聯盟球員總數 |
|---|---|---|---|---|
| 2026 | 5 | 38.8 | 77.2 | 528 |
| 2027 | 8 | 37 | 75.3 | 593 |
| 2028 | 25 | 35.4 | 70.7 | 655 |
| 2029 | 26 | 32.5 | 69.6 | 700 |
| 2030 | 25 | 33.8 | 69.4 | 744 |
| 2031 | 47 | 33.2 | 71.5 | 789 |
| 2032 | 42 | 32.8 | 68.8 | 812 |
| 2033 | 48 | 33.5 | 69 | 840 |
| 2034 | 50 | 33.5 | 71 | 862 |
| 2035 | 73 | 32.9 | 70 | 882 |

10 季退休原因合計：年齡偏大、能力下滑 28 人、年滿 40 歲且能力低於輪替水準 10 人、無合約且低於輪替水準 273 人、能力下滑 30 人、重傷後退化（生涯 2 次以上重傷） 8 人。

### 每季最年輕的 5 位退休者

**2026 季**：Mason Plumlee 37 歲、OVR 72（年齡偏大、能力下滑）、James Harden 38 歲、OVR 85（年齡偏大、能力下滑）、Brook Lopez 39 歲、OVR 79（年齡偏大、能力下滑）、DeAndre Jordan 39 歲、OVR 74（年齡偏大、能力下滑）、Al Horford 41 歲、OVR 76（年滿 40 歲且能力低於輪替水準）

**2027 季**：Cormac Ryan 30 歲、OVR 70（無合約且低於輪替水準）、Alex Morales 31 歲、OVR 68（無合約且低於輪替水準）、Khris Middleton 37 歲、OVR 71（年齡偏大、能力下滑）、Paul George 38 歲、OVR 81（年齡偏大、能力下滑）、Jrue Holiday 38 歲、OVR 79（年齡偏大、能力下滑）

**2028 季**：Braden Huff 24 歲、OVR 65（無合約且低於輪替水準）、Nate Bittle 26 歲、OVR 68（無合約且低於輪替水準）、Branden Carlson 30 歲、OVR 71（無合約且低於輪替水準）、Micah Potter 31 歲、OVR 72（無合約且低於輪替水準）、Svi Mykhailiuk 32 歲、OVR 70（無合約且低於輪替水準）

**2029 季**：Darius Murphy 24 歲、OVR 64（無合約且低於輪替水準）、Mason Robinson 24 歲、OVR 62（無合約且低於輪替水準）、Cole Jackson 24 歲、OVR 62（無合約且低於輪替水準）、Derek Hall 24 歲、OVR 60（無合約且低於輪替水準）、Dante Nelson 26 歲、OVR 63（無合約且低於輪替水準）

**2030 季**：Ousmane Rossi 24 歲、OVR 62（無合約且低於輪替水準）、Na'jai Hines 24 歲、OVR 60（無合約且低於輪替水準）、Nikola Adeyemi 24 歲、OVR 60（無合約且低於輪替水準）、Tomislav Ivisic 26 歲、OVR 67（無合約且低於輪替水準）、LJ Cryer 30 歲、OVR 72（無合約且低於輪替水準）

**2031 季**：Xavier Martin 24 歲、OVR 68（無合約且低於輪替水準）、Christian Collins 24 歲、OVR 66（無合約且低於輪替水準）、Rashad Bell 24 歲、OVR 66（無合約且低於輪替水準）、Julian Thompson 24 歲、OVR 64（無合約且低於輪替水準）、Liam Young 26 歲、OVR 66（無合約且低於輪替水準）

**2032 季**：Malik Adams 24 歲、OVR 65（無合約且低於輪替水準）、Pavel Petrovic 24 歲、OVR 64（無合約且低於輪替水準）、Liam Davis 24 歲、OVR 61（無合約且低於輪替水準）、Tyrese Brown 24 歲、OVR 60（無合約且低於輪替水準）、Malachi Anderson 24 歲、OVR 60（無合約且低於輪替水準）

**2033 季**：Cameron Lewis 24 歲、OVR 68（無合約且低於輪替水準）、Zoran Okafor 24 歲、OVR 67（無合約且低於輪替水準）、Rasmus Mensah 24 歲、OVR 60（無合約且低於輪替水準）、Elias Mensah 25 歲、OVR 67（無合約且低於輪替水準）、Cole Thompson 25 歲、OVR 64（無合約且低於輪替水準）

**2034 季**：Desmond Johnson 20 歲、OVR 68（重傷後退化（生涯 2 次以上重傷））、Andre Murphy 24 歲、OVR 68（無合約且低於輪替水準）、Jonas Novak 24 歲、OVR 61（無合約且低於輪替水準）、Isaiah Thompson 25 歲、OVR 68（無合約且低於輪替水準）、Xavier Harris 26 歲、OVR 64（無合約且低於輪替水準）

**2035 季**：Max Kovac 24 歲、OVR 69（無合約且低於輪替水準）、Jalen Mitchell 24 歲、OVR 68（無合約且低於輪替水準）、Rashad Garcia 24 歲、OVR 63（無合約且低於輪替水準）、Derek Brooks 24 歲、OVR 62（無合約且低於輪替水準）、Jalen King 24 歲、OVR 60（無合約且低於輪替水準）

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

10 季平均超稅 7.4 隊；補發 1 隊次、$2.4M；明星留人 87.1%（176/202）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 1 | $2.4M | 13/17 | $2.8M |
| 2027 | $176.5M | $158.9M | $202.7M | 10 | 0 | $0.0M | 17/21 | $2.5M |
| 2028 | $188.9M | $170M | $218.5M | 10 | 0 | $0.0M | 14/17 | $3.0M |
| 2029 | $202.1M | $181.9M | $225.5M | 8 | 0 | $0.0M | 16/17 | $3.2M |
| 2030 | $216.2M | $194.6M | $251.1M | 11 | 0 | $0.0M | 26/27 | $3.4M |
| 2031 | $231.4M | $208.2M | $259.3M | 10 | 0 | $0.0M | 21/23 | $3.8M |
| 2032 | $247.6M | $222.8M | $262.2M | 4 | 0 | $0.0M | 17/17 | $3.9M |
| 2033 | $264.9M | $238.4M | $269.3M | 3 | 0 | $0.0M | 24/28 | $4.2M |
| 2034 | $283.4M | $255.1M | $284.6M | 3 | 0 | $0.0M | 16/22 | $4.5M |
| 2035 | $303.3M | $272.9M | $297.4M | 3 | 0 | $0.0M | 12/13 | $4.8M |

補滿單張最高（10 季）：$4.8M（2035 季 Desmond Harris／GSW，OVR 72，minimum）；空間例外補滿共 0 張、$0.0M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

10 季後存檔 5.72 MB（須 < 6 MB）。拆解：{"players":2.53,"games":0.36,"history":1.35,"contracts":0.26,"seasonHistory":2.7,"transactions":1.44,"archivedGames":2.35,"prospects":0,"draftHistory":0.3}。

選秀 10 屆：AI 平均順位差 7.6（前 5 順位 3.9）、球探平均絕對誤差 2.4、首輪簽約 295 人、次輪簽約 299 人。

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
| 7 | 2027 | Henri Veesaar | 24 | BOS | defensiveRebound | +4 | +2 |
| 8 | 2027 | Henri Veesaar | 24 | BOS | offensiveRebound | +4 | +2 |
| 9 | 2027 | Jalen Wilson | 27 | DET | defensiveRebound | +4 | +2 |
| 10 | 2027 | Jalen Wilson | 27 | DET | offensiveRebound | +4 | +2 |

單一能力單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | 能力 | 變化 | 該季 OVR 變化 |
|---|---|---|---|---|---|---|---|
| 1 | 2027 | CJ McCollum | 37 | NYK | acceleration | -4 | -2 |
| 2 | 2027 | CJ McCollum | 37 | NYK | speed | -4 | -2 |
| 3 | 2027 | CJ McCollum | 37 | NYK | vertical | -4 | -2 |
| 4 | 2027 | Dorian Finney-Smith | 35 | FA | acceleration | -4 | -2 |
| 5 | 2027 | Dorian Finney-Smith | 35 | FA | lateralQuickness | -4 | -2 |
| 6 | 2027 | Dorian Finney-Smith | 35 | FA | speed | -4 | -2 |
| 7 | 2027 | Paul George | 38 | FA | acceleration | -4 | -3 |
| 8 | 2027 | Paul George | 38 | FA | ballHandle | -4 | -3 |
| 9 | 2027 | Paul George | 38 | FA | block | -4 | -3 |
| 10 | 2027 | Derrick White | 34 | POR | acceleration | -4 | -2 |

OVR 單季上升最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2027 | Kingston Flemings | 21 | ATL | +5 | age |
| 2 | 2027 | Ebuka Okorie | 21 | FA | +5 | age |
| 3 | 2027 | Sayon Keita | 20 | FA | +5 | age |
| 4 | 2027 | Dylan Mingo | 20 | HOU | +5 | breakout |
| 5 | 2028 | Tristan Anderson | 20 | IND | +5 | training |
| 6 | 2028 | Marquis Allen | 20 | MIL | +5 | breakout |
| 7 | 2029 | Quentin Coleman | 22 | NOP | +5 | age |
| 8 | 2029 | Brady Koehler | 23 | FA | +5 | breakout |
| 9 | 2029 | Chris Adams | 20 | WAS | +5 | training |
| 10 | 2029 | Elias Diallo | 21 | FA | +5 | training |

OVR 單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2029 | Nicolas Batum | 41 | FA | -6 | decline |
| 2 | 2029 | Harrison Barnes | 38 | FA | -5 | decline |
| 3 | 2030 | Kyrie Irving | 39 | FA | -5 | injury |
| 4 | 2031 | Buddy Hield | 39 | FA | -5 | decline |
| 5 | 2031 | Damian Lillard | 42 | FA | -5 | injury |
| 6 | 2031 | Tobias Harris | 40 | FA | -5 | decline |
| 7 | 2032 | Kristaps Porzingis | 38 | FA | -5 | decline |
| 8 | 2035 | OG Anunoby | 39 | FA | -5 | decline |
| 9 | 2027 | James Harden | 39 | FA | -4 | decline |
| 10 | 2027 | DeMar DeRozan | 39 | FA | -4 | decline |

## 表十：38 歲以上先發（10 季全部）

| 賽季 | 球員 | 年齡 | Overall | 球隊 |
|---|---|---|---|---|
| 2026 | LeBron James | 41 | 90 | PHI |
| 2026 | Stephen Curry | 38 | 95 | GSW |
| 2026 | Kevin Durant | 38 | 92 | HOU |
| 2026 | Brook Lopez | 38 | 79 | LAC |
| 2027 | LeBron James | 42 | 87 | PHI |
| 2027 | Stephen Curry | 39 | 92 | GSW |
| 2027 | Kevin Durant | 39 | 90 | HOU |
| 2028 | Stephen Curry | 40 | 88 | GSW |
| 2029 | Stephen Curry | 41 | 84 | GSW |
| 2029 | Damian Lillard | 39 | 80 | POR |
| 2030 | Stephen Curry | 42 | 81 | GSW |
| 2031 | Anthony Davis | 38 | 81 | DAL |
| 2033 | Nikola Jokic | 38 | 85 | DEN |
| 2034 | Jalen Brunson | 38 | 85 | NYK |
| 2035 | Jalen Brunson | 39 | 81 | NYK |
