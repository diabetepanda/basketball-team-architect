# 階段 7 第二輪修正（7c）二十季連跑統計表

產生時間：2026-12-10T11:04:00.690Z；種子 1–20；20 季（2026–2045）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 40 | 77.5% |
| 2v7 | 40 | 75% |
| 3v6 | 40 | 55% |
| 4v5 | 40 | 70% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v1 | 3 | 100% |
| 1v2 | 11 | 63.6% |
| 1v3 | 6 | 66.7% |
| 1v4 | 25 | 60% |
| 1v5 | 8 | 75% |
| 1v6 | 5 | 20% |
| 1v8 | 41 | 75.6% |
| 2v3 | 16 | 62.5% |
| 2v4 | 10 | 40% |
| 2v5 | 2 | 0% |
| 2v6 | 16 | 56.3% |
| 2v7 | 40 | 75% |
| 3v4 | 3 | 33.3% |
| 3v5 | 2 | 100% |
| 3v6 | 41 | 53.7% |
| 3v7 | 7 | 71.4% |
| 3v8 | 2 | 0% |
| 4v4 | 2 | 100% |
| 4v5 | 40 | 70% |
| 4v6 | 4 | 75% |
| 4v8 | 5 | 80% |
| 5v6 | 1 | 0% |
| 5v8 | 4 | 50% |
| 6v7 | 4 | 75% |
| 7v8 | 2 | 50% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | ORL | 4 |
| 2027 | DEN | 2 |
| 2028 | DEN | 5 |
| 2029 | UTA | 2 |
| 2030 | CHA | 3 |
| 2031 | TOR | 4 |
| 2032 | DAL | 7 |
| 2033 | TOR | 7 |
| 2034 | SAS | 9 |
| 2035 | BOS | 4 |
| 2036 | CHA | 6 |
| 2037 | MIL | 6 |
| 2038 | SAC | 1 |
| 2039 | CHA | 1 |
| 2040 | CHA | 1 |
| 2041 | CHA | 1 |
| 2042 | PHX | 1 |
| 2043 | HOU | 4 |
| 2044 | CLE | 6 |
| 2045 | SAS | 6 |

奪冠種子分布：1 種子 5 次、2 種子 2 次、3 種子 1 次、4 種子 4 次、5 種子 1 次、6 種子 4 次、7 種子 2 次、9 種子 1 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：20 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6.2 升至 2045 年 7.8、缺席 10+ 場由 10.2% 升至 14.3%；20 季平均 7.3 人次／隊、缺席 10+ 場 14.7%（目標 5–8 人次／隊、15–20%）。


20 季總計：受傷 4413 人次（每隊每季 7.3 人次）、重傷 702 人次（每隊每季 1.2 人）、平均每起缺席 11.1 場、永久下降 641 人、缺席 10+ 場球員平均 14.7%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 185 | 6.2 | 27 | 0.9 | 8.9 | 25 | 54 人（10.2%） |
| 2027 | 222 | 7.4 | 38 | 1.3 | 12.6 | 35 | 80 人（16.6%） |
| 2028 | 202 | 6.7 | 32 | 1.1 | 10.5 | 31 | 69 人（14.3%） |
| 2029 | 220 | 7.3 | 38 | 1.3 | 12.4 | 34 | 71 人（14.7%） |
| 2030 | 228 | 7.6 | 32 | 1.1 | 10.3 | 29 | 75 人（16%） |
| 2031 | 214 | 7.1 | 34 | 1.1 | 12.5 | 34 | 77 人（15.9%） |
| 2032 | 210 | 7 | 27 | 0.9 | 9.6 | 24 | 66 人（13.8%） |
| 2033 | 209 | 7 | 40 | 1.3 | 13 | 37 | 75 人（15.5%） |
| 2034 | 232 | 7.7 | 39 | 1.3 | 11.8 | 34 | 78 人（16.1%） |
| 2035 | 229 | 7.6 | 35 | 1.2 | 9.4 | 33 | 74 人（15%） |
| 2036 | 204 | 6.8 | 37 | 1.2 | 10.5 | 31 | 61 人（12.6%） |
| 2037 | 205 | 6.8 | 36 | 1.2 | 12.5 | 32 | 70 人（14.2%） |
| 2038 | 201 | 6.7 | 38 | 1.3 | 12.1 | 35 | 67 人（13.5%） |
| 2039 | 226 | 7.5 | 40 | 1.3 | 12.9 | 34 | 90 人（18.1%） |
| 2040 | 250 | 8.3 | 42 | 1.4 | 12.6 | 35 | 87 人（17.3%） |
| 2041 | 207 | 6.9 | 33 | 1.1 | 10.2 | 32 | 55 人（11%） |
| 2042 | 252 | 8.4 | 30 | 1 | 8.5 | 26 | 72 人（14.1%） |
| 2043 | 258 | 8.6 | 36 | 1.2 | 10.8 | 36 | 84 人（16.5%） |
| 2044 | 224 | 7.5 | 39 | 1.3 | 11.5 | 38 | 76 人（14.9%） |
| 2045 | 235 | 7.8 | 29 | 1 | 9 | 26 | 73 人（14.3%） |

## 表三：成長

| 年齡層 | 人數 | 20 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 5171 | +1.62 |
| 25-29 歲 | 3477 | +0.36 |
| 30-34 歲 | 2117 | -1.11 |
| 35+ 歲 | 556 | -2.8 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 99（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 97（29 歲、OKC）、Cooper Flagg 95（20 歲、DAL）、Cade Cunningham 95（26 歲、DET）、Tyrese Maxey 95（26 歲、PHI）、Anthony Edwards 95（26 歲、MIN）、Jayson Tatum 95（29 歲、BOS）、Giannis Antetokounmpo 95（32 歲、MIA）、Nikola Jokic 95（32 歲、DEN）

**2028 季**：Cooper Flagg 99（21 歲、DAL）、Victor Wembanyama 99（24 歲、SAS）、Shai Gilgeous-Alexander 97（30 歲、OKC）、Luka Doncic 96（29 歲、LAL）、Cade Cunningham 95（27 歲、DET）、Tyrese Maxey 95（27 歲、PHI）、Anthony Edwards 95（27 歲、MIN）、Jayson Tatum 94（30 歲、BOS）、Giannis Antetokounmpo 94（33 歲、MIA）、Nikola Jokic 94（33 歲、DEN）

**2029 季**：Cooper Flagg 99（22 歲、DAL）、Victor Wembanyama 99（25 歲、SAS）、Shai Gilgeous-Alexander 97（31 歲、OKC）、Luka Doncic 96（30 歲、LAL）、Cade Cunningham 95（28 歲、DET）、Tyrese Maxey 95（28 歲、PHI）、Anthony Edwards 95（28 歲、MIN）、Scottie Barnes 94（28 歲、TOR）、Giannis Antetokounmpo 94（34 歲、MIA）、Jayson Tatum 93（31 歲、BOS）

**2030 季**：Cooper Flagg 99（23 歲、DAL）、Victor Wembanyama 99（26 歲、SAS）、Shai Gilgeous-Alexander 96（32 歲、OKC）、Cade Cunningham 95（29 歲、DET）、Tyrese Maxey 95（29 歲、PHI）、Luka Doncic 95（31 歲、LAL）、Scottie Barnes 94（29 歲、TOR）、Anthony Edwards 94（29 歲、MIN）、Dylan Harper 93（24 歲、SAS）、Kon Knueppel 93（25 歲、CHA）

**2031 季**：Cooper Flagg 99（24 歲、DAL）、Victor Wembanyama 99（27 歲、SAS）、Dylan Harper 96（25 歲、SAS）、Shai Gilgeous-Alexander 96（33 歲、OKC）、Kon Knueppel 95（26 歲、CHA）、Tyrese Maxey 95（30 歲、PHI）、Scottie Barnes 94（30 歲、TOR）、Luka Doncic 94（32 歲、LAL）、Darius Acuff Jr. 92（24 歲、SAC）、Stephon Castle 92（26 歲、SAS）

**2032 季**：Cooper Flagg 99（25 歲、DAL）、Victor Wembanyama 99（28 歲、SAS）、Dylan Harper 98（26 歲、SAS）、Kon Knueppel 95（27 歲、CHA）、Shai Gilgeous-Alexander 95（34 歲、OKC）、Tyrese Maxey 94（31 歲、PHI）、Scottie Barnes 94（31 歲、TOR）、Cameron Boozer 93（25 歲、MEM）、Darius Acuff Jr. 93（25 歲、SAC）、Matas Buzelis 92（27 歲、CHI）

**2033 季**：Cooper Flagg 99（26 歲、DAL）、Victor Wembanyama 99（29 歲、SAS）、Dylan Harper 98（27 歲、SAS）、Kon Knueppel 96（28 歲、CHA）、Cameron Boozer 94（26 歲、MEM）、Darius Acuff Jr. 94（26 歲、SAC）、Tyrese Maxey 94（32 歲、PHI）、Scottie Barnes 93（32 歲、TOR）、Shai Gilgeous-Alexander 93（35 歲、OKC）、Matas Buzelis 92（28 歲、CHI）

**2034 季**：Cooper Flagg 99（27 歲、DAL）、Victor Wembanyama 99（30 歲、SAS）、Dylan Harper 98（28 歲、SAS）、Kon Knueppel 96（29 歲、CHA）、Cameron Boozer 95（27 歲、MEM）、Darius Acuff Jr. 94（27 歲、SAC）、Matas Buzelis 93（29 歲、CHI）、Stephon Castle 92（29 歲、SAS）、Tyrese Maxey 92（33 歲、MIN）、Scottie Barnes 92（33 歲、TOR）

**2035 季**：Cooper Flagg 99（28 歲、DAL）、Victor Wembanyama 99（31 歲、SAS）、Dylan Harper 98（29 歲、SAS）、Kon Knueppel 96（30 歲、CHA）、Cameron Boozer 95（28 歲、MEM）、Darius Acuff Jr. 93（28 歲、SAC）、Matas Buzelis 93（30 歲、CHI）、Stephon Castle 92（30 歲、SAS）、Tyrese Maxey 91（34 歲、MIN）、Jeremiah Fears 90（29 歲、NOP）

**2036 季**：Cooper Flagg 99（29 歲、DAL）、Victor Wembanyama 99（32 歲、DET）、Dylan Harper 97（30 歲、SAS）、Kon Knueppel 96（31 歲、CHA）、Cameron Boozer 95（29 歲、MEM）、Matas Buzelis 93（31 歲、CHI）、Darius Acuff Jr. 92（29 歲、SAC）、Stephon Castle 91（31 歲、NYK）、AJ Dybantsa 90（29 歲、WAS）、Jeremiah Fears 90（30 歲、NOP）

**2037 季**：Cooper Flagg 98（30 歲、DAL）、Victor Wembanyama 98（33 歲、DET）、Dylan Harper 97（31 歲、SAS）、Cameron Boozer 95（30 歲、MEM）、Kon Knueppel 94（32 歲、CHA）、Darius Acuff Jr. 92（30 歲、SAC）、Matas Buzelis 92（32 歲、CHI）、Jeremiah Fears 90（31 歲、NOP）、Stephon Castle 90（32 歲、NYK）、AJ Dybantsa 89（30 歲、WAS）

**2038 季**：Cooper Flagg 97（31 歲、DAL）、Dylan Harper 97（32 歲、SAS）、Victor Wembanyama 97（34 歲、DET）、Cameron Boozer 95（31 歲、MEM）、Kon Knueppel 93（33 歲、CHA）、Matas Buzelis 92（33 歲、ATL）、Darius Acuff Jr. 90（31 歲、SAC）、Stephon Castle 90（33 歲、NYK）、Cameron Clark 89（24 歲、MIL）、Jaylen Morgan 89（24 歲、NYK）

**2039 季**：Cooper Flagg 97（32 歲、DAL）、Cameron Boozer 95（32 歲、MEM）、Dylan Harper 95（33 歲、SAS）、Victor Wembanyama 95（35 歲、DET）、Matas Buzelis 91（34 歲、ATL）、Liam Clark 90（20 歲、HOU）、Kon Knueppel 90（34 歲、CHA）、Tariq Wilson 89（21 歲、HOU）、Cameron Clark 89（25 歲、MIL）、Jaylen Morgan 89（25 歲、NYK）

**2040 季**：Cooper Flagg 95（33 歲、DAL）、Cameron Boozer 93（33 歲、MEM）、Dylan Harper 93（34 歲、OKC）、Victor Wembanyama 92（36 歲、DET）、Tariq Wilson 91（22 歲、HOU）、Liam Clark 90（21 歲、HOU）、Cameron Clark 89（26 歲、MIL）、Jaylen Morgan 89（26 歲、NYK）、Kon Knueppel 89（35 歲、CHA）、Matas Buzelis 89（35 歲、ATL）

**2041 季**：Cooper Flagg 94（34 歲、DAL）、Cameron Boozer 92（34 歲、MIN）、Tariq Wilson 91（23 歲、HOU）、Dylan Harper 91（35 歲、OKC）、Liam Clark 90（22 歲、HOU）、Cameron Clark 89（27 歲、MIL）、Jaylen Morgan 89（27 歲、NYK）、DeAndre Lewis 88（24 歲、CHA）、Malachi Moore 88（28 歲、GSW）、Marcus Wright 88（29 歲、BOS）

**2042 季**：Cooper Flagg 92（35 歲、DAL）、Tariq Wilson 91（24 歲、HOU）、Cameron Boozer 91（35 歲、MIN）、Liam Clark 90（23 歲、HOU）、Cameron Clark 89（28 歲、MIL）、Dylan Harper 89（36 歲、OKC）、DeAndre Lewis 88（25 歲、CHA）、Malachi Allen 87（26 歲、MIL）、Jaylen Morgan 87（28 歲、NYK）、Malachi Moore 87（29 歲、GSW）

**2043 季**：Tariq Wilson 91（25 歲、HOU）、Cooper Flagg 91（36 歲、DAL）、Liam Clark 90（24 歲、HOU）、Jaylen Morgan 89（29 歲、NYK）、Cameron Boozer 89（36 歲、MIN）、DeAndre Lewis 88（26 歲、CHA）、Cameron Clark 88（29 歲、MIL）、Malachi Allen 87（27 歲、MIL）、Keon Allen 87（30 歲、SAC）、Quentin Rivera 86（23 歲、NYK）

**2044 季**：Tariq Wilson 91（26 歲、HOU）、Liam Clark 90（25 歲、HOU）、Jaylen Morgan 89（30 歲、NYK）、Cooper Flagg 89（37 歲、DAL）、DeAndre Lewis 88（27 歲、CHA）、Quentin Rivera 87（24 歲、NYK）、Moussa Weber 87（26 歲、PHI）、Malachi Allen 87（28 歲、MIL）、Cameron Clark 87（30 歲、MIL）、Darius Bell 86（28 歲、HOU）

**2045 季**：Tariq Wilson 91（27 歲、HOU）、Liam Clark 90（26 歲、HOU）、Dante Scott 89（24 歲、IND）、DeAndre Lewis 88（28 歲、CHA）、Jaylen Wright 88（29 歲、DAL）、Andre White 87（22 歲、NOP）、Ethan Baker 87（25 歲、WAS）、Malachi Allen 87（29 歲、MIL）、Jaylen Morgan 87（31 歲、NYK）、Marcus Johnson 86（24 歲、MIA）

### 20 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 20 年後（2046 開季） |
|---|---|---|
| 均值 | 76.7 | 74.3 |
| 中位數 | 76 | 74 |
| p25 | 72 | 70 |
| p75 | 80 | 78 |
| 85+ 人數 | 58 | 21 |
| 80–84 人數 | 78 | 72 |
| 75–79 人數 | 184 | 160 |
| 70–74 人數 | 160 | 154 |
| <70 人數 | 48 | 103 |

20 年後前 10 名：Tariq Wilson 91（28 歲、HOU）、Liam Clark 90（27 歲、HOU）、Dante Scott 89（25 歲、IND）、Ethan Baker 88（26 歲、WAS）、DeAndre Lewis 88（29 歲、CHA）、Jaylen Wright 88（30 歲、DAL）、Quentin Rivera 87（26 歲、NYK）、Andre White 86（23 歲、NOP）、Marcus Johnson 86（25 歲、MIA）、Malachi Allen 86（30 歲、MIL）

### 逐季聯盟平均 OVR、85+ 與 90+ 人數（開季）

| 賽季 | 平均 OVR | 85+ 人數 | 90+ 人數 |
|---|---|---|---|
| 2026 | 76.7 | 58 | 27 |
| 2027 | 77 | 63 | 25 |
| 2028 | 76.9 | 60 | 29 |
| 2029 | 77 | 63 | 27 |
| 2030 | 76.9 | 66 | 27 |
| 2031 | 76.5 | 60 | 22 |
| 2032 | 76.6 | 61 | 20 |
| 2033 | 76.2 | 58 | 17 |
| 2034 | 76 | 53 | 12 |
| 2035 | 75.4 | 49 | 10 |
| 2036 | 75.2 | 47 | 9 |
| 2037 | 75.1 | 44 | 8 |
| 2038 | 75 | 37 | 7 |
| 2039 | 74.7 | 32 | 6 |
| 2040 | 74.5 | 30 | 5 |
| 2041 | 74.5 | 27 | 4 |
| 2042 | 74.5 | 22 | 3 |
| 2043 | 74.7 | 22 | 2 |
| 2044 | 74.6 | 20 | 2 |
| 2045 | 74.4 | 23 | 2 |

註：初始分布為 2026 開季全部 528 名有隊球員；20 年後分布為 2046 開季名單內 510 人。均值由 76.7 變為 74.3（差 -2.4，目標：20 季後與開局相差 1 以內）；85+ 由 58 變為 21 人（目標：每季約 40–60 人）。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：1050 人（2027、2028、2029、2030、2031、2032、2033、2034、2035、2036、2037、2038、2039、2040、2041 屆，5 年後量測）。

前 5 順位 bust：14/72（19.4%）；15 順位以後 steal：46/690（6.7%）；落選 steal：0/155。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 72 | 70.8 | 79 |
| 6-14 | 133 | 68.7 | 78.2 |
| 15-30 | 240 | 65.6 | 73.3 |
| 31-60 | 450 | 62.2 | 69 |
| undrafted | 155 | 60.7 | 63.2 |

典型 bust：Mason Martin（2028 年第 4 順位，選秀時 66 → 5 年後 73）、Elias Markovic（2028 年第 5 順位，選秀時 68 → 5 年後 69）、Owen Allen（2030 年第 2 順位，選秀時 68 → 5 年後 73）、Julian Brooks（2031 年第 3 順位，選秀時 67 → 5 年後 72）、Anthony Taylor（2033 年第 5 順位，選秀時 70 → 5 年後 71）。

典型 steal：Logan Green（2035 年第 17 順位，選秀時 66 → 5 年後 83）、Max Bianchi（2038 年第 18 順位，選秀時 68 → 5 年後 83）、Austin Moore（2041 年第 26 順位，選秀時 66 → 5 年後 82）、Jordan Bell（2032 年第 29 順位，選秀時 68 → 5 年後 81）、Santi Okafor（2036 年第 18 順位，選秀時 69 → 5 年後 81）。

## 表五：退休

20 季總計退休 1356 人，平均年齡 28.2 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall | 聯盟球員總數 |
|---|---|---|---|---|
| 2026 | 13 | 29 | 69.2 | 528 |
| 2027 | 70 | 27.4 | 69.6 | 585 |
| 2028 | 79 | 28 | 68.5 | 585 |
| 2029 | 80 | 28.3 | 70.6 | 576 |
| 2030 | 74 | 26.2 | 69.3 | 566 |
| 2031 | 71 | 27.7 | 69 | 562 |
| 2032 | 68 | 25.9 | 68 | 561 |
| 2033 | 75 | 27.2 | 69.1 | 563 |
| 2034 | 82 | 28.3 | 70.2 | 558 |
| 2035 | 64 | 29.5 | 68.7 | 546 |
| 2036 | 63 | 28.3 | 68 | 552 |
| 2037 | 67 | 29.2 | 69 | 559 |
| 2038 | 76 | 28.8 | 69 | 562 |
| 2039 | 63 | 29.3 | 68.7 | 556 |
| 2040 | 62 | 28.8 | 69 | 563 |
| 2041 | 75 | 27.4 | 68.9 | 571 |
| 2042 | 63 | 29.2 | 69.3 | 566 |
| 2043 | 74 | 27.9 | 68.8 | 573 |
| 2044 | 63 | 27.6 | 69 | 569 |
| 2045 | 74 | 29.3 | 70.6 | 576 |

20 季退休原因合計：能力下滑 103 人、年齡偏大、能力下滑 70 人、年滿 40 歲且能力低於輪替水準 10 人、長期無合約，離開聯盟（海外） 1133 人、重傷後退化（生涯 2 次以上重傷） 40 人。

### 每季最年輕的 5 位退休者

**2026 季**：Malachi Clark 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Mason Anderson 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Pryce Sandfort 22 歲、OVR 67（長期無合約，離開聯盟（海外））、Joseph Tugler 22 歲、OVR 62（長期無合約，離開聯盟（海外））、Milan Momcilovic 22 歲、OVR 62（長期無合約，離開聯盟（海外））

**2027 季**：Tomas Szabo 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Kevin Hall 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Chris Adams 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Tristan Anderson 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Tristan Martin 19 歲、OVR 64（長期無合約，離開聯盟（海外））

**2028 季**：Andre Murphy 18 歲、OVR 63（長期無合約，離開聯盟（海外））、Malik Harris 19 歲、OVR 64（長期無合約，離開聯盟（海外））、Zoran Okafor 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Derek Young 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Jalen Thompson 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2029 季**：Jalen Martin 18 歲、OVR 64（長期無合約，離開聯盟（海外））、Mason Reed 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Julian Williams 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Derek Moore 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Jaden Thompson 18 歲、OVR 60（長期無合約，離開聯盟（海外））

**2030 季**：Terrence Scott 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Logan Thompson 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Jonas Bergstrom 19 歲、OVR 67（長期無合約，離開聯盟（海外））、Ousmane Kovacs 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Julian Miller 19 歲、OVR 65（長期無合約，離開聯盟（海外））

**2031 季**：Emil Mensah 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Mason Wright 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Tariq Murphy 19 歲、OVR 62（長期無合約，離開聯盟（海外））、Anthony Bailey 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Hugo Fernandez 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2032 季**：Isaiah Moore 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Desmond Davis 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Noah Clark 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Marcus Wilson 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Noah Williams 20 歲、OVR 67（長期無合約，離開聯盟（海外））

**2033 季**：Quentin Davis 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Jaylen Bailey 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Mateo Okafor 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Austin Martin 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Emil Kovac 18 歲、OVR 60（長期無合約，離開聯盟（海外））

**2034 季**：Emil Weber 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Devon Harris 19 歲、OVR 69（長期無合約，離開聯盟（海外））、Desmond Harris 19 歲、OVR 65（長期無合約，離開聯盟（海外））、Austin Mitchell 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Cole Nelson 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2035 季**：Keon Young 18 歲、OVR 64（長期無合約，離開聯盟（海外））、Chris Jackson 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Keon Rivera 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Kevin Davis 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Terrence Thompson 20 歲、OVR 65（長期無合約，離開聯盟（海外））

**2036 季**：Liam Morgan 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Malachi Nelson 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Diego Silva 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Anthony Green 19 歲、OVR 61（長期無合約，離開聯盟（海外））、Caleb Robinson 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2037 季**：Marcus Nelson 19 歲、OVR 64（長期無合約，離開聯盟（海外））、Devon Williams 19 歲、OVR 61（長期無合約，離開聯盟（海外））、Elijah Allen 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Leo Szabo 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Jaden Murphy 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2038 季**：Logan Allen 19 歲、OVR 71（長期無合約，離開聯盟（海外））、Andrej Kovacs 19 歲、OVR 65（長期無合約，離開聯盟（海外））、Jordan Moore 19 歲、OVR 65（長期無合約，離開聯盟（海外））、Devon Miller 19 歲、OVR 61（長期無合約，離開聯盟（海外））、Marquis Murphy 19 歲、OVR 60（長期無合約，離開聯盟（海外））

**2039 季**：Kevin Carter 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Noah Thompson 19 歲、OVR 63（長期無合約，離開聯盟（海外））、Dante Young 19 歲、OVR 61（長期無合約，離開聯盟（海外））、Terrence Carter 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Kevin Johnson 20 歲、OVR 60（長期無合約，離開聯盟（海外））

**2040 季**：Devon Adams 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Andre Moore 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Isaiah Carter 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Tariq Taylor 20 歲、OVR 65（長期無合約，離開聯盟（海外））、Rasmus Okafor 20 歲、OVR 62（長期無合約，離開聯盟（海外））

**2041 季**：Xavier Taylor 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Derek Rivera 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Malachi Thomas 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Logan Morgan 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Desmond Scott 19 歲、OVR 64（長期無合約，離開聯盟（海外））

**2042 季**：Rashad Baker 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Logan Hall 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Desmond Hall 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Tyrese Williams 20 歲、OVR 65（長期無合約，離開聯盟（海外））、Rasmus Kovac 20 歲、OVR 62（長期無合約，離開聯盟（海外））

**2043 季**：Anthony Brown 18 歲、OVR 63（長期無合約，離開聯盟（海外））、Zoran Fernandez 18 歲、OVR 63（長期無合約，離開聯盟（海外））、Darius White 18 歲、OVR 62（長期無合約，離開聯盟（海外））、Chris Young 18 歲、OVR 61（長期無合約，離開聯盟（海外））、Jordan Rivera 18 歲、OVR 60（長期無合約，離開聯盟（海外））

**2044 季**：Ousmane Mensah 18 歲、OVR 63（長期無合約，離開聯盟（海外））、Tyrese Nelson 19 歲、OVR 65（長期無合約，離開聯盟（海外））、Jaden Carter 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Malik Moore 19 歲、OVR 60（長期無合約，離開聯盟（海外））、Andre Baker 20 歲、OVR 61（長期無合約，離開聯盟（海外））

**2045 季**：Jaden Bell 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Chris Scott 18 歲、OVR 60（長期無合約，離開聯盟（海外））、Keon King 19 歲、OVR 66（長期無合約，離開聯盟（海外））、Elijah Rivera 19 歲、OVR 63（長期無合約，離開聯盟（海外））、Mason Rivera 19 歲、OVR 60（長期無合約，離開聯盟（海外））

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

20 季平均超稅 4.2 隊；補發 74 隊次、$1733.2M；明星留人 86%（264/307）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 0 | $0.0M | 13/17 | $3.0M |
| 2027 | $176.5M | $158.9M | $197.8M | 12 | 0 | $0.0M | 18/21 | $3.0M |
| 2028 | $188.9M | $170M | $216.5M | 8 | 0 | $0.0M | 16/17 | $3.2M |
| 2029 | $202.1M | $181.9M | $232.8M | 10 | 0 | $0.0M | 15/17 | $3.3M |
| 2030 | $216.2M | $194.6M | $237M | 9 | 0 | $0.0M | 22/26 | $3.7M |
| 2031 | $231.4M | $208.2M | $249.6M | 8 | 0 | $0.0M | 13/15 | $3.8M |
| 2032 | $247.6M | $222.8M | $266.3M | 5 | 0 | $0.0M | 19/21 | $4.6M |
| 2033 | $264.9M | $238.4M | $274.3M | 3 | 0 | $0.0M | 17/22 | $4.9M |
| 2034 | $283.4M | $255.1M | $278.1M | 5 | 0 | $0.0M | 16/18 | $14.2M |
| 2035 | $303.3M | $272.9M | $284M | 2 | 2 | $16.2M | 13/17 | $29.6M |
| 2036 | $324.5M | $292.1M | $303.8M | 2 | 6 | $52.5M | 16/19 | $31.7M |
| 2037 | $347.2M | $312.5M | $317.1M | 2 | 2 | $4.9M | 13/17 | $33.8M |
| 2038 | $371.5M | $334.4M | $342.5M | 1 | 3 | $9.4M | 12/14 | $34.5M |
| 2039 | $397.5M | $357.8M | $364.1M | 1 | 8 | $173.2M | 13/14 | $38.8M |
| 2040 | $425.4M | $382.8M | $385.6M | 1 | 4 | $64.5M | 9/10 | $41.5M |
| 2041 | $455.1M | $409.6M | $419.3M | 0 | 8 | $120.2M | 7/8 | $44.4M |
| 2042 | $487M | $438.3M | $441.9M | 0 | 12 | $234.7M | 7/8 | $47.5M |
| 2043 | $521.1M | $469M | $480.7M | 0 | 7 | $115.8M | 9/9 | $50.8M |
| 2044 | $557.6M | $501.8M | $509.9M | 1 | 11 | $325.0M | 8/9 | $54.4M |
| 2045 | $596.6M | $536.9M | $539.2M | 1 | 11 | $616.8M | 8/8 | $58.2M |

補滿單張最高（20 季）：$58.2M（2045 季 Mateo Weber／IND，OVR 74，capSpace）；空間例外補滿共 98 張、$3133.4M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

20 季後存檔 8.81 MB（須 < 6 MB）。拆解：{"players":4.05,"games":0.36,"history":2.8,"contracts":0.29,"seasonHistory":5.45,"transactions":3.15,"archivedGames":4.71,"prospects":0,"draftHistory":0.62}。

選秀 20 屆：AI 平均順位差 7.2（前 5 順位 5）、球探平均絕對誤差 2.5、首輪簽約 595 人、次輪簽約 592 人。

每屆強度：2027 年 0.97（普通年）、2028 年 1.01（普通年）、2029 年 0.92（普通年）、2030 年 1.07（普通年）、2031 年 0.8（弱年）、2032 年 0.97（普通年）、2033 年 1.1（普通年）、2034 年 1.05（普通年）、2035 年 0.99（普通年）、2036 年 0.93（普通年）、2037 年 1.08（普通年）、2038 年 1.09（普通年）、2039 年 0.91（普通年）、2040 年 0.99（普通年）、2041 年 1.09（普通年）、2042 年 1.04（普通年）、2043 年 1.16（強年）、2044 年 1（普通年）、2045 年 0.87（弱年）、2046 年 1.21（強年）。

## 表九：單一能力與 OVR 單季變化極值（20 季彙總）

單一能力單季上限為 ±4 點（BALANCE.growth.maxSingleRatingDeltaPerSeason）；以下為 20 季中單一能力單季成長最大的 10 例。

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
| 10 | 2027 | Derrick White | 34 | GSW | acceleration | -4 | -2 |

OVR 單季上升最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2033 | Quentin Robinson | 20 | CHI | +6 | breakout |
| 2 | 2036 | Caleb Reed | 21 | DET | +6 | age |
| 3 | 2037 | Leo Novak | 20 | FA | +6 | training |
| 4 | 2044 | Chris Davis | 20 | CHA | +6 | age |
| 5 | 2027 | Kingston Flemings | 21 | ATL | +5 | age |
| 6 | 2027 | Ebuka Okorie | 21 | DET | +5 | age |
| 7 | 2027 | AJ Johnson | 23 | BOS | +5 | age |
| 8 | 2027 | Sayon Keita | 20 | CLE | +5 | age |
| 9 | 2027 | Devon Rivera | 21 | TOR | +5 | training |
| 10 | 2027 | Cheickh Niang | 20 | CLE | +5 | age |

OVR 單季下降最大的 10 例：

| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |
|---|---|---|---|---|---|
| 1 | 2043 | Allen Graves | 38 | FA | -6 | injury |
| 2 | 2032 | Kristaps Porzingis | 38 | FA | -5 | injury |
| 3 | 2032 | Alex Caruso | 39 | FA | -5 | decline |
| 4 | 2034 | Zach LaVine | 40 | FA | -5 | decline |
| 5 | 2036 | OG Anunoby | 40 | FA | -5 | decline |
| 6 | 2037 | Austin Reaves | 40 | FA | -5 | decline |
| 7 | 2037 | Zach Edey | 36 | FA | -5 | decline |
| 8 | 2037 | Jaren Jackson Jr. | 39 | FA | -5 | decline |
| 9 | 2038 | Toumani Camara | 39 | FA | -5 | decline |
| 10 | 2040 | Onyeka Okongwu | 40 | FA | -5 | decline |

## 表十：38 歲以上先發（20 季全部）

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
| 2029 | Paul George | 39 | 75 | PHI |
| 2029 | Kawhi Leonard | 38 | 85 | TOR |
| 2029 | Stephen Curry | 41 | 85 | GSW |
| 2030 | Stephen Curry | 42 | 81 | GSW |
| 2032 | Joel Embiid | 38 | 78 | PHI |
| 2035 | OG Anunoby | 38 | 74 | NOP |
| 2036 | Shai Gilgeous-Alexander | 38 | 85 | OKC |
| 2037 | Luka Doncic | 38 | 80 | LAL |
| 2038 | Luka Doncic | 39 | 76 | LAL |
| 2039 | Tyrese Haliburton | 39 | 75 | LAL |
| 2040 | Alperen Sengun | 38 | 77 | MIN |
| 2042 | Victor Wembanyama | 38 | 84 | DET |
| 2043 | Kon Knueppel | 38 | 79 | CHA |
| 2044 | Dylan Harper | 38 | 81 | OKC |
| 2045 | Cooper Flagg | 38 | 86 | DAL |
| 2045 | Cameron Boozer | 38 | 83 | MIN |
| 2045 | Dylan Harper | 39 | 78 | OKC |

## 表十一：聯盟人口（逐季開季快照＋休賽期流出）

目標：20 季內每季總人數維持在開局人數 ±5% 內（開局 528 人 → 501–555 人），每季退休人數大約等於新進人數。20 季新進 1218 人、退休＋離開 1356 人（其中長期無約離開聯盟（海外）1133 人）。流量恆等式 total(S+1) ＝ total(S) ＋ newEntrants(S+1) － retired(S)：全部通過。

| 賽季 | 總人數 | 有合約 | 自由球員 | G League 池 | 雙向 | 新進（本屆選秀） | 其中已簽約 | 退休＋離開（本季後休賽期） | 其中海外 | 存檔 |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026 | 528 | 528 | 0 | 0 | 90 | 40 | 40 | 13 | 7 | 2.19 MB |
| 2027 | 585 | 481 | 104 | 0 | 31 | 63 | 44 | 70 | 63 | 2.8 MB |
| 2028 | 585 | 483 | 102 | 0 | 33 | 64 | 45 | 79 | 74 | 3.41 MB |
| 2029 | 576 | 482 | 94 | 0 | 31 | 62 | 45 | 80 | 67 | 4.01 MB |
| 2030 | 566 | 470 | 96 | 0 | 19 | 60 | 38 | 74 | 66 | 4.36 MB |
| 2031 | 562 | 484 | 78 | 0 | 33 | 61 | 48 | 71 | 63 | 4.68 MB |
| 2032 | 561 | 480 | 81 | 0 | 29 | 64 | 40 | 68 | 56 | 4.98 MB |
| 2033 | 563 | 484 | 79 | 0 | 33 | 61 | 45 | 75 | 62 | 5.26 MB |
| 2034 | 558 | 484 | 74 | 0 | 33 | 62 | 48 | 82 | 63 | 5.54 MB |
| 2035 | 546 | 492 | 54 | 0 | 41 | 61 | 50 | 64 | 54 | 5.83 MB |
| 2036 | 552 | 486 | 66 | 0 | 35 | 60 | 47 | 63 | 53 | 6.1 MB |
| 2037 | 559 | 493 | 66 | 0 | 42 | 61 | 50 | 67 | 57 | 6.39 MB |
| 2038 | 562 | 496 | 66 | 0 | 45 | 61 | 49 | 76 | 64 | 6.68 MB |
| 2039 | 556 | 496 | 60 | 0 | 45 | 63 | 53 | 63 | 50 | 6.98 MB |
| 2040 | 563 | 502 | 61 | 0 | 51 | 64 | 56 | 62 | 47 | 7.29 MB |
| 2041 | 571 | 500 | 71 | 0 | 49 | 62 | 51 | 75 | 65 | 7.59 MB |
| 2042 | 566 | 511 | 55 | 0 | 60 | 62 | 59 | 63 | 53 | 7.89 MB |
| 2043 | 573 | 508 | 65 | 0 | 57 | 62 | 53 | 74 | 63 | 8.2 MB |
| 2044 | 569 | 509 | 60 | 0 | 58 | 62 | 54 | 63 | 48 | 8.51 MB |
| 2045 | 576 | 510 | 66 | 0 | 60 | 63 | 54 | 74 | 58 | 8.81 MB |

註：總人數＝聯盟內未退休球員（有合約＋自由球員＋G League 池＋簽約權持有者）；開局 528 人全為有隊球員（標準 438＋雙向 90），名單檔的自由球員池 36 人＋G League 池 21 人不在開局聯盟內。2026 季新進 40 人為開局名單內的 2026 屆新秀（已計入開局總人數）。雙向人數為各隊 twoWayIds 合計（上限 3 人／隊、共 90 人）。

## 表十二：Stephen Curry 逐季

目標上場時間＝輪替決定的計畫分鐘；是否先發以 defaultRotation 先發名單為準（與表十同口徑）。

| 賽季 | 年齡 | Overall | 球隊 | 目標上場時間 | 先發 |
|---|---|---|---|---|---|
| 2026 | 38 | 95 | GSW | 32 | 是 |
| 2027 | 39 | 92 | GSW | 34 | 是 |
| 2028 | 40 | 89 | GSW | 33 | 是 |
| 2029 | 41 | 85 | GSW | 32 | 是 |
| 2030 | 42 | 81 | GSW | 31 | 是 |
| 2031 | 43 | 已退休 | — | — | — |
| 2032 | 44 | 已退休 | — | — | — |
| 2033 | 45 | 已退休 | — | — | — |
| 2034 | 46 | 已退休 | — | — | — |
| 2035 | 47 | 已退休 | — | — | — |
| 2036 | 48 | 已退休 | — | — | — |
| 2037 | 49 | 已退休 | — | — | — |
| 2038 | 50 | 已退休 | — | — | — |
| 2039 | 51 | 已退休 | — | — | — |
| 2040 | 52 | 已退休 | — | — | — |
| 2041 | 53 | 已退休 | — | — | — |
| 2042 | 54 | 已退休 | — | — | — |
| 2043 | 55 | 已退休 | — | — | — |
| 2044 | 56 | 已退休 | — | — | — |
| 2045 | 57 | 已退休 | — | — | — |
