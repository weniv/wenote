"use client";

// 말로 입력하기: 브라우저 음성 인식(Web Speech API, 한국어). 크롬·엣지·사파리(iOS 14.5+)에서 되고, 없으면 supported가 false다.
// 누르면 듣기 시작하고 정지(stop)를 누를 때까지 계속 듣는다(Claude 앱처럼). 말을 잠깐 멈춰 브라우저가 듣기를 끝내도
// 저절로 다시 듣는다. 듣는 동안 글자를 interim으로 보여 주고, 정지하면 그때까지 들은 글로 onFinal(글)을 부른다.
// 아무 말 없이 오래(다시 듣기 IDLE_RESTARTS번, 크롬 기준 약 40초) 있으면 마이크를 켜 둔 채 잊지 않게 저절로 멈춘다.
import { useCallback, useEffect, useRef, useState } from "react";

const recognitionClass = () =>
  typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null;

const ERROR_TEXT = {
  "not-allowed": "마이크를 쓸 수 있게 허용해 주세요.",
  "service-not-allowed": "마이크를 쓸 수 있게 허용해 주세요.",
  "no-speech": "말소리가 들리지 않았어요. 다시 눌러 말해 주세요.",
  "audio-capture": "마이크를 찾지 못했어요.",
  network: "음성을 알아듣지 못했어요. 다시 해 주세요.",
};

// 말 없이 다시 듣기만 이만큼 이어지면 멈춘다
const IDLE_RESTARTS = 5;

const squash = (text) => text.replace(/\s+/g, "");

// 들은 말 조각을 잇는다. 안드로이드 크롬·사파리는 연속 듣기에서 앞서 확정한 말을 다음 결과에 다시 담아
// 보내므로("금요일" 뒤에 "금요일 2시 미팅"), 앞 말로 시작하는 조각은 덧붙이지 않고 바꾼다 (11/6 일정 두 번 들어감).
export const addHeard = (pieces, piece) => {
  const text = piece.replace(/\s+/g, " ").trim();
  if (!text) return pieces;
  const key = squash(text);
  if (pieces.length && key.startsWith(squash(pieces.join("")))) return [text];
  const last = pieces[pieces.length - 1];
  if (last && key.startsWith(squash(last))) return [...pieces.slice(0, -1), text];
  return [...pieces, text];
};

/**
 * @param {{ onFinal: (text: string) => void, lang?: string }} options
 * @returns {{ supported: boolean, listening: boolean, interim: string, error: string, start: () => void, stop: () => void }}
 */
export default function useSpeechInput({ onFinal, lang = "ko-KR" }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);
  // 사용자가 정지를 눌렀는지 (onend에서 다시 들을지 끝낼지 가른다)
  const stoppedRef = useRef(false);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  // 서버 렌더와 어긋나지 않게 그린 뒤에 확인한다
  useEffect(() => setSupported(Boolean(recognitionClass())), []);
  useEffect(
    () => () => {
      stoppedRef.current = true;
      recognitionRef.current?.abort?.();
    },
    [],
  );

  const stop = useCallback(() => {
    stoppedRef.current = true;
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Recognition = recognitionClass();
    if (!Recognition || recognitionRef.current) return;
    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;
    // 앞서 끝난 듣기에서 들은 말 조각, 그리고 이번 듣기까지 더한 조각 (확정 안 된 말까지)
    let earlier = [];
    let heard = [];
    let failed = false;
    let idle = 0;
    stoppedRef.current = false;
    recognition.onresult = (event) => {
      idle = 0;
      // resultIndex부터 이어 붙이면 브라우저가 다시 보낸 말이 두 번 들어간다: 이번 듣기의 결과 전체로 매번 새로 만든다
      heard = Array.from(event.results, (result) => result[0].transcript).reduce(addHeard, earlier);
      setInterim(heard.join(" "));
    };
    recognition.onerror = (event) => {
      // 말 없음은 다시 듣기로 넘긴다. 정지·권한·마이크 문제만 끝낸다
      if (event.error === "aborted" || event.error === "no-speech") return;
      failed = true;
      setError(ERROR_TEXT[event.error] || "음성을 알아듣지 못했어요. 다시 해 주세요.");
    };
    const finish = () => {
      recognitionRef.current = null;
      setListening(false);
      // 정지를 누를 때 아직 확정되지 않은 말까지 넣는다
      const text = heard.join(" ");
      setInterim("");
      if (text) onFinalRef.current?.(text);
    };
    recognition.onend = () => {
      if (!stoppedRef.current && !failed && idle < IDLE_RESTARTS) {
        idle += 1;
        // 브라우저가 듣기를 끝냈을 뿐: 여기까지 들은 말(확정 안 된 말까지)을 굳히고 다시 듣는다
        earlier = heard;
        try {
          recognition.start();
          return;
        } catch {
          // 다시 시작하지 못하면 여기까지 들은 글로 끝낸다
        }
      }
      finish();
    };
    recognitionRef.current = recognition;
    setError("");
    setInterim("");
    setListening(true);
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError("음성을 알아듣지 못했어요. 다시 해 주세요.");
    }
  }, [lang]);

  return { supported, listening, interim, error, start, stop };
}
