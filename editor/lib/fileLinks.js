// 첨부 파일 카드: "📎 이름" 링크 하나만 든 문단을 파일 카드로 보이고 오른쪽에 "다운로드" 단추를 단다.
// 쓰는 곳이 열 수 있다고 한 파일(canOpen, 예: 위룸의 HTML)은 그 앞에 "열기" 단추도 단다 (open이 받아서 보여 준다).
//
// 문서(마크다운)에는 그대로 `[📎 이름](주소)` 한 줄로 남는다 (어디서 열어도 링크로 읽힌다). 화면만 카드로 꾸민다.
// 파일 올리기(uploadAttachment, components/ContentEditor.jsx)가 이 모양으로 넣는다.
// 다운로드는 주소를 새 탭으로 여는 대신 받아서 원래 이름으로 저장한다: 위니버시티 파일 저장소(S3)는 사이트에서 온 요청만 받아,
// 출처를 빼고 연 새 탭(noreferrer)은 403이 났다. 받지 못하면(다른 곳의 주소 등) 새 탭으로 연다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { fetchFileSize, fileSizeFromTitle, formatFileSize } from "./fileSize";

import { FILE_LINK_PREFIX, downloadFile } from "./fileDownload";

// 읽기 화면도 쓰는 표식·내려받기는 fileDownload.js에 있다 (예전 이름 그대로 여기서도 내보낸다)
export { FILE_LINK_PREFIX, downloadFile } from "./fileDownload";

/** 문단이 첨부 파일 줄이면 { href, name, size } (크기를 모르면 null) */
export const fileLinkOf = (node) => {
  if (node.type.name !== "paragraph" || !node.childCount) return null;
  const text = node.textContent;
  if (!text.startsWith(FILE_LINK_PREFIX)) return null;
  let href = null;
  let title = null;
  let ok = true;
  node.forEach((child) => {
    const link = child.isText ? child.marks.find((mark) => mark.type.name === "link") : null;
    if (!link || (href !== null && (link.attrs.href !== href || link.attrs.title !== title))) ok = false;
    else {
      href = link.attrs.href;
      title = link.attrs.title;
    }
  });
  return ok && href ? { href, name: text.slice(FILE_LINK_PREFIX.length).trim() || "file", size: fileSizeFromTitle(title) } : null;
};

const fileLinkKey = new PluginKey("fileLinks");

// 맨 위 블록마다 그 안의 첨부 파일 줄 [{ at: 블록 시작에서의 거리, size, file }]을 기억한다. 노드는 바뀌지 않는 객체라 고치지 않은
// 블록은 다음 문서에서도 같은 객체다. 전에는 글자마다 문서 전체를 훑으며 문단마다 글을 이어 붙여 보았다
// (3,000블록에서 글자마다 약 0.8ms, 2026-11-11). 찾는 범위·순서는 전과 같다: 문단은 그 안을 보지 않고, 다른 블록은 안까지 본다.
const fileLinesInBlock = new WeakMap();
const fileLinesOf = (block) => {
  let lines = fileLinesInBlock.get(block);
  if (lines) return lines;
  lines = [];
  const visit = (node, at) => {
    if (node.type.name !== "paragraph") return true;
    const file = fileLinkOf(node);
    if (file) lines.push({ at, size: node.nodeSize, file });
    return false;
  };
  if (visit(block, 0)) block.descendants((node, pos) => visit(node, pos + 1));
  fileLinesInBlock.set(block, lines);
  return lines;
};

const decorate = (doc, { download, open, canOpen }) => {
  const decorations = [];
  const add = (pos, nodeSize, file) => {
    decorations.push(Decoration.node(pos, pos + nodeSize, { class: "file-attachment", "data-file-name": file.name }));
    // 호환용 식별 표식은 원문에만 남기고 카드에는 파일 이름부터 보인다.
    decorations.push(Decoration.inline(pos + 1, pos + 1 + FILE_LINK_PREFIX.length, { class: "file-attachment-marker", "aria-hidden": "true" }));
    decorations.push(
      Decoration.widget(
        pos + nodeSize - 1,
        () => {
          const actions = document.createElement("span");
          actions.className = "file-attachment-actions";
          actions.contentEditable = "false";
          const size = document.createElement("span");
          size.className = "file-attachment-size";
          size.textContent = formatFileSize(file.size);
          if (file.size === null) void fetchFileSize(file.href).then((bytes) => { size.textContent = formatFileSize(bytes); });
          const button = document.createElement("button");
          button.type = "button";
          button.className = "file-attachment-download";
          button.contentEditable = "false";
          button.textContent = "다운로드";
          button.title = `${file.name} 내려받기`;
          button.setAttribute("aria-label", `${file.name} 내려받기`);
          button.addEventListener("mousedown", (event) => event.preventDefault());
          button.addEventListener("click", (event) => {
            event.preventDefault();
            download(file.href, file.name);
          });
          actions.append(size);
          if (open && canOpen?.(file)) {
            const opener = document.createElement("button");
            opener.type = "button";
            opener.className = "file-attachment-download file-attachment-open";
            opener.contentEditable = "false";
            opener.textContent = "열기";
            opener.title = `${file.name} 열기`;
            opener.setAttribute("aria-label", `${file.name} 열기`);
            opener.addEventListener("mousedown", (event) => event.preventDefault());
            opener.addEventListener("click", (event) => {
              event.preventDefault();
              open(file);
            });
            actions.append(opener);
          }
          actions.append(button);
          return actions;
        },
        { side: 1, key: `file-download:${open && canOpen?.(file) ? "open:" : ""}${JSON.stringify(file)}`, stopEvent: () => true, ignoreSelection: true },
      ),
    );
  };
  doc.forEach((block, offset) => {
    for (const line of fileLinesOf(block)) add(offset + line.at, line.size, line.file);
  });
  return DecorationSet.create(doc, decorations);
};

/**
 * 첨부 파일 카드. download: 내려받기 (기본 downloadFile)
 * open(file)·canOpen(file): 주면 canOpen이 참인 파일에 "열기" 단추를 단다. file은 { href, name, size }
 */
export const FileLinks = Extension.create({
  name: "fileLinks",

  addOptions() {
    return { download: downloadFile, open: null, canOpen: null };
  },

  addProseMirrorPlugins() {
    const { options } = this;
    return [
      new Plugin({
        key: fileLinkKey,
        state: {
          init: (_, { doc }) => decorate(doc, options),
          apply: (tr, value) => (tr.docChanged ? decorate(tr.doc, options) : value),
        },
        props: {
          decorations: (state) => fileLinkKey.getState(state),
        },
      }),
    ];
  },
});
