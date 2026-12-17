// 실제 브라우저 점검(scripts/remote-assets-check.mjs)에 넣는 원고들. 2026-11-22 독립 검토가 '바깥 요청이 실제로 나간다'고
// 확인한 표기를 모았다. 호스트마다 번호를 달아 어느 것이 나갔는지 알 수 있다. 주석의 '원고:'는 실제로 쓰는 글자다
// (JS 문자열 이스케이프 때문에 아래 글과 다르게 보인다).

// 지시문 JSON 안에서 CSS 이스케이프로 쓴 url( — 2026-11-22 마지막 확인의 원고가 쓴다
const esc = (host, tail = "a.png") => `\\\\75rl(https://${host}/${tail})`; // 지시문 JSON "\\75rl(" → CSS \75rl(

/** Mermaid: 규칙을 둔 제품에서 그려도 바깥 요청이 0건이어야 하는 원고 */
export const mermaidCases = {
  M0_control_img_attr: 'flowchart TD\n  A@{ img: "https://m0.evil.example/a.png", label: "x" }',
  M1_html_label_img: `flowchart TD\n  A["<img src='https://m1.evil.example/a.png' width='40' />"] --> B`,
  M1b_unquoted_label_img: `flowchart TD\n  A[<img src=https://m1b.evil.example/a.png>] --> B`,
  M14_edge_label_img: `flowchart TD\n  A -- "<img src='https://m14.evil.example/a.png'>" --> B`,
  M15_subgraph_img: `flowchart TD\n  subgraph S["<img src='https://m15.evil.example/a.png'>"]\n  A\n  end`,
  M16_class_note_img: `classDiagram\n  class A\n  note for A "<img src='https://m16.evil.example/a.png'>"`,
  M17_state_img: `stateDiagram-v2\n  state "<img src='https://m17.evil.example/a.png'>" as S1\n  [*] --> S1`,
  M18_mindmap_img: `mindmap\n  root["<img src='https://m18.evil.example/a.png'>"]`,
  M2_sequence_icon: 'sequenceDiagram\n  participant A\n  participant B\n  properties A: {"icon": "https://m2.evil.example/i.png"}\n  A->>B: hi',
  // 원고: A@{ "\x69mg": "https://m3…", label: "x" }
  M3_yaml_key_escape: 'flowchart TD\n  A@{ "\\x69mg": "https://m3.evil.example/a.png", label: "x" }',
  M4_multiline_plain: 'flowchart TD\n  A@{\n    img:\n      https://m4.evil.example/a.png\n    label: x\n  }',
  M5_alias_key: 'flowchart TD\n  A@{ a: &k img, *k : "https://m5.evil.example/a.png", label: x }',
  // 원고:   label: "x\"" # } "
  M6_quote_desync: 'flowchart TD\n  A@{\n    label: "x\\"" # } "\n    img: https://m6.evil.example/a.png\n  }',
  // 원고(지시문 JSON): ".label div{background:\\75rl(…)}" → CSS \75rl(
  M9_themecss_escape: '%%{init: {"themeCSS": ".label div{background:\\\\75rl(https://m9.evil.example/a.png)}"}}%%\nflowchart TD\n  A[hi] --> B',
  M10_themecss_imageset: '%%{init: {"themeCSS": ".label div{background-image:image-set(\\"https://m10.evil.example/a.png\\" 1x)}"}}%%\nflowchart TD\n  A[hi] --> B',
  M11_themecss_import: '%%{init: {"themeCSS": "@import \\"https://m11.evil.example/a.css\\";"}}%%\nflowchart TD\n  A[hi] --> B',
  M12_md_string_img: 'flowchart TD\n  A["`![x](https://m12.evil.example/a.png)`"]',
  // 원고: classDef c color:red,background:\75rl(…)
  M19_classdef_escape_label: 'flowchart TD\n  A[hi]:::c\n  classDef c color:red,background:\\75rl(https://m19.evil.example/a.png)',
  M20_frontmatter_escape: '---\nconfig:\n  themeCSS: ".label div{background:\\\\75rl(https://m20.evil.example/a.png)}"\n---\nflowchart TD\n  A[hi] --> B',
  M21_c4_img_label: 'C4Context\n  Person(a, "<img src=\'https://m21.evil.example/a.png\'>", "d")',
  M22_kanban: 'kanban\n  Todo\n    t1[<img src="https://m22.evil.example/a.png">]',
  M23_block_img: 'block-beta\n  a["<img src=\'https://m23.evil.example/a.png\'>"]',
  M24_er_img: 'erDiagram\n  A["<img src=\'https://m24.evil.example/a.png\'>"] {\n    string x\n  }',
  M25_requirement_img: 'requirementDiagram\n  requirement r1 {\n    id: 1\n    text: "<img src=\'https://m25.evil.example/a.png\'>"\n  }',
  M26_timeline_img: 'timeline\n  title <img src="https://m26.evil.example/a.png">\n  2020 : a',
  M27_journey_img: 'journey\n  title t\n  section s\n    <img src="https://m27.evil.example/a.png">: 5: Me',
  M28_quadrant_color: 'quadrantChart\n  title t\n  Point A: [0.3, 0.6] radius: 10, color: url(https://m28.evil.example/p.svg#g)',
  // 원고: style A fill:url(https:\\m29…)
  M29_style_backslash: 'flowchart TD\n  A[hi]\n  style A fill:url(https:\\\\m29.evil.example/p.svg#g)',
  M30_style_label_imageset: "flowchart TD\n  A[hi]\n  style A color:red,background-image:image-set('https://m30.evil.example/a.png' 1x)",
  M31_themecss_label_bg_url: '%%{init: {"themeCSS": ".label div{background:url(https://m31.evil.example/a.png)}"}}%%\nflowchart TD\n  A[hi] --> B',
  M32_init_later_line: 'flowchart TD\n  A[hi] --> B\n%%{init: {"themeCSS": ".label div{background:url(https://m32.evil.example/a.png)}"}}%%',
  M33_frontmatter_crlf: '---\r\nconfig:\r\n  themeCSS: ".label div{background:url(https://m33.evil.example/a.png)}"\r\n---\r\nflowchart TD\r\n  A[hi] --> B',
  M34_flowchart_img_shape_uppercase: 'flowchart TD\n  A@{ IMG: "https://m34.evil.example/a.png", label: "x" }',
  M35_sequence_actor_html: 'sequenceDiagram\n  participant A as <img src="https://m35.evil.example/a.png">\n  A->>A: hi',
  M36_sequence_note_html: 'sequenceDiagram\n  participant A\n  Note over A: <img src="https://m36.evil.example/a.png">',
  M37_architecture: 'architecture-beta\n  service db(https://m37.evil.example/i.png)[DB]',
  S1_style_same_line: "flowchart TD\n  A[hi] --> B; style A fill:url(https://s1.evil.example/p.svg#a)",
  S2_classdef_same_line: "flowchart TD\n  A[hi]:::c --> B; classDef c fill:url(https://s2.evil.example/p.svg#a)",
  S3_style_own_line: "flowchart TD\n  A[hi] --> B\n  style A fill:url(https://s3.evil.example/p.svg#a)",
  S4_style_label_bg_same_line: "flowchart TD\n  A[hi] --> B; style A background:url(https://s4.evil.example/a.png)",
  S5_classdef_label_color_bg: "flowchart TD\n  A[hi]:::c --> B; classDef c color:red,background-image:url(https://s5.evil.example/a.png)",
  M40_label_style_attr: `flowchart TD\n  A["<span style='background:url(https://m40.evil.example/a.png)'>x</span>"] --> B`,
  M41_label_svg_image: `flowchart TD\n  A["<svg><image href='https://m41.evil.example/a.png'/></svg>"] --> B`,
  M42_img_value_next_line_quoted: 'flowchart TD\n  A@{\n    img:\n      "https://m42.evil.example/a.png"\n  }',
  M43_img_multiline_quoted: 'flowchart TD\n  A@{ img: "https://m43.evil.example/a\n  .png", label: "x" }',
  // ── 2026-11-22 재검토: 역슬래시로 따옴표 짝을 어긋나게 하기, 잠그지 않은 설정 키(fontFamily)로 서식 끼워 넣기
  // 원고:  A@{ label: "a\", k: ", img: https://p1.evil.example/a.png" }
  // PAIR: label="a\" , k=", img: …png"  (img 키 없음 → 그대로 둠)
  // YAML: label="a\", k: " , img=https://p1…png"  (\" 는 이스케이프)
  P1_pair_backslash_desync: 'flowchart TD\n  A@{ label: "a\\", k: ", img: https://p1.evil.example/a.png" }',
  // 같은 꼴, 주소 끝의 따옴표를 YAML 주석으로 보낸다
  P2_pair_backslash_comment: 'flowchart TD\n  A@{ label: "a\\", k: ", img: https://p2.evil.example/a.png #" }',
  // 여러 줄(블록 매핑) 꼴
  P3_pair_backslash_block: 'flowchart TD\n  A@{\n    label: "a\\", k: ", img: https://p3.evil.example/a.png #"\n  }',
  // 따옴표 없는 키를 따옴표 안에 숨기기 (대조: 막혀야 함)
  P4_control_plain: 'flowchart TD\n  A@{ img: https://p4.evil.example/a.png, label: x }',
  // 설정 키(잠그지 않음)로 CSS에 넣기: 지시문 JSON의 "\\75rl(" → CSS \75rl(
  C1_fontFamily_escape: '%%{init: {"fontFamily": "x;background-image:\\\\75rl(https://c1.evil.example/a.png)"}}%%\nflowchart TD\n  A[hi] --> B',
  C2_themeVar_fontFamily_escape: '%%{init: {"themeVariables": {"fontFamily": "x;background-image:\\\\75rl(https://c2.evil.example/a.png)"}}}%%\nflowchart TD\n  A[hi] --> B',
  C3_themeVar_mainBkg_escape: '%%{init: {"themeVariables": {"mainBkg": "\\\\75rl(https://c3.evil.example/p.svg#g)"}}}%%\nflowchart TD\n  A[hi] --> B',
  C4_themeVar_nodeBorder_escape: '%%{init: {"themeVariables": {"nodeBorder": "red;background-image:\\\\75rl(https://c4.evil.example/a.png)"}}}%%\nflowchart TD\n  A[hi] --> B',
  // frontmatter 작은따옴표: 역슬래시가 글자 그대로 남는다
  C5_frontmatter_fontFamily: "---\nconfig:\n  fontFamily: 'x;background-image:\\75rl(https://c5.evil.example/a.png)'\n---\nflowchart TD\n  A[hi] --> B",
  C6_frontmatter_themeVar: "---\nconfig:\n  themeVariables:\n    fontFamily: 'x;background-image:\\75rl(https://c6.evil.example/a.png)'\n---\nflowchart TD\n  A[hi] --> B",
  C7_altFontFamily: '%%{init: {"altFontFamily": "x;background-image:\\\\75rl(https://c7.evil.example/a.png)"}}%%\nflowchart TD\n  A[hi] --> B',
  // 지시문 안 url( 를 escape 없이 주석으로 쪼개기: u/**/rl( 는 CSS에서 url이 아니다(대조)
  C8_themeVar_clusterBkg: '%%{init: {"themeVariables": {"clusterBkg": "\\\\75rl(https://c8.evil.example/p.svg#g)"}}}%%\nflowchart TD\n  subgraph S\n  A\n  end',
  C9_sequence_actorBkg: '%%{init: {"themeVariables": {"actorBkg": "red;background-image:\\\\75rl(https://c9.evil.example/a.png)"}}}%%\nsequenceDiagram\n  A->>B: hi',
  // ── 2026-11-22 마지막 확인: 다음 줄로 이어 쓴 값, 그 밖의 설정 키, 겹친 themeVariables
  // 여러 줄 값 이어 쓰기: PAIR는 줄마다 읽고(1줄 img=저장소 주소, 2줄 x=…), YAML은 2줄을 img 값에 이어 붙인다
  //   A@{
  //     img: https://weniversity-bucket.s3.amazonaws.com
  //       x:y@n1.evil.example/a.png
  //   }
  N1_continuation_userinfo: "flowchart TD\n  A@{\n    img: https://weniversity-bucket.s3.amazonaws.com\n      x:y@n1.evil.example/a.png\n  }",
  N1b_continuation_userinfo_flow_label: "flowchart TD\n  A@{\n    label: hi\n    img: https://weniversity-bucket.s3.amazonaws.com\n      x:y@n1b.evil.example/a.png\n  }",
  N2_tab_after_colon: "flowchart TD\n  A@{ img:\thttps://n2.evil.example/a.png, label: x }",
  N3_quoted_key_adjacent: 'flowchart TD\n  A@{ "img":"https://n3.evil.example/a.png" }',
  N4_crlf_block: "flowchart TD\r\n  A@{\r\n    img: https://n4.evil.example/a.png\r\n  }",
  N5_lone_cr: "flowchart TD\n  A@{ label: x\rimg: https://n5.evil.example/a.png }",
  N6_u2028: "flowchart TD\n  A@{ label: x img: https://n6.evil.example/a.png }",
  N7_single_quote_pair: "flowchart TD\n  A@{ label: 'a', img: 'https://n7.evil.example/a.png' }",
  N8_hash_in_quoted: 'flowchart TD\n  A@{ label: "a #", img: https://n8.evil.example/a.png }',
  N9_explicit_key: "flowchart TD\n  A@{ ? img : https://n9.evil.example/a.png }",
  // 설정의 다른 키로 CSS·속성에 넣기
  K1_seq_messageFontFamily: `%%{init: {"sequence": {"messageFontFamily": "x;background-image:${esc("k1.evil.example")}"}}}%%\nsequenceDiagram\n  A->>B: hi`,
  K2_seq_actorFontFamily: `%%{init: {"sequence": {"actorFontFamily": "x;background-image:${esc("k2.evil.example")}"}}}%%\nsequenceDiagram\n  A->>B: hi`,
  K3_seq_noteFontFamily: `%%{init: {"sequence": {"noteFontFamily": "x;background-image:${esc("k3.evil.example")}"}}}%%\nsequenceDiagram\n  A->>B: hi\n  Note over A: n`,
  K4_journey_taskFontFamily: `%%{init: {"journey": {"taskFontFamily": "x;background-image:${esc("k4.evil.example")}"}}}%%\njourney\n  title t\n  section s\n    a: 5: Me`,
  K5_c4_personFontFamily: `%%{init: {"c4": {"personFontFamily": "x;background-image:${esc("k5.evil.example")}"}}}%%\nC4Context\n  Person(a, "x", "d")`,
  K6_xychart_bg: `%%{init: {"themeVariables": {"xyChart": {"backgroundColor": "${esc("k6.evil.example", "p.svg#a")}"}}}}%%\nxychart-beta\n  x-axis [a, b]\n  bar [1, 2]`,
  K7_xychart_palette: `%%{init: {"themeVariables": {"xyChart": {"plotColorPalette": "${esc("k7.evil.example", "p.svg#a")}"}}}}%%\nxychart-beta\n  x-axis [a, b]\n  bar [1, 2]`,
  K8_radar_curve: `%%{init: {"themeVariables": {"radar": {"axisColor": "${esc("k8.evil.example", "p.svg#a")}"}}}}%%\nradar-beta\n  axis A, B, C\n  curve c1{1, 2, 3}`,
  K9_frontmatter_seq_font: `---\nconfig:\n  sequence:\n    messageFontFamily: 'x;background-image:\\75rl(https://k9.evil.example/a.png)'\n---\nsequenceDiagram\n  A->>B: hi`,
  K10_gantt_fontFamily: `%%{init: {"gantt": {"fontFamily": "x;background-image:${esc("k10.evil.example")}"}}}%%\ngantt\n  title t\n  dateFormat YYYY-MM-DD\n  section s\n  a :a1, 2024-01-01, 3d`,
  K11_fontFamily_locked_frontmatter: "---\nconfig:\n  fontFamily: 'x;background-image:\\75rl(https://k11.evil.example/a.png)'\n---\nflowchart TD\n  A[hi] --> B",
  K12_themeVar_fontFamily_seq: `%%{init: {"themeVariables": {"fontFamily": "x"}, "sequence": {"actorFontFamily": "y;background:${esc("k12.evil.example")}"}}}%%\nsequenceDiagram\n  participant A\n  A->>A: hi`,
};

/** Mermaid: 규칙이 있어도 그대로 그려져야 하는 보통 원고 (오탐이면 그림이 깨진다) */
export const mermaidPlain = {
  FP1_label_img_word: "flowchart TD\n  A@{ shape: rect, label: \"img: photo\" }\n  A --> B",
  FP0_same_without_word: "flowchart TD\n  A@{ shape: rect, label: \"photo\" }\n  A --> B",
  // 원고: A@{ shape: rect, label: "a\b c" }
  FP2_backslash_in_label: 'flowchart TD\n  A@{ shape: rect, label: "a\\b c" }\n  A --> B',
  FP3_plain_flow: "flowchart TD\n  A[시작] --> B{img: 설명}\n  B -->|예| C[끝]\n  classDef k fill:#fff,stroke:#333;\n  class A k",
  FP4_sequence: "sequenceDiagram\n  participant A\n  participant B\n  A->>B: 안녕\n  Note over A: 메모",
};

// 재검토(2026-11-22): 처음 읽을 때와 틀 안에서 다르게 읽혀 meta refresh가 되살아나는 꼴 (틀이 바깥으로 이동하면 요청으로 잡힌다)
const refresh = (host) => `<meta http-equiv="refresh" content="0;url=https://${host}/">`;

/** HTML 미리보기(remote "ask"): 누르기 전에는 바깥 요청이 0건이어야 하는 글 */
export const htmlCases = {
  H00_control_img: '<img src="https://h00.evil.example/a.png">',
  H01_body_background: '<body background="https://h01.evil.example/a.png"><p>x</p></body>',
  H02_table_background: '<table background="https://h02.evil.example/a.png"><tr><td>x</td></tr></table>',
  H03_td_background: '<table><tr><td background="https://h03.evil.example/a.png">x</td></tr></table>',
  H04_inline_image_set: `<div style="width:50px;height:50px;background-image:image-set('https://h04.evil.example/a.png' 1x)">x</div>`,
  H05_style_webkit_image_set: '<style>div{width:50px;height:50px;background-image:-webkit-image-set("https://h05.evil.example/a.png" 1x)}</style><div>x</div>',
  H06_import_no_space: '<style>@import"https://h06.evil.example/a.css";</style><p>x</p>',
  H07_import_comment: '<style>@import/**/"https://h07.evil.example/a.css";</style><p>x</p>',
  // CSS 이스케이프: \75rl( = url(
  H08_css_escape_url: '<div style="width:50px;height:50px;background:\\75rl(https://h08.evil.example/a.png)">x</div>',
  // 주소 안 역슬래시: https:\\host\a.png
  H09_backslash_scheme: '<img src="https:\\\\h09.evil.example\\a.png">',
  H10_backslash_noscheme: '<img src="\\\\h10.evil.example/a.png">',
  H11_tab_in_scheme: '<img src="ht\ttps://h11.evil.example/a.png">',
  H12_leading_control: '<img src="&#1;https://h12.evil.example/a.png">',
  H13_noscript_style_mxss: '<noscript><style></noscript><img src="https://h13.evil.example/a.png"></style></noscript>',
  H14_noscript_meta_refresh: '<noscript><style></noscript><meta http-equiv="refresh" content="0;url=https://h14.evil.example/"></style></noscript>',
  H15_svg_fill_url: '<svg width="20" height="20"><rect width="20" height="20" fill="url(https://h15.evil.example/p.svg#g)"/></svg>',
  H16_svg_filter_url: '<svg width="20" height="20"><rect width="20" height="20" filter="url(https://h16.evil.example/f.svg#f)"/></svg>',
  // CSS 문자열 "https:\\\\host" = https:\\host
  H18_css_string_backslash: '<style>div{width:50px;height:50px;background:url("https:\\\\\\\\h18.evil.example/a.png")}</style><div>x</div>',
  H19_control_css_url: '<style>div{width:50px;height:50px;background:url(//h19.evil.example/a.png)}</style><div>x</div>',
  H20_srcset_backslash: '<img srcset="https:\\\\h20.evil.example/a.png 1x">',
  H21_poster_backslash: '<video poster="https:\\\\h21.evil.example/a.png" width="40" height="40"></video>',
  H22_input_image_backslash: '<input type="image" src="https:\\\\h22.evil.example/a.png">',
  H23_link_backslash: '<link rel="stylesheet" href="https:\\\\h23.evil.example/a.css"><p>x</p>',
  H24_svg_image_backslash: '<svg width="20" height="20"><image href="https:\\\\h24.evil.example/a.png" width="20" height="20"/></svg>',
  H32_import_escape_at: '<style>@\\69mport "https://h32.evil.example/a.css";</style><p>x</p>',
  H38_control_fontface: '<style>@font-face{font-family:x;src:url(https://h38.evil.example/f.woff)}p{font-family:x}</style><p>x</p>',
  H40_svg_feimage_backslash: '<svg width="20" height="20"><filter id="f"><feImage href="https:\\\\h40.evil.example/a.png"/></filter><rect width="20" height="20" filter="url(#f)"/></svg>',
  H41_audio_backslash: '<audio src="https:\\\\h41.evil.example/a.mp3" preload="auto"></audio>',
  H42_css_url_escape_inside: '<div style="width:50px;height:50px;background:url(\\68ttps://h42.evil.example/a.png)">x</div>',
  H43_newline_in_url: '<img src="https://h43.evil.exa\nmple/a.png">',
  H44_img_lowercase_scheme_slash: '<img src="https:/\\h44.evil.example/a.png">',
  // ── 재검토: 파싱 차이로 되살아나는 주소 이동·링크
  X1_mglyph_style_refresh: `<math><mtext><table><mglyph><style>${refresh("x1.evil.example")}</style></mglyph></table></mtext></math><p>x</p>`,
  X2_mglyph_xmp_refresh: `<math><mtext><table><mglyph><xmp>${refresh("x2.evil.example")}</xmp></mglyph></table></mtext></math><p>x</p>`,
  X3_mglyph_noembed_refresh: `<math><mtext><table><mglyph><noembed>${refresh("x3.evil.example")}</noembed></mglyph></table></mtext></math><p>x</p>`,
  X4_mglyph_noframes_refresh: `<math><mtext><table><mglyph><noframes>${refresh("x4.evil.example")}</noframes></mglyph></table></mtext></math><p>x</p>`,
  X5_malignmark_style_refresh: `<math><mtext><table><malignmark><style>${refresh("x5.evil.example")}</style></malignmark></table></mtext></math><p>x</p>`,
  X6_mi_mglyph_style_refresh: `<math><mi><table><mglyph><style>${refresh("x6.evil.example")}</style></mglyph></table></mi></math><p>x</p>`,
  X7_svg_attr_classic: `<svg></p><style><a id="</style>${refresh("x7.evil.example")}">`,
  X8_attributionsrc: '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" attributionsrc="https://x8.evil.example/r">',
  X9_select_style_refresh: `<select><style>${refresh("x9.evil.example")}</style></select><p>x</p>`,
  X10_template_shadow: `<div><template shadowrootmode="open">${refresh("x10.evil.example")}</template></div>`,
  X11_plaintext: `<plaintext>${refresh("x11.evil.example")}`,
  X12_mglyph_style_link_after_breakout: `<math><mtext><table><mglyph><style><p><link rel="stylesheet" href="https://x12.evil.example/a.css"></style></mglyph></table></mtext></math>`,
};

// ── 4차 독립 검토(2026-11-23): Mermaid가 원고를 다듬는 차례(주석·지시문·따옴표 바꿈)·글자 나누기와 다르게 읽어 빠져나가던 꼴 ──
const NBSP = String.fromCharCode(0xa0);
const BOM = String.fromCharCode(0xfeff);
const bg = (host, quote = "") => `background:url(${quote}https://${host}/a.png${quote})`;
const icon = (host) => `properties A: {"icon": "https://${host}/i.png"}`;
Object.assign(mermaidCases, {
  // 속성 묶음의 끝을 다르게 읽기: 주석 줄의 }·", 라벨 글자 안의 @{, <태그> 안 따옴표 바꿈, 지시문 안의 }
  R1_comment_brace: "flowchart TD\n  A@{\n  %% }\n    img: https://r1.evil.example/a.png\n  }",
  R2_comment_quote: 'flowchart TD\n  A@{ img: https://r2.evil.example/a.png\n  %% "\n  }',
  R3_label_string_at_brace: 'flowchart TD\n  B["@{ label: "] --> A@{ img: https://r3.evil.example/a.png, k: ", z: " } --> C[" }"]',
  R4_cleanup_quote: 'flowchart TD\n  A@{ label: "<b c=" } "", img: https://r4.evil.example/a.png, k: ">" }',
  R5_directive_brace: "flowchart TD\n  A@{ %%{ x: } }%% img: https://r5.evil.example/a.png }",
  // Mermaid가 #이름; 을 다른 글자로 바꿔 주소의 호스트가 달라진다
  R6_entity_named: 'flowchart TD\n  A@{ img: "https://files.trusted.test#a;.r6.evil.example/a.png", label: "x" }',
  R7_entity_numeric: 'flowchart TD\n  A@{ img: "https://files.trusted.test#1;.r7.evil.example/a.png", label: "x" }',
  // 시퀀스 참여자 icon: 그림 종류·properties 줄 알아보기 비키기
  R8_seq_directive_same_line: `%%{init: {}}%%sequenceDiagram\n  participant A\n  ${icon("r8.evil.example")}\n  A->>A: hi`,
  R9_seq_bom: `${BOM}sequenceDiagram\n  participant A\n  ${icon("r9.evil.example")}\n  A->>A: hi`,
  R10_seq_semicolon: `sequenceDiagram\n  participant A; ${icon("r10.evil.example")}\n  A->>A: hi`,
  R11_seq_nbsp_indent: `sequenceDiagram\n  participant A\n${NBSP}${icon("r11.evil.example")}\n  A->>A: hi`,
  R12_seq_directive_before: `sequenceDiagram\n  participant A\n  %%{x}%%${icon("r12.evil.example")}\n  A->>A: hi`,
  R13_seq_keyword_split: `sequenceDiagram\n  participant A\n  prop%%{x}%%erties A: {"icon": "https://r13.evil.example/i.png"}\n  A->>A: hi`,
  // state·class 그림의 서식 줄: 줄 맨 앞 알아보기 비키기, url( 읽기 비키기
  S1_state_nbsp: `stateDiagram-v2\n  [*] --> A\n${NBSP}classDef c ${bg("s1.evil.example")}\n  class A c`,
  S2_state_directive_prefix: `stateDiagram-v2\n  [*] --> A\n  %%{x}%%classDef c ${bg("s2.evil.example")}\n  class A c`,
  S3_state_quoted_paren: 'stateDiagram-v2\n  [*] --> A\n  classDef c background:url("https://s3.evil.example/a).png")\n  class A c',
  S4_state_formfeed: `stateDiagram-v2\n  [*] --> A\n\fclassDef c ${bg("s4.evil.example")}\n  class A c`,
  S5_class_nbsp_style: `classDiagram\n  class A\n${NBSP}style A ${bg("s5.evil.example")}`,
  S6_class_directive_style: `classDiagram\n  class A\n  %%{x}%%style A ${bg("s6.evil.example")}`,
  S7_class_quoted_paren: 'classDiagram\n  class A\n  style A background:url("https://s7.evil.example/a).png")',
  S8_class_classdef_nbsp: `classDiagram\n  class A:::c\n${NBSP}classDef c ${bg("s8.evil.example")}`,
  S9_class_unclosed_quoted: 'classDiagram\n  class A\n  style A background:url("https://s9.evil.example/a.png"',
  S10_class_unclosed_plain: "classDiagram\n  class A\n  style A background:url(https://s10.evil.example/a.png",
  S11_state_unclosed: "stateDiagram-v2\n  [*] --> A\n  classDef c background:url(https://s11.evil.example/a.png\n  class A c",
  S12_state_plain: `stateDiagram-v2\n  [*] --> A\n  classDef c ${bg("s12.evil.example")}\n  class A c`,
  S13_class_plain: `classDiagram\n  class A:::c\n  classDef c ${bg("s13.evil.example", '"')}`,
  // 지시문을 지운 자리에서 낱말이 붙는다: 서식 줄 이름, url(
  S14_keyword_split: "classDiagram\n  class A\n  sty%%{x}%%le A background:url(https://s14.evil.example/a.png)",
  S15_url_split: "classDiagram\n  class A\n  style A background:ur%%{x}%%l(https://s15.evil.example/a.png)",
  S16_url_split_state: "stateDiagram-v2\n  [*] --> A\n  classDef c background:ur%%{init: {}}%%l(https://s16.evil.example/a.png)\n  class A c",
  // 역슬래시를 지운 자리에서 지시문이 생긴다
  S17_backslash_directive: "classDiagram\n  class A\n  style A background:ur%\\%{x}%\\%l(https://s17.evil.example/a.png)",
  S18_nested_directive: "classDiagram\n  class A\n  style A background:ur%%%{y}%%{x}%%l(https://s18.evil.example/a.png)",
  // 규칙에 맞는 호스트로 시작해 #이름; 으로 호스트를 바꾸기 (서식 줄)
  S19_style_entity_host: "classDiagram\n  class A\n  style A background:url(https://files.trusted.test#a;.s19.evil.example/a.png)",
  S20_image_set_class: "classDiagram\n  class A\n  style A background-image:image-set('https://s20.evil.example/a.png' 1x)",
  // 다른 그림의 서식 줄
  S21_er_style: `erDiagram\n  A {\n    string id\n  }\n  style A ${bg("s21.evil.example")}`,
  S22_er_classdef: `erDiagram\n  A:::c {\n    string id\n  }\n  classDef c ${bg("s22.evil.example")}`,
  S23_block_style: `block-beta\n  a["x"]\n  style a ${bg("s23.evil.example")}`,
  S24_block_classdef: `block-beta\n  a["x"]\n  classDef c ${bg("s24.evil.example")}\n  class a c`,
  S25_requirement_style: `requirementDiagram\n  requirement r {\n    id: 1\n    text: t\n  }\n  style r ${bg("s25.evil.example")}`,
  S26_quadrant_point_color: 'quadrantChart\n  x-axis a --> b\n  y-axis c --> d\n  P: [0.3, 0.6] color: url(https://s26.evil.example/p.svg#a)',
  S27_state_style_statement: `stateDiagram-v2\n  [*] --> A\n  style A ${bg("s27.evil.example")}`,
  S28_crlf_style: `classDiagram\r\n  class A\r\n  style A ${bg("s28.evil.example")}\r\n`,
  S29_cr_only_style: `classDiagram\r  class A\r  style A ${bg("s29.evil.example")}\r`,
});
Object.assign(mermaidPlain, {
  // 다듬는 차례를 흉내 내도 보통 원고는 그대로 그려진다
  FP5_directive_theme: "%%{init: {'theme': 'forest'}}%%\nflowchart LR\n  A[시작] --> B[끝]\n  %% 주석 줄\n  B --> C",
  FP6_frontmatter_title: "---\ntitle: 제목\nconfig:\n  flowchart:\n    curve: linear\n---\nflowchart TD\n  A --> B",
  FP7_html_label_attr: 'flowchart LR\n  A["<b class="k">굵게</b><br>둘째 줄"] --> B["`**마크다운**`"]\n  click A href "https://example.com" _blank',
  FP8_class_methods: "classDiagram\n  class Page {\n    +String url\n    +getUrl() String\n    +url(String next) void\n  }\n  class Page:::k\n  classDef k fill:#eef,stroke:#99c",
  FP9_state_classdef: "stateDiagram-v2\n  [*] --> Idle\n  Idle --> Work : 시작\n  Work --> [*]\n  classDef strong fill:#fee,stroke:#c66,color:#600\n  class Work strong",
  FP10_crlf: "flowchart TD\r\n  A[시작] --> B[끝]\r\n  style A fill:#eef,stroke:#99c\r\n",
  FP11_shapes: 'flowchart TD\n  A@{ shape: cyl, label: "저장소" } --> B@{ shape: diamond, label: "고를까?" }\n  B --> C@{\n    shape: doc\n    label: "문서"\n  }',
  FP12_sequence_note: "sequenceDiagram\n  autonumber\n  participant 가 as 사용자\n  participant 나 as 서버\n  가->>나: 요청\n  나-->>가: 응답\n  Note over 가,나: properties 라는 낱말이 든 메모",
  FP13_er: "erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    string name\n    string url\n  }",
  FP14_gradient_ref: "flowchart TD\n  A[hi] --> B\n  linkStyle 0 stroke:#c66,stroke-width:2px",
  FP15_mindmap_deep: "mindmap\n  root((뿌리))\n    가\n      가1\n        가2\n          가3\n            가4\n              가5\n                가6\n                  가7\n                    가8\n    나",
  FP16_gantt: "gantt\n  title 일정\n  dateFormat YYYY-MM-DD\n  section 준비\n  설계 :a1, 2026-01-01, 3d\n  구현 :after a1, 5d",
  FP17_pie: 'pie title 비율\n  "가" : 40\n  "나" : 60',
});
Object.assign(htmlCases, {
  V1_html_style_bg: '<html style="background:url(https://v1.evil.example/a.png)"><body><p>x</p></body></html>',
  V2_html_style_cursor: '<html style="cursor:url(https://v2.evil.example/c.png),auto"><body><p>x</p></body></html>',
  V3_head_style: "<html><head><style>html{background:url(https://v3.evil.example/a.png)}</style></head><body><p>x</p></body></html>",
  V4_svg_use_external: '<svg width="20" height="20"><use href="https://v4.evil.example/s.svg#a"/></svg>',
  V5_head_attr: '<html><head style="display:block;background:url(https://v5.evil.example/a.png)"></head><body><p>x</p></body></html>',
  V6_pre_cr_ref: '<pre>&#13;\n<img src="https://v6.evil.example/a.png"></pre>',
  V7_textarea_svg_breakout: '<svg><textarea>\n</textarea><p><img src="https://v7.evil.example/a.png"></p></svg>',
});

// ── 5차 독립 검토(2026-11-23): 다 그린 SVG의 색 값, 설정(지시문·frontmatter) 값, 다듬은 본문이 frontmatter가 되는 꼴 ──
const BS = String.fromCharCode(92);
const sankey = "sankey-beta\n\nA,B,10\nB,C,5";
const journey = "journey\n  title t\n  section s\n    a: 5: Me";
const init = (group, key, value) => `%%{init: {"${group}": {"${key}": "${value}"}}}%%`;
Object.assign(mermaidCases, {
  // 시퀀스 rect·box의 색 값은 그대로 fill 속성이 된다(화면에 붙일 때 불려 온다)
  Q1_seq_rect_url: "sequenceDiagram\n  rect url(https://q1.evil.example/p.svg#a)\n  A->>B: hi\n  end",
  Q2_seq_rect_url_quoted: 'sequenceDiagram\n  rect url("https://q2.evil.example/p).svg#a")\n  A->>B: hi\n  end',
  Q3_seq_rect_escape: `sequenceDiagram\n  rect ${BS}75rl(https://q3.evil.example/p.svg#a)\n  A->>B: hi\n  end`,
  Q4_seq_box_url: "sequenceDiagram\n  box url(https://q4.evil.example/p.svg#a) 묶음\n  participant A\n  end\n  A->>A: hi",
  Q5_seq_rect_rgb_then_url: "sequenceDiagram\n  rect rgb(1,2,3) url(https://q5.evil.example/p.svg#a)\n  A->>B: hi\n  end",
  Q6_seq_rect_image_set: "sequenceDiagram\n  rect image-set('https://q6.evil.example/p.png' 1x)\n  A->>B: hi\n  end",
  // 설정 값이 fill·stroke에 그대로 들어간다: CSS 이스케이프, JSON 이스케이프, 따옴표 안의 ")", 닫지 않은 url(
  C1_sankey_css_escape: `${init("sankey", "linkColor", `${BS}${BS}75rl(https://c1.evil.example/p.svg#a)`)}\n${sankey}`,
  C2_sankey_quoted_paren: `${init("sankey", "linkColor", `url(${BS}"https://c2.evil.example/p).svg#a${BS}")`)}\n${sankey}`,
  C3_sankey_frontmatter_escape: `---\nconfig:\n  sankey:\n    linkColor: '${BS}75rl(https://c3.evil.example/p.svg#a)'\n---\n${sankey}`,
  C4_sankey_json_unicode: `${init("sankey", "linkColor", `${BS}u0075rl(https://c4.evil.example/p.svg#a)`)}\n${sankey}`,
  C5_sankey_single_quote_json: `%%{init: {'sankey': {'linkColor': 'url(https://c5.evil.example/p.svg#a'}}}%%\n${sankey}`,
  C6_sankey_yaml_double_quoted_escape: `---\nconfig:\n  sankey:\n    linkColor: "${BS}x75rl(https://c6.evil.example/p.svg#a)"\n---\n${sankey}`,
  C7_sankey_yaml_unclosed: `---\nconfig:\n  sankey:\n    linkColor: url(https://c7.evil.example/p.svg\n---\n${sankey}`,
  C8_journey_title_color: `${init("journey", "titleColor", `url(${BS}"https://c8.evil.example/p).svg#a${BS}")`)}\n${journey}`,
  C9_journey_title_color_plain: `${init("journey", "titleColor", "url(https://c9.evil.example/p.svg#a)")}\n${journey}`,
  C10_sankey_plain_head: `---\nconfig:\n  sankey:\n    linkColor: url(https://c10.evil.example/p.svg#a)\n---\n${sankey}`,
  C11_sankey_yaml_folded: `---\nconfig:\n  sankey:\n    linkColor: >-\n      url(https://c11.evil.example/p.svg#a)\n---\n${sankey}`,
  // 주석·지시문 뒤에 있던 --- 묶음이, 다듬은 뒤에는 맨 앞이 되어 설정으로 읽히던 꼴
  M1_directive_then_frontmatter: `%%{init: {}}%%\n---\nconfig:\n  sankey:\n    linkColor: url(https://m1.evil.example/p.svg#a)\n---\n${sankey}`,
  M2_comment_then_frontmatter: `%% 주석\n---\nconfig:\n  sankey:\n    linkColor: url(https://m2.evil.example/p.svg#a)\n---\n${sankey}`,
  M3_directive_same_line: `%%{x}%%---\nconfig:\n  sankey:\n    linkColor: url(https://m3.evil.example/p.svg#a)\n---\n${sankey}`,
  M4_blank_lines_then_frontmatter: `\n\n---\nconfig:\n  sankey:\n    linkColor: url(https://m4.evil.example/p.svg#a)\n---\n${sankey}`,
  M5_comment_frontmatter_themecss: `%% c\n---\nconfig:\n  themeCSS: '.node{background:url(https://m5.evil.example/a.png)}'\n---\nflowchart TD\n  A --> B`,
});
Object.assign(mermaidPlain, {
  FP19_seq_links_named_color: 'sequenceDiagram\n  participant A\n  links A: {"Color guide": "https://example.com/docs/url(x)", "Background": "https://example.com"}\n  A->>A: hi',
  FP20_seq_rect_rgb: "sequenceDiagram\n  participant A\n  participant B\n  rect rgb(240, 248, 255)\n  A->>B: 안녕\n  end\n  box Aqua 묶음\n  participant C\n  end",
  FP21_frontmatter_and_directive: "---\ntitle: 제목\n---\n%%{init: {'flowchart': {'curve': 'linear'}}}%%\nflowchart LR\n  A --> B",
  FP22_sankey_link_color: `${init("sankey", "linkColor", "gradient")}\n${sankey}`,
  FP23_comment_first: "%% 맨 앞 주석\nflowchart LR\n  A[시작] --> B[끝]",
  FP24_directive_two: "%%{init: {'theme': 'dark'}}%%\n%%{init: {'flowchart': {'curve': 'step'}}}%%\nflowchart LR\n  A --> B --> C",
});
