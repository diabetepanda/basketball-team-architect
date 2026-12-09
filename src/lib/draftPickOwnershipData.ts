/**
 * 選秀權真實歸屬（2027–2033 年首輪／次輪，2026-12-09 查核）
 * ============================================================
 * 由 scripts/generate-draft-pick-ownership.ts 自研究檔
 * ~/workspace/research_notes/basketball-sim-phase1/draft-picks-2026-27.json
 * （RealGM NBA Future Drafts Detailed）產生；勿手動編輯，改來源後重跑產生器。
 * 查核日：2026-12-09；來源：RealGM NBA Future Drafts Detailed (basketball.realgm.com/nba/draft/future_drafts/detailed)，2026-12-09 查核。
 * 條目數：461（首輪／次輪各 210 格，含互換池與條件轉讓；
 * 多隊互換池視為「有條件持有」，不預判贏家，見 trade.ts applyDraftPickOwnership）。
 * 球隊代碼已正規化（UTH→UTA、BRK→BKN）；note 文字見 data/draft-picks-2026-27.json。
 */
import type { DraftPickOwnershipData } from './trade.ts';

export const DRAFT_PICK_OWNERSHIP: DraftPickOwnershipData = {
  "ATL": {
    "2027": {
      "1": [
        {
          "origin": "NOP/MIL",
          "holder": "ATL",
          "protection": "1-4",
          "type": "conditional"
        }
      ],
      "2": []
    },
    "2028": {
      "1": [
        {
          "origin": "ATL/UTA/CLE",
          "holder": "ATL",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [
        {
          "origin": "ATL",
          "holder": "ATL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CLE",
          "holder": "ATL",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "ATL",
          "holder": "ATL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "NYK",
          "holder": "ATL",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "ATL",
          "holder": "ATL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "ATL",
          "holder": "ATL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [
        {
          "origin": "ATL",
          "holder": "ATL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "SAC",
          "holder": "ATL",
          "protection": null,
          "type": "direct"
        }
      ]
    }
  },
  "BOS": {
    "2027": {
      "1": [
        {
          "origin": "BOS",
          "holder": "BOS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2028": {
      "1": [
        {
          "origin": "LAC/PHI",
          "holder": "BOS",
          "protection": "LAC 1-16; PHI 9-30",
          "type": "conditional"
        },
        {
          "origin": "BOS/SAS",
          "holder": "BOS",
          "protection": "1",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "BOS",
          "holder": "BOS",
          "protection": "31-45",
          "type": "conditional"
        }
      ]
    },
    "2029": {
      "1": [],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "BOS",
          "holder": "BOS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CHA",
          "holder": "BOS",
          "protection": "31-55",
          "type": "direct"
        },
        {
          "origin": "PHX/POR/WAS",
          "holder": "BOS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "BOS",
          "holder": "BOS",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "PHI",
          "holder": "BOS",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "HOU",
          "holder": "BOS",
          "protection": "31-55",
          "type": "direct"
        },
        {
          "origin": "BOS/CLE",
          "holder": "BOS",
          "protection": null,
          "type": "swap"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "BOS",
          "holder": "BOS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [
        {
          "origin": "BOS",
          "holder": "BOS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    }
  },
  "BKN": {
    "2027": {
      "1": [
        {
          "origin": "NYK",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "BKN/HOU",
          "holder": "BKN",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "LAL",
          "holder": "BKN",
          "protection": null,
          "type": "conditional"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "PHI",
          "holder": "BKN",
          "protection": "1-8",
          "type": "conditional"
        },
        {
          "origin": "PHI/BKN/PHX/NYK",
          "holder": "BKN",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "ATL",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MEM",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "HOU/DAL/PHX",
          "holder": "BKN",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "NYK",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "DAL",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "GSW",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MEM",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "BOS",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "DAL",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "LAL",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "NYK",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "LAL",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "DEN",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "DEN",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MIA",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "TOR",
          "holder": "BKN",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "BKN",
          "holder": "BKN",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "CHA": {
    "2027": {
      "1": [
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "DAL",
          "holder": "CHA",
          "protection": "1-2",
          "type": "conditional"
        },
        {
          "origin": "MIA",
          "holder": "CHA",
          "protection": "1-14 in 2027, unprotected 2028",
          "type": "conditional"
        }
      ],
      "2": [
        {
          "origin": "MEM",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NOP/POR",
          "holder": "CHA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "CHA/MIN",
          "holder": "CHA",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "HOU",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "CHA/LAC",
          "holder": "CHA",
          "protection": null,
          "type": "swap"
        },
        {
          "origin": "ORL",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "UTA/CLE/MIN",
          "holder": "CHA",
          "protection": "MIN 1-5",
          "type": "pool"
        },
        {
          "origin": "CHA/MIN",
          "holder": "CHA",
          "protection": "MIN 6-30",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "DEN",
          "holder": "CHA",
          "protection": null,
          "type": "conditional"
        },
        {
          "origin": "ATL/MIA",
          "holder": "CHA",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "MIN",
          "holder": "CHA",
          "protection": null,
          "type": "conditional"
        },
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "CHA/MIN/SAS/DAL",
          "holder": "CHA",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "LAC/UTA",
          "holder": "CHA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MIL",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "PHX",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MIL",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MIN",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "MIN",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "PHX",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "HOU",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MIN",
          "holder": "CHA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "CHA",
          "holder": "CHA",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "CHI": {
    "2027": {
      "1": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CLE",
          "holder": "CHI",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CHI/IND/PHX",
          "holder": "CHI",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DET/MIL/NYK",
          "holder": "CHI",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CHI/IND",
          "holder": "CHI",
          "protection": null,
          "type": "swap"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DEN",
          "holder": "CHI",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MIN/GSW",
          "holder": "CHI",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "NYK",
          "holder": "CHI",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "HOU/PHX",
          "holder": "CHI",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CHI",
          "holder": "CHI",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "CLE": {
    "2027": {
      "1": [
        {
          "origin": "UTA/CLE/MIN",
          "holder": "CLE",
          "protection": "UTH 1-5",
          "type": "pool"
        }
      ],
      "2": []
    },
    "2028": {
      "1": [
        {
          "origin": "UTA/CLE/LAL",
          "holder": "CLE",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "CLE",
          "holder": "CLE",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2031": {
      "1": [],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "CLE",
          "holder": "CLE",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [
        {
          "origin": "CLE",
          "holder": "CLE",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CLE",
          "holder": "CLE",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "DAL": {
    "2027": {
      "1": [],
      "2": [
        {
          "origin": "ATL",
          "holder": "DAL",
          "protection": "31-55",
          "type": "direct"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "DAL/OKC",
          "holder": "DAL",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [
        {
          "origin": "LAL",
          "holder": "DAL",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "HOU/DAL/PHX",
          "holder": "DAL",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "SAS/DAL/MIN",
          "holder": "DAL",
          "protection": "MIN 1",
          "type": "pool"
        }
      ],
      "2": []
    },
    "2031": {
      "1": [
        {
          "origin": "DAL",
          "holder": "DAL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "DAL",
          "holder": "DAL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [
        {
          "origin": "DAL",
          "holder": "DAL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    }
  },
  "DEN": {
    "2027": {
      "1": [],
      "2": []
    },
    "2028": {
      "1": [
        {
          "origin": "DEN",
          "holder": "DEN",
          "protection": "1-5",
          "type": "conditional"
        }
      ],
      "2": [
        {
          "origin": "MIN",
          "holder": "DEN",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "DEN",
          "holder": "DEN",
          "protection": "1-5 in 2029/2030",
          "type": "conditional"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "DEN",
          "holder": "DEN",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2031": {
      "1": [
        {
          "origin": "DEN",
          "holder": "DEN",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "CLE",
          "holder": "DEN",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "SAC",
          "holder": "DEN",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2032": {
      "1": [],
      "2": [
        {
          "origin": "SAC",
          "holder": "DEN",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "DEN",
          "holder": "DEN",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DEN",
          "holder": "DEN",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "DET": {
    "2027": {
      "1": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CHA/LAC",
          "holder": "DET",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "MIA",
          "holder": "DET",
          "protection": null,
          "type": "conditional"
        },
        {
          "origin": "NYK",
          "holder": "DET",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "DET/UTA",
          "holder": "DET",
          "protection": "DET 56-60",
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DET/MIL/NYK",
          "holder": "DET",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DAL",
          "holder": "DET",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MIN/GSW",
          "holder": "DET",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DET",
          "holder": "DET",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "GSW": {
    "2027": {
      "1": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "GSW/PHX",
          "holder": "GSW",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "GSW/MIL/OKC",
          "holder": "GSW",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": "1-20",
          "type": "conditional"
        }
      ],
      "2": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "conditional"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MIN/GSW",
          "holder": "GSW",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "GSW",
          "holder": "GSW",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "HOU": {
    "2027": {
      "1": [
        {
          "origin": "BKN/HOU",
          "holder": "HOU",
          "protection": null,
          "type": "swap"
        },
        {
          "origin": "PHX",
          "holder": "HOU",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "POR/NOP",
          "holder": "HOU",
          "protection": "31-55",
          "type": "pool"
        },
        {
          "origin": "OKC/HOU/IND/MIA",
          "holder": "HOU",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "HOU",
          "holder": "HOU",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [
        {
          "origin": "HOU/DAL/PHX",
          "holder": "HOU",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "HOU",
          "holder": "HOU",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DEN/HOU/MIA",
          "holder": "HOU",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "HOU",
          "holder": "HOU",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "ATL/HOU",
          "holder": "HOU",
          "protection": "HOU 56-60",
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "HOU",
          "holder": "HOU",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "HOU/PHX",
          "holder": "HOU",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "HOU",
          "holder": "HOU",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    }
  },
  "IND": {
    "2027": {
      "1": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "UTA",
          "holder": "IND",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "OKC/HOU/IND/MIA",
          "holder": "IND",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "IND/PHX/CHI",
          "holder": "IND",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "IND",
          "holder": null,
          "protection": null,
          "type": "forfeited"
        }
      ],
      "2": [
        {
          "origin": "IND/WAS",
          "holder": "IND",
          "protection": null,
          "type": "swap"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "IND/CHI",
          "holder": "IND",
          "protection": null,
          "type": "swap"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "IND/MIA/MEM",
          "holder": "IND",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "IND",
          "holder": "IND",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "LAC": {
    "2027": {
      "1": [
        {
          "origin": "OKC/DEN/TOR",
          "holder": "LAC",
          "protection": "DEN 1-5",
          "type": "swap"
        }
      ],
      "2": []
    },
    "2028": {
      "1": [],
      "2": [
        {
          "origin": "DAL",
          "holder": "LAC",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "IND",
          "holder": "LAC",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "LAC",
          "holder": null,
          "protection": null,
          "type": "forfeited"
        }
      ],
      "2": [
        {
          "origin": "TOR",
          "holder": "LAC",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "LAC",
          "holder": null,
          "protection": null,
          "type": "forfeited"
        }
      ],
      "2": [
        {
          "origin": "LAC",
          "holder": "LAC",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "LAC",
          "holder": null,
          "protection": null,
          "type": "forfeited"
        }
      ],
      "2": [
        {
          "origin": "LAC",
          "holder": "LAC",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "LAC",
          "holder": null,
          "protection": null,
          "type": "forfeited"
        }
      ],
      "2": [
        {
          "origin": "TOR",
          "holder": "LAC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "LAC",
          "holder": "LAC",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "LAL": {
    "2027": {
      "1": [],
      "2": []
    },
    "2028": {
      "1": [
        {
          "origin": "UTA/CLE/LAL",
          "holder": "LAL",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "LAL/UTA",
          "holder": "LAL",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": []
    },
    "2031": {
      "1": [],
      "2": [
        {
          "origin": "WAS",
          "holder": "LAL",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "LAL",
          "holder": "LAL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "WAS",
          "holder": "LAL",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2033": {
      "1": [],
      "2": [
        {
          "origin": "LAL",
          "holder": "LAL",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "MEM": {
    "2027": {
      "1": [
        {
          "origin": "MEM",
          "holder": "MEM",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "UTA/CLE/MIN",
          "holder": "MEM",
          "protection": "UTH 1-5",
          "type": "pool"
        },
        {
          "origin": "LAL",
          "holder": "MEM",
          "protection": "1-4",
          "type": "conditional"
        }
      ],
      "2": [
        {
          "origin": "LAL",
          "holder": "MEM",
          "protection": null,
          "type": "conditional"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "MEM",
          "holder": "MEM",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [
        {
          "origin": "MEM/ORL",
          "holder": "MEM",
          "protection": "ORL 1-2",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "HOU",
          "holder": "MEM",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "LAL",
          "holder": "MEM",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "POR",
          "holder": "MEM",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "MEM",
          "holder": "MEM",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "GSW",
          "holder": "MEM",
          "protection": "1-20",
          "type": "conditional"
        },
        {
          "origin": "ORL",
          "holder": "MEM",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "WAS/PHX/MEM",
          "holder": "MEM",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "DEN/HOU/MIA",
          "holder": "MEM",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "MEM",
          "holder": "MEM",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "PHX",
          "holder": "MEM",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "IND/MIA/MEM",
          "holder": "MEM",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "MEM",
          "holder": "MEM",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "GSW",
          "holder": "MEM",
          "protection": "31-50",
          "type": "direct"
        },
        {
          "origin": "MEM/PHI/UTA",
          "holder": "MEM",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "MEM",
          "holder": "MEM",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "OKC",
          "holder": "MEM",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "WAS",
          "holder": "MEM",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MEM",
          "holder": "MEM",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "MIA": {
    "2027": {
      "1": [],
      "2": [
        {
          "origin": "OKC/HOU/IND/MIA",
          "holder": "MIA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "MIA",
          "holder": "MIA",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MIA",
          "holder": "MIA",
          "protection": null,
          "type": "conditional"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "MIA",
          "holder": "MIA",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "ATL/MIA",
          "holder": "MIA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "MIL/POR/MIA",
          "holder": "MIA",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "DEN/HOU/MIA",
          "holder": "MIA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [],
      "2": [
        {
          "origin": "IND/MIA/MEM",
          "holder": "MIA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "MIA",
          "holder": "MIA",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [],
      "2": []
    }
  },
  "MIL": {
    "2027": {
      "1": [
        {
          "origin": "NOP/MIL",
          "holder": "MIL",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "BKN/DAL",
          "holder": "MIL",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "MIL",
          "holder": "MIL",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "POR/MIL/WAS",
          "holder": "MIL",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "GSW/MIL/OKC",
          "holder": "MIL",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "POR/BOS/MIL",
          "holder": "MIL",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "DET/MIL/NYK",
          "holder": "MIL",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "POR/MIL/MIA",
          "holder": "MIL",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": []
    },
    "2031": {
      "1": [
        {
          "origin": "MIL",
          "holder": "MIL",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "MIA",
          "holder": "MIL",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "MIL",
          "holder": "MIL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [
        {
          "origin": "MIL",
          "holder": "MIL",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "MIA",
          "holder": "MIL",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "MIA",
          "holder": "MIL",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MIL",
          "holder": "MIL",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "MIN": {
    "2027": {
      "1": [
        {
          "origin": "UTA/CLE/MIN",
          "holder": "MIN",
          "protection": "UTH 1-5",
          "type": "pool"
        }
      ],
      "2": []
    },
    "2028": {
      "1": [
        {
          "origin": "CHA/MIN",
          "holder": "MIN",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [
        {
          "origin": "UTA/CLE/MIN",
          "holder": "MIN",
          "protection": "MIN 1-5",
          "type": "pool"
        },
        {
          "origin": "CHA/MIN",
          "holder": "MIN",
          "protection": "MIN 6-30",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "MIN",
          "holder": "MIN",
          "protection": null,
          "type": "conditional"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "SAS/DAL/MIN",
          "holder": "MIN",
          "protection": "MIN 1",
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "MEM",
          "holder": "MIN",
          "protection": "31-50",
          "type": "direct"
        }
      ]
    },
    "2031": {
      "1": [],
      "2": [
        {
          "origin": "MIN/GSW",
          "holder": "MIN",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "MIN",
          "holder": "MIN",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [],
      "2": []
    }
  },
  "NOP": {
    "2027": {
      "1": [
        {
          "origin": "NOP/MIL",
          "holder": "NOP",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "OKC/HOU/IND/MIA",
          "holder": "NOP",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "NOP/POR",
          "holder": "NOP",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "NOP",
          "holder": "NOP",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2029": {
      "1": [
        {
          "origin": "NOP",
          "holder": "NOP",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "NOP",
          "holder": "NOP",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "NOP/ORL",
          "holder": "NOP",
          "protection": null,
          "type": "swap"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "NOP",
          "holder": "NOP",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "TOR",
          "holder": "NOP",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NOP/ORL",
          "holder": "NOP",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "NOP",
          "holder": "NOP",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "NOP/PHX",
          "holder": "NOP",
          "protection": null,
          "type": "swap"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "NOP",
          "holder": "NOP",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    }
  },
  "NYK": {
    "2027": {
      "1": [],
      "2": [
        {
          "origin": "OKC/HOU/IND/MIA",
          "holder": "NYK",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "WAS",
          "holder": "NYK",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NYK",
          "holder": "NYK",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "PHI/BKN/PHX/NYK",
          "holder": "NYK",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "BOS",
          "holder": "NYK",
          "protection": "31-45",
          "type": "direct"
        },
        {
          "origin": "IND/PHX",
          "holder": "NYK",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [],
      "2": [
        {
          "origin": "PHX",
          "holder": "NYK",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "SAC",
          "holder": "NYK",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "NYK",
          "holder": "NYK",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "PHI",
          "holder": "NYK",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2031": {
      "1": [],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "NYK",
          "holder": "NYK",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DAL",
          "holder": "NYK",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NYK",
          "holder": "NYK",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "NYK",
          "holder": "NYK",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "PHX",
          "holder": "NYK",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NYK",
          "holder": "NYK",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "OKC": {
    "2027": {
      "1": [
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "DEN",
          "holder": "OKC",
          "protection": "1-5 in 2027/2028/2029",
          "type": "conditional"
        },
        {
          "origin": "SAS",
          "holder": "OKC",
          "protection": "1-16",
          "type": "conditional"
        },
        {
          "origin": "OKC/DEN/LAC",
          "holder": "OKC",
          "protection": "DEN 1-5",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "CHI",
          "holder": "OKC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "OKC/HOU/IND/MIA",
          "holder": "OKC",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "OKC/DAL",
          "holder": "OKC",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "GSW/MIL/OKC",
          "holder": "OKC",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "DEN",
          "holder": "OKC",
          "protection": "1-5 in 2029/2030",
          "type": "conditional"
        }
      ],
      "2": [
        {
          "origin": "BOS",
          "holder": "OKC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "ATL/MIA",
          "holder": "OKC",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "ATL",
          "holder": "OKC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "DEN/HOU/MIA",
          "holder": "OKC",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DET",
          "holder": "OKC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "ATL/HOU",
          "holder": "OKC",
          "protection": "HOU 56-60",
          "type": "pool"
        },
        {
          "origin": "ORL/NOP",
          "holder": "OKC",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "ATL",
          "holder": "OKC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "LAL",
          "holder": "OKC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "OKC",
          "holder": "OKC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    }
  },
  "ORL": {
    "2027": {
      "1": [
        {
          "origin": "ORL",
          "holder": "ORL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "BOS/ORL",
          "holder": "ORL",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [],
      "2": [
        {
          "origin": "LAL/WAS",
          "holder": "ORL",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "ORL/MEM",
          "holder": "ORL",
          "protection": "ORL 1-2",
          "type": "swap"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [],
      "2": [
        {
          "origin": "MIL",
          "holder": "ORL",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NOP/ORL",
          "holder": "ORL",
          "protection": null,
          "type": "swap"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "ORL",
          "holder": "ORL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "ORL/NOP",
          "holder": "ORL",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "ORL",
          "holder": "ORL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "ORL",
          "holder": "ORL",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "ORL",
          "holder": "ORL",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "ORL",
          "holder": "ORL",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "PHI": {
    "2027": {
      "1": [
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "GSW/PHX",
          "holder": "PHI",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "OKC/HOU/IND/MIA",
          "holder": "PHI",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "conditional"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "LAC",
          "holder": "PHI",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "PHI/BKN",
          "holder": "PHI",
          "protection": "PHI 1-8",
          "type": "conditional"
        }
      ],
      "2": [
        {
          "origin": "DET",
          "holder": "PHI",
          "protection": "31-55",
          "type": "direct"
        },
        {
          "origin": "GSW/MIL/OKC",
          "holder": "PHI",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "PHI/LAC",
          "holder": "PHI",
          "protection": "LAC 1-3",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "PHX/POR/WAS",
          "holder": "PHI",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "WAS",
          "holder": "PHI",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2031": {
      "1": [],
      "2": [
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MEM/PHI/UTA",
          "holder": "PHI",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "PHI",
          "holder": "PHI",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "PHX": {
    "2027": {
      "1": [
        {
          "origin": "UTA/CLE/MIN",
          "holder": "PHX",
          "protection": "UTH 1-5",
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "BOS/ORL",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "GSW/PHX",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "PHI/BKN/PHX/NYK",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "CHI/IND/PHX",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "CHA/CLE/UTA/MIN",
          "holder": "PHX",
          "protection": "MIN 6-30",
          "type": "conditional"
        },
        {
          "origin": "HOU/DAL/PHX",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "WAS/PHX/MEM",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "PHX/POR/WAS",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "PHX",
          "holder": "PHX",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "NOP/PHX",
          "holder": "PHX",
          "protection": null,
          "type": "swap"
        },
        {
          "origin": "HOU/PHX",
          "holder": "PHX",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2033": {
      "1": [],
      "2": [
        {
          "origin": "NOP",
          "holder": "PHX",
          "protection": null,
          "type": "direct"
        }
      ]
    }
  },
  "POR": {
    "2027": {
      "1": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MIN",
          "holder": "POR",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NOP/POR",
          "holder": "POR",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "POR/NOP",
          "holder": "POR",
          "protection": "31-55",
          "type": "conditional"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "POR/MIL",
          "holder": "POR",
          "protection": null,
          "type": "swap"
        },
        {
          "origin": "ORL",
          "holder": "POR",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "SAC",
          "holder": "POR",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "POR/BOS/MIL",
          "holder": "POR",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "IND/WAS",
          "holder": "POR",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "POR/MIL",
          "holder": "POR",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "PHX/POR/WAS",
          "holder": "POR",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "POR",
          "holder": "POR",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "SAC": {
    "2027": {
      "1": [
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "SAS",
          "holder": "SAC",
          "protection": "17-30 (to SAC) / 1-16 (to OKC)",
          "type": "conditional"
        }
      ],
      "2": [
        {
          "origin": "CHA",
          "holder": "SAC",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "conditional"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "UTA",
          "holder": "SAC",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2030": {
      "1": [
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MIN",
          "holder": "SAC",
          "protection": null,
          "type": "direct"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "swap"
        },
        {
          "origin": "MIN",
          "holder": "SAC",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [
        {
          "origin": "SAC",
          "holder": "SAC",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    }
  },
  "SAS": {
    "2027": {
      "1": [
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "conditional"
        },
        {
          "origin": "ATL",
          "holder": "SAS",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "SAS/OKC/HOU/IND/MIA",
          "holder": "SAS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "SAS/BOS",
          "holder": "SAS",
          "protection": "BOS 1",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "NOP",
          "holder": "SAS",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "LAC",
          "holder": "SAS",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "NOP",
          "holder": "SAS",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "SAS/DAL/MIN",
          "holder": "SAS",
          "protection": "MIN 1",
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "CLE",
          "holder": "SAS",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "SAC",
          "holder": "SAS",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "SAS/SAC",
          "holder": "SAS",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "SAS",
          "holder": "SAS",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "TOR": {
    "2027": {
      "1": [
        {
          "origin": "OKC/DEN/LAC/TOR",
          "holder": "TOR",
          "protection": "DEN 1-5",
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "TOR",
          "holder": "TOR",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "TOR",
          "holder": "TOR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "TOR",
          "holder": "TOR",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "TOR",
          "holder": "TOR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "TOR",
          "holder": "TOR",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "TOR",
          "holder": "TOR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2031": {
      "1": [],
      "2": []
    },
    "2032": {
      "1": [
        {
          "origin": "TOR",
          "holder": "TOR",
          "protection": null,
          "type": "own"
        }
      ],
      "2": []
    },
    "2033": {
      "1": [],
      "2": []
    }
  },
  "UTA": {
    "2027": {
      "1": [
        {
          "origin": "UTA/CLE/MIN",
          "holder": "UTA",
          "protection": "UTH 1-5",
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "DEN",
          "holder": "UTA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "LAC",
          "holder": "UTA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "BOS/ORL",
          "holder": "UTA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "UTA/CLE/LAL",
          "holder": "UTA",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "CLE",
          "holder": "UTA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "DET/CHA/LAC/MIA/NYK",
          "holder": "UTA",
          "protection": "DET 56-60",
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "UTA/CLE/MIN",
          "holder": "UTA",
          "protection": "MIN 1-5",
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "MIN",
          "holder": "UTA",
          "protection": null,
          "type": "conditional"
        },
        {
          "origin": "UTA",
          "holder": "UTA",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "UTA/LAL",
          "holder": "UTA",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "LAC/UTA",
          "holder": "UTA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "UTA",
          "holder": "UTA",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "LAL",
          "holder": "UTA",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "BOS/CLE",
          "holder": "UTA",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "UTA",
          "holder": "UTA",
          "protection": null,
          "type": "own"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "UTA",
          "holder": "UTA",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "CLE",
          "holder": "UTA",
          "protection": null,
          "type": "direct"
        },
        {
          "origin": "MEM/PHI/UTA",
          "holder": "UTA",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "UTA",
          "holder": "UTA",
          "protection": null,
          "type": "own"
        },
        {
          "origin": "LAL",
          "holder": "UTA",
          "protection": null,
          "type": "direct"
        }
      ],
      "2": [
        {
          "origin": "UTA",
          "holder": "UTA",
          "protection": null,
          "type": "own"
        }
      ]
    }
  },
  "WAS": {
    "2027": {
      "1": [
        {
          "origin": "WAS",
          "holder": "WAS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "BKN/DAL",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "GSW/PHX",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        },
        {
          "origin": "PHI/GSW/PHX/OKC/HOU/IND/MIA",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2028": {
      "1": [
        {
          "origin": "WAS/MIL/POR",
          "holder": "WAS",
          "protection": null,
          "type": "swap"
        },
        {
          "origin": "WAS/PHI/BKN/PHX",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "DEN",
          "holder": "WAS",
          "protection": "31-33",
          "type": "direct"
        },
        {
          "origin": "LAL/WAS",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2029": {
      "1": [
        {
          "origin": "POR/BOS/MIL",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ],
      "2": [
        {
          "origin": "IND/WAS",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2030": {
      "1": [
        {
          "origin": "WAS/PHX",
          "holder": "WAS",
          "protection": null,
          "type": "swap"
        }
      ],
      "2": [
        {
          "origin": "PHX/POR/WAS",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2031": {
      "1": [
        {
          "origin": "WAS",
          "holder": "WAS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "IND/MIA",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2032": {
      "1": [
        {
          "origin": "WAS",
          "holder": "WAS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "MEM/PHI/UTA",
          "holder": "WAS",
          "protection": null,
          "type": "pool"
        }
      ]
    },
    "2033": {
      "1": [
        {
          "origin": "WAS",
          "holder": "WAS",
          "protection": null,
          "type": "own"
        }
      ],
      "2": [
        {
          "origin": "DAL",
          "holder": "WAS",
          "protection": null,
          "type": "direct"
        }
      ]
    }
  }
};
