// 브라우저에서 쓰는 node:child_process (웹판에서는 쓰이지 않는다. textFile.cjs가 불러오기만 하고, 부르는 곳은 Windows 데스크톱뿐이다)
export const execFile = () => {
  throw new Error("웹판에서는 쓸 수 없어요.");
};
export default { execFile };
