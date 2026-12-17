// 브라우저에서 쓰는 process (desktop/main의 파일 모듈이 보는 것만). 웹판의 경로는 대소문자를 그대로 비교한다.
const process = { platform: "linux", pid: 1, env: {}, cwd: () => "/" };
export default process;
