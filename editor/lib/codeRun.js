// 코드 블록 [실행] 자리 (codeBlockView.js가 쓴다)
//
// wenote에는 실행기가 없다. 편집기를 가져다 쓰는 화면이 ContentEditor의 codeRunner로 실행기를 넘기면
// 그 실행기가 다룰 수 있는 언어의 코드 블록에만 머리줄 [실행] 단추와 결과 칸이 생긴다. 넘기지 않으면 단추도 칸도 없다.
// 실행 결과는 화면에만 그린다. 문서(마크다운·함께 쓰는 문서)에는 코드만 남는다.
//
// 실행기 모양 (호스트가 만든다)
//   {
//     languages: ["python", "javascript"],   // 실행할 수 있는 언어 (codeLanguages.js의 id). py·js 같은 줄임말도 따라온다
//     attach({ panel, language, code, setBusy }) → { run(), stop(), update({ language, code }), destroy() }
//       panel: 코드 아래 결과 칸(빈 div). 호스트가 입력 칸·결과를 그린다. 그릴 것이 없으면 비워 두면 칸도 보이지 않는다.
//       setBusy(boolean): 실행 중이면 true → 단추가 [중지]로 바뀐다.
//   }
// attach는 블록이 실행할 수 있는 언어가 될 때 한 번 부르고, 다른 언어로 바뀌거나 블록이 사라지면 destroy한다.
// attach에서는 무거운 것(실행기 내려받기 등)을 하지 말 것: 페이지를 열 때 블록마다 불린다. [실행]을 누를 때 받는다.
import { findCodeLanguage } from "./codeLanguages";

/** 실행기 모양이 맞는지 (아니면 없는 것으로 본다) */
export const isCodeRunner = (runner) =>
  Boolean(runner && typeof runner.attach === "function" && Array.isArray(runner.languages) && runner.languages.length);

/** 이 언어(원고에 적힌 이름)를 실행기가 돌릴 수 있으면 목록 id(python 등), 아니면 null */
export const runnableLanguage = (runner, language) => {
  if (!isCodeRunner(runner)) return null;
  const id = findCodeLanguage(language)?.id;
  return id && runner.languages.includes(id) ? id : null;
};

/**
 * 코드 블록 하나의 실행 자리. 화면(DOM)은 codeBlockView가 그리고, 여기서는 실행기를 붙이고 떼는 것만 맡는다.
 * @param {object|null} runner 호스트가 넘긴 실행기 (없으면 아무것도 하지 않는다)
 * @param {{ panel: HTMLElement, onState: (state: { language: string|null, busy: boolean }) => void }} options
 */
export const createCodeRunSlot = (runner, { panel, onState = () => {} }) => {
  let handle = null;
  let language = null;
  let busy = false;
  let destroyed = false;

  const emit = () => onState({ language, busy });

  const detach = () => {
    const old = handle;
    handle = null;
    busy = false;
    try {
      old?.destroy?.();
    } catch {
      // 호스트가 정리하다 실패해도 편집기는 계속 쓴다
    }
  };

  return {
    /** 블록이 바뀔 때마다 부른다. 실행할 수 있는 언어 id(또는 null)를 돌려준다 */
    sync({ language: written, code }) {
      if (destroyed) return null;
      const next = runnableLanguage(runner, written);
      if (next !== language) {
        detach();
        language = next;
        if (next) {
          handle = runner.attach({
            panel,
            language: next,
            code,
            setBusy: (value) => {
              if (destroyed || !handle) return;
              busy = Boolean(value);
              emit();
            },
          });
        }
        emit();
      } else if (handle) {
        handle.update?.({ language, code });
      }
      return language;
    },
    /** [실행]·[중지] 단추 */
    toggle() {
      if (!handle) return;
      if (busy) handle.stop?.();
      else handle.run?.();
    },
    get language() {
      return language;
    },
    get busy() {
      return busy;
    },
    destroy() {
      if (destroyed) return;
      detach();
      destroyed = true;
      language = null;
    },
  };
};
