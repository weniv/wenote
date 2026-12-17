// 글꼴 조각을 받은 뒤 편집기 글자를 다시 그린다.
// Pretendard는 글자 범위마다 조각(unicode-range)으로 나뉘어, 처음 치는 글자의 조각은 치는 순간 받아 온다.
// Chrome은 조각이 도착해도 편집 중인 줄을 다시 그리지 않을 때가 있어, 제목(굵은 글꼴이라 받아 둔 조각이 적다)에
// 한글을 치면 글자가 안 보이다가 블록을 눌러야 보였다. 조각이 도착하면 그림자 없는 글자 그림자를
// 한 프레임 붙였다 떼어 편집기 전체를 다시 그리게 한다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

export const FONT_REPAINT_ATTRIBUTE = "data-font-repaint";

export const FontRepaint = Extension.create({
  name: "fontRepaint",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("fontRepaint"),
        view: (view) => {
          const fonts = typeof document === "undefined" ? null : document.fonts;
          if (!fonts?.addEventListener) return {};
          let frame = 0;
          const repaint = () => {
            if (frame) return;
            frame = requestAnimationFrame(() => {
              view.dom.setAttribute(FONT_REPAINT_ATTRIBUTE, "");
              frame = requestAnimationFrame(() => {
                frame = 0;
                view.dom.removeAttribute(FONT_REPAINT_ATTRIBUTE);
              });
            });
          };
          fonts.addEventListener("loadingdone", repaint);
          return {
            destroy() {
              fonts.removeEventListener("loadingdone", repaint);
              cancelAnimationFrame(frame);
            },
          };
        },
      }),
    ];
  },
});
