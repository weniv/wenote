// 브라우저에서 쓰는 node:os (웹판에서는 쓰이지 않는다. 불러오기만 되게 둔다)
export const tmpdir = () => "/";
export const userInfo = () => ({ username: "" });
export default { tmpdir, userInfo };
