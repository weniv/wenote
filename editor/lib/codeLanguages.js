// 코드 블록 언어 목록과 검색 (codeBlockView.js의 언어 버튼이 쓴다)

// 언어 목록 (원고에 자주 나오는 언어). id는 ```뒤에 쓰는 이름, aliases는 원고에 흔한 줄임말(검색과 이름 표시에 쓴다).
// 목록에 없는 이름도 검색창에 쳐서 그대로 쓸 수 있다.
export const CODE_LANGUAGES = [
  { id: "bash", label: "Bash", aliases: ["sh", "zsh"] },
  { id: "shell", label: "Shell", aliases: ["console", "terminal"] },
  { id: "python", label: "Python", aliases: ["py"] },
  { id: "javascript", label: "JavaScript", aliases: ["js", "node"] },
  { id: "typescript", label: "TypeScript", aliases: ["ts"] },
  { id: "jsx", label: "JSX" },
  { id: "tsx", label: "TSX" },
  { id: "html", label: "HTML" },
  { id: "xml", label: "XML" },
  { id: "css", label: "CSS" },
  { id: "scss", label: "SCSS", aliases: ["sass"] },
  { id: "json", label: "JSON" },
  { id: "yaml", label: "YAML", aliases: ["yml"] },
  { id: "markdown", label: "Markdown", aliases: ["md"] },
  { id: "sql", label: "SQL" },
  { id: "java", label: "Java" },
  { id: "kotlin", label: "Kotlin", aliases: ["kt"] },
  { id: "c", label: "C" },
  { id: "cpp", label: "C++", aliases: ["c++"] },
  { id: "csharp", label: "C#", aliases: ["cs", "c#"] },
  { id: "go", label: "Go", aliases: ["golang"] },
  { id: "rust", label: "Rust", aliases: ["rs"] },
  { id: "swift", label: "Swift" },
  { id: "php", label: "PHP" },
  { id: "ruby", label: "Ruby", aliases: ["rb"] },
  { id: "dart", label: "Dart" },
  { id: "powershell", label: "PowerShell", aliases: ["ps1", "pwsh"] },
  { id: "dockerfile", label: "Dockerfile", aliases: ["docker"] },
  { id: "mermaid", label: "Mermaid" },
  // 그래프 블록 (위룸): 설정 줄 + CSV, lib/chartBlock.js
  { id: "chart", label: "그래프", aliases: ["graph", "그래프"] },
  { id: "text", label: "Text", aliases: ["txt", "plain"] },
];
export const PLAIN_LABEL = "일반 텍스트";

// 교재 원고의 실행 코드 블록(```python-exec 등)은 언어 이름 뒤에 -exec를 붙인다. 교재 읽기 화면이 이 표시를 보고 [실행]을 붙인다.
// 편집기는 -exec를 뗀 언어(python)로 이름·색칠·실행을 정하고, 저장할 때는 원고에 적힌 이름 그대로 쓴다 (2026-11-12).
const EXEC_SUFFIX = /-exec$/;
// 교재 읽기 화면이 실행하는 언어 (이 언어는 -exec를 붙여 쓴다)
const EXEC_LANGUAGES = ["python", "javascript", "typescript", "sql"];

/** 원고에 적힌 이름이 실행 코드 블록(python-exec 등)인가 */
export const isExecLanguage = (value) => EXEC_SUFFIX.test((value || "").trim().toLowerCase());

/** 언어 이름에서 -exec를 뗀 이름 (python-exec → python) */
export const baseCodeLanguage = (value) => (value || "").trim().toLowerCase().replace(EXEC_SUFFIX, "");

const findListedLanguage = (name) => CODE_LANGUAGES.find((language) => language.id === name || language.aliases?.includes(name)) || null;

/** 원고의 언어 이름(js, Python, python-exec 등)에 맞는 목록 항목 */
export const findCodeLanguage = (value) => {
  const name = baseCodeLanguage(value);
  if (!name) return null;
  return findListedLanguage(name);
};

/**
 * 목록에서 언어를 골랐을 때 저장할 이름. 실행 코드 블록(python-exec)에서 실행할 수 있는 다른 언어를 고르면 -exec를 이어 붙인다
 * (javascript-exec): 교재 원고의 실행 표시를 말없이 잃지 않게. 같은 언어를 다시 고르면 그대로, 실행하지 않는 언어(java 등)는 뗀다.
 */
export const languageAfterPick = (current, picked) => {
  if (!picked || !isExecLanguage(current)) return picked;
  if (findCodeLanguage(current)?.id === picked) return current;
  return EXEC_LANGUAGES.includes(picked) ? `${picked}-exec` : picked;
};

/** 언어 이름: 목록에 있으면 이름(JavaScript, python-exec도 Python), 없으면 원고에 적힌 그대로 */
export const codeLanguageName = (value) => (value ? findCodeLanguage(value)?.label || value : PLAIN_LABEL);

/**
 * 언어 단추에 보일 이름. 교재 읽기 화면이 실행하는 실행 코드 블록(python-exec 등)은 'Python 실행'으로 보여
 * 일반 코드 블록과 구분한다(2026-11-13 요청 — 'Python'만 보여 실행 블록인지 화면에서 알 수 없었다).
 * 저장하는 이름은 원고 그대로다. 읽기 화면이 실행하지 않는 언어(ruby-exec 등)에는 '실행'을 붙이지 않는다.
 */
export const codeLanguageLabel = (value) => {
  const name = codeLanguageName(value);
  return isExecLanguage(value) && EXEC_LANGUAGES.includes(findCodeLanguage(value)?.id) ? `${name} 실행` : name;
};

/**
 * 검색어에 맞는 언어 목록. 맨 앞은 언어 없음(일반 텍스트)이고, 목록에 없는 이름은 "그대로 쓰기" 항목으로 붙인다.
 * @returns {{ id: string|null, label: string, custom?: boolean }[]}
 */
export const filterCodeLanguages = (query) => {
  const q = query.trim().toLowerCase();
  const plain = { id: null, label: PLAIN_LABEL };
  if (!q) return [plain, ...CODE_LANGUAGES];
  const matches = CODE_LANGUAGES.filter((language) =>
    [language.id, language.label, ...(language.aliases || [])].some((word) => word.toLowerCase().includes(q))
  );
  // 이름이 검색어로 시작하는 언어를 앞에 둔다 (p → Python·PHP가 JavaScript보다 먼저)
  const starts = (language) => [language.id, language.label.toLowerCase(), ...(language.aliases || [])].some((word) => word.startsWith(q));
  matches.sort((a, b) => Number(starts(b)) - Number(starts(a)));
  const result = PLAIN_LABEL.includes(q) || "plain".startsWith(q) ? [plain, ...matches] : matches;
  // 언어 이름에는 공백·백틱을 쓸 수 없다 (```언어 한 줄로 저장한다)
  // python-exec처럼 -exec를 붙인 이름은 목록 항목이 아니므로 그대로 쓸 수 있게 둔다
  if (!findListedLanguage(q) && /^[^\s`]+$/.test(q)) result.push({ id: q, label: q, custom: true });
  return result;
};
