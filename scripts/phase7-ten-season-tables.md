# 階段 7 十季連跑統計表

產生時間：2026-12-09T14:40:51.221Z；種子 1–10；10 季（2026–2035）。

## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）

階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。

| 首輪對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v8 | 20 | 85% |
| 2v7 | 20 | 80% |
| 3v6 | 20 | 70% |
| 4v5 | 20 | 45% |

| 全部輪次對戰 | 場數 | 較高種子勝率 |
|---|---|---|
| 1v1 | 1 | 100% |
| 1v2 | 14 | 57.1% |
| 1v3 | 6 | 66.7% |
| 1v4 | 9 | 77.8% |
| 1v5 | 9 | 100% |
| 1v6 | 1 | 100% |
| 1v8 | 20 | 85% |
| 2v3 | 11 | 72.7% |
| 2v4 | 1 | 0% |
| 2v6 | 5 | 60% |
| 2v7 | 20 | 80% |
| 2v8 | 1 | 100% |
| 3v6 | 20 | 70% |
| 3v7 | 3 | 66.7% |
| 3v8 | 1 | 100% |
| 4v5 | 20 | 45% |
| 4v7 | 1 | 0% |
| 4v8 | 1 | 0% |
| 5v8 | 2 | 0% |
| 6v7 | 2 | 50% |
| 6v8 | 2 | 50% |

| 賽季 | 冠軍 | 冠軍種子 |
|---|---|---|
| 2026 | NYK | 7 |
| 2027 | LAL | 1 |
| 2028 | LAL | 1 |
| 2029 | LAL | 1 |
| 2030 | DAL | 3 |
| 2031 | POR | 2 |
| 2032 | OKC | 2 |
| 2033 | CHA | 1 |
| 2034 | CHA | 1 |
| 2035 | SAC | 1 |

奪冠種子分布：1 種子 6 次、2 種子 2 次、3 種子 1 次、7 種子 1 次。

## 表二：傷病

現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。

註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：10 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。

每隊人次由 2026 年 6 升至 2035 年 7.6、缺席 10+ 場由 9.3% 升至 15.6%；10 季平均 6.9 人次／隊、缺席 10+ 場 14.5%（目標 5–8 人次／隊、15–20%）。


10 季總計：受傷 2084 人次（每隊每季 6.9 人次）、重傷 327 人次（每隊每季 1.1 人）、平均每起缺席 10.5 場、永久下降 302 人、缺席 10+ 場球員平均 14.5%。

| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |
|---|---|---|---|---|---|---|---|
| 2026 | 180 | 6 | 26 | 0.9 | 8.8 | 24 | 49 人（9.3%） |
| 2027 | 202 | 6.7 | 37 | 1.2 | 12.2 | 36 | 75 人（16.6%） |
| 2028 | 174 | 5.8 | 26 | 0.9 | 9.3 | 24 | 49 人（10.9%） |
| 2029 | 226 | 7.5 | 32 | 1.1 | 9.4 | 31 | 68 人（15.1%） |
| 2030 | 202 | 6.7 | 26 | 0.9 | 8.6 | 22 | 55 人（12.2%） |
| 2031 | 221 | 7.4 | 37 | 1.2 | 13.2 | 32 | 77 人（17.1%） |
| 2032 | 219 | 7.3 | 29 | 1 | 9.4 | 26 | 64 人（14.2%） |
| 2033 | 206 | 6.9 | 40 | 1.3 | 12.7 | 37 | 74 人（16.4%） |
| 2034 | 225 | 7.5 | 37 | 1.2 | 11.6 | 34 | 79 人（17.5%） |
| 2035 | 229 | 7.6 | 37 | 1.2 | 9.6 | 36 | 70 人（15.6%） |

## 表三：成長

| 年齡層 | 人數 | 10 季平均單季 Overall 變化 |
|---|---|---|
| 19-24 歲 | 3225 | +1.02 |
| 25-29 歲 | 2152 | +0.03 |
| 30-34 歲 | 1535 | -1.25 |
| 35+ 歲 | 337 | -3.27 |

### 聯盟 OVR 前 10 名（逐季，開季）

**2026 季**：Victor Wembanyama 98（22 歲、SAS）、Luka Doncic 97（27 歲、LAL）、Shai Gilgeous-Alexander 97（28 歲、OKC）、Giannis Antetokounmpo 97（31 歲、MIA）、Cade Cunningham 95（25 歲、DET）、Anthony Edwards 95（25 歲、MIN）、Jalen Brunson 95（30 歲、NYK）、Nikola Jokic 95（31 歲、DEN）、Stephen Curry 95（38 歲、GSW）、Jayson Tatum 94（28 歲、BOS）

**2027 季**：Victor Wembanyama 98（23 歲、SAS）、Luka Doncic 97（28 歲、LAL）、Shai Gilgeous-Alexander 96（29 歲、OKC）、Cade Cunningham 95（26 歲、DET）、Jalen Brunson 95（31 歲、NYK）、Nikola Jokic 95（32 歲、DEN）、Cooper Flagg 94（20 歲、DAL）、Jayson Tatum 93（29 歲、BOS）、Giannis Antetokounmpo 93（32 歲、MIA）、Alperen Sengun 92（25 歲、HOU）

**2028 季**：Cooper Flagg 99（21 歲、DAL）、Victor Wembanyama 98（24 歲、SAS）、Luka Doncic 97（29 歲、LAL）、Shai Gilgeous-Alexander 97（30 歲、OKC）、Cade Cunningham 94（27 歲、DET）、Jamal Murray 94（31 歲、DEN）、Jalen Brunson 94（32 歲、NYK）、Nikola Jokic 94（33 歲、DEN）、Tyrese Maxey 93（27 歲、PHI）、Jalen Duren 92（24 歲、DET）

**2029 季**：Cooper Flagg 98（22 歲、DAL）、Victor Wembanyama 97（25 歲、SAS）、Luka Doncic 97（30 歲、LAL）、Shai Gilgeous-Alexander 96（31 歲、OKC）、Cade Cunningham 95（28 歲、DET）、Tyrese Maxey 95（28 歲、PHI）、Nikola Jokic 95（34 歲、DEN）、Jalen Johnson 94（27 歲、ATL）、Stephon Castle 93（24 歲、SAS）、Amen Thompson 93（26 歲、HOU）

**2030 季**：Cooper Flagg 97（23 歲、DAL）、Luka Doncic 97（31 歲、LAL）、Victor Wembanyama 96（26 歲、SAS）、Cade Cunningham 96（29 歲、DET）、Shai Gilgeous-Alexander 96（32 歲、OKC）、Tyrese Maxey 95（29 歲、PHI）、Stephon Castle 93（25 歲、SAS）、Jalen Johnson 93（28 歲、ATL）、Jalen Duren 92（26 歲、DET）、Keyonte George 92（26 歲、UTA）

**2031 季**：Luka Doncic 96（32 歲、LAL）、Victor Wembanyama 95（27 歲、SAS）、Cade Cunningham 95（30 歲、DET）、Tyrese Maxey 95（30 歲、PHI）、Shai Gilgeous-Alexander 94（33 歲、OKC）、Cooper Flagg 93（24 歲、DAL）、Stephon Castle 92（26 歲、SAS）、Jalen Duren 92（27 歲、DET）、Jalen Johnson 92（29 歲、ATL）、Deni Avdija 92（30 歲、POR）

**2032 季**：Cade Cunningham 95（31 歲、PHI）、Luka Doncic 95（33 歲、LAL）、Cooper Flagg 94（25 歲、DAL）、Victor Wembanyama 94（28 歲、SAS）、Tyrese Maxey 94（31 歲、PHI）、Shai Gilgeous-Alexander 93（34 歲、OKC）、Stephon Castle 92（27 歲、SAS）、Jalen Duren 92（28 歲、DET）、Jalen Johnson 92（30 歲、ATL）、Scottie Barnes 91（31 歲、IND）

**2033 季**：Cade Cunningham 95（32 歲、PHI）、Cooper Flagg 94（26 歲、DAL）、Luka Doncic 94（34 歲、LAL）、Victor Wembanyama 93（29 歲、SAS）、Tyrese Maxey 93（32 歲、PHI）、Jalen Johnson 92（31 歲、ATL）、Stephon Castle 91（28 歲、SAS）、Jalen Duren 91（29 歲、DET）、Shai Gilgeous-Alexander 91（35 歲、OKC）、Donovan Clingan 90（29 歲、POR）

**2034 季**：Cooper Flagg 95（27 歲、DAL）、Victor Wembanyama 93（30 歲、SAS）、Cade Cunningham 93（33 歲、PHI）、Tyrese Maxey 92（33 歲、PHI）、Luka Doncic 92（35 歲、LAL）、Jalen Johnson 91（32 歲、ATL）、Jalen Duren 90（30 歲、DET）、Amen Thompson 90（31 歲、HOU）、Stephon Castle 89（29 歲、SAS）、Isaiah Collier 89（29 歲、UTA）

**2035 季**：Cooper Flagg 95（28 歲、DAL）、Luka Doncic 92（36 歲、LAL）、Victor Wembanyama 91（31 歲、SAS）、Cade Cunningham 91（34 歲、MIN）、Tyrese Maxey 91（34 歲、PHI）、Josh Giddey 90（32 歲、CHI）、Stephon Castle 89（30 歲、SAS）、Isaiah Collier 89（30 歲、UTA）、Jalen Duren 89（31 歲、DET）、Donovan Clingan 89（31 歲、POR）

### 10 年後聯盟整體能力分布 vs 初始

| 指標 | 初始（2026 開季） | 10 年後（2036 開季） |
|---|---|---|
| 均值 | 76.7 | 72.3 |
| 中位數 | 76 | 73 |
| p25 | 72 | 68 |
| p75 | 80 | 76 |
| 85+ 人數 | 58 | 14 |
| 80–84 人數 | 78 | 38 |
| 75–79 人數 | 184 | 98 |
| 70–74 人數 | 160 | 161 |
| <70 人數 | 48 | 139 |

10 年後前 10 名：Cooper Flagg 92（29 歲、DAL）、Victor Wembanyama 90（32 歲、SAS）、Josh Giddey 90（33 歲、CHI）、Luka Doncic 90（37 歲、LAL）、Kon Knueppel 88（31 歲、CHA）、Stephon Castle 88（31 歲、SAS）、Isaiah Collier 88（31 歲、MIA）、Donovan Clingan 88（32 歲、POR）、Cade Cunningham 88（35 歲、MIN）、Jalen Duren 87（32 歲、MIA）

註：初始分布為 2026 開季全部 528 名有隊球員（含 78 名雙向合約，多為年輕低能力者）；10 年後分布為 2036 開季名單內 450 人（雙向名額多已空出）。任務書參考值「中位數 75／均值約 77」為約數；實測初始均值 76.7、中位數 76（僅標準名單 450 人時均值 78.1、中位數 77）。10 年後均值 74.2，仍有通縮（−2.5），但較調校前（名單均值 78.1→73.8，−4.3）明顯改善；85+ 由 58 降至 29 人，仍在流失。

## 表四：新秀 5 年後 OVR 與選秀順位

定義：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。樣本：350 人（2027、2028、2029、2030、2031 屆，5 年後量測）。

前 5 順位 bust：12/25（48%）；15 順位以後 steal：3/228（1.3%）；落選 steal：0/53。

| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |
|---|---|---|---|
| 1-5 | 25 | 69.8 | 74.9 |
| 6-14 | 44 | 68.2 | 72.3 |
| 15-30 | 78 | 65 | 70 |
| 31-60 | 150 | 62 | 67.2 |
| undrafted | 53 | 60.7 | 65.4 |

典型 bust：Caleb Gaskins（2027 年第 1 順位，選秀時 67 → 5 年後 73）、Thomas Haugh（2027 年第 4 順位，選秀時 69 → 5 年後 71）、Stefan Joksimovic（2027 年第 5 順位，選秀時 67 → 5 年後 71）、Quentin Williams（2028 年第 1 順位，選秀時 72 → 5 年後 72）、Emil Nagy（2028 年第 4 順位，選秀時 70 → 5 年後 72）。

典型 steal：Bruce Branch III（2027 年第 16 順位，選秀時 66 → 5 年後 80）、Rashad Davis（2030 年第 19 順位，選秀時 69 → 5 年後 79）、Owen Anderson（2030 年第 23 順位，選秀時 67 → 5 年後 78）。

## 表五：退休

10 季總計退休 463 人，平均年齡 32.2 歲。

| 賽季 | 退休人數 | 平均年齡 | 平均 Overall |
|---|---|---|---|
| 2026 | 4 | 34.8 | 77.8 |
| 2027 | 25 | 32.9 | 72.7 |
| 2028 | 33 | 30.5 | 69.5 |
| 2029 | 34 | 34.2 | 70.2 |
| 2030 | 33 | 31.8 | 69.8 |
| 2031 | 43 | 32.2 | 70 |
| 2032 | 66 | 31.6 | 67.9 |
| 2033 | 66 | 31.3 | 69 |
| 2034 | 80 | 31.4 | 69.3 |
| 2035 | 79 | 31.2 | 67.9 |

## 表六：訓練強度三檔對照

樣本：20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點。成長係數 {"light":0.8,"normal":1,"high":1.25}、受傷係數 {"light":0.8,"normal":1,"high":1.4}。

| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |
|---|---|---|---|---|
| 輕 | +2.13 | 0.67 | 28 | 7.78 |
| 正常 | +2.68 | 0.82 | 36 | 9.84 |
| 高 | +3.34 | 1.13 | 45 | 13.06 |

高強度有取捨：單季成長 3.34（正常 2.68，＋25%），但每人每季受傷 1.13 人次（正常 0.82，＋38%）、預計缺席 13.06 場（正常 9.84 場）——不是永遠選高強度最划算。

## 表七：經濟

10 季平均超稅 4.5 隊；補發 56 隊次、$1556.9M；明星留人 84.2%（117/139）；總違規 0 項。

| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |
|---|---|---|---|---|---|---|---|---|
| 2026 | $165M | $148.5M | $198.6M | 12 | 0 | $0.0M | 12/14 | $2.8M |
| 2027 | $176.5M | $158.9M | $197.4M | 12 | 0 | $0.0M | 17/19 | $2.8M |
| 2028 | $188.9M | $170M | $209.2M | 8 | 0 | $0.0M | 8/10 | $3.0M |
| 2029 | $202.1M | $181.9M | $210.5M | 5 | 0 | $0.0M | 19/22 | $3.2M |
| 2030 | $216.2M | $194.6M | $216.1M | 3 | 1 | $5.0M | 17/18 | $7.9M |
| 2031 | $231.4M | $208.2M | $222.7M | 2 | 2 | $3.7M | 10/14 | $20.7M |
| 2032 | $247.6M | $222.8M | $237M | 1 | 9 | $155.0M | 12/14 | $24.2M |
| 2033 | $264.9M | $238.4M | $240.7M | 0 | 15 | $244.1M | 10/11 | $25.8M |
| 2034 | $283.4M | $255.1M | $255.1M | 1 | 12 | $386.5M | 5/7 | $27.7M |
| 2035 | $303.3M | $272.9M | $272.9M | 1 | 17 | $762.7M | 7/10 | $29.6M |

補滿單張最高（10 季）：$29.6M（2035 季 Emanuel Sharp／BKN，OVR 72，capSpace）；空間例外補滿共 67 張、$1430.1M。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。

## 表八：存檔大小與選秀摘要

10 季後存檔 5.81 MB（須 < 6 MB）。拆解：{"players":2.54,"games":0.36,"history":1.33,"contracts":0.26,"seasonHistory":2.69,"transactions":1.48,"archivedGames":2.35,"prospects":0,"draftHistory":0.32}。

選秀 10 屆：AI 平均順位差 7.8（前 5 順位 4.9）、球探平均絕對誤差 2.5、首輪簽約 295 人、次輪簽約 295 人。

每屆強度：2027 年 0.97（普通年）、2028 年 1.01（普通年）、2029 年 0.92（普通年）、2030 年 1.07（普通年）、2031 年 0.8（弱年）、2032 年 0.97（普通年）、2033 年 1.1（普通年）、2034 年 1.05（普通年）、2035 年 0.99（普通年）、2036 年 0.93（普通年）。
