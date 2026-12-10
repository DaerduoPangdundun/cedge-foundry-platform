/** Verify the existing builder's sealed document before local-development srcDoc delivery. */
export async function verifyFreeApplicationSealedDocument(html: string, expectedSha256: string): Promise<boolean> {
  try {
    // The publication builder already caps the complete UTF-8 artifact at 2 MiB.
    if (!/^[a-f0-9]{64}$/u.test(expectedSha256) || !html || html.length > 2 * 1024 * 1024) return false;
    const bytes = new TextEncoder().encode(html);
    if (bytes.byteLength > 2 * 1024 * 1024) return false;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") !== expectedSha256) return false;

    // srcDoc has no artifact-response CSP header. Require the unchanged builder
    // envelope, with its exact bounded policy before any style/body/script.
    const envelope = /^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="([^"]+)"><meta name="viewport" content="width=device-width, initial-scale=1"><title>[^<]*<\/title><style>([\s\S]*)<\/style><\/head><body><div id="root"><\/div><script>([\s\S]*)<\/script><\/body><\/html>$/u.exec(html);
    if (!envelope || /<\/style/iu.test(envelope[2]!) || /<\/script/iu.test(envelope[3]!)) return false;
    const scriptDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(envelope[3]!)));
    const scriptHash = btoa(String.fromCharCode(...scriptDigest));
    return envelope[1] === `default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'`;
  } catch {
    // Missing WebCrypto or any verification failure must not execute a document.
    return false;
  }
}
