// 첨부 파일 줄(`[📎 이름](주소)`)의 표식과 내려받기. 편집기(fileLinks.js)와 읽기 화면(위룸 공개 화면 등)이 같이 쓴다.
// Tiptap·ProseMirror를 부르지 않는다: 편집기 없이 그리는 읽기 화면이 이 파일만 받아도 되게 fileLinks.js에서 떼어 냈다.

export const FILE_LINK_PREFIX = "📎 ";

/** 주소의 파일을 받아 이름을 붙여 저장한다. 받지 못하면 새 탭으로 연다 (출처는 보낸다) */
export const downloadFile = async (href, name) => {
  const save = (url, fileName) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    if (fileName) anchor.download = fileName;
    else {
      anchor.target = "_blank";
      anchor.rel = "noopener";
    }
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  };
  try {
    const response = await fetch(href, { credentials: "omit" });
    if (!response.ok) throw new Error(String(response.status));
    const url = URL.createObjectURL(await response.blob());
    save(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    save(href, null);
  }
};
