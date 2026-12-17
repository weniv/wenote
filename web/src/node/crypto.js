// 브라우저에서 쓰는 node:crypto (임시 이름에 쓰는 randomUUID만)
export const randomUUID = () => globalThis.crypto.randomUUID();
export default { randomUUID };
