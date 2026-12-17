// node --test에서 편집기 본체를 그대로 불러오기 위한 로더.
// 본체는 번들러 방식으로 확장자 없이 import한다("./host"). Node에서는 .js를 붙여 찾는다.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(".") && context.parentURL) {
    const url = new URL(specifier, context.parentURL);
    if (!path.extname(url.pathname) && existsSync(fileURLToPath(url) + ".js")) {
      return { url: url.href + ".js", shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}
