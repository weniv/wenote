// 미리보기·내보내기: 제목 있는 홀로 선 그림을 figure·figcaption으로 (imageSize.js rehypeImageCaptions)
import assert from "node:assert/strict";
import test from "node:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import { rehypeImageCaptions } from "../editor/lib/imageSize.js";

const render = (markdown) =>
  String(
    unified().use(remarkParse).use(remarkRehype, { allowDangerousHtml: true }).use(rehypeRaw).use(rehypeImageCaptions).use(rehypeStringify).processSync(markdown)
  );

test("제목 있는 홀로 선 그림(마크다운·크기 정한 HTML)은 figure로, 글 사이 그림·제목 없는 그림은 그대로", () => {
  assert.equal(render('![설명](a.png "그림 1")'), '<figure><img src="a.png" alt="설명" title="그림 1"><figcaption>그림 1</figcaption></figure>');
  assert.match(render('<img src="a.png" alt="설명" title="그림 2" width="50%">'), /^<figure><img [^>]*width="50%"><figcaption>그림 2<\/figcaption><\/figure>$/);
  assert.equal(render("![설명](a.png)"), '<p><img src="a.png" alt="설명"></p>');
  assert.equal(render('앞 ![설명](a.png "제목") 뒤'), '<p>앞 <img src="a.png" alt="설명" title="제목"> 뒤</p>');
});
