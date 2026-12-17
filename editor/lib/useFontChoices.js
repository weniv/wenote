import { useSyncExternalStore } from "react";
import { FONT_CHOICES, choicesFromLocalFonts } from "./fontChoices.js";

let snapshot = { choices: FONT_CHOICES, loading: false, loaded: false, error: "" };
const listeners = new Set();
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const update = (value) => { snapshot = { ...snapshot, ...value }; listeners.forEach((listener) => listener()); };
const load = async () => {
  if (snapshot.loading) return;
  update({ loading: true, error: "" });
  try {
    if (typeof window.queryLocalFonts !== "function") throw new Error("이 환경에서는 설치된 글꼴을 불러올 수 없어요.");
    const fonts = await window.queryLocalFonts();
    update({ choices: [...FONT_CHOICES, ...choicesFromLocalFonts(fonts)], loaded: true });
  } catch (error) {
    update({ error: error.name === "NotAllowedError" ? "글꼴 접근이 허용되지 않았어요. 다시 시도해 주세요." : error.message });
  } finally { update({ loading: false }); }
};

export const useFontChoices = () => ({ ...useSyncExternalStore(subscribe, () => snapshot, () => snapshot), load });
