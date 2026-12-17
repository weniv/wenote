import { useState } from "react";
import MarkdownPreview from "@uiw/react-markdown-preview";
import ContentEditor from "../editor/components/ContentEditor";
import sample from "./sample.md?raw";

// 교재 모드는 위니북스 문법(:::상자, ::버튼, <highlight> 등)과 Mermaid 미리보기를 켠다
// 위룸 모드는 홈페이지 블록(siteBlocks)을 켠다: 위룸에서만 켜지는 동작(빈 제목 안내 남기기·Alt+끌기 복제·칸 너비 글 폭 맞춤 등)을 본다
const MODES = [
  { value: "board", label: "일반 문서" },
  { value: "book", label: "교재 모드" },
  { value: "room", label: "위룸 모드" },
];

// @ 멘션을 눌러 보는 놀이터용 사람 (위룸은 이 페이지를 볼 수 있는 사람을 서버에서 받는다)
const MENTIONS = {
  load: async () => [
    { id: 1, name: "Wade" },
    { id: 2, name: "김가람", keywords: ["팀장님"] },
    { id: 3, name: "Justin Yoo" },
  ],
};

const CHART_TOOLS = {
  upload: async () => {
    throw new Error("놀이터에서는 CSV를 올릴 수 없어요.");
  },
  listFiles: async () => [],
};

const App = () => {
  const [domain, setDomain] = useState("board");
  // 위니버시티처럼 데스크톱·문서용 기능(글꼴·메모·도장·화살표·표 너비)을 끈 편집기로 본다
  const [lean, setLean] = useState(false);
  const leanProps = lean ? { fontStyles: false, memos: false, floatingImages: false, arrows: false, tableWidths: false } : {};
  const [markdown, setMarkdown] = useState(sample);
  const [loaded, setLoaded] = useState({ value: sample, key: 0 });

  // 저장하지 않고 다시 불러와도 원문이 한 글자도 바뀌지 않는지 확인할 수 있게 출력 원문을 보여준다
  const reload = (value) => {
    setMarkdown(value);
    setLoaded((current) => ({ value, key: current.key + 1 }));
  };

  return (
    <div className="playground wenote-theme">
      <header className="playground-header">
        <h1>wenote 놀이터</h1>
        <div className="playground-actions">
          {MODES.map((mode) => (
            <label key={mode.value}>
              <input
                type="radio"
                name="domain"
                checked={domain === mode.value}
                onChange={() => setDomain(mode.value)}
              />
              {mode.label}
            </label>
          ))}
          <label title="글꼴·메모·도장·화살표·표 너비를 끈다 (ContentEditor의 끄기 prop)">
            <input type="checkbox" checked={lean} onChange={(event) => setLean(event.target.checked)} />
            데스크톱 기능 끄기 (위니버시티처럼)
          </label>
          <button type="button" onClick={() => reload(sample)}>
            예제 다시 불러오기
          </button>
          <span className={markdown === loaded.value ? "same" : "changed"}>
            {markdown === loaded.value ? "불러온 원문과 같음" : "고친 내용 있음"}
          </span>
        </div>
      </header>
      <main className="playground-main">
        <ContentEditor
          key={`${domain}-${lean}`}
          {...leanProps}
          value={loaded.value}
          resetKey={loaded.key}
          onChange={setMarkdown}
          uploadDomain={domain === "room" ? "board" : domain}
          siteBlocks={domain === "room"}
          // 위룸처럼 링크 열기를 넘긴다 (누르면 열기·마우스를 올리면 말풍선). 놀이터는 열지 않고 연 주소만 적어 둔다
          onOpenLink={domain === "room" ? (href) => (window.__openedLinks = [...(window.__openedLinks || []), href]) : undefined}
          mentions={MENTIONS}
          // 파일 첨부(위룸처럼): 놀이터는 서버가 없으니 브라우저 안 주소로 넣는다 (밖으로 보내지 않는다)
          uploadAttachment={async (file) => URL.createObjectURL(file)}
          // 그래프 블록(슬래시 '그래프'): 자료는 블록 안에 적는다. CSV 올리기는 서버가 없어 쓰지 못한다
          chartTools={CHART_TOOLS}
          // 메모 답장 (위룸처럼): 메모 카드에서 답장을 쓰고 고치고 지운다
          memoAuthor="놀이터"
          memoReplies
          renderPreview={(source) => (
            <div className="mdRenderer">
              <MarkdownPreview source={source} />
            </div>
          )}
          placeholder={'내용을 입력하세요. "/"를 누르면 블록을 넣을 수 있어요.'}
          draftKey="wenote-playground"
          // wenote 앱처럼 글 편집기 키를 켠다 (끄면 다른 곳에 복사해 쓰는 편집기의 기본 동작)
          editorShortcuts={!lean}
        />
        <section className="playground-output">
          <h2>마크다운 출력</h2>
          <textarea value={markdown} readOnly spellCheck={false} />
        </section>
      </main>
    </div>
  );
};

export default App;
