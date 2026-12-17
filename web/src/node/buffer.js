// 브라우저에서 쓰는 Buffer (desktop/main의 파일 모듈이 쓰는 만큼만): utf8·utf16le·base64 바꾸기와 swap16.

const toBase64 = (bytes) => {
  let binary = "";
  const CHUNK = 0x8000;
  for (let index = 0; index < bytes.length; index += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(index, index + CHUNK));
  }
  return btoa(binary);
};

const fromBase64 = (text) => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const utf16le = (text) => {
  const bytes = new Uint8Array(text.length * 2);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    bytes[index * 2] = code & 0xff;
    bytes[index * 2 + 1] = code >> 8;
  }
  return bytes;
};

export class Buffer extends Uint8Array {
  static from(value, encoding) {
    if (typeof value === "string") {
      const enc = String(encoding || "utf8").toLowerCase();
      if (enc === "base64") return Buffer.wrap(fromBase64(value));
      if (enc === "utf16le" || enc === "utf-16le" || enc === "ucs2") return Buffer.wrap(utf16le(value));
      return Buffer.wrap(new TextEncoder().encode(value));
    }
    if (value instanceof ArrayBuffer) return Buffer.wrap(new Uint8Array(value.slice(0)));
    // 다른 화면(iframe)에서 온 Uint8Array도 받는다 (instanceof는 화면마다 달라 쓰지 않는다)
    if (ArrayBuffer.isView(value)) return Buffer.wrap(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
    if (Array.isArray(value)) return Buffer.wrap(Uint8Array.from(value));
    throw new TypeError("Buffer.from: 알 수 없는 값");
  }

  static wrap(bytes) {
    return new Buffer(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  static isBuffer(value) {
    return value instanceof Buffer;
  }

  static concat(list) {
    const total = list.reduce((sum, item) => sum + item.length, 0);
    const out = new Buffer(total);
    let offset = 0;
    for (const item of list) {
      out.set(item, offset);
      offset += item.length;
    }
    return out;
  }

  toString(encoding = "utf8") {
    const enc = String(encoding).toLowerCase();
    const view = new Uint8Array(this.buffer, this.byteOffset, this.byteLength);
    if (enc === "base64") return toBase64(view);
    if (enc === "utf16le" || enc === "utf-16le" || enc === "ucs2") return new TextDecoder("utf-16le").decode(view);
    return new TextDecoder("utf-8").decode(view);
  }

  swap16() {
    for (let index = 0; index + 1 < this.length; index += 2) {
      const first = this[index];
      this[index] = this[index + 1];
      this[index + 1] = first;
    }
    return this;
  }
}

export default { Buffer };
