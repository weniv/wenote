// 상자 안 상자(:::div{.callout} 안 :::figure): 공개 화면(remark-directive)과 같은 규칙으로 읽고 쓴다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, parseMdast, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: true });
const schema = getSchema(createEditorExtensions({ book: true }));
// 블록 모양만 본다 (글자는 뺀다): root[div[paragraph,figure[img]]]
const shape = (node) => {
  const children = (node.children || []).filter((child) => child.type !== "text");
  const name = node.name || node.type;
  return children.length ? `${name}[${children.map(shape).join(",")}]` : name;
};

test("같은 길이로 겹친 상자는 ::: 한 줄로 둘 다 닫힌다 (공개 화면과 같다)", () => {
  const source = ":::div{.callout}\n설명\n:::figure\n::img{src=\"/images/a.png\"}\n:::\n뒤 문단\n";
  const doc = manager.parse(source);
  assert.deepEqual(
    doc.content.map((node) => node.type),
    ["directiveContainer", "paragraph"]
  );
  assert.equal(doc.content[0].content.at(-1).type, "directiveContainer");
  assert.equal(shape(parseMdast(source)), "root[div[paragraph,figure[img]],paragraph]");
});

test("바깥 상자를 닫지 않은 교재 원고(안쪽 :::figure만 닫음)도 상자로 열고, 고치지 않으면 그대로다", () => {
  const source = "앞 문단\n\n:::div{.callout}\n비밀번호는 화면에 보이지 않습니다.\n:::figure\n::img{alt=\"\" src=\"/images/a.png\"}\n::figcaption[관리자 계정 생성 예시]\n:::\n";
  const result = markdownToEditorDoc(source, manager);
  assert.equal(result.rawCount, 0);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  // 상자 안 글을 고쳐도 원래 표기(::: 한 줄)를 지키고, 공개 화면에서 뜻이 같다
  doc.content[1].content[0].content[0].text = "비밀번호는 보이지 않아요.";
  const edited = editorDocToMarkdown(doc, manager, baseline);
  assert.equal(edited, source.replace("화면에 보이지 않습니다.", "보이지 않아요."));
  assert.ok(isSameMarkdown(edited, source.replace("화면에 보이지 않습니다.", "보이지 않아요.")), edited);
});

test("편집기에서 상자 안에 상자를 넣고 뒤에 글을 이어 써도 공개 화면에서 상자 안에 남는다", () => {
  const json = {
    type: "doc",
    content: [
      {
        type: "directiveContainer",
        attrs: { name: "div", fence: ":::", attrs: "{.callout}" },
        content: [
          { type: "directiveContainer", attrs: { name: "div", fence: ":::", attrs: "{.box}" }, content: [{ type: "paragraph", content: [{ type: "text", text: "안쪽" }] }] },
          { type: "paragraph", content: [{ type: "text", text: "바깥 상자의 뒤 글" }] },
        ],
      },
    ],
  };
  const markdown = manager.serialize(json);
  assert.equal(markdown, "::::div{.callout}\n:::div{.box}\n안쪽\n:::\n\n바깥 상자의 뒤 글\n::::");
  assert.equal(shape(parseMdast(markdown)), "root[div[div[paragraph],paragraph]]");
  // 다시 열어도 같은 모양
  assert.deepEqual(manager.parse(markdown).content[0].content.map((node) => node.type), ["directiveContainer", "paragraph"]);
});

test("빈 줄 없이 쓴 상자(목록 항목 안 :::figure)는 빈 줄 없이 쓴다 — 빈 줄이 끼면 느슨한 목록이 된다", () => {
  const source = "- 보통 검색 결과에 쓰입니다.\n- 노란색 배경으로 표시됩니다.\n  :::figure\n  ::img{width=\"600\" alt=\"\" src=\"/images/a.png\"}\n  ::figcaption[출처: mdn]\n  :::\n";
  const result = markdownToEditorDoc(source, manager);
  assert.equal(result.rawCount, 0);
  assert.equal(manager.serialize(result.doc), source.trim());
  // 새로 만든 상자(빈 줄 정보 없음)는 전처럼 블록 사이를 빈 줄로 띄운다
  const json = { type: "doc", content: [{ type: "directiveContainer", attrs: { name: "figure", fence: ":::", attrs: "" }, content: [{ type: "paragraph", content: [{ type: "text", text: "가" }] }, { type: "paragraph", content: [{ type: "text", text: "나" }] }] }] };
  assert.equal(manager.serialize(json), ":::figure\n가\n\n나\n:::");
});

test("닫는 줄 앞 빈 줄이 상자 끝의 빈 문단이 되지 않는다", () => {
  const doc = manager.parse(":::div{.callout}\n\n**제목**\n\n본문\n\n:::\n");
  assert.deepEqual(doc.content[0].content.map((node) => [node.type, node.content?.length ?? 0]), [["paragraph", 1], ["paragraph", 1]]);
});

test("상자 이름표: 아는 상자는 사람 말로, 모르는 것은 속성 그대로", async () => {
  const { containerLabel } = await import("../editor/lib/bookSyntax.js");
  assert.equal(containerLabel("div", "{.callout}"), "알아두기 · {.callout}");
  assert.equal(containerLabel("div", "{class='box wide'}"), "회색 상자 · {class='box wide'}");
  assert.equal(containerLabel("figure", ""), "그림 · :::figure");
  assert.equal(containerLabel("div", "{.myBox}"), "{.myBox}");
  const node = schema.nodeFromJSON(manager.parse(":::div{.tip}\n글\n:::\n").content[0]);
  assert.equal(node.type.spec.toDOM(node)[1]["data-label"], "팁 · {.tip}");
});
