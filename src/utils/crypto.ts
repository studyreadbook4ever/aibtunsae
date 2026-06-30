export function randomId(prefix: string): string {
  const cryptoSource = globalThis.crypto;
  if (typeof cryptoSource?.randomUUID === "function") {
    return `${prefix}_${cryptoSource.randomUUID().replaceAll("-", "")}`;
  }

  const bytes = new Uint8Array(16);
  if (typeof cryptoSource?.getRandomValues === "function") {
    cryptoSource.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

export async function hmacSha256Hex(secret: string, material: string): Promise<string> {
  const cryptoSource = globalThis.crypto;
  if (cryptoSource?.subtle) {
    const key = await cryptoSource.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signature = await cryptoSource.subtle.sign("HMAC", key, new TextEncoder().encode(material));
    return bytesToHex(new Uint8Array(signature));
  }

  const nodeCrypto = await import("node:crypto");
  return nodeCrypto.createHmac("sha256", secret).update(material).digest("hex");
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
