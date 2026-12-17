// 치는 대로 바뀌는 마크다운 링크·그림(markdownInput.js)이 무엇을 잡는지
import assert from "node:assert/strict";
import test from "node:test";
import { markdownImageAt, markdownLinkAt } from "../editor/lib/markdownInput.js";

test("[글자](주소)로 끝나면 글자와 주소를 돌려준다", () => {
  assert.deepEqual(markdownLinkAt("여기는 [위니브](https://weniv.co.kr)"), { text: "위니브", href: "https://weniv.co.kr", length: 26 });
  assert.equal(markdownLinkAt("[다음 장](./2장.md)")?.href, "./2장.md");
  assert.equal(markdownLinkAt("[위로](#개요)")?.href, "#개요");
  assert.equal(markdownLinkAt("[메일](mailto:a@b.kr)")?.href, "mailto:a@b.kr");
  assert.equal(markdownLinkAt("`코드` 다음 [링크](a.md)")?.href, "a.md");
});

test("그림·이스케이프·빈칸 있는 주소·위험한 주소·인라인 코드 안은 링크로 바꾸지 않는다", () => {
  assert.equal(markdownLinkAt("![그림](images/a.png)"), null);
  assert.equal(markdownLinkAt("\\[글자](주소)"), null);
  assert.equal(markdownLinkAt("[글자](빈칸 있는 주소)"), null);
  assert.equal(markdownLinkAt("[누르세요](javascript:alert(1))"), null);
  assert.equal(markdownLinkAt("[누르세요](javascript:void)"), null);
  assert.equal(markdownLinkAt("[글자] (주소)"), null);
  assert.equal(markdownLinkAt("코드 `[x](y)"), null);
});

test("![설명](주소)로 끝나면 그림 속성을 돌려준다", () => {
  assert.deepEqual(markdownImageAt("![로고](images/logo.png)"), { alt: "로고", src: "images/logo.png", title: null, length: 22 });
  assert.deepEqual(markdownImageAt('보세요 ![](a.png "제목")'), { alt: null, src: "a.png", title: "제목", length: 15 });
  assert.equal(markdownImageAt("\\![로고](a.png)"), null);
  assert.equal(markdownImageAt("![x](javascript:alert)"), null);
  assert.equal(markdownImageAt("`![x](a.png)"), null);
});

test("줄바꿈(Shift+Enter)·글 속 그림 바로 뒤에서도 잡는다 (찾은 글에 앞 글자를 넣지 않는다)", async () => {
  const { MARKDOWN_LINK_INPUT, MARKDOWN_IMAGE_INPUT } = await import("../editor/lib/markdownInput.js");
  assert.equal(MARKDOWN_LINK_INPUT.exec("앞\n[글](a.md)")[0], "[글](a.md)");
  assert.equal(MARKDOWN_LINK_INPUT.exec("%leaf%[글](a.md)")[0], "[글](a.md)");
  assert.equal(MARKDOWN_IMAGE_INPUT.exec("앞 ![x](a.png)")[0], "![x](a.png)");
  assert.equal(MARKDOWN_LINK_INPUT.exec("![x](a.png)"), null);
});

test("화살표: ->, <-, <->, =>, <=>를 치면 기호로 바뀐다", async () => {
  const { arrowAt } = await import("../editor/lib/markdownInput.js");
  assert.deepEqual(arrowAt("다음 ->"), { text: "→", length: 2 });
  assert.deepEqual(arrowAt("이전 <-"), { text: "←", length: 2 });
  // "<-"가 먼저 "←"로 바뀐 뒤 ">"를 친다
  assert.deepEqual(arrowAt("양쪽 ←>"), { text: "↔", length: 2 });
  assert.deepEqual(arrowAt("그러므로 =>"), { text: "⇒", length: 2 });
  assert.deepEqual(arrowAt("같다 <=>"), { text: "⇔", length: 3 });
});

test("화살표: HTML 주석 끝(-->)·비교(<=, >=, ==>)는 그대로 둔다", async () => {
  const { arrowAt } = await import("../editor/lib/markdownInput.js");
  assert.equal(arrowAt("<!-- 주석 -->"), null);
  assert.equal(arrowAt("a <= b"), null);
  assert.equal(arrowAt("a >= b"), null);
  assert.equal(arrowAt("a ==>"), null);
  assert.equal(arrowAt("a -"), null);
});
