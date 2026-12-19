// 저장·내보내기 같은 실패 안내에 쓸 쉬운 우리말 이유. 영어 시스템 오류 문장(ENOENT: no such file …)을 그대로 보여 주지 않는다.
// 데스크톱 메인(main.cjs)과 웹판 바깥 틀(web/src/shell/main.js)이 함께 쓴다.

const BY_CODE = {
  EACCES: "이 위치에 쓸 권한이 없어요.",
  EPERM: "이 위치에 쓸 권한이 없어요.",
  ENOSPC: "저장할 공간이 부족해요.",
  EDQUOT: "저장 공간 한도를 넘었어요.",
  EBUSY: "다른 프로그램이 파일을 쓰고 있어요.",
  ENAMETOOLONG: "파일 이름이나 경로가 너무 길어요.",
  EISDIR: "같은 이름의 폴더가 있어요.",
  ENOTDIR: "경로 중간에 폴더가 아닌 것이 있어요.",
  EROFS: "읽기 전용이라 쓸 수 없어요.",
  ENOENT: "폴더나 파일을 찾지 못했어요.",
  EEXIST: "같은 이름이 이미 있어요.",
  EMFILE: "열려 있는 파일이 너무 많아요.",
  ENFILE: "열려 있는 파일이 너무 많아요.",
  EIO: "저장 장치나 네트워크 드라이브에서 읽고 쓰지 못했어요.",
  EINVAL: "이 이름이나 위치에는 저장할 수 없어요.",
  ETIMEDOUT: "응답이 너무 늦어요. 연결을 확인해 보세요.",
  ENETUNREACH: "네트워크에 연결할 수 없어요.",
};

// 브라우저 파일 시스템(File System Access)의 오류 이름
const BY_NAME = {
  NotAllowedError: "이 위치에 쓸 권한이 없어요.",
  SecurityError: "이 위치에 쓸 권한이 없어요.",
  QuotaExceededError: "저장할 공간이 부족해요.",
  NoModificationAllowedError: "다른 프로그램이 파일을 쓰고 있어요.",
  NotFoundError: "폴더나 파일을 찾지 못했어요.",
  TypeMismatchError: "같은 이름의 폴더가 있어요.",
  InvalidModificationError: "이 파일은 지금 바꿀 수 없어요.",
};

const hasKorean = (text) => /[가-힣]/.test(text);

/**
 * 오류의 이유를 해요체 한 문장으로 돌려준다.
 * 모르는 오류는 영어 원문 대신 일반 문구로 바꾸고, 우리가 만든 한국어 메시지는 그대로 쓴다.
 * @param {{ code?: string, name?: string, message?: string } | null | undefined} error
 * @param {{ place?: string }} [options] place: 쓸 권한이 없다고 알릴 곳의 말 ("이 폴더")
 */
const errorReason = (error, { place } = {}) => {
  const message = String(error?.message || "").trim();
  // EIO·EINVAL은 웹판 가상 파일 시스템이 구체적인 한국어 문장을 달아 던지므로 그 문장을 먼저 쓴다
  if ((error?.code === "EIO" || error?.code === "EINVAL") && message && hasKorean(message)) return message;
  const known = BY_CODE[error?.code] || BY_NAME[error?.name];
  if (known) return place && /권한/.test(known) ? `${place}에 쓸 권한이 없어요.` : known;
  if (message && hasKorean(message)) return message;
  // 이유를 모르는 오류는 화면에 코드를 붙이고, 원본은 로그에 남겨 나중에 원인을 찾을 수 있게 한다
  console.error("[wenote] 알 수 없는 오류:", error);
  const code = typeof error?.code === "string" && /^[A-Z0-9_]{2,24}$/.test(error.code) ? error.code : "";
  return code ? `알 수 없는 문제가 생겼어요(${code}). 다시 해 보세요.` : "알 수 없는 문제가 생겼어요. 다시 해 보세요.";
};

module.exports = { errorReason };
