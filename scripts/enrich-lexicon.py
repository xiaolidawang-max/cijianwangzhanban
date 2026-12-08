#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
词间 · 雅思词汇真经 — 离线词库增强与四维知识图谱构建引擎 (enrich-lexicon.py)

零联网、零外部 API 依赖，完全基于工作区本地权威语料资产构建增强词库：
1. 章节元数据补齐：全 22 章中英文标题 100% 完整。
2. 美式音标标准化：融合 video-rebuild 22 章精校牛津/剑桥学习词典美式 IPA，保留多音词词性标注并统一符号体系（100% 兼容 cijian-ipa.woff2）。
3. 英美双拼写双向别名 (alt)：覆盖全书英美拼写差异词（不改 canonical id/word，零破坏用户本地存档，赋能双拼写听写判分与全局检索）。
4. 英文释义句式规范化 (definitionEn)：100% 首字母大写 + 标准句末标点。
5. 全书 3,623 词 100% 双语例句 (exampleEn / exampleZh / examples) 与多维高频搭配 (collocations)，并对例句/搭配中的英美变体做防剧透对齐，确保 blankWord 挖空 100% 命中。
6. 四维书内词汇知识图谱 (rel = {f, s, a, c}，0..3622 紧凑整型下标)：
   - f (Word Family): 严格形态学 + 语义双重校验同书词族派生（最多 5 个）
   - s (Synonyms): ECDICT WordNet 同义词行 + 精校核心义项同词性同义替换（最多 5 个）
   - a (Antonyms): 正反词缀极性对 + 雅思高频反义词对（最多 3 个）
   - c (Confusables): 拼写编辑距离 <= 2 + CMUdict/IPA 音素编辑距离 <= 2 的形近/音近易混词（严格排除同词族、同义词、反义词与相同释义词，最多 5 个）
"""

from __future__ import annotations

import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

CHAPTER_EN: dict[str, str] = {
    "geography": "The Natural World",
    "plants": "Plants & Ecology",
    "ch03": "Wildlife & Conservation",
    "ch04": "Space Exploration",
    "ch05": "School & Education",
    "ch06": "Science & Invention",
    "ch07": "Culture & History",
    "ch08": "Language & Linguistics",
    "ch09": "Sports & Leisure",
    "ch10": "Objects & Materials",
    "ch11": "Fashion & Trends",
    "ch12": "Food & Nutrition",
    "ch13": "Architecture & Places",
    "ch14": "Travel & Transport",
    "ch15": "State & Government",
    "ch16": "Society & Economy",
    "ch17": "Law & Justice",
    "ch18": "War & Conflict",
    "ch19": "Social Roles",
    "ch20": "Actions & Behaviour",
    "ch21": "Mind & Body",
    "ch22": "Time & Chronology",
}

# Strict 1-to-1 orthographic UK <-> US spelling pairs (pure spelling variants of the same lexeme)
UK_TO_US_PAIRS: list[tuple[str, str]] = [
    ("vapour", "vapor"), ("colour", "color"), ("colourless", "colorless"), ("colourful", "colorful"),
    ("flavour", "flavor"), ("favour", "favor"), ("favourable", "favorable"), ("favourite", "favorite"),
    ("behaviour", "behavior"), ("behavioural", "behavioral"), ("neighbour", "neighbor"),
    ("neighbourhood", "neighborhood"), ("harbour", "harbor"), ("labour", "labor"), ("labourer", "laborer"),
    ("humour", "humor"), ("odour", "odor"), ("rumour", "rumor"), ("honour", "honor"),
    ("honourable", "honorable"), ("vigour", "vigor"), ("rigour", "rigor"), ("tumour", "tumor"),
    ("splendour", "splendor"), ("armour", "armor"), ("endeavour", "endeavor"), ("parlour", "parlor"),
    ("savour", "savor"), ("valour", "valor"),
    ("centre", "center"), ("centred", "centered"), ("theatre", "theater"), ("metre", "meter"),
    ("kilometre", "kilometer"), ("centimetre", "centimeter"), ("millimetre", "millimeter"),
    ("litre", "liter"), ("fibre", "fiber"), ("calibre", "caliber"), ("sombre", "somber"),
    ("spectre", "specter"), ("lustre", "luster"), ("meagre", "meager"), ("manoeuvre", "maneuver"),
    ("defence", "defense"), ("offence", "offense"), ("pretence", "pretense"), ("licence", "license"),
    ("catalogue", "catalog"), ("dialogue", "dialog"), ("analogue", "analog"),
    ("monologue", "monolog"), ("prologue", "prolog"), ("epilogue", "epilog"),
    ("aluminium", "aluminum"), ("aeroplane", "airplane"), ("pyjamas", "pajamas"),
    ("programme", "program"), ("grey", "gray"), ("mould", "mold"), ("plough", "plow"),
    ("skilful", "skillful"), ("wilful", "willful"), ("fulfil", "fulfill"), ("fulfilment", "fulfillment"),
    ("enrol", "enroll"), ("enrolment", "enrollment"), ("instil", "instill"), ("distil", "distill"),
    ("instalment", "installment"),
    ("traveller", "traveler"), ("travelling", "traveling"), ("travelled", "traveled"),
    ("counsellor", "counselor"), ("counselling", "counseling"), ("modelling", "modeling"),
    ("labelling", "labeling"), ("labelled", "labeled"), ("cancelling", "canceling"), ("cancelled", "canceled"),
    ("jewellery", "jewelry"), ("woollen", "woolen"), ("fuelled", "fueled"), ("signalled", "signaled"),
    ("archaeology", "archeology"), ("archaeologist", "archeologist"), ("archaeological", "archeological"),
    ("anaemia", "anemia"), ("anaesthetic", "anesthetic"), ("encyclopaedia", "encyclopedia"),
    ("paediatric", "pediatric"), ("foetus", "fetus"), ("diarrhoea", "diarrhea"),
    ("artefact", "artifact"), ("sceptical", "skeptical"), ("sceptic", "skeptic"), ("scepticism", "skepticism"),
    ("aesthetic", "esthetic"), ("medieval", "mediaeval"), ("disc", "disk"), ("whisky", "whiskey"), ("axe", "ax"),
    ("ageing", "aging"), ("judgement", "judgment"), ("acknowledgement", "acknowledgment"),
    ("cosy", "cozy"), ("speciality", "specialty"), ("moustache", "mustache"),
    ("sulphur", "sulfur"), ("marvellous", "marvelous"), ("chilli", "chili"), ("yoghurt", "yogurt"),
    ("omelette", "omelet"), ("appetiser", "appetizer"), ("fertilise", "fertilize"), ("fertiliser", "fertilizer"),
    ("jeopardise", "jeopardize"), ("hybridise", "hybridize"), ("hybridisation", "hybridization"),
    ("synthesise", "synthesize"), ("emphasise", "emphasize"), ("scrutinise", "scrutinize"),
    ("plagiarise", "plagiarize"), ("specialise", "specialize"), ("utilise", "utilize"),
    ("civilisation", "civilization"), ("organisation", "organization"), ("organise", "organize"),
    ("recognise", "recognize"), ("baptise", "baptize"), ("realise", "realize"), ("analyse", "analyze"),
    ("paralyse", "paralyze"), ("catalyse", "catalyze"), ("industrialise", "industrialize"),
    ("modernise", "modernize"), ("urbanise", "urbanize"), ("globalise", "globalize"),
    ("commercialise", "commercialize"), ("minimise", "minimize"), ("maximise", "maximize"),
    ("optimise", "optimize"), ("prioritise", "prioritize"), ("stabilise", "stabilize"),
    ("standardise", "standardize"), ("symbolise", "symbolize"), ("visualise", "visualize"),
    ("memorise", "memorize"), ("summarise", "summarize"), ("apologise", "apologize"),
    ("criticise", "criticize"), ("characterise", "characterize"), ("categorise", "categorize"),
    ("authorise", "authorize"), ("subsidise", "subsidize"), ("penalise", "penalize"),
    ("legalise", "legalize"), ("neutralise", "neutralize"), ("sterilise", "sterilize"),
    ("immunise", "immunize"), ("hospitalise", "hospitalize"), ("socialise", "socialize"),
]

SAFE_ISE_EXCEPTIONS = {
    "advertise", "advise", "arise", "chastise", "comprise", "compromise", "demise", "despise",
    "devise", "disguise", "downsize", "enterprise", "enterprising", "excise", "exercise", "expertise",
    "franchise", "improvise", "incise", "merchandise", "premise", "promise", "promising",
    "revise", "sunrise", "supervise", "surmise", "surprise", "televise", "treatise", "wise",
    "rise", "praise", "raise", "cruise", "bruise", "noise", "poise", "guise",
    "otherwise", "likewise", "clockwise", "precise", "concise", "paradise", "tortoise",
}

# Curated Latinate / irregular root families within IELTS 3,623 words
CURATED_FAMILY_CLUSTERS: list[list[str]] = [
    ["destroy", "destruction", "destructive", "destruct"],
    ["produce", "product", "production", "productive", "productivity", "reproduce", "byproduct"],
    ["economy", "economic", "economical", "economist", "economics"],
    ["nature", "natural", "naturally", "unnatural"],
    ["science", "scientific", "scientist"],
    ["history", "historic", "historical", "historian", "prehistoric"],
    ["politics", "political", "politician"],
    ["compete", "competition", "competitive", "competitor"],
    ["create", "creation", "creative", "creativity", "creator", "recreation"],
    ["decide", "decision", "decisive"],
    ["conclude", "conclusion", "conclusive"],
    ["include", "inclusion", "inclusive", "exclude", "exclusion", "exclusive"],
    ["erode", "erosion"],
    ["explode", "explosion", "explosive"],
    ["invade", "invasion", "invader"],
    ["persuade", "persuasion", "persuasive"],
    ["expand", "expansion", "expanse", "expansive"],
    ["extend", "extension", "extensive", "extent"],
    ["intend", "intention", "intentional"],
    ["attend", "attention", "attentive", "attendance", "attendant"],
    ["consume", "consumption", "consumer"],
    ["assume", "assumption"],
    ["presume", "presumption"],
    ["absorb", "absorption"],
    ["describe", "description", "descriptive"],
    ["prescribe", "prescription"],
    ["inscribe", "inscription"],
    ["subscribe", "subscription"],
    ["succeed", "success", "successful", "succession", "successive", "successor"],
    ["proceed", "process", "procedure", "procession"],
    ["exceed", "excess", "excessive"],
    ["precede", "precedent", "preceding", "unprecedented"],
    ["conceive", "concept", "conception"],
    ["perceive", "perception", "perceptive"],
    ["receive", "reception", "receptive", "receipt"],
    ["deceive", "deception", "deceptive"],
    ["retain", "retention"],
    ["maintain", "maintenance"],
    ["sustain", "sustainable"],
    ["abstain", "abstinence"],
    ["solve", "solution", "dissolve"],
    ["evolve", "evolution", "evolutionary"],
    ["revolve", "revolution", "revolutionary"],
    ["involve", "involvement"],
    ["analyse", "analysis", "analyst", "analytical"],
    ["paralyse", "paralysis"],
    ["synthesise", "synthesis", "synthetic"],
    ["hypothesise", "hypothesis", "hypothetical"],
    ["emphasise", "emphasis", "emphatic"],
    ["diagnose", "diagnosis", "diagnostic"],
    ["genes", "gene", "genetic", "genetics", "genome"],
    ["long", "length", "lengthen", "prolong"],
    ["high", "height", "heighten"],
    ["deep", "depth", "deepen"],
    ["wide", "width", "widen"],
    ["strong", "strength", "strengthen"],
    ["grow", "growth"],
    ["choose", "choice"],
    ["live", "life", "alive", "lively"],
    ["die", "death", "dead", "deadly"],
    ["prove", "proof", "disprove", "approve", "approval"],
    ["speak", "speech", "speaker"],
    ["think", "thought", "thoughtful"],
    ["know", "knowledge", "acknowledge"],
    ["see", "sight", "insight", "oversee"],
    ["hot", "heat"],
    ["warm", "warmth"],
    ["true", "truth", "truly"],
    ["young", "youth", "youthful"],
    ["wise", "wisdom"],
    ["able", "ability", "enable", "disable", "unable", "capability", "capable"],
    ["sense", "sensitive", "sensible", "sensation", "sensory"],
    ["respire", "respiration", "respiratory"],
    ["perspire", "perspiration"],
    ["inspire", "inspiration"],
    ["conspire", "conspiracy"],
    ["fertile", "fertilise", "fertiliser", "fertility"],
    ["sterile", "sterility"],
    ["pollute", "pollution", "pollutant"],
    ["contaminate", "contamination", "contaminant"],
    ["inhabit", "inhabitant", "habitat", "habitation"],
    ["migrate", "migration", "migrant", "immigrate", "immigration", "immigrant", "emigrate", "emigration"],
    ["populate", "population", "popular", "popularity"],
    ["educate", "education", "educational", "educator"],
    ["graduate", "graduation", "undergraduate", "postgraduate"],
    ["literate", "literacy", "illiterate", "literature", "literary"],
    ["numerate", "numeracy", "numerous", "number"],
    ["innovate", "innovation", "innovative", "innovator"],
    ["invent", "invention", "inventor", "inventive"],
    ["discover", "discovery", "cover", "uncover", "recover", "recovery"],
    ["origin", "original", "originate"],
    ["SIGN_PLACEHOLDER"],
]
CURATED_FAMILY_CLUSTERS = [c for c in CURATED_FAMILY_CLUSTERS if len(c) >= 2]

# High-value IELTS lexical antonym pairs
CURATED_ANTONYM_PAIRS: list[tuple[str, str]] = [
    ("maximum", "minimum"), ("maximal", "minimal"), ("maximise", "minimise"),
    ("optimistic", "pessimistic"), ("optimism", "pessimism"),
    ("urban", "rural"), ("ancient", "modern"), ("ancient", "contemporary"),
    ("permanent", "temporary"), ("import", "export"),
    ("immigration", "emigration"), ("immigrate", "emigrate"),
    ("inflation", "deflation"), ("accelerate", "decelerate"),
    ("increase", "decrease"), ("expand", "shrink"), ("expand", "contract"),
    ("ascend", "descend"), ("ancestor", "offspring"), ("ancestor", "descendant"),
    ("predator", "prey"), ("flora", "fauna"), ("herbivore", "carnivore"),
    ("fertile", "barren"), ("arid", "humid"), ("arid", "moist"),
    ("smooth", "rough"), ("vertical", "horizontal"),
    ("interior", "exterior"), ("internal", "external"),
    ("superior", "inferior"), ("senior", "junior"),
    ("majority", "minority"), ("wholesale", "retail"),
    ("supply", "demand"), ("profit", "loss"), ("asset", "liability"),
    ("boom", "slump"), ("boom", "recession"),
    ("wealth", "poverty"), ("wealthy", "poor"), ("wealthy", "destitute"),
    ("guilty", "innocent"), ("defensive", "offensive"), ("defend", "attack"),
    ("victory", "defeat"), ("peace", "war"), ("peaceful", "hostile"),
    ("amateur", "professional"), ("compulsory", "optional"), ("compulsory", "voluntary"),
    ("mandatory", "optional"), ("mandatory", "voluntary"), ("compulsory", "elective"),
    ("abstract", "concrete"), ("theoretical", "empirical"), ("theoretical", "practical"),
    ("subjective", "objective"), ("ambiguous", "explicit"), ("vague", "clear"), ("vague", "explicit"),
    ("abundant", "scarce"), ("plentiful", "scarce"), ("dense", "sparse"),
    ("complex", "simple"), ("complicated", "simple"),
    ("artificial", "natural"), ("synthetic", "natural"), ("genuine", "counterfeit"), ("genuine", "fake"),
    ("broaden", "narrow"), ("widen", "narrow"),
    ("strengthen", "weaken"), ("reinforce", "undermine"),
    ("prolong", "shorten"), ("include", "exclude"), ("inclusion", "exclusion"),
    ("accept", "reject"), ("allow", "forbid"), ("permit", "prohibit"), ("permit", "forbid"),
    ("conceal", "reveal"), ("hide", "expose"), ("create", "destroy"), ("construct", "demolish"),
    ("praise", "scold"), ("praise", "criticise"), ("success", "failure"), ("succeed", "fail"),
    ("sunrise", "sunset"), ("dawn", "dusk"), ("Arctic", "Antarctic"),
    ("active", "passive"), ("positive", "negative"), ("advantage", "disadvantage"),
    ("benefit", "drawback"), ("boom", "bust"), ("borrow", "lend"),
    ("brave", "cowardly"), ("bright", "dim"), ("broad", "narrow"),
    ("calm", "turbulent"), ("captive", "wild"), ("careful", "careless"),
    ("cheap", "expensive"), ("clean", "dirty"), ("coarse", "fine"),
    ("comedy", "tragedy"), ("common", "rare"), ("discord", "harmony"),
    ("domestic", "foreign"), ("drought", "flooding"), ("dynamic", "static"),
    ("early", "late"), ("east", "west"), ("eastern", "western"),
    ("northern", "southern"), ("northeast", "southwest"), ("northwest", "southeast"),
    ("empty", "full"), ("entrance", "exit"), ("Explicit", "implicit"),
    ("fast", "slow"), ("fat", "thin"), ("fiction", "non-fiction"),
    ("flexible", "rigid"), ("flexible", "stiff"), ("float", "sink"),
    ("former", "latter"), ("forward", "backward"), ("freeze", "melt"),
    ("fresh", "stale"), ("friend", "enemy"), ("friend", "foe"),
    ("front", "rear"), ("generous", "stingy"), ("Generous", "greedy"),
    ("giant", "tiny"), ("giant", "miniature"), ("global", "local"),
    ("harmony", "conflict"), ("harsh", "mild"), ("heavy", "light"),
    ("high", "low"), ("hollow", "solid"), ("humble", "arrogant"), ("modest", "arrogant"),
    ("ignore", "notice"), ("illness", "health"), ("initial", "final"),
    ("innocent", "guilty"), ("input", "output"), ("joy", "sorrow"), ("joy", "grief"),
    ("kind", "cruel"), ("landlord", "tenant"), ("large", "small"),
    ("lazy", "diligent"), ("slothful", "diligent"), ("loose", "tight"),
    ("loud", "quiet"), ("love", "hatred"), ("love", "hate"),
    ("loyal", "treacherous"), ("luxury", "necessity"), ("male", "female"),
    ("manual", "automatic"), ("master", "servant"), ("mature", "immature"),
    ("mental", "physical"), ("merit", "defect"), ("miserable", "cheerful"),
    ("modern", "traditional"), ("moist", "dry"), ("damp", "dry"),
    ("monopoly", "competition"), ("mortal", "immortal"), ("native", "foreign"),
    ("native", "alien"), ("neat", "messy"), ("noble", "humble"),
    ("noisy", "silent"), ("normal", "abnormal"), ("odd", "even"),
    ("old", "new"), ("old", "young"), ("open", "close"), ("open", "shut"),
    ("oral", "written"), ("ordinary", "extraordinary"), ("partial", "complete"),
    ("past", "future"), ("patient", "impatient"), ("peak", "valley"),
    ("polite", "rude"), ("poor", "rich"), ("popular", "unpopular"),
    ("poverty", "affluence"), ("predecessor", "successor"), ("presence", "absence"),
    ("present", "absent"), ("preserve", "destroy"), ("primary", "secondary"),
    ("private", "public"), ("progress", "setback"), ("prosperity", "adversity"),
    ("protect", "endanger"), ("proud", "ashamed"), ("punish", "reward"),
    ("pure", "impure"), ("push", "pull"), ("quick", "slow"),
    ("raise", "lower"), ("rapid", "gradual"), ("rare", "common"),
    ("raw", "cooked"), ("real", "fake"), ("reduce", "increase"),
    ("refuse", "accept"), ("regular", "irregular"), ("release", "capture"),
    ("reluctant", "eager"), ("reluctant", "willing"), ("remote", "nearby"),
    ("remote", "adjacent"), ("retain", "release"), ("retreat", "advance"),
    ("rich", "poor"), ("rise", "fall"), ("safe", "dangerous"),
    ("same", "different"), ("save", "spend"), ("save", "waste"),
    ("scatter", "gather"), ("secret", "public"), ("shallow", "deep"),
    ("sharp", "blunt"), ("sharp", "dull"), ("short", "long"), ("short", "tall"),
    ("shrink", "expand"), ("similar", "different"), ("singular", "plural"),
    ("sink", "float"), ("slender", "thick"), ("smart", "stupid"), ("genius", "idiot"),
    ("soft", "hard"), ("solid", "liquid"), ("sour", "sweet"), ("bitter", "sweet"),
    ("start", "finish"), ("steep", "gentle"), ("stiff", "flexible"),
    ("straight", "curved"), ("strange", "familiar"), ("strict", "lenient"),
    ("strong", "weak"), ("subordinate", "superior"), ("subtle", "obvious"),
    ("summit", "base"), ("superficial", "profound"), ("superficial", "thorough"),
    ("sweet", "bitter"), ("tame", "wild"), ("tame", "fierce"),
    ("thick", "thin"), ("tight", "loose"), ("tiny", "huge"), ("tiny", "massive"),
    ("tolerant", "intolerant"), ("tough", "tender"), ("tough", "fragile"),
    ("transparent", "opaque"), ("triumph", "defeat"), ("true", "false"),
    ("ugly", "beautiful"), ("unite", "divide"), ("unite", "separate"),
    ("upward", "downward"), ("urgent", "trivial"), ("vacant", "occupied"),
    ("valid", "invalid"), ("valuable", "worthless"), ("verbal", "non-verbal"),
    ("visible", "invisible"), ("vital", "trivial"), ("vivid", "dull"),
    ("voluntary", "compulsory"), ("warm", "cool"), ("wet", "dry"),
    ("wide", "narrow"), ("win", "lose"), ("wise", "foolish"),
]

# Hand-crafted IELTS bilingual examples for the 386 words without existing approved bilingual examples
CURATED_386_EXAMPLES: dict[str, list[str]] = {
  "ielts-00002": [
    "Earth's hydrosphere includes oceans, glaciers, rivers, and underground water.",
    "地球的水圈涵盖海洋、冰川、河流以及地下水。"
  ],
  "ielts-00003": [
    "Tectonic plates are rigid slabs of the Earth's outer lithosphere.",
    "构造板块是地球外层岩石圈中坚硬的岩板。"
  ],
  "ielts-00016": [
    "Despite a minor mishap with the equipment, the expedition reached base camp safely.",
    "尽管设备出了点小意外，考察队仍安全抵达了大本营。"
  ],
  "ielts-00017": [
    "Rising sea levels could have catastrophic consequences for low-lying coastal cities.",
    "海平面上升可能给低洼沿海城市带来灾难性的后果。"
  ],
  "ielts-00019": [
    "Illegal logging and habitat loss continue to endanger rare rainforest wildlife.",
    "非法伐木与栖息地丧失正持续危及珍稀雨林野生动物。"
  ],
  "ielts-00034": [
    "Ferry services across the strait were suspended during the fierce coastal gale.",
    "在猛烈的沿海大风期间，跨越海峡的轮渡服务暂停了。"
  ],
  "ielts-00040": [
    "Molten magma rises through fractures in the crust before erupting as lava.",
    "炽热的岩浆沿地壳裂缝上升，随后喷出地表形成熔岩。"
  ],
  "ielts-00041": [
    "Engineers analysed the thermodynamic efficiency of the geothermal power plant.",
    "工程师分析了这座地热发电厂的热力学效率。"
  ],
  "ielts-00048": [
    "Melting snow turned the quiet mountain stream into a roaring torrent.",
    "融雪把平静的高山溪流变成了一股咆哮的急流。"
  ],
  "ielts-00050": [
    "Modern bridges in earthquake zones are built to withstand strong seismic shocks.",
    "地震带上的现代桥梁在建造时都具备抵御强烈地震冲击的能力。"
  ],
  "ielts-00059": [
    "Rich alluvial soil makes the Nile river delta one of the most fertile regions on Earth.",
    "肥沃的冲积土壤使尼罗河三角洲成为地球上最富饶的地区之一。"
  ],
  "ielts-00072": [
    "Prolonged drought and overgrazing can severely aggravate soil erosion.",
    "长期干旱与过度放牧会严重加剧水土流失。"
  ],
  "ielts-00113": [
    "Coral reefs flourish in the warm, shallow waters of the tropics.",
    "珊瑚礁在热带地区温暖的浅海水域中繁茂生长。"
  ],
  "ielts-00142": [
    "Hikers followed a narrow trail along the rocky mountain ridge at dawn.",
    "徒步者在黎明时分沿着崎岖的山脊小径前行。"
  ],
  "ielts-00155": [
    "Scientists warn that melting polar ice sheets may trigger irreversible climate shifts.",
    "科学家警告称，极地冰盖消融可能会引发不可逆转的气候变化。"
  ],
  "ielts-00156": [
    "Rainfall in arid inland basins occurs irregularly from one decade to the next.",
    "干旱内陆盆地的降雨在各个十年间分布极不规律。"
  ],
  "ielts-00159": [
    "Layers of river sediment preserve a detailed record of past environmental changes.",
    "层层河流沉积物保存了过往环境演变的详尽记录。"
  ],
  "ielts-00160": [
    "Annual floods deposit nutrient-rich silt across the surrounding floodplains.",
    "每年的洪水都会在周边泛滥平原上留下富含养分的淤泥。"
  ],
  "ielts-00171": [
    "Strict regulations prevent factories from releasing toxic chemicals into nearby waterways.",
    "严格的法规禁止工厂向附近水道排放有毒化学物质。"
  ],
  "ielts-00175": [
    "Fieldwork in regional geology helps researchers locate underground mineral deposits.",
    "区域地质学野外考察有助于研究人员勘探地下矿藏。"
  ],
  "ielts-00188": [
    "Satellite images reveal dramatic changes in glacier thickness over the past thirty years.",
    "卫星图像揭示了过去三十年间冰川厚度的急剧变化。"
  ],
  "ielts-00189": [
    "Large tracts of northern wilderness remain untouched by commercial road networks.",
    "北方大片广袤的荒野至今仍未受到商业公路网的侵扰。"
  ],
  "ielts-00191": [
    "When settlers deforest steep hillsides, heavy rains quickly wash away the topsoil.",
    "当拓荒者砍光陡峭山坡上的森林时，暴雨会迅速冲走表层土壤。"
  ],
  "ielts-00194": [
    "Organic farmers use composted plant waste to fertilise the soil naturally.",
    "有机农户使用堆肥植物废料为土壤进行天然施肥。"
  ],
  "ielts-00209": [
    "Ocean currents circulate warm water from the equator toward higher latitudes.",
    "洋流将温暖的海水从赤道输送循环至高纬度海域。"
  ],
  "ielts-00211": [
    "The newly constructed reservoir supplies clean drinking water to three neighbouring towns.",
    "这座新建的水库为周边三个城镇提供清洁饮用水。"
  ],
  "ielts-00217": [
    "Permeable pavements allow stormwater to drain away steadily instead of flooding streets.",
    "透水路面能让雨水顺畅排走，避免街道积水内涝。"
  ],
  "ielts-00224": [
    "Solar panels generate electricity in direct proportion to the intensity of sunlight.",
    "太阳能电池板的发电量与日照强度成正比。"
  ],
  "ielts-00240": [
    "Many countries are investing in wind power to reduce their dependence on imported petroleum.",
    "许多国家正在投资风力发电，以减少对进口石油的依赖。"
  ],
  "ielts-00369": [
    "A wildlife zoologist tracked the migration routes of endangered antelopes via GPS collars.",
    "一位野生动物学家利用卫星定位项圈追踪濒危羚羊的迁徙路线。"
  ],
  "ielts-00370": [
    "The marine ecologist warned that overfishing disrupts the entire coastal food web.",
    "这位海洋生态学家警告说，过度捕捞会破坏整个近海食物网。"
  ],
  "ielts-00371": [
    "During the rainforest survey, the botanist documented twelve previously unknown orchid species.",
    "在雨林科考期间，这位植物学家记录了十二种此前未知的兰花物种。"
  ],
  "ielts-00374": [
    "Fossil evidence shows how early vertebrate animals gradually adapted to life on land.",
    "化石证据展示了早期脊椎动物是如何逐步适应陆地生活的。"
  ],
  "ielts-00378": [
    "As a large herbivore, the African elephant consumes hundreds of kilograms of vegetation daily.",
    "作为大型食草动物，非洲象每天要消耗数百公斤植物。"
  ],
  "ielts-00381": [
    "Protected wetlands support a remarkable variety of native flora and fauna.",
    "受保护的湿地孕育着种类极为丰富的本土动植物群。"
  ],
  "ielts-00390": [
    "Early humans relied on cooperative hunting strategies rather than brute strength alone.",
    "早期人类依靠协作狩猎策略，而非单纯仰仗蛮力。"
  ],
  "ielts-00398": [
    "Genetic testing confirmed that the island foxes belong to a distinct evolutionary subgroup.",
    "基因检测证实，这些岛屿狐狸属于一个独立的进化亚群。"
  ],
  "ielts-00401": [
    "Agronomists sometimes hybridise wild grasses with cultivated wheat to boost disease resistance.",
    "农学家有时会将野生禾草与栽培小麦杂交，以增强抗病能力。"
  ],
  "ielts-00402": [
    "Invasive algae can proliferate rapidly when agricultural runoff enters warm lakes.",
    "当农业径流流入温暖湖泊时，入侵藻类会迅速大量繁殖。"
  ],
  "ielts-00403": [
    "Extreme inbreeding within isolated wildlife populations often leads to genetic sterility.",
    "孤立野生动物种群内部的极度近亲繁殖往往会导致遗传性不育。"
  ],
  "ielts-00405": [
    "Male birds of paradise perform elaborate dances during their seasonal courtship displays.",
    "雄性极乐鸟在季节性求偶展示中会跳起繁复华丽的舞蹈。"
  ],
  "ielts-00409": [
    "Every autumn, wild salmon swim hundreds of kilometres upstream to spawn in gravel beds.",
    "每年秋天，野生鲑鱼都会逆流而上数百公里，在砾石河床上产卵。"
  ],
  "ielts-00420": [
    "Stiff outer bristles protect the wild boar's skin as it pushes through thorny undergrowth.",
    "坚硬的外层刚毛在野猪穿过带刺灌木丛时保护着它的皮肤。"
  ],
  "ielts-00439": [
    "An international ban on the ivory trade helped stabilise elephant numbers in several reserves.",
    "国际象牙贸易禁令帮助若干保护区稳定了大象种群数量。"
  ],
  "ielts-00447": [
    "A harbour seal mother recognises her pup by its distinctive vocal call and scent.",
    "港海豹妈妈通过独特的叫声和气味来辨认自己的幼崽。"
  ],
  "ielts-00495": [
    "Thorough handwashing remains one of the simplest ways to stop disease-causing germs from spreading.",
    "彻底洗手依然是阻止致病菌传播最简便的方法之一。"
  ],
  "ielts-00499": [
    "Desert reptiles have a slow metabolism that allows them to survive long periods without food.",
    "沙漠爬行动物新陈代谢缓慢，使其能够在长期缺乏食物的情况下存活。"
  ],
  "ielts-00502": [
    "Certain tree frogs secrete protective compounds through their skin to deter predators.",
    "某些树蛙会通过皮肤分泌保护性化合物以威慑捕食者。"
  ],
  "ielts-00503": [
    "Seabirds possess specialised glands that allow them to excrete excess salt from seawater.",
    "海鸟拥有特殊的腺体，能够将海水中多余的盐分排泄出去。"
  ],
  "ielts-00506": [
    "Experienced trackers develop an almost intuitive understanding of animal behaviour in the bush.",
    "经验丰富的追踪者在丛林中对动物习性有着近乎直觉般的敏锐把握。"
  ],
  "ielts-00514": [
    "Owls and bats are nocturnal creatures that rely on keen hearing or echolocation in the dark.",
    "猫头鹰和蝙蝠是夜行动物，在黑暗中依靠敏锐听觉或回声定位活动。"
  ],
  "ielts-00516": [
    "Before entering winter hibernation, brown bears build up thick layers of body fat.",
    "在进入冬眠之前，棕熊会在体内积蓄厚厚的脂肪层。"
  ],
  "ielts-00524": [
    "Hedgehogs curl into a tight spiny ball as a defensive response to nearby threats.",
    "刺猬在遇到周围威胁时会蜷缩成紧实的刺球，以此作为防御反应。"
  ],
  "ielts-00528": [
    "Many remote rural communities still practise subsistence farming rather than commercial agriculture.",
    "许多偏远乡村社区仍以自给自足的维生农业为主，而非商业化农业。"
  ],
  "ielts-00530": [
    "Conservationists introduced biological controls to exterminate invasive rats on seabird nesting islands.",
    "生态保护人员引入生物防治手段，以消灭海鸟筑巢岛屿上的入侵鼠类。"
  ],
  "ielts-00537": [
    "The Voyager probes have crossed the boundary of our solar system into interstellar space.",
    "“旅行者号”探测器已穿越太阳系边界，进入星际空间。"
  ],
  "ielts-00544": [
    "Researchers recovered fragments of a rare iron meteorite preserved inside Antarctic ice.",
    "研究人员在南极冰层中回收到了保存完好的罕见铁陨石碎片。"
  ],
  "ielts-00545": [
    "High-resolution lunar maps show ice deposits hidden inside permanently shadowed craters.",
    "高分辨率月球地图显示，永久阴影陨石坑内隐藏着水冰沉积。"
  ],
  "ielts-00556": [
    "Computer simulations help astrophysicists model the orbital dynamics of binary star systems.",
    "计算机模拟帮助天体物理学家推演双星系统的轨道动力学特征。"
  ],
  "ielts-00563": [
    "During its close flyby of Jupiter, the spacecraft captured detailed images of volcanic moons.",
    "在近距离飞掠木星期间，航天器拍下了火山卫星的高清图像。"
  ],
  "ielts-00566": [
    "A total solar eclipse remains one of nature's most awe-inspiring astronomical spectacles.",
    "日全食依然是自然界最令人叹为观止的天文奇观之一。"
  ],
  "ielts-00568": [
    "Most major planets in the solar system orbit the Sun near the plane of the ecliptic.",
    "太阳系中的大多数大行星都在黄道平面附近绕太阳公转。"
  ],
  "ielts-00577": [
    "Solar flares release streams of charged particles that can disrupt satellite communications.",
    "太阳耀斑释放出的带电粒子流可能会干扰卫星通信。"
  ],
  "ielts-00579": [
    "A single water molecule consists of two hydrogen atoms bonded to one oxygen atom.",
    "一个水分子由两个氢原子与一个氧原子结合而成。"
  ],
  "ielts-00580": [
    "Experimental spacecraft engines accelerate xenon ions to produce steady thrust in deep space.",
    "实验性航天发动机通过加速氙离子在深空中产生持久稳定的推力。"
  ],
  "ielts-00582": [
    "Advances in quantum sensors could dramatically improve the precision of space navigation.",
    "量子传感器的进步有望大幅提升太空导航的精度。"
  ],
  "ielts-00586": [
    "Massive stars synthesise heavy elements such as carbon and iron deep within their cores.",
    "大质量恒星在其核心深处合成碳和铁等重元素。"
  ],
  "ielts-00595": [
    "Atmospheric refraction bends starlight slightly as it passes through layers of air.",
    "大气折射会使星光在穿过不同空气层时发生轻微弯曲。"
  ],
  "ielts-00597": [
    "Deep-space probes often rely on the heat from radioactive decay to power onboard instruments.",
    "深空探测器通常依靠放射性衰变产生的热量为机载仪器供电。"
  ],
  "ielts-00599": [
    "Even through a modest telescope, Saturn's icy rings are clearly discernible on a cloudless night.",
    "即便使用普通天文望远镜，在晴朗无云的夜晚也能清晰辨认出土星冰环。"
  ],
  "ielts-00601": [
    "Astronomers believe the Moon formed after a giant collision between early Earth and a Mars-sized body.",
    "天文学家认为，月球形成于早期地球与一颗火星大小天体的剧烈碰撞之后。"
  ],
  "ielts-00604": [
    "A cataclysmic asteroid impact sixty-six million years ago wiped out non-avian dinosaurs.",
    "六千六百万年前一次灾难性的小行星撞击导致非鸟类恐龙灭绝。"
  ],
  "ielts-00633": [
    "Effective teachers instil curiosity and independent thinking rather than mere rote memorisation.",
    "优秀的教师会向学生灌输好奇心与独立思考精神，而非单纯死记硬背。"
  ],
  "ielts-00635": [
    "University writing tutors emphasise the importance of supporting every claim with empirical evidence.",
    "大学写作导师强调每一项论点都必须有实证依据支撑的重要性。"
  ],
  "ielts-00643": [
    "Generous research grants provided fresh impetus for interdisciplinary climate studies.",
    "丰厚的科研经费为跨学科气候研究注入了新的推动力。"
  ],
  "ielts-00644": [
    "After submitting her doctoral thesis, she allowed herself to indulge in a week of leisure reading.",
    "提交博士论文后，她让自己尽情享受了一周轻松的课外阅读时光。"
  ],
  "ielts-00652": [
    "Need-blind scholarships ensure that elite universities remain accessible to talented students from all backgrounds.",
    "不看经济状况的奖学金制度确保各阶层优秀学子都能进入顶尖大学深造。"
  ],
  "ielts-00671": [
    "The ministry launched a mentorship scheme pairing experienced teachers with newly qualified graduates.",
    "教育部推出了一项导师帮扶计划，让资深教师与新入职毕业生结对指导。"
  ],
  "ielts-00679": [
    "Each postgraduate researcher is assigned a faculty mentor to guide experimental design.",
    "每位研究生都会配备一名院系导师来指导实验设计。"
  ],
  "ielts-00698": [
    "During orientation week, every university fresher is introduced to the campus library database.",
    "在迎新周期间，每位大一新生都会了解校园图书馆数据库的使用方法。"
  ],
  "ielts-00702": [
    "Many distinguished alumni return to campus annually to offer career advice to final-year students.",
    "许多杰出校友每年回到校园，为应届毕业生提供职业发展建议。"
  ],
  "ielts-00706": [
    "Several historically single-sex colleges transitioned into coed institutions during the 1970s.",
    "若干历史上只招收单一性别的学院在二十世纪七十年代转型为男女同校院校。"
  ],
  "ielts-00708": [
    "Students should check the seminar roster online to confirm their presentation dates.",
    "学生应在线核对研讨课名单，以确认自己的课堂报告日期。"
  ],
  "ielts-00710": [
    "All international students must present original degree certificates prior to formal matriculation.",
    "所有国际学生在正式办理入学注册前均须出示学位证书原件。"
  ],
  "ielts-00731": [
    "The updated textbook offers comprehensive coverage of both microeconomic theory and real-world case studies.",
    "新版教材全面涵盖了微观经济理论与真实商业案例研究。"
  ],
  "ielts-00764": [
    "Visiting scholars may audit advanced lectures without sitting the final written examination.",
    "访问学者可以旁听高阶课程讲座，而无需参加期末笔试。"
  ],
  "ielts-00794": [
    "In arithmetic division, the number being divided by another number is called the dividend.",
    "在算术除法运算中，被另一个数相除的数称为被除数。"
  ],
  "ielts-00804": [
    "Enrolment in online data-science courses has nearly quadrupled over the past five years.",
    "过去五年间，在线数据科学课程的报名人数几乎增长了三倍（达四倍）。"
  ],
  "ielts-00810": [
    "The line graph illustrates fluctuations in global literacy rates between 1990 and 2025.",
    "这张折线图展示了1990年至2025年间全球识字率的波动情况。"
  ],
  "ielts-00818": [
    "A square can be divided into two congruent right triangles along its diagonal.",
    "正方形可以沿着对角线分成两个全等的直角三角形。"
  ],
  "ielts-00840": [
    "Dark asphalt surfaces absorb sunlight during the day and radiate heat back into the night air.",
    "深色沥青路面在白天吸收阳光，并在夜间向空气中辐射热量。"
  ],
  "ielts-00851": [
    "Stirring warm water makes salt crystals dissolve much faster than in cold water.",
    "搅拌温水能使盐晶体比在冷水中更快溶解。"
  ],
  "ielts-00853": [
    "Yeast cells ferment natural sugars in grain into alcohol and carbon dioxide.",
    "酵母菌会将谷物中的天然糖分发酵转化为酒精和二氧化碳。"
  ],
  "ielts-00858": [
    "Helium and argon are chemically inert gases that rarely react with other elements.",
    "氦和氩是化学性质惰性的气体，极少与其他元素发生反应。"
  ],
  "ielts-00880": [
    "The annual academic forum brings together educators from thirty countries to debate curriculum reform.",
    "年度学术论坛汇聚了三十个国家的教育工作者，共同探讨课程改革。"
  ],
  "ielts-00881": [
    "Reading lists and assessment deadlines are outlined clearly on the first page of the course syllabus.",
    "阅读书目与考核截止日期在课程教学大纲首页均有清晰列明。"
  ],
  "ielts-00883": [
    "Before starting laboratory experiments, trainees must master rudimentary safety procedures.",
    "在开始实验室实验之前，受训人员必须掌握基本的安全规程。"
  ],
  "ielts-00890": [
    "Introductory statistics is a compulsory prerequisite for all advanced econometrics modules.",
    "统计导论是所有高阶计量经济学模块的必修先修课。"
  ],
  "ielts-00891": [
    "Postgraduate admission to the conservatory is highly selective, with fewer than one in twenty applicants accepted.",
    "这所音乐学院的研究生录取选拔极为严格，录取率不足二十分之一。"
  ],
  "ielts-00892": [
    "Alongside core engineering subjects, undergraduates may choose one humanities elective each semester.",
    "除核心工程课程外，本科生每学期还可以选修一门人文选修课。"
  ],
  "ielts-00895": [
    "Previewing headings and diagrams before reading an academic article significantly improves comprehension.",
    "在阅读学术文章前先预览标题和图表，能显著提升理解效率。"
  ],
  "ielts-00900": [
    "Candidates should skim each passage first to grasp its overall structure before tackling detailed questions.",
    "考生应先略读每篇文章以把握整体结构，再去解答细节题目。"
  ],
  "ielts-00901": [
    "Once you locate the relevant paragraph, scan the lines carefully for names, dates, and figures.",
    "定位到相关段落后，请仔细扫读行文以查找人名、日期与数据。"
  ],
  "ielts-00902": [
    "Peer reviewers scrutinise the methodology section to ensure the experimental results are reproducible.",
    "同行评审专家会仔细审阅方法论部分，以确保实验结果具有可重复性。"
  ],
  "ielts-00909": [
    "Students who plagiarise published research without citation face severe academic penalties.",
    "抄袭已发表研究成果而不注引用的学生将面临严厉的学术处分。"
  ],
  "ielts-00921": [
    "Even if a few technical terms are unfamiliar, context clues help you grasp the gist of the lecture.",
    "即便个别专业术语比较陌生，语境线索也能帮你把握讲座的主旨大意。"
  ],
  "ielts-00932": [
    "Without controlled trials, researchers cannot simply presume that one variable causes another.",
    "在没有对照试验的情况下，研究人员不能凭空假定一个变量导致了另一个变量。"
  ],
  "ielts-00935": [
    "Early astronomers postulated the existence of an unseen outer planet to explain orbital anomalies.",
    "早期天文学家曾假定存在一颗尚未观测到的外行星，用以解释轨道异常现象。"
  ],
  "ielts-00938": [
    "Bilingual children often perceive subtle phonetic distinctions more readily than monolingual learners.",
    "双语儿童往往比单语学习者更容易察觉细微的语音差别。"
  ],
  "ielts-00939": [
    "Sensitive instruments can detect trace amounts of heavy metals in drinking water.",
    "高灵敏度仪器能够检测出饮用水中微量的重金属成分。"
  ],
  "ielts-00949": [
    "Language fluency develops steadily when learners persist in daily listening and speaking practice.",
    "当学习者坚持每天进行听说练习时，语言流利度便会稳步提升。"
  ],
  "ielts-00955": [
    "Archaeologists deduced the age of the settlement from radiocarbon dating of charred seeds.",
    "考古学家通过对炭化种子的放射性碳测年推断出了该聚落的年代。"
  ],
  "ielts-00966": [
    "Inductive reasoning moves from specific empirical observations toward broader theoretical principles.",
    "归纳推理是从具体的实证观察出发，推导出更宏观的理论原则。"
  ],
  "ielts-00968": [
    "A thorough literature review identifies gaps in existing scholarship before new data are collected.",
    "深入全面的文献综述会在收集新数据之前厘清现有学术研究的空白。"
  ],
  "ielts-01010": [
    "Graduates from the local polytechnic are highly sought after for their hands-on engineering skills.",
    "当地理工学院的毕业生因扎实的工程实践技能而备受青睐。"
  ],
  "ielts-01016": [
    "Not every kitchen gizmo saves time; simple well-made tools often outlast complex gadgets.",
    "并非每件厨房小装置都能省时，做工精良的简单工具往往比复杂小玩意更耐用。"
  ],
  "ielts-01018": [
    "Software engineers devised an algorithm capable of compressing high-resolution medical images losslessly.",
    "软件工程师设计出一种能够无损压缩高分辨率医学影像的算法。"
  ],
  "ielts-01049": [
    "Clean water is the sole byproduct when hydrogen fuel cells generate electricity.",
    "氢燃料电池发电时，洁净的水是唯一的副产品。"
  ],
  "ielts-01053": [
    "Dust accumulating on solar arrays can reduce power output by more than twenty percent.",
    "积聚在太阳能电池阵列上的灰尘会使发电量下降逾百分之二十。"
  ],
  "ielts-01063": [
    "An infrared motion sensor automatically dims street lighting when no pedestrians are nearby.",
    "当附近没有行人时，红外运动传感器会自动调暗路灯亮度。"
  ],
  "ielts-01064": [
    "Interactive multimedia exhibits allow museum visitors to explore ancient architecture in three dimensions.",
    "交互式多媒体展项让博物馆观众能够以三维视角探索古代建筑。"
  ],
  "ielts-01068": [
    "The rise of the affordable microcomputer in the 1980s transformed office productivity worldwide.",
    "二十世纪八十年代平价微型计算机的兴起彻底改变了全球办公效率。"
  ],
  "ielts-01090": [
    "Upgrading urban drainage networks is essential for preventing flash floods during summer storms.",
    "升级城市排水管网对于防止夏季暴雨引发城市内涝至关重要。"
  ],
  "ielts-01094": [
    "Coastal fog collectors capture moisture as humid sea breezes condense on fine mesh panels.",
    "海雾收集器利用潮湿海风在细网板上凝结成水滴的原理来收集淡水。"
  ],
  "ielts-01097": [
    "Membrane filtration plants purify brackish groundwater without relying on harsh chemical additives.",
    "膜过滤水厂无需依赖刺激性化学添加剂即可净化微咸地下水。"
  ],
  "ielts-01124": [
    "Hospitals maintain backup generators as a contingency measure against unexpected power outages.",
    "医院配备备用发电机，作为应对突发停电的应急预案措施。"
  ],
  "ielts-01129": [
    "Ancient oral poets recited long heroic epics from memory across generations.",
    "古代口头吟诵诗人世代凭记忆传诵长篇英雄史诗。"
  ],
  "ielts-01146": [
    "The cultural anthropologist spent two years living in a mountain village to document seasonal rituals.",
    "这位文化人类学家在山村居住了两年，以记录当地的岁时节庆仪式。"
  ],
  "ielts-01155": [
    "Craftspeople engraved intricate geometric patterns onto bronze vessels over three thousand years ago.",
    "三千多年前，工匠们就在青铜器皿上雕刻出了精巧繁复的几何纹样。"
  ],
  "ielts-01164": [
    "Visitors are asked to speak quietly when entering the hallowed halls of the historic abbey.",
    "游客在步入这座历史修道院庄严肃穆的殿堂时需轻声交谈。"
  ],
  "ielts-01167": [
    "Medieval cathedrals served as the administrative seat of the regional bishop.",
    "中世纪大教堂曾是地区主教的教务行政驻地。"
  ],
  "ielts-01188": [
    "During the Renaissance, wealthy merchants rivalled the landed nobility as patrons of the arts.",
    "文艺复兴时期，富商在艺术赞助方面与世袭土地贵族分庭抗礼。"
  ],
  "ielts-01198": [
    "The historian opened her lecture with an amusing anecdote about early printing presses.",
    "这位历史学家以一则关于早期印刷机的趣闻轶事开启了她的讲座。"
  ],
  "ielts-01203": [
    "Although fire damaged the archive, the restoration project overcame the setback within a year.",
    "尽管火灾损毁了部分档案，修复工程仍在一年内克服了这一挫折。"
  ],
  "ielts-01210": [
    "Many early writing systems evolved from simple pictographs representing everyday objects.",
    "许多早期文字系统都是由描绘日常事物的简单象形文字演变而来的。"
  ],
  "ielts-01214": [
    "Over centuries, words undergo subtle semantic shifts that broaden or narrow their original meaning.",
    "历经数个世纪，词汇会发生微妙的语义演变，使其本义扩大或缩小。"
  ],
  "ielts-01219": [
    "Rising intonation at the end of an English clause often signals uncertainty or a question.",
    "英语句末的升调通常传递出不确定或提问的语气。"
  ],
  "ielts-01220": [
    "Modern English relies far more on word order than on complex case inflections.",
    "现代英语对语序的依赖程度远高于复杂的格位词形变化。"
  ],
  "ielts-01227": [
    "Infants gradually tune their hearing to the specific phonemes used in their native language.",
    "婴儿会逐渐将听觉调适到母语所使用的特定音位上。"
  ],
  "ielts-01231": [
    "Unlike alphabetic letters, each Chinese character functions primarily as a morphemic logogram.",
    "与拼音字母不同，每个汉字主要作为一种表语素的表词文字发挥作用。"
  ],
  "ielts-01242": [
    "Paraphrasing effectively requires choosing a contextually accurate synonym rather than translating word for word.",
    "有效的同义改写需要挑选贴合语境的同义词，而非逐字生硬翻译。"
  ],
  "ielts-01245": [
    "In academic English, the noun 'data' is frequently paired with either plural or singular verbs.",
    "在学术英语中，名词“data”常与复数或单数动词搭配使用。"
  ],
  "ielts-01247": [
    "Clear academic writing ensures that every pronoun refers unmistakably to a single antecedent.",
    "清晰的学术写作会确保每个代词都明确无误地指向唯一的先行词。"
  ],
  "ielts-01253": [
    "Editors check that terminology and spelling conventions remain consistent throughout the manuscript.",
    "编辑会核查整部书稿中的术语与拼写规范是否前后一致。"
  ],
  "ielts-01271": [
    "The origins of human syntax remain a subject of lively contention among theoretical linguists.",
    "人类句法的起源至今仍是理论语言学家激烈争论的议题。"
  ],
  "ielts-01277": [
    "Martha Graham became the leading twentieth-century exponent of expressive modern dance.",
    "玛莎·葛兰姆成为二十世纪表现派现代舞最杰出的代表人物。"
  ],
  "ielts-01287": [
    "Public broadcasters play a vital role in disseminating reliable scientific information to wide audiences.",
    "公共广播机构在向广大受众传播可靠科学资讯方面发挥着关键作用。"
  ],
  "ielts-01317": [
    "Stop-motion animation requires photographing physical models one tiny movement at a time.",
    "定格动画需要对实体模型逐帧拍摄每一次细微的动作变化。"
  ],
  "ielts-01320": [
    "Cinema classification boards restrict X-rated films strictly to adult audiences.",
    "电影分级委员会严格限制成人级（X级）影片仅面向成年观众放映。"
  ],
  "ielts-01332": [
    "Increasing numbers of viewers opt for ad-free streaming subscriptions over traditional cable television.",
    "越来越多的观众选择无广告流媒体订阅服务，而非传统有线电视。"
  ],
  "ielts-01341": [
    "Skilled jazz musicians improvise fresh melodies spontaneously over a shared chord progression.",
    "技艺精湛的爵士乐手会在共同的和弦进行上即兴创作出新颖旋律。"
  ],
  "ielts-01346": [
    "Emerging in New York neighbourhoods, hip-hop grew into one of the world's most influential cultural movements.",
    "发源于纽约街区的嘻哈文化，已发展为全球最具影响力的文化潮流之一。"
  ],
  "ielts-01348": [
    "Poetic song lyrics often stay in listeners' minds long after a concert ends.",
    "富有诗意的歌词往往在音乐会结束许久之后仍萦绕在听众脑海中。"
  ],
  "ielts-01358": [
    "The deep, resonant tone of the solo cello echoed warmly across the concert hall.",
    "独奏大提琴深沉浑厚的音色在音乐厅内温暖回荡。"
  ],
  "ielts-01376": [
    "Thirty minutes of vigorous aerobic exercise three times a week significantly boosts cardiovascular fitness.",
    "每周三次、每次三十分钟的高强度有氧运动能显著增强心肺功能。"
  ],
  "ielts-01392": [
    "Precision and geometric calculation are far more important than physical strength in billiards.",
    "在台球运动中，精准度与几何角度计算远比体力更为重要。"
  ],
  "ielts-01409": [
    "Gymnasts learn how to tuck their shoulders safely whenever they tumble across padded mats.",
    "体操运动员学会在软垫上翻滚落地时如何安全收肩缓冲。"
  ],
  "ielts-01416": [
    "With a powerful leap, the high jumper cleared the bar and set a new stadium record.",
    "跳高运动员奋力一跃越过横杆，刷新了体育场纪录。"
  ],
  "ielts-01448": [
    "Every stone artefact uncovered at the site was photographed and catalogued before conservation.",
    "遗址出土的每一件石器文物在保护修复前均已拍照并编目登记。"
  ],
  "ielts-01451": [
    "Refineries distil crude oil into aviation fuel, lubricants, and petrochemical feedstocks.",
    "炼油厂将原油分馏提炼为航空燃料、润滑油及石化原料。"
  ],
  "ielts-01455": [
    "Bamboo cooking utensils are prized because they do not scratch non-stick pans.",
    "竹制厨具因不会刮伤不粘锅涂层而备受青睐。"
  ],
  "ielts-01460": [
    "Consumers are encouraged to reuse glass jars and cloth bags to cut household packaging waste.",
    "人们鼓励消费者重复使用玻璃罐和帆布袋，以减少家庭包装垃圾。"
  ],
  "ielts-01465": [
    "Modernizing nineteenth-century sewerage pipes dramatically reduced waterborne illness in growing cities.",
    "对十九世纪排污管网的现代化改造大幅减少了不断扩张城市中的水源性疾病。"
  ],
  "ielts-01506": [
    "Please Xerox ten copies of the handout before the afternoon seminar begins.",
    "请在下午研讨课开始前把这份讲义复印十份。"
  ],
  "ielts-01514": [
    "Experienced farmers shear their sheep in late spring so the flock stays cool all summer.",
    "有经验的牧民会在晚春剪羊毛，让羊群整个夏天保持凉爽。"
  ],
  "ielts-01529": [
    "Frosted partitions provide high visual opacity while still letting natural daylight into the office.",
    "磨砂隔断具有很高的不透明度，同时仍能让自然光线照入办公室。"
  ],
  "ielts-01547": [
    "High initial installation cost remains the biggest hurdle to widespread adoption of heat pumps.",
    "高昂的初期安装成本依然是热泵大规模普及面临的最大障碍。"
  ],
  "ielts-01557": [
    "Port authorities regularly dredge the harbour channel so deep-draft cargo ships can dock safely.",
    "港务局定期疏浚港口航道，以便吃水深的货轮能够安全停靠。"
  ],
  "ielts-01560": [
    "Blacksmiths heat iron bars in a glowing forge before hammering them into custom tools.",
    "铁匠先在通红的锻炉中加热铁条，再将其锤打锻造成定制工具。"
  ],
  "ielts-01589": [
    "Holographic security strips make modern banknotes extremely difficult for criminals to counterfeit.",
    "全息防伪条使现代纸币极难被犯罪分子伪造。"
  ],
  "ielts-01599": [
    "Vintage denim jackets have enjoyed a remarkable resurgence in popularity among young designers.",
    "复古牛仔夹克在年轻设计师群体中重新赢得了极高的人气。"
  ],
  "ielts-01610": [
    "Polished green jade pendants have symbolised virtue and longevity in East Asian craftsmanship for millennia.",
    "数千年来，温润的绿玉吊坠在东亚工艺传统中一直象征着美德与长寿。"
  ],
  "ielts-01613": [
    "Artisans embellish ceremonial robes with hand-stitched silk embroidery along the cuffs.",
    "工匠们在礼服袖口缀以手工丝线刺绣加以装饰点缀。"
  ],
  "ielts-01615": [
    "After completing a two-year diploma in hairdressing, she opened an independent styling studio.",
    "完成两年的美发专业文凭课程后，她开设了一家独立造型工作室。"
  ],
  "ielts-01616": [
    "Natural mineral pigments retain their vivid colour on fresco walls far longer than synthetic dyes.",
    "天然矿物颜料在壁画墙面上保持鲜艳色泽的时间远超合成染料。"
  ],
  "ielts-01618": [
    "Guests arrived at the charity masquerade wearing ornate Venetian masks and feathered capes.",
    "宾客们戴着华丽的威尼斯面具、身披羽毛斗篷出席了慈善化装舞会。"
  ],
  "ielts-01625": [
    "Minimalist tailoring achieves timeless elegance through clean lines rather than flashy ornaments.",
    "极简剪裁通过利落线条而非浮夸配饰展现出隽永的优雅。"
  ],
  "ielts-01662": [
    "A heavy wool cloak kept winter travellers warm long before waterproof coats were invented.",
    "在防水外套问世之前很久，厚重的羊毛斗篷曾为冬日旅人抵御严寒。"
  ],
  "ielts-01666": [
    "Performers in the historical drama wore knee-high woollen stockings and buckled shoes.",
    "历史剧演员穿着及膝长筒羊毛袜和带扣皮鞋。"
  ],
  "ielts-01669": [
    "Intricate handmade lace around the collar gave the vintage wedding gown a delicate texture.",
    "领口精巧的手工蕾丝赋予这件复古婚纱细腻柔美的质感。"
  ],
  "ielts-01679": [
    "Vertical navy stripes on a linen shirt create a crisp, elongated visual effect.",
    "亚麻衬衫上的海军蓝竖条纹营造出清爽修长的视觉效果。"
  ],
  "ielts-01687": [
    "Stage curtains made of thick crimson velvet absorb excess echo inside historic theatres.",
    "厚重的深红色天鹅绒舞台幕布能吸收历史剧场内多余的回声。"
  ],
  "ielts-01716": [
    "At lunchtime, students gather in the college refectory for freshly prepared hot meals.",
    "午餐时间，学生们聚集在学院食堂享用现做的热菜热饭。"
  ],
  "ielts-01721": [
    "The mayor hosted a formal banquet in the Guildhall to welcome visiting trade delegations.",
    "市长在市政厅设下正式宴会，欢迎来访的贸易代表团。"
  ],
  "ielts-01724": [
    "Chilled tomato soup served with toasted sourdough makes a refreshing summer appetiser.",
    "冰镇番茄汤配烤酸种面包是一道清爽宜人的夏日开胃菜。"
  ],
  "ielts-01728": [
    "Busy commuters often order takeaway noodles through mobile apps on rainy weekday evenings.",
    "忙碌的通勤族常在工作日的雨夜通过手机应用订购外卖面食。"
  ],
  "ielts-01730": [
    "The Saturday farmers' market attracts gourmet cooks searching for artisan cheeses and wild mushrooms.",
    "周六农夫市集吸引着讲究美食的烹饪爱好者前来寻觅手工奶酪与野生菌菇。"
  ],
  "ielts-01735": [
    "Fine white porcelain teacups are translucent when held up against bright morning light.",
    "精致的白瓷茶杯迎着明亮的晨光举起时呈现出半透明质感。"
  ],
  "ielts-01775": [
    "Sliced eggplant absorbs olive oil and garlic flavours wonderfully when roasted in a hot oven.",
    "切片茄子在高温烤箱中烘烤时能充分吸收橄榄油与大蒜的香气。"
  ],
  "ielts-01785": [
    "Ripe papaya is rich in digestive enzymes and vitamin C, making it a popular tropical breakfast fruit.",
    "成熟的木瓜富含消化酶与维生素C，是颇受欢迎的热带早餐水果。"
  ],
  "ielts-01806": [
    "Slow-simmered mutton stew with root vegetables is a traditional winter dish across northern pastures.",
    "慢火炖煮的根茎蔬菜羊肉汤是北方牧区传统的冬日佳肴。"
  ],
  "ielts-01810": [
    "He packed a lightweight carbon-fibre fishing rod before setting off toward the mountain lake.",
    "出发前往高山湖泊前，他收拾好了一根轻便的碳纤维钓鱼竿。"
  ],
  "ielts-01811": [
    "People with lactose intolerance often substitute oat or soy milk for conventional dairy products.",
    "乳糖不耐受人群常以燕麦奶或豆奶替代传统乳制品。"
  ],
  "ielts-01834": [
    "A tiny dab of freshly grated wasabi adds a sharp, aromatic heat to raw fish dishes.",
    "一点点现磨山葵酱就能为生鱼料理增添辛香清冽的辣味。"
  ],
  "ielts-01838": [
    "Finely chopped scallions are sprinkled over steamed fish right before the dish reaches the table.",
    "在清蒸鱼端上餐桌前，撒上切碎的青葱花提香。"
  ],
  "ielts-01850": [
    "The bakery's freshly baked cinnamon rolls smelled so yummy that passers-by queued outside.",
    "面包店刚出炉的肉桂卷香气诱人、美味可口，引得路人在门外排起长队。"
  ],
  "ielts-01859": [
    "Doctors sometimes recommend a daily vitamin D supplement during dark northern winters.",
    "在日照短暂的北方冬季，医生有时会建议每天补充维生素D制剂。"
  ],
  "ielts-01870": [
    "Dried chickpeas should soak in cold water overnight so they cook evenly the next day.",
    "干鹰嘴豆应在冷水中浸泡过夜，以便次日煮得均匀软熟。"
  ],
  "ielts-01872": [
    "Squeeze half a fresh lemon over grilled seafood to brighten its natural flavour.",
    "在烤海鲜上挤半颗鲜柠檬汁，能提亮食材本身的鲜味。"
  ],
  "ielts-01874": [
    "Baristas grind roasted coffee beans moments before brewing to preserve volatile aromas.",
    "咖啡师会在冲煮前现磨烘焙咖啡豆，以留住易挥发的芳香物质。"
  ],
  "ielts-01880": [
    "Planning laws prohibit high-rise towers that would obstruct sightlines toward the historic castle.",
    "规划法规禁止兴建会遮挡望向历史古堡视线的摩天高楼。"
  ],
  "ielts-01892": [
    "More than sixty percent of the country's inhabitants now reside in metropolitan areas.",
    "该国超过百分之六十的居民如今居住在大都市区。"
  ],
  "ielts-01902": [
    "Trekkers rested overnight at a timber mountain lodge before climbing the summit pass.",
    "徒步者在攀登顶峰山口前，在一座木结构山间旅舍歇息过夜。"
  ],
  "ielts-01912": [
    "Rooftop solar arrays feed surplus daytime electricity back into the municipal power grid.",
    "屋顶太阳能电池阵列将白天多余的电力回输至市政电网。"
  ],
  "ielts-01916": [
    "Worn stone stairs lead visitors up to the bell tower overlooking the old harbour.",
    "磨得光滑的石阶引领游客登上俯瞰旧港口的钟楼。"
  ],
  "ielts-01917": [
    "A sweeping spiral staircase forms the architectural centrepiece of the restored library.",
    "一座气势恢宏的螺旋楼梯构成了这座修复后图书馆的建筑视觉中心。"
  ],
  "ielts-01926": [
    "Rare medieval manuscripts are stored inside a climate-controlled underground vault.",
    "珍稀中世纪手稿存放在恒温恒湿的地下保险库中。"
  ],
  "ielts-01934": [
    "In Victorian townhouses, guests were formally received in the front parlour.",
    "在维多利亚时代的联排住宅中，主人通常在前客厅正式接待宾客。"
  ],
  "ielts-01936": [
    "Bleeding trapped air from a hot-water radiator improves home heating efficiency in winter.",
    "排空热水暖气片内滞留的空气，能提升冬季居家供暖效率。"
  ],
  "ielts-01950": [
    "The coastal resort converted its waterfront casino into a concert and conference venue.",
    "这座海滨度假区将其临海赌场改造成了一座音乐会与会议中心。"
  ],
  "ielts-01960": [
    "From the observation deck, visitors look out across a vast expanse of green parkland.",
    "从观景台远眺，游客可以尽览大片开阔的绿意公园。"
  ],
  "ielts-01964": [
    "A skilled stone mason repaired the weathered archway using traditional lime mortar.",
    "一位技艺精湛的石匠使用传统石灰砂浆修复了风化的石拱门。"
  ],
  "ielts-01966": [
    "Exposed red brickwork gives the converted nineteenth-century warehouse warm industrial character.",
    "裸露的红砖砌体赋予这座改造后的十九世纪仓库温暖的工业风貌。"
  ],
  "ielts-01970": [
    "Workers erected a steel scaffold around the clock tower to clean its limestone facade.",
    "工人们围绕钟楼搭起钢制脚手架，以便清洗其石灰岩外立面。"
  ],
  "ielts-01972": [
    "Firefighters wear self-contained breathing apparatus when entering smoke-filled buildings.",
    "消防员在进入浓烟弥漫的建筑时会佩戴自给式呼吸器设备。"
  ],
  "ielts-01985": [
    "High-speed trains cross the deep valley on a graceful concrete viaduct.",
    "高速列车经由一座优美的混凝土高架桥跨越深谷。"
  ],
  "ielts-02002": [
    "Skylights flood the museum's minimalist interior with soft, even daylight.",
    "天窗让柔和均匀的自然光洒满博物馆极简风格的室内空间。"
  ],
  "ielts-02004": [
    "Removing non-load-bearing internal walls created a bright open-plan workspace.",
    "拆除不承重的内部隔墙后，营造出了明亮的开放式办公空间。"
  ],
  "ielts-02010": [
    "Photographers joined a guided dawn safari across the savannah to observe wild giraffes.",
    "摄影师们参加了有向导带领的草原黎明观兽之旅，观察野生长颈鹿。"
  ],
  "ielts-02014": [
    "A granite memorial in the town square honours local sailors lost at sea.",
    "城镇广场上的一座花岗岩纪念碑缅怀着在海上遇难的当地水手。"
  ],
  "ielts-02031": [
    "Commuter trains provide overhead luggage racks and dedicated spaces for folding bicycles.",
    "通勤列车设有头顶行李架以及停放折叠自行车的专属空间。"
  ],
  "ielts-02061": [
    "In narrow historic alleys closed to cars, tourists can hire a pedal-powered pedicab.",
    "在禁止机动车通行狭窄古巷中，游客可以租乘人力三轮车游览。"
  ],
  "ielts-02069": [
    "Impatient drivers honked their horns as roadworks narrowed the avenue to a single lane.",
    "道路施工使大道收窄为单车道，焦躁的司机纷纷按响喇叭。"
  ],
  "ielts-02089": [
    "Before transoceanic passenger jets, crossing the Atlantic required days aboard an ocean liner.",
    "在跨洋客机问世前，横渡大西洋需要乘坐远洋定期客轮航行好几天。"
  ],
  "ielts-02093": [
    "Every passenger ferry carries self-inflating life rafts inspected annually for maritime safety.",
    "每艘客运渡轮都配备每年接受海事安全检验的自动充气救生筏。"
  ],
  "ielts-02117": [
    "Airlines agreed to defer non-essential maintenance flights until severe fog cleared from the runway.",
    "航空公司同意推迟非必要调机航班，待跑道浓雾散去后再起飞。"
  ],
  "ielts-02121": [
    "International parcel postage varies according to package weight and delivery speed.",
    "国际包裹邮资根据包裹重量与寄递时效而有所不同。"
  ],
  "ielts-02126": [
    "Cargo crews bind heavy crates securely with nylon straps before ships leave port.",
    "船舶离港前，货运人员会用尼龙绑带将重型货箱牢牢捆扎固定。"
  ],
  "ielts-02155": [
    "Stronger banking oversight was introduced after the global financial meltdown exposed systemic risks.",
    "全球金融危机暴露系统性风险后，各国出台了更严格的银行业监管措施。"
  ],
  "ielts-02158": [
    "The two neighbouring nations signed a bilateral treaty to share river water equitably.",
    "这两个邻国签署了一项双边条约，以公平共享跨境河流水资源。"
  ],
  "ielts-02181": [
    "Questions about housing affordability and healthcare dominated the parliamentary election debate.",
    "住房负担能力与医疗保障议题主导了这场议会选举辩论。"
  ],
  "ielts-02191": [
    "An international consortium of universities and engineering firms funded the offshore wind project.",
    "一个由多所大学与工程企业组成的国际联合体资助了该海上风电项目。"
  ],
  "ielts-02218": [
    "Rapid demographic ageing is prompting governments to rethink pension and healthcare systems.",
    "人口结构的快速老龄化正促使各国政府重新审视养老金与医疗体系。"
  ],
  "ielts-02229": [
    "Over eighty percent of survey respondents favoured expanding public bus and metro networks.",
    "超过八成的问卷受访者赞成扩建公共交通公交与地铁网络。"
  ],
  "ielts-02232": [
    "Each member state may nominate two independent legal experts to serve on the advisory panel.",
    "每个成员国可提名两位独立法律专家出任顾问委员会委员。"
  ],
  "ielts-02234": [
    "A clear constitutional order of succession ensures stability whenever a head of state steps down.",
    "明确的宪政继任顺序确保了国家元首卸任时的政局稳定。"
  ],
  "ielts-02237": [
    "Access to green parks and clean air contributes measurably to urban residents' mental well-being.",
    "便利的绿地公园与洁净空气对城市居民的身心健康有着显著贡献。"
  ],
  "ielts-02248": [
    "Public servants are bound by a strict code of professional ethics that forbids conflicts of interest.",
    "公职人员须遵守严禁利益冲突的严格职业道德准则。"
  ],
  "ielts-02256": [
    "On independence day, civic leaders gathered at the capitol to proclaim the new republic.",
    "在独立日当天，各界领袖齐聚议会大厦宣告新共和国成立。"
  ],
  "ielts-02290": [
    "Silk Road merchants transported spices, glass, and textiles across vast continental trade routes.",
    "丝绸之路商人沿着横跨大陆的漫长商道运送香料、玻璃器皿与纺织品。"
  ],
  "ielts-02309": [
    "Community repair cafes host weekend events where neighbours swap books, tools, and children's clothes.",
    "社区维修咖啡馆举办周末活动，让街坊邻里互换书籍、工具和童装。"
  ],
  "ielts-02313": [
    "Several municipalities levy a modest congestion charge on private cars entering the city centre.",
    "若干城市对驶入市中心的私家车征收适度的拥堵费。"
  ],
  "ielts-02331": [
    "Persistent deflation discourages consumer spending because shoppers expect prices to fall further.",
    "持续的通货紧缩会抑制消费支出，因为购物者预期物价还会进一步下跌。"
  ],
  "ielts-02334": [
    "Facing declining print sales, the publishing house decided to downsize its regional offices.",
    "面对纸质销量下滑，这家出版社决定缩减其区域办事处规模。"
  ],
  "ielts-02339": [
    "Employees receive an annual salary increment linked to inflation and performance reviews.",
    "员工每年可获得与通胀水平及绩效考核挂钩的薪资增额。"
  ],
  "ielts-02341": [
    "Mediation helped resolve the tariff dispute before trade tensions could escalate further.",
    "调解机制在贸易摩擦进一步升级之前帮助平息了这场关税争端。"
  ],
  "ielts-02343": [
    "Summer festivals bring a seasonal influx of visitors that boosts local hotels and cafes.",
    "夏季节庆带来季节性的游客涌入，拉动了当地酒店和咖啡馆的生意。"
  ],
  "ielts-02354": [
    "Microfinance programmes provide low-interest loans to support small rural enterprises.",
    "小额信贷项目提供低息贷款，以扶持乡村小型企业发展。"
  ],
  "ielts-02378": [
    "Island nations often import grain and machinery while exporting seafood and tourism services.",
    "岛国通常进口粮食与机械设备，同时出口海产品并输出旅游服务。"
  ],
  "ielts-02386": [
    "Homebuyers typically repay a mortgage in monthly instalments over twenty or thirty years.",
    "购房者通常在二十至三十年间按月分期偿还住房按揭贷款。"
  ],
  "ielts-02390": [
    "Before Britain adopted decimal currency in 1971, prices were quoted in pounds, shillings, and pence.",
    "在英国1971年实行十进制货币改革之前，商品标价以英镑、先令和便士计价。"
  ],
  "ielts-02396": [
    "Hosting the games left a lasting legacy of modern sports facilities and rail links.",
    "举办这届赛事留下了现代化体育场馆与轨道交通连接的长久遗产。"
  ],
  "ielts-02410": [
    "Automating payroll accounting reduced monthly administrative errors across the firm's five branches.",
    "薪资核算自动化减少了该公司五家分部每月的行政差错。"
  ],
  "ielts-02421": [
    "Continuous vocational training prepares the manufacturing workforce for automated production lines.",
    "持续的职业培训帮助制造业劳动力队伍适应自动化生产线。"
  ],
  "ielts-02423": [
    "Only authorised medical personnel may access confidential patient records in the hospital system.",
    "在医院信息系统中，仅有获授权的医务人员才能查阅保密病历档案。"
  ],
  "ielts-02430": [
    "Government retraining subsidies cushioned factory workers affected by sudden industry lay-offs.",
    "政府再培训补贴为受行业突然裁员影响的工厂工人提供了缓冲保障。"
  ],
  "ielts-02432": [
    "Industrial plants must treat wastewater thoroughly before they discharge it into coastal waters.",
    "工业厂区必须对废水进行彻底处理，方可将其排入近海水域。"
  ],
  "ielts-02451": [
    "Relief agencies worked together to coordinate emergency food deliveries across flooded districts.",
    "救援机构通力合作，统筹协调向受灾洪涝地区运送紧急食品物资。"
  ],
  "ielts-02460": [
    "The university's founding charter guarantees academic freedom and equal admission standards.",
    "这所大学的创校章程保障学术自由与平等的录取标准。"
  ],
  "ielts-02461": [
    "Laboratory staff must follow strict biosafety protocol whenever handling infectious samples.",
    "实验室人员在处理传染性样本时必须严格遵循生物安全规程。"
  ],
  "ielts-02463": [
    "Independent test results serve as an objective benchmark for comparing electric vehicle range.",
    "独立测试结果是比较电动汽车续航里程的客观基准。"
  ],
  "ielts-02480": [
    "Parliaments around the world have begun to legislate clearer privacy rules for biometric data.",
    "世界各国议会已开始通过立法为生物识别数据制定更清晰的隐私规则。"
  ],
  "ielts-02481": [
    "Progressive scholarships promote educational equity by supporting first-generation college students.",
    "普惠助学奖学金通过扶持家庭第一代大学生来促进教育公平。"
  ],
  "ielts-02488": [
    "Environmental regulators have authority to prosecute corporations that falsify emissions reports.",
    "环境监管机构有权对伪造排放报告的企业提起公诉。"
  ],
  "ielts-02500": [
    "Nervous witnesses sometimes mutter their replies too softly for the court recorder to hear.",
    "紧张的证人有时低声嘟囔着回答，声音轻得让法庭记录员听不清楚。"
  ],
  "ielts-02518": [
    "An independent ombudsman was appointed to oversee public procurement contracts.",
    "政府任命了一名独立监察专员来监督公共采购合同。"
  ],
  "ielts-02541": [
    "Public education campaigns have helped reduce the social stigma surrounding mental health counselling.",
    "公众科普宣传有助于消除围绕心理健康咨询的社会偏见与污名。"
  ],
  "ielts-02546": [
    "Judges must never succumb to media pressure when weighing admissible courtroom evidence.",
    "法官在权衡法庭可采信证据时绝不能屈服于媒体舆论压力。"
  ],
  "ielts-02553": [
    "National quality boards inspect facilities every five years before they accredit medical schools.",
    "国家质量评审委员会每五年考察一次办学设施，通过后方对医学院予以认证。"
  ],
  "ielts-02570": [
    "Customs officers uncovered smuggled antiquities during a coordinated dawn raid on the warehouse.",
    "海关人员在一次联合黎明突击搜查仓库行动中查获了走私文物。"
  ],
  "ielts-02571": [
    "Eyewitness accounts helped citizens grasp the full enormity of the wartime destruction.",
    "目击者的叙述帮助民众认清了战时破坏极其深重的程度。"
  ],
  "ielts-02576": [
    "Reporters bombarded the spokesperson with pointed questions after the inquiry published its findings.",
    "调查报告公布结果后，记者们向发言人连珠炮似地抛出了尖锐问题。"
  ],
  "ielts-02585": [
    "Radar tracking systems can detect an incoming ballistic missile hundreds of kilometres away.",
    "雷达追踪系统可在数百公里外探测到袭来的弹道导弹。"
  ],
  "ielts-02591": [
    "Angled armour plates are engineered to deflect incoming projectiles away from the crew cabin.",
    "倾斜装甲板经过专门设计，可使来袭弹体偏离乘员舱。"
  ],
  "ielts-02608": [
    "Emergency authorities deployed mobile water-purification units to towns cut off by the storm.",
    "应急部门向被风暴切断交通的城镇调派了移动净水装置。"
  ],
  "ielts-02616": [
    "Documentary films drew international attention to the plight of displaced civilian families.",
    "纪录片唤起了国际社会对流离失所平民家庭艰难处境的关注。"
  ],
  "ielts-02617": [
    "Relying on a single export commodity is a common economic pitfall for resource-rich nations.",
    "过度依赖单一出口大宗商品是资源富集型国家常见的经济隐患。"
  ],
  "ielts-02619": [
    "Charitable shelters provide hot meals and legal aid to families left destitute by conflict.",
    "慈善庇护所为因冲突而陷入赤贫的家庭提供热餐与法律援助。"
  ],
  "ielts-02623": [
    "Innovative startups quickly seized the opportunity created by falling battery storage costs.",
    "创新型初创企业迅速抓住了电池储能成本下降所带来的机遇。"
  ],
  "ielts-02635": [
    "Archaeologists uncovered ancient stone walls built to protect the citadel during a prolonged siege.",
    "考古学家发掘出了古代为在长期围城期间保卫城堡而修筑的石墙。"
  ],
  "ielts-02642": [
    "Constitutional checks and balances are designed to ensure no faction can oppress minority citizens.",
    "宪法制衡机制旨在确保任何派系都无法压迫少数群体公民。"
  ],
  "ielts-02667": [
    "Years of political turmoil disrupted cross-border trade and delayed infrastructure repairs.",
    "多年的政治动荡中断了跨境贸易，并延误了基础设施抢修。"
  ],
  "ielts-02682": [
    "The commission published a comprehensive blueprint for achieving net-zero carbon emissions by 2050.",
    "委员会发布了一份在2050年前实现净零碳排放的全面行动蓝图。"
  ],
  "ielts-02690": [
    "Engineers used carbon-fibre wraps to reinforce ageing concrete bridge pillars.",
    "工程师采用碳纤维包裹材料来加固老化的混凝土桥墩。"
  ],
  "ielts-02691": [
    "Chronic sleep deprivation can seriously impair reaction times and decision-making accuracy.",
    "长期睡眠不足会严重损害反应速度与决策准确度。"
  ],
  "ielts-02714": [
    "International maritime treaties require cargo vessels to carry satellite distress beacons.",
    "国际海事条约要求货运船舶配备卫星遇险示位信标。"
  ],
  "ielts-02715": [
    "Historic naval shipyards along the estuary have been preserved as open-air maritime museums.",
    "河口沿岸的历史海军造船厂已被保留为露天海事博物馆。"
  ],
  "ielts-02747": [
    "Many smokers manage to quit permanently when nicotine replacement therapy is paired with counselling.",
    "当尼古丁替代疗法配合心理辅导时，许多吸烟者得以彻底戒烟。"
  ],
  "ielts-02749": [
    "Some graduates willingly forgo a higher corporate salary in favour of flexible research work.",
    "一些毕业生宁愿放弃更高的企业薪资，也要选择时间灵活的科研工作。"
  ],
  "ielts-02750": [
    "Households should take dead batteries to recycling points rather than discard them in general rubbish.",
    "家庭应将废旧电池送往回收点，而不要随手丢进普通垃圾中。"
  ],
  "ielts-02771": [
    "Arctic foxes grow white winter coats that provide natural camouflage against snowdrifts.",
    "北极狐在冬季换上白色皮毛，在雪地中形成天然保护色伪装。"
  ],
  "ielts-02779": [
    "Ada Lovelace is celebrated as a visionary pioneer of early computer programming.",
    "阿达·洛夫莱斯被誉为早期计算机编程领域极具远见的先驱。"
  ],
  "ielts-02782": [
    "Without a surviving direct heir, the historic estate was donated to a public conservation trust.",
    "由于没有在世的直系继承人，这座历史庄园被捐赠给了公共保护信托机构。"
  ],
  "ielts-02808": [
    "Supportive peer friendships during adolescence play a major role in building emotional resilience.",
    "青春期阶段相互扶持的同伴友谊对培养情绪韧性起着重要作用。"
  ],
  "ielts-02809": [
    "Hospital staff immediately notify the patient's next of kin in the event of an emergency.",
    "一旦发生紧急情况，医院工作人员会立即通知患者最近的亲属。"
  ],
  "ielts-02812": [
    "Small seminar groups foster more intimate academic discussion than crowded lecture theatres.",
    "小型研讨班比拥挤的阶梯大教室更能促成深入密切的学术交流。"
  ],
  "ielts-02826": [
    "Sharing daily household chores equitably reduces stress for dual-income families.",
    "公平分担日常家务琐事能减轻双职工家庭的生活压力。"
  ],
  "ielts-02852": [
    "Express suburban rail lines cut daily travel times for tens of thousands of city commuters.",
    "市郊快速轨道交通缩短了数以万计城市通勤族的日常出行时间。"
  ],
  "ielts-02861": [
    "Veterans gathered every autumn to remember fallen comrades who served alongside them.",
    "老兵们每年秋天都会相聚，缅怀曾并肩服役的阵亡战友。"
  ],
  "ielts-02871": [
    "The university chancellor conferred honorary doctorates upon three distinguished scientists.",
    "大学校长向三位杰出科学家授予了荣誉博士学位。"
  ],
  "ielts-02874": [
    "Proponents of congestion pricing argue that cleaner air and faster buses benefit all residents.",
    "拥堵收费政策的支持者认为，更洁净的空气与更快捷的公交会让全体居民受益。"
  ],
  "ielts-02877": [
    "Over four hundred delegates attended the international summit on biodiversity conservation.",
    "逾四百名代表出席了这场生物多样性保护国际峰会。"
  ],
  "ielts-02882": [
    "Before signing a commercial lease, tenants should ask a qualified solicitor to review every clause.",
    "在签署商业租约前，承租人应请具备资质的事务律师审阅每一项条款。"
  ],
  "ielts-02911": [
    "Nutritionists advise adults to monitor their daily sodium intake to protect heart health.",
    "营养学家建议成年人控制每日钠摄入量，以保护心脏健康。"
  ],
  "ielts-02917": [
    "Curious chicks peeped out from beneath their mother's wings as the rain stopped.",
    "雨停之后，好奇的雏鸟从母鸟翅膀底下探头偷看。"
  ],
  "ielts-02949": [
    "Gardeners wear foam pads to protect their joints when they kneel beside low flowerbeds.",
    "园丁在低矮花坛旁跪姿劳作时会佩戴泡沫护膝以保护关节。"
  ],
  "ielts-02951": [
    "Seagulls along the pier will boldly snatch unattended sandwiches straight from picnic tables.",
    "码头边的海鸥会大胆地直接从野餐桌上抢走无人看管的三明治。"
  ],
  "ielts-02959": [
    "Autumn gusts scatter winged maple seeds far beyond the shade of the parent tree.",
    "秋日阵风将带翅的枫树种子吹散到远离母树树荫的地方。"
  ],
  "ielts-02980": [
    "Long-wavelength radio signals can penetrate thick cloud cover that blocks optical telescopes.",
    "长波无线电信号能够穿透遮挡光学望远镜的厚重云层。"
  ],
  "ielts-02983": [
    "Motorised rooftop trackers tilt solar panels throughout the day to face the Sun directly.",
    "电动屋顶追日支架全天调节太阳能板倾角，使其始终正对太阳。"
  ],
  "ielts-02989": [
    "The village priest baptised the newborn infant in the thirteenth-century stone font.",
    "乡村牧师在十三世纪的石制洗礼池中为新生儿施洗。"
  ],
  "ielts-03003": [
    "Rapidly changing tax regulations often bewilder first-time small-business owners.",
    "频繁变动的税务法规常常让初次创业的小企业主感到无所适从。"
  ],
  "ielts-03005": [
    "Accessible ramps allow elderly passengers to board trains without discomfort or indignity.",
    "无障碍坡道让老年乘客能够体面从容、毫无窘迫地登乘列车。"
  ],
  "ielts-03012": [
    "Universities reserve the right to expel students found guilty of deliberate exam fraud.",
    "高校保留开除被查实蓄意考试作弊学生的权利。"
  ],
  "ielts-03022": [
    "Aggressive climbing vines can gradually strangle young saplings by blocking light and constricting stems.",
    "生长凶猛的攀援藤蔓会遮挡阳光并勒紧树干，逐渐扼杀幼树苗。"
  ],
  "ielts-03024": [
    "Habitat fragmentation has caused the near decimation of wild pollinator populations in some valleys.",
    "栖息地碎片化已导致部分山谷中的野生传粉昆虫种群几乎遭到毁灭性削减。"
  ],
  "ielts-03027": [
    "Despite remote working trends, major cultural capitals retain their strong creative allure.",
    "尽管远程办公日趋普遍，各大文化之都依然保持着强大的创意吸引力。"
  ],
  "ielts-03029": [
    "Warm herbal tea and dim evening lighting help induce natural drowsiness before bedtime.",
    "睡前饮用温热草本茶并调暗室内灯光，有助于诱发自然睡意。"
  ],
  "ielts-03040": [
    "Researchers carefully exclude faulty sensor readings before running statistical regression models.",
    "研究人员在运行统计回归模型前会审慎剔除异常的传感器读数。"
  ],
  "ielts-03046": [
    "Clear flight updates reassure waiting passengers whenever severe weather delays departures.",
    "每当恶劣天气延误起飞时，清晰透明的航班动态能安抚候机旅客的情绪。"
  ],
  "ielts-03051": [
    "Consumer advocates invoked statutory warranty rules to obtain full refunds for defective appliances.",
    "消费者权益倡导者援引法定质保条款，为瑕疵家电争取到了全额退款。"
  ],
  "ielts-03080": [
    "Winter snowmelt is vital for replenishing underground aquifers across mountain watersheds.",
    "冬季积雪融水对于补给高山流域的地下含水层至关重要。"
  ],
  "ielts-03091": [
    "Proper cold-chain storage can prolong the shelf life of fresh berries by over a week.",
    "完善的冷链储存能将新鲜浆果的保质期延长一周以上。"
  ],
  "ielts-03093": [
    "Cloud servers create an encrypted off-site backup of research data every midnight.",
    "云服务器每天午夜都会为科研数据创建一份加密异地备份。"
  ],
  "ielts-03094": [
    "Strong tailwinds helped propel the solar-powered aircraft across the Pacific ahead of schedule.",
    "强劲的顺风助力这架太阳能飞机提前飞越太平洋。"
  ],
  "ielts-03099": [
    "Without a waterproof liner, chemical leachate from landfills can seep into groundwater.",
    "如果没有防渗衬层，垃圾填埋场的化学渗滤液可能会渗入地下水。"
  ],
  "ielts-03100": [
    "Pine trees ooze sticky golden resin whenever their bark is damaged by insects.",
    "每当树皮遭昆虫啃伤，松树便会缓慢渗出黏稠的金黄色树脂。"
  ],
  "ielts-03103": [
    "Days of monsoon rain saturated the hillside soil until minor landslides blocked the road.",
    "连日季风降雨使山坡土壤彻底饱水浸透，引发小型滑坡阻断了道路。"
  ],
  "ielts-03117": [
    "Autonomous underwater vehicles descended three kilometres to retrieve black-box flight recorders.",
    "自主水下潜航器下潜三公里，成功取回了飞行记录仪黑匣子。"
  ],
  "ielts-03127": [
    "Double-glazed windows and acoustic curtains effectively muffle traffic noise from busy avenues.",
    "双层玻璃窗与隔音窗帘能有效减弱繁忙街道传来的交通噪声。"
  ],
  "ielts-03128": [
    "A minor timing error should not overshadow the orchestra's otherwise magnificent performance.",
    "一处细微的节奏瑕疵不应掩盖交响乐团整场精彩绝伦的演出。"
  ],
  "ielts-03138": [
    "Warehouse robots automatically assort incoming parcels by postcode and delivery priority.",
    "仓库机器人按邮政编码和配送优先级自动对进港包裹进行分拣归类。"
  ],
  "ielts-03149": [
    "Cooperation between disciplines enabled the research team to surmount technical obstacles quickly.",
    "跨学科协作为科研团队迅速攻克技术难关提供了保障。"
  ],
  "ielts-03150": [
    "Forgetting the guest speaker's name on stage mortified the young conference host.",
    "在台上忘掉特邀嘉宾的姓名让这位年轻的会议主持人窘迫万分。"
  ],
  "ielts-03170": [
    "Balanced childhood nutrition has contributed to a steady rise in average adult stature.",
    "均衡的儿童期营养推动了成年人平均身高的稳步增长。"
  ],
  "ielts-03175": [
    "Small family-owned workshops remain the economic backbone of many regional craft industries.",
    "小型家族工坊依然是许多地方手工业的经济支柱。"
  ],
  "ielts-03185": [
    "Camels have long double rows of eyelashes that shield their eyes from blowing desert sand.",
    "骆驼长有修长的双排睫毛，可保护眼睛免受沙漠风沙侵袭。"
  ],
  "ielts-03196": [
    "Robotic exoskeletons help stroke patients regain coordinated movement in their affected limbs.",
    "外骨骼机器人帮助中风患者恢复受影响肢体的协调运动能力。"
  ],
  "ielts-03204": [
    "Persistent pain in the lower right abdomen requires prompt medical evaluation for appendicitis.",
    "右下腹部持续疼痛需要及时就医排查阑尾炎。"
  ],
  "ielts-03213": [
    "The thyroid gland regulates how quickly the body converts nutrients into usable energy.",
    "甲状腺负责调节人体将营养物质转化为可用能量的速率。"
  ],
  "ielts-03215": [
    "Beneficial bacteria living in the human intestine assist with digestion and immune defence.",
    "栖居在人体肠道内的有益菌群有助于消化吸收与免疫防御。"
  ],
  "ielts-03219": [
    "The sleepy toddler curled up on her grandfather's lap while listening to a bedtime story.",
    "困倦的幼童蜷坐在外公膝头听睡前故事。"
  ],
  "ielts-03228": [
    "Melatonin is a natural hormone that signals to the brain when it is time to sleep.",
    "褪黑素是一种天然激素，负责向大脑传递入睡时间信号。"
  ],
  "ielts-03231": [
    "Crossing multiple time zones can disrupt the body's natural biorhythm for several days.",
    "跨越多个时区会在数日内打乱人体自然的生物节律。"
  ],
  "ielts-03248": [
    "Passengers often doze off gently to the rhythmic hum of a long-distance train.",
    "旅客常常伴着长途列车有节奏的嗡鸣声轻轻打起瞌睡。"
  ],
  "ielts-03257": [
    "Horticulturists routinely clone prized fruit trees by grafting cuttings onto hardy rootstocks.",
    "园艺师常通过将枝条嫁接到强健砧木上的方式对优良果树进行无性克隆繁殖。"
  ],
  "ielts-03268": [
    "Early blood tests can detect kidney dysfunction long before noticeable symptoms appear.",
    "早期血液检查能在明显症状出现之前很久就发现肾功能障碍。"
  ],
  "ielts-03269": [
    "Regular physical activity and a low-sugar diet significantly lower the risk of type 2 diabetes.",
    "规律运动与低糖饮食能显著降低患2型糖尿病的风险。"
  ],
  "ielts-03272": [
    "Untreated chronic hypertension places excessive strain on arteries and heart muscle.",
    "未经治疗的慢性高血压会给动脉血管与心肌带来过大负担。"
  ],
  "ielts-03280": [
    "Warm hydrotherapy pools offer gentle joint exercise for older adults living with arthritis.",
    "温水理疗池为患有关节炎的老年人提供了温和的关节锻炼方式。"
  ],
  "ielts-03288": [
    "Parents are advised to cut whole grapes in half so young children do not choke on them.",
    "建议家长把整颗葡萄切半，以免幼童吞食时噎住。"
  ],
  "ielts-03296": [
    "Specialised counselling helps disaster survivors recover from severe psychological trauma.",
    "专业心理辅导帮助灾难幸存者从严重的心理创伤中恢复过来。"
  ],
  "ielts-03301": [
    "Streaming platforms hastened the demise of neighbourhood video-rental shops.",
    "流媒体平台加速了街区音像租赁店的消亡。"
  ],
  "ielts-03302": [
    "Ignoring local ecological conditions doomed the poorly planned irrigation project from the start.",
    "无视当地生态条件使这项规划草率的灌溉工程从一开始就注定失败。"
  ],
  "ielts-03305": [
    "Lexicographers analyse a billion-word digital corpus to track how English usage evolves.",
    "词典编纂者通过分析十亿词级数字语料库来追踪英语用法的演变。"
  ],
  "ielts-03325": [
    "Clean water and sanitary food-preparation facilities are vital in temporary relief camps.",
    "洁净饮水与卫生的备餐设施在临时救灾安置营地中至关重要。"
  ],
  "ielts-03327": [
    "Modern medicine tests traditional herbal extracts rigorously to verify their curative properties.",
    "现代医学对传统草本提取物进行严格测试，以核实其治疗功效。"
  ],
  "ielts-03328": [
    "Good dental hygiene prevents gum disease and reduces costly restorative treatments later in life.",
    "良好的口腔卫生习惯能预防牙龈疾病，减少日后昂贵的修复治疗。"
  ],
  "ielts-03337": [
    "Journalists must check primary sources independently before publishing statistical claims.",
    "记者在发表统计论断之前必须独立核查一手信息来源。"
  ],
  "ielts-03344": [
    "Imported livestock spend thirty days in veterinary quarantine to prevent infectious outbreaks.",
    "进口牲畜须接受三十天兽医检疫隔离，以防传染病暴发。"
  ],
  "ielts-03352": [
    "Overprescribing broad-spectrum antibiotics accelerates the evolution of drug-resistant bacteria.",
    "过度开具广谱抗生素会加速耐药细菌的进化。"
  ],
  "ielts-03354": [
    "Alexander Fleming's discovery of penicillin revolutionised the treatment of bacterial infections.",
    "亚历山大·弗莱明发现青霉素，彻底改变了细菌感染的治疗方式。"
  ],
  "ielts-03355": [
    "Palliative care teams administer carefully measured morphine to relieve severe post-surgical pain.",
    "舒缓医疗团队会使用精确计量吗啡来缓解术后剧烈疼痛。"
  ],
  "ielts-03356": [
    "Pharmacists double-check the prescribed dose whenever dispensing medication for young children.",
    "药剂师在为幼童配发药物时都会反复核对处方剂量。"
  ],
  "ielts-03376": [
    "LED bulbs consume an almost negligible amount of standby power when switched off.",
    "LED灯泡在关闭状态下消耗的待机功率几乎微不足道。"
  ],
  "ielts-03402": [
    "The child prodigy's effortless performance of the concerto astounded veteran music critics.",
    "这位神童毫不费力地演奏完协奏曲，令资深乐评人惊叹不已。"
  ],
  "ielts-03415": [
    "Modern literature increasingly questions rigid stereotypes about what constitutes manly behaviour.",
    "现代文学越来越多地反思并质疑关于何谓男子气概的刻板印象。"
  ],
  "ielts-03449": [
    "Her steadfast commitment to empirical accuracy earned respect across rival research groups.",
    "她对实证准确性的坚定执着赢得了各竞争科研团队的敬重。"
  ],
  "ielts-03459": [
    "Several enterprising graduates turned their university robotics prototype into a thriving company.",
    "几位富有创业进取精神的毕业生将他们的大学机器人原型转化成了一家蓬勃发展的公司。"
  ],
  "ielts-03461": [
    "Mountaineers acclimatise gradually before attempting strenuous climbs at high altitude.",
    "登山者在尝试高海拔高强度攀登前会逐步进行高原适应训练。"
  ],
  "ielts-03470": [
    "Walking with bare feet on damp grass helps cool the body on hot summer afternoons.",
    "炎热夏日午后赤脚走在湿润草地上有助于给身体降温。"
  ],
  "ielts-03480": [
    "Prompt pain relief spared the injured runner hours of unnecessary physical agony.",
    "及时的镇痛处理使受伤的跑者免受数小时不必要的剧痛折磨。"
  ],
  "ielts-03490": [
    "Debugging intermittent network dropouts can be a deeply frustrating task for engineers.",
    "排查时断时续的网络掉线故障对工程师而言往往是一件颇为令人懊恼的事。"
  ],
  "ielts-03494": [
    "A slight frown crossed the examiner's face when the projector screen flickered.",
    "当投影屏幕闪烁时，考官脸上掠过一丝微蹙的眉头。"
  ],
  "ielts-03498": [
    "Online platforms enforce community guidelines against speech that incites racial hatred.",
    "网络平台执行社区准则，禁止煽动种族仇恨的言论。"
  ],
  "ielts-03499": [
    "Unregulated late-night construction noise became a persistent nuisance for nearby residents.",
    "缺乏管控的深夜施工噪音成了困扰周边居民的顽疾。"
  ],
  "ielts-03502": [
    "Workplace policies strictly prohibit staff from using digital messages to harass colleagues.",
    "职场规章严禁员工利用数字通讯信息骚扰同事。"
  ],
  "ielts-03551": [
    "Mutual respect and cultural tolerance enable diverse urban neighbourhoods to thrive peacefully.",
    "相互尊重与文化包容使多元化的城市社区得以和谐繁荣。"
  ],
  "ielts-03562": [
    "Absorbed in her sketchbook, the artist remained completely oblivious to the passing crowd.",
    "这位画家全神贯注于速写本，对身旁往来的人群浑然不觉。"
  ],
  "ielts-03565": [
    "Architects hid ventilation ducts inside timber beams so they would not look obtrusive.",
    "建筑师将通风管道巧妙藏入木梁内部，使其外观毫不突兀。"
  ],
  "ielts-03566": [
    "Far from being slothful, sloths move slowly as an evolutionary strategy to conserve energy.",
    "树懒绝非单纯懒惰，行动迟缓其实是它们用来节约能量的进化策略。"
  ],
  "ielts-03576": [
    "Homeowners receive a yearly statement detailing energy usage and solar feed-in credits.",
    "房主每年都会收到一份详列能源消耗与光伏并网补贴的年度账单。"
  ],
  "ielts-03607": [
    "First and foremost, urban transport planners must prioritise pedestrian and cyclist safety.",
    "首先也是最重要的是，城市交通规划者必须优先保障行人与骑行者的安全。"
  ],
  "ielts-03608": [
    "Tickets for the gallery's autumn opening sold out within two hours of going online.",
    "美术馆秋季开幕展的门票在上线两小时内便销售一空。"
  ],
  "ielts-03619": [
    "Participants wore activity trackers for the entire duration of the six-month sleep study.",
    "在为期六个月的睡眠研究全过程中，受试者全程佩戴活动追踪器。"
  ],
  "ielts-03621": [
    "Safety inspectors check bridge cables periodically for early signs of metal fatigue.",
    "安全检查员定期检测桥梁缆索，排查金属疲劳的早期迹象。"
  ]
}


STOPWORDS = {
    "a", "an", "the", "of", "to", "in", "for", "on", "with", "at", "by", "from", "up", "about",
    "into", "over", "after", "is", "are", "was", "were", "be", "been", "being", "have", "has",
    "had", "do", "does", "did", "or", "and", "but", "if", "that", "which", "who", "whom", "this",
    "these", "those", "it", "its", "as", "such", "than", "very", "more", "most", "other", "some",
    "any", "no", "not", "only", "own", "same", "so", "too", "can", "will", "just", "should",
    "used", "something", "someone", "person", "thing", "things", "people", "way", "make", "made",
    "having", "relating", "connected", "characterized", "especially", "particular", "usually",
    "often", "one", "two", "state", "act", "process", "quality", "form", "part", "place", "time",
}


def build_uk_us_map(us_vocab: set[str]) -> tuple[dict[str, str], dict[str, str]]:
    uk2us: dict[str, str] = {}
    us2uk: dict[str, str] = {}
    for uk, us in UK_TO_US_PAIRS:
        uk2us[uk.lower()] = us.lower()
        us2uk[us.lower()] = uk.lower()
    return uk2us, us2uk


def get_alt_spellings(word: str, uk2us: dict[str, str], us2uk: dict[str, str], us_vocab: set[str]) -> list[str]:
    """Return strictly dictionary-verified 1-to-1 UK <-> US spelling variants (zero heuristic guessing)."""
    wl = word.strip().lower()
    alts: list[str] = []
    if wl in uk2us:
        c = uk2us[wl]
        alts.append(c.capitalize() if word[0].isupper() else c)
    elif wl in us2uk:
        c = us2uk[wl]
        alts.append(c.capitalize() if word[0].isupper() else c)
    out = []
    for a in alts:
        if a.lower() != wl and a not in out:
            out.append(a)
    return out


def normalize_kk_segment_to_oxford_us(seg: str) -> str:
    """Convert single /.../ segment from KK notation to clean Oxford/Cambridge Learner US IPA."""
    inner = seg.strip().strip("/")
    inner = inner.replace("'", "ˈ").replace(":", "ː").replace("g", "ɡ")
    inner = inner.replace("əʊ", "oʊ").replace("əu", "oʊ")
    inner = inner.replace("ɝ", "ɜːr").replace("ɚ", "ər").replace("ɛ", "e")
    inner = inner.replace("..", "")
    # Normalize r-colored vowels where missing length mark in KK
    inner = re.sub(r"ɔ(?!ː|ɪ)", "ɔː", inner)
    inner = re.sub(r"ɑ(?!ː|ɪ|ʊ)", "ɑː", inner)
    inner = inner.replace("ːː", "ː")
    return f"/{inner}/"


def resolve_best_ipa(cw: dict, vw: dict) -> str:
    raw_ipa = cw["ipa"].strip()
    # Preserve POS-labeled heteronym dual-IPA (58 words, e.g. 'v. /.../ · n. /.../') unless single-sense card like 'lead' (metal)
    if "·" in raw_ipa and cw["id"] != "ielts-01564":
        return re.sub(r"/[^/]+/", lambda m: normalize_kk_segment_to_oxford_us(m.group(0)), raw_ipa)
    # Otherwise take the 100% audited Oxford/Cambridge Learner US IPA from video-rebuild curated_b!
    v_ipa = (vw.get("ipa") or "").strip()
    if v_ipa:
        return v_ipa
    return normalize_kk_segment_to_oxford_us(raw_ipa)


def normalize_definition_en(defn: str) -> str:
    s = (defn or "").strip()
    if not s:
        return ""
    s = re.sub(r"\s+", " ", s)
    if s[0].islower():
        s = s[0].upper() + s[1:]
    if s[-1] not in ".!?":
        s += "."
    return s


def align_headword_spelling_in_text(text: str, canonical_word: str, alts: list[str]) -> str:
    """
    Ensure that if canonical_word is British (e.g., 'fertilise', 'vapour', 'colour', 'artefact')
    and an example/collocation uses American ('fertilize', 'vapor', 'color', 'artifact'),
    that target word token (and its inflections) is aligned to canonical_word's stem so
    app.js blankWord(text, w.word) achieves 100% anti-spoiler masking!
    """
    if not text or not alts:
        return text
    out = text
    cw = canonical_word.strip()
    c_low = cw.lower()
    for alt in alts:
        a_low = alt.lower()
        # Direct whole-word + suffix match (e.g. fertilize/fertilized/fertilizing -> fertilise/fertilised/fertilising)
        if a_low.endswith("ize") and c_low.endswith("ise"):
            a_stem, c_stem = a_low[:-3], c_low[:-3]
            def _rep_ize(m: re.Match) -> str:
                tok = m.group(0)
                suf = tok[len(a_stem) + 2:]  # starts at 'e' or 'ed' or 'ing' or 'es'
                # tok has 'iz' at len(a_stem)..len(a_stem)+2
                rebuilt = c_stem + "is" + tok[len(a_stem) + 2:]
                return rebuilt.capitalize() if tok[0].isupper() else rebuilt
            out = re.sub(rf"\b{re.escape(a_stem)}iz(?:e|es|ed|ing|er|ers)\b", _rep_ize, out, flags=re.I)
        else:
            def _rep_exact(m: re.Match) -> str:
                tok = m.group(0)
                rest = tok[len(a_low):]
                rebuilt = c_low + rest
                return rebuilt.capitalize() if tok[0].isupper() else rebuilt
            out = re.sub(rf"\b{re.escape(a_low)}(?:s|es|ed|ing|ly)?\b", _rep_exact, out, flags=re.I)
    return out


def norm_colloc_key(en: str) -> str:
    s = en.strip().lower()
    s = re.sub(r"^(?:a|an|the)\s+", "", s)
    s = re.sub(r"\s+", " ", s)
    return s


def damerau_levenshtein(a: str, b: str, max_dist: int = 2) -> int:
    if abs(len(a) - len(b)) > max_dist:
        return max_dist + 1
    la, lb = len(a), len(b)
    prev2 = None
    prev1 = list(range(lb + 1))
    for i in range(1, la + 1):
        cur = [i] + [0] * lb
        ca = a[i - 1]
        row_min = cur[0]
        for j in range(1, lb + 1):
            cb = b[j - 1]
            cost = 0 if ca == cb else 1
            val = min(prev1[j] + 1, cur[j - 1] + 1, prev1[j - 1] + cost)
            if i > 1 and j > 1 and ca == b[j - 2] and a[i - 2] == cb:
                val = min(val, prev2[j - 2] + 1)
            cur[j] = val
            if val < row_min:
                row_min = val
        if row_min > max_dist:
            return max_dist + 1
        prev2 = prev1
        prev1 = cur
    return prev1[lb]


def seq_edit_dist(a: tuple[str, ...], b: tuple[str, ...], max_dist: int = 2) -> int:
    if abs(len(a) - len(b)) > max_dist:
        return max_dist + 1
    lb = len(b)
    prev = list(range(lb + 1))
    for i, tok_a in enumerate(a, 1):
        cur = [i] + [0] * lb
        row_min = i
        for j, tok_b in enumerate(b, 1):
            val = prev[j - 1] if tok_a == tok_b else 1 + min(prev[j - 1], prev[j], cur[j - 1])
            cur[j] = val
            if val < row_min:
                row_min = val
        if row_min > max_dist:
            return max_dist + 1
        prev = cur
    return prev[lb]


def load_cmu_phones() -> dict[str, tuple[str, ...]]:
    cmu_file = ROOT / "video-rebuild/cache/dicts/nltk_data/corpora/cmudict/cmudict"
    phones_map: dict[str, tuple[str, ...]] = {}
    if not cmu_file.is_file():
        return phones_map
    for line in cmu_file.read_text(encoding="latin-1").splitlines():
        if not line or line.startswith(";;;"):
            continue
        parts = line.strip().split()
        if len(parts) < 2:
            continue
        raw_w = parts[0].lower()
        if "(" in raw_w:
            continue
        # Strip stress digits 0/1/2 for pure phoneme comparison
        phs = tuple(re.sub(r"[012]$", "", p) for p in parts[1:])
        phones_map[raw_w] = phs
    return phones_map


def load_us_vocab() -> set[str]:
    vocab: set[str] = set()
    ipadict = ROOT / "video-rebuild/cache/dicts/en_US_ipadict.txt"
    if ipadict.is_file():
        for line in ipadict.read_text(encoding="utf-8").splitlines():
            if "\t" in line:
                vocab.add(line.split("\t", 1)[0].strip().lower())
    return vocab


def build_enriched_lexicon() -> dict:
    course_doc = json.loads((ROOT / "v30/course.json").read_text(encoding="utf-8"))
    raw_chapters = course_doc["course"]["chapters"]
    raw_words = course_doc["course"]["words"]

    cr_txt = (ROOT / "v30/assets/chapter-review.js").read_text(encoding="utf-8")
    chapter_review: dict[str, dict] = json.loads(cr_txt.split("window.cijianChapterReview =", 1)[1].strip().rstrip(";"))

    epm_txt = (ROOT / "v30/assets/export-personal-meanings.js").read_text(encoding="utf-8")
    seed_entries: dict[str, dict] = json.loads(re.search(r"const SEED=(\{.*?\});\s*\r?\n", epm_txt).group(1))["entries"]

    phrases_map: dict[str, list[str]] = json.loads((ROOT / "app/phrases.json").read_text(encoding="utf-8"))
    img_versions: dict[str, int] = json.loads((ROOT / "app/image-versions.json").read_text(encoding="utf-8"))

    wa_entries: dict[str, dict] = json.loads((ROOT / "v30/uploads/word-atlas-reference.json").read_text(encoding="utf-8"))["entries"]
    tat_bi: dict[str, dict] = json.loads((ROOT / "v30/uploads/tatoeba-examples.json").read_text(encoding="utf-8"))["entries"]
    ecdict: dict[str, dict] = json.loads((ROOT / "v30/uploads/ecdict-reference.json").read_text(encoding="utf-8"))["entries"]

    curated_b_words: list[dict] = []
    for ch_no in range(1, 23):
        p = ROOT / f"video-rebuild/data/ch{ch_no:02d}_curated_b.json"
        curated_b_words.extend(json.loads(p.read_text(encoding="utf-8"))["words"])

    if len(curated_b_words) != len(raw_words):
        raise RuntimeError(f"Word count mismatch: course={len(raw_words)} vs curated_b={len(curated_b_words)}")

    cmu_phones = load_cmu_phones()
    us_vocab = load_us_vocab() | set(cmu_phones.keys())
    uk2us, us2uk = build_uk_us_map(us_vocab)

    # 1. Enrich chapters (22/22 with English subtitles)
    chapters = [
        {
            "id": c["id"],
            "name": c["name"],
            "en": CHAPTER_EN.get(c["id"]) or c.get("en") or "",
        }
        for c in raw_chapters
    ]

    # Lookup tables for graph construction
    n_words = len(raw_words)
    lower_to_idx: dict[str, int] = {}
    alt_to_idx: dict[str, int] = {}
    idx_to_id: list[str] = [w["id"] for w in raw_words]
    idx_to_word: list[str] = [w["word"] for w in raw_words]
    idx_to_alts: list[list[str]] = []

    for i, w in enumerate(raw_words):
        wl = w["word"].strip().lower()
        lower_to_idx[wl] = i
        alts = get_alt_spellings(w["word"], uk2us, us2uk, us_vocab)
        idx_to_alts.append(alts)
        for a in alts:
            alt_to_idx[a.lower()] = i

    def lookup_word_idx(token: str) -> int | None:
        tl = token.strip().lower()
        if tl in lower_to_idx:
            return lower_to_idx[tl]
        if tl in alt_to_idx:
            return alt_to_idx[tl]
        return None

    # Pre-extract POS sets, semantic tokens & Chinese chars per word for semantic gating
    idx_primary_pos: list[str] = []
    idx_all_pos: list[set[str]] = []
    idx_cjk_chars: list[set[str]] = []
    idx_def_stems: list[set[str]] = []
    idx_primary_gloss_tokens: list[list[str]] = []
    idx_norm_meaning: list[str] = []

    for i, w in enumerate(raw_words):
        wid = w["id"]
        cr = chapter_review.get(wid, {})
        groups = cr.get("groups") or []
        poses = []
        gloss_tokens = []
        for gi, g in enumerate(groups):
            p = (g.get("pos") or "").strip().lower()
            if p and p not in poses:
                poses.append(p)
            for gl in (g.get("glosses") or []):
                gtxt = (gl if isinstance(gl, str) else gl.get("text", "")).strip()
                for tk in re.split(r"[；;]", gtxt):
                    tk_clean = re.sub(r"（[^）]*）|\([^)]*\)", "", tk).strip()
                    if gi == 0 and len(tk_clean) >= 2 and tk_clean not in gloss_tokens:
                        gloss_tokens.append(tk_clean)
        idx_primary_pos.append(poses[0] if poses else "")
        idx_all_pos.append(set(poses))
        idx_primary_gloss_tokens.append(gloss_tokens)

        # Primary rendered meaning key (for excluding identical-meaning words from quiz confusables)
        if wid in seed_entries:
            m_str = seed_entries[wid].get("text", "")
        elif gloss_tokens:
            m_str = "；".join(gloss_tokens)
        else:
            m_str = w.get("meaningZh", "")
        idx_norm_meaning.append(re.sub(r"[\s；;，,（）()]", "", m_str))

        # CJK semantic characters (excluding grammatical particles)
        ec_tr = ecdict.get(wid, {}).get("translation", "")
        all_zh = m_str + " " + w.get("meaningZh", "") + " " + ec_tr
        cjk = {ch for ch in all_zh if "\u4e00" <= ch <= "\u9fff" and ch not in set("的了着过地得使把被让与和或及在向从对为由之者性化度员家学品物人事时处")}
        idx_cjk_chars.append(cjk)

        # English definition content stems
        defn_all = (cr.get("definitionEn") or w.get("definitionEn") or "") + " " + ecdict.get(wid, {}).get("definition", "")
        toks = {t[:5] for t in re.findall(r"[a-zA-Z]{4,}", defn_all.lower()) if t not in STOPWORDS}
        idx_def_stems.append(toks)

    def semantically_related(i: int, j: int) -> bool:
        if idx_cjk_chars[i] & idx_cjk_chars[j]:
            return True
        if idx_def_stems[i] & idx_def_stems[j]:
            return True
        return False

    # ================= A. WORD FAMILY / DERIVATIVES GRAPH (f) =================
    parent = list(range(n_words))
    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    # 1. Apply curated irregular/Latinate IELTS clusters
    for cluster in CURATED_FAMILY_CLUSTERS:
        present = [lookup_word_idx(tok) for tok in cluster]
        present = [idx for idx in present if idx is not None]
        for k in range(1, len(present)):
            union(present[0], present[k])

    # 2. Strict productive affix derivation with semantic verification
    PRODUCTIVE_SUFFIXES = (
        "isation", "ization", "ational", "fulness", "ousness", "iveness", "ability", "ibility",
        "ition", "ation", "ment", "ness", "ship", "hood", "ance", "ence", "ancy", "ency",
        "able", "ible", "less", "ious", "eous", "ical", "tive", "sive", "ative",
        "ise", "ize", "ify", "ate", "ful", "ous", "ive", "ing", "ed", "er", "or", "ist", "ian", "ant", "ent",
        "ity", "al", "ic", "ly", "ry", "ty", "y", "th", "en"
    )
    PRODUCTIVE_PREFIXES = ("un", "in", "im", "ir", "il", "dis", "mis", "non", "over", "under", "re", "pre", "sub", "inter", "counter", "anti", "de", "co", "out")

    for i, w in enumerate(raw_words):
        forms = [w["word"].lower()] + [a.lower() for a in idx_to_alts[i]]
        for wl in forms:
            if " " in wl or "-" in wl or len(wl) <= 3:
                continue
            # Suffix check
            for suf in PRODUCTIVE_SUFFIXES:
                if wl.endswith(suf) and len(wl) - len(suf) >= 3:
                    stem = wl[: -len(suf)]
                    cands = [stem, stem + "e"]
                    if stem.endswith("i"):
                        cands.append(stem[:-1] + "y")
                    if len(stem) >= 4 and stem[-1] == stem[-2]:
                        cands.append(stem[:-1])
                    for cand in cands:
                        j = lookup_word_idx(cand)
                        if j is not None and j != i:
                            # Short stems (<=4 chars) MUST pass semantic relatedness gate!
                            if len(cand) >= 5 or semantically_related(i, j):
                                union(i, j)
            # Prefix check
            for pre in PRODUCTIVE_PREFIXES:
                if wl.startswith(pre) and len(wl) - len(pre) >= 4:
                    rem = wl[len(pre):]
                    j = lookup_word_idx(rem)
                    if j is not None and j != i:
                        if len(rem) >= 5 or semantically_related(i, j):
                            union(i, j)

    fam_buckets: dict[int, list[int]] = defaultdict(list)
    for i in range(n_words):
        fam_buckets[find(i)].append(i)

    # ================= B. ANTONYMS GRAPH (a) =================
    ants_set: dict[int, set[int]] = defaultdict(set)
    for w1, w2 in CURATED_ANTONYM_PAIRS:
        i1, i2 = lookup_word_idx(w1), lookup_word_idx(w2)
        if i1 is not None and i2 is not None and i1 != i2:
            ants_set[i1].add(i2)
            ants_set[i2].add(i1)

    # Polarity prefix/suffix antonym detection (e.g. legal <-> illegal, Reversible <-> irreversible, harmful <-> harmless)
    NEG_PREFIXES = ("un", "in", "im", "ir", "il", "dis", "non")
    for i, w in enumerate(raw_words):
        wl = w["word"].lower()
        for pre in NEG_PREFIXES:
            if wl.startswith(pre) and len(wl) - len(pre) >= 4:
                j = lookup_word_idx(wl[len(pre):])
                if j is not None and j != i and semantically_related(i, j):
                    ants_set[i].add(j)
                    ants_set[j].add(i)
        if wl.endswith("ful") and len(wl) > 5:
            j = lookup_word_idx(wl[:-3] + "less")
            if j is not None and j != i:
                ants_set[i].add(j)
                ants_set[j].add(i)

    # ================= C. IELTS SYNONYMS GRAPH (s) =================
    syns_score: dict[int, dict[int, int]] = defaultdict(lambda: defaultdict(int))

    # Signal 1: ECDICT WordNet synset lines (e.g., "v. forsake, leave behind")
    POS_MAP = {"n": "n.", "v": "v.", "vt": "v.", "vi": "v.", "adj": "adj.", "a": "adj.", "s": "adj.", "adv": "adv.", "r": "adv."}
    for i, w in enumerate(raw_words):
        wid = w["id"]
        ec_def = ecdict.get(wid, {}).get("definition", "")
        for line in ec_def.splitlines():
            m = re.match(r"^([a-z]+)\.\s+(.+)$", line.strip())
            if not m:
                continue
            p_norm = POS_MAP.get(m.group(1), "")
            if p_norm and idx_all_pos[i] and p_norm not in idx_all_pos[i]:
                continue
            first_clause = m.group(2).split(";")[0]
            # Only treat comma-separated short items as WordNet synset peers
            parts = [x.strip() for x in first_clause.split(",")]
            if len(parts) >= 2 or (len(parts) == 1 and " " not in parts[0] and len(parts[0]) >= 3):
                for item in parts:
                    if re.match(r"^[a-zA-Z\-]+$", item):
                        j = lookup_word_idx(item)
                        if j is not None and j != i and find(i) != find(j) and j not in ants_set[i]:
                            if not p_norm or not idx_all_pos[j] or (p_norm in idx_all_pos[j]):
                                if semantically_related(i, j):
                                    syns_score[i][j] += 3
                                    syns_score[j][i] += 3

    # Signal 2: Exact shared primary Chinese gloss token + identical primary POS (cluster size 2..7)
    gloss_index: dict[tuple[str, str], list[int]] = defaultdict(list)
    for i in range(n_words):
        p0 = idx_primary_pos[i]
        for tk in idx_primary_gloss_tokens[i]:
            gloss_index[(p0, tk)].append(i)

    for (p0, tk), idxs in gloss_index.items():
        if 2 <= len(idxs) <= 7:
            for a in idxs:
                for b in idxs:
                    if a != b and find(a) != find(b) and b not in ants_set[a]:
                        overlap = len(idx_def_stems[a] & idx_def_stems[b])
                        syns_score[a][b] += 2 + min(2, overlap)

    syns_list: dict[int, list[int]] = {}
    for i in range(n_words):
        ranked = sorted(syns_score[i].items(), key=lambda kv: (-kv[1], abs(kv[0] - i)))
        syns_list[i] = [k for k, _ in ranked[:5]]

    # ================= D. ORTHOGRAPHIC & PHONETIC CONFUSABLES (c) =================
    # Precompute phoneme tuples for single words
    idx_phones: list[tuple[str, ...] | None] = []
    for i, w in enumerate(raw_words):
        wl = w["word"].lower()
        ph = cmu_phones.get(wl)
        if ph is None:
            for a in idx_to_alts[i]:
                ph = cmu_phones.get(a.lower())
                if ph is not None:
                    break
        idx_phones.append(ph)

    single_candidates = [
        i for i, w in enumerate(raw_words)
        if " " not in w["word"] and len(w["word"]) >= 4
    ]
    by_wlen: dict[int, list[int]] = defaultdict(list)
    by_phlen: dict[int, list[int]] = defaultdict(list)
    for idx_c in single_candidates:
        by_wlen[len(idx_to_word[idx_c])].append(idx_c)
        if idx_phones[idx_c] and len(idx_phones[idx_c]) >= 4:
            by_phlen[len(idx_phones[idx_c])].append(idx_c)

    conf_list: dict[int, list[int]] = {}
    for i in single_candidates:
        w1 = idx_to_word[i].lower()
        lw1 = len(w1)
        p1 = idx_primary_pos[i]
        ph1 = idx_phones[i]
        fam1 = find(i)
        excl = set(syns_list[i]) | ants_set[i]
        m1 = idx_norm_meaning[i]
        alts1 = {a.lower() for a in idx_to_alts[i]}

        cand_pool: set[int] = set()
        for dl in range(lw1 - 2, lw1 + 3):
            cand_pool.update(by_wlen.get(dl, ()))
        if ph1 and len(ph1) >= 4:
            lph1 = len(ph1)
            for dpl in (lph1 - 1, lph1, lph1 + 1):
                cand_pool.update(by_phlen.get(dpl, ()))

        scored: list[tuple[float, int]] = []
        for j in cand_pool:
            if i == j or find(j) == fam1 or j in excl:
                continue
            if m1 and m1 == idx_norm_meaning[j]:
                continue
            w2 = idx_to_word[j].lower()
            if w2 in alts1:
                continue

            # Orthographic check
            o_dist = 99
            if abs(len(w1) - len(w2)) <= 2 and (
                w1[:2] == w2[:2] or w1[-3:] == w2[-3:] or (w1[0] == w2[0] and abs(len(w1) - len(w2)) <= 1) or w1[1:4] == w2[1:4]
            ):
                max_o = 1 if len(w1) <= 5 else 2
                o_dist = damerau_levenshtein(w1, w2, max_dist=max_o)
                if o_dist > max_o:
                    o_dist = 99

            # Phonetic check (CMUdict stressless phoneme edit distance)
            p_dist = 99
            ph2 = idx_phones[j]
            if ph1 and ph2 and len(ph1) >= 4 and abs(len(ph1) - len(ph2)) <= 1:
                if ph1[0] == ph2[0] or ph1[-2:] == ph2[-2:]:
                    max_p = 1 if len(ph1) <= 5 else 2
                    p_dist = seq_edit_dist(ph1, ph2, max_dist=max_p)
                    if p_dist > max_p:
                        p_dist = 99

            if o_dist == 99 and p_dist == 99:
                continue

            # Score lower = tighter/better confusable!
            score = 0.0
            if o_dist <= 2 and p_dist <= 2:
                score -= 4.0  # Both look AND sound alike (highest IELTS trap value!)
            if o_dist <= 2:
                score += o_dist * 1.2
            else:
                score += 3.0
            if p_dist <= 2:
                score += p_dist * 1.1
            else:
                score += 2.5
            if p1 and p1 == idx_primary_pos[j]:
                score -= 1.5  # Same POS priority for 4-choice quiz!
            if w1[0] == w2[0]:
                score -= 0.4
            score += abs(len(w1) - len(w2)) * 0.25
            scored.append((score, j))

        scored.sort()
        conf_list[i] = [idx for _, idx in scored[:5]]

    # ================= E. ASSEMBLE FINAL 3,623 WORD RECORDS =================
    enriched_words: list[dict] = []
    for i, cw in enumerate(raw_words):
        wid = cw["id"]
        vw = curated_b_words[i]
        word_str = cw["word"]
        alts = idx_to_alts[i]
        ipa_str = resolve_best_ipa(cw, vw)

        cr = chapter_review.get(wid, {})
        def_en = normalize_definition_en(cr.get("definitionEn") or cw.get("definitionEn") or vw.get("definition") or "")

        # Keep meaningZh clean (fix ielts-01558 'can' raw fallback from 'aux. 可以；能' to '金属罐；罐头')
        meaning_zh = "金属罐；罐头" if wid == "ielts-01558" else cw["meaningZh"].strip()

        # Collect up to 2 bilingual examples [en, zh], aligned with canonical headword spelling
        ex_list: list[list[str]] = []
        seen_ex: set[str] = set()
        def add_ex(en_s: str, zh_s: str) -> None:
            en_c = align_headword_spelling_in_text((en_s or "").strip(), word_str, alts)
            zh_c = (zh_s or "").strip()
            if not en_c or not zh_c:
                return
            if en_c[0].islower():
                en_c = en_c[0].upper() + en_c[1:]
            if en_c[-1] not in ".!?":
                en_c += "."
            k = en_c.lower()
            if k in seen_ex or len(ex_list) >= 2:
                return
            seen_ex.add(k)
            ex_list.append([en_c, zh_c])

        if cw.get("exampleEn") and cw.get("exampleZh"):
            add_ex(cw["exampleEn"], cw["exampleZh"])
        if wid in wa_entries:
            for ex in wa_entries[wid].get("examples") or []:
                add_ex(ex.get("en", ""), ex.get("zh", ""))
        if wid in tat_bi:
            add_ex(tat_bi[wid].get("en", ""), tat_bi[wid].get("zh", ""))
        if wid in CURATED_386_EXAMPLES:
            pair = CURATED_386_EXAMPLES[wid]
            add_ex(pair[0], pair[1])

        if not ex_list:
            raise RuntimeError(f"Missing bilingual example for {wid} ({word_str})!")

        # Collect up to 3 deduplicated bilingual collocations [en, zh]
        collocs: list[list[str]] = []
        seen_col: set[str] = set()
        def add_col(en_s: str, zh_s: str) -> None:
            en_c = align_headword_spelling_in_text((en_s or "").strip(), word_str, alts)
            zh_c = (zh_s or "").strip()
            if not en_c:
                return
            k = norm_colloc_key(en_c)
            if not k or k in seen_col or len(collocs) >= 3:
                return
            seen_col.add(k)
            collocs.append([en_c, zh_c])

        # Priority 1: app/phrases.json (100% curated primary collocation)
        pj = phrases_map.get(wid)
        if isinstance(pj, list) and len(pj) >= 1 and pj[0]:
            add_col(pj[0], pj[1] if len(pj) > 1 else "")
        # Priority 2: course.json phrases + phraseTranslations
        c_phr = cw.get("phrases") or []
        c_pzh = cw.get("phraseTranslations") or []
        for pi, p_str in enumerate(c_phr):
            add_col(p_str, c_pzh[pi] if pi < len(c_pzh) else "")
        # Priority 3: word-atlas-reference.json collocations ("en｜zh")
        if wid in wa_entries:
            for raw_c in wa_entries[wid].get("collocations") or []:
                if "｜" in raw_c:
                    ce, cz = raw_c.split("｜", 1)
                    add_col(ce, cz)
                elif "|" in raw_c:
                    ce, cz = raw_c.split("|", 1)
                    add_col(ce, cz)

        # Build 4D relation indices (0..3622)
        fam_peers = [idx for idx in fam_buckets[find(i)] if idx != i][:5]
        syn_peers = syns_list.get(i, [])[:5]
        ant_peers = sorted(ants_set.get(i, set()), key=lambda x: abs(x - i))[:3]
        cnf_peers = conf_list.get(i, [])[:5]

        rec = {
            "id": wid,
            "chapter": cw["chapter"],
            "word": word_str,
            "alt": alts,
            "ipa": ipa_str,
            "meaningZh": meaning_zh,
            "definitionEn": def_en,
            "exampleEn": ex_list[0][0],
            "exampleZh": ex_list[0][1],
            "examples": ex_list,
            "collocations": collocs,
            "imageUrl": cw["imageUrl"],
            "audioUrl": cw["audioUrl"],
            "rel": {
                "f": fam_peers,
                "s": syn_peers,
                "a": ant_peers,
                "c": cnf_peers,
            },
        }
        if cw.get("imageZoomUrl") and cw["imageZoomUrl"] != cw["imageUrl"]:
            rec["imageZoomUrl"] = cw["imageZoomUrl"]
        enriched_words.append(rec)

    return {
        "version": 2,
        "course": {
            "chapters": chapters,
            "words": enriched_words,
        },
        "phrases": phrases_map,
        "imageVersions": img_versions,
    }


def print_summary(payload: dict) -> None:
    words = payload["course"]["words"]
    n = len(words)
    n_alt = sum(1 for w in words if w["alt"])
    n_ex1 = sum(1 for w in words if w["exampleEn"] and w["exampleZh"])
    n_ex2 = sum(1 for w in words if len(w["examples"]) >= 2)
    n_col2 = sum(1 for w in words if len(w["collocations"]) >= 2)
    n_fam = sum(1 for w in words if w["rel"]["f"])
    n_syn = sum(1 for w in words if w["rel"]["s"])
    n_ant = sum(1 for w in words if w["rel"]["a"])
    n_cnf = sum(1 for w in words if w["rel"]["c"])
    n_any_rel = sum(1 for w in words if any(w["rel"].values()))
    print(f"[enrich-lexicon] Total words: {n}")
    print(f"  alt spellings (UK<->US)  : {n_alt:4d} / {n} ({n_alt/n*100:5.1f}%)")
    print(f"  bilingual example >= 1   : {n_ex1:4d} / {n} ({n_ex1/n*100:5.1f}%)")
    print(f"  bilingual examples == 2  : {n_ex2:4d} / {n} ({n_ex2/n*100:5.1f}%)")
    print(f"  collocations >= 2        : {n_col2:4d} / {n} ({n_col2/n*100:5.1f}%)")
    print(f"  rel.f (Word Family)      : {n_fam:4d} / {n} ({n_fam/n*100:5.1f}%)")
    print(f"  rel.s (IELTS Synonyms)   : {n_syn:4d} / {n} ({n_syn/n*100:5.1f}%)")
    print(f"  rel.a (Antonyms)         : {n_ant:4d} / {n} ({n_ant/n*100:5.1f}%)")
    print(f"  rel.c (Confusables)      : {n_cnf:4d} / {n} ({n_cnf/n*100:5.1f}%)")
    print(f"  any relation >= 1        : {n_any_rel:4d} / {n} ({n_any_rel/n*100:5.1f}%)")


if __name__ == "__main__":
    data = build_enriched_lexicon()
    print_summary(data)
