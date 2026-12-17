import assert from "node:assert/strict";
import test from "node:test";
import { HTML_PREVIEW_CSP, HTML_PREVIEW_LOCAL_CSP, htmlPreviewPolicies } from "../editor/lib/htmlPreviewPolicy.js";

test("HTML previews default to blocking remote CSS, images, fonts and media", () => {
  assert.deepEqual(htmlPreviewPolicies(), [HTML_PREVIEW_CSP, HTML_PREVIEW_LOCAL_CSP]);
  assert.equal(HTML_PREVIEW_LOCAL_CSP, "style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src 'none'");
});

test("credentialless previews may load HTTPS assets, with no user scripts or active documents", () => {
  assert.deepEqual(htmlPreviewPolicies({ allowRemote: true }), [HTML_PREVIEW_CSP]);
  for (const directive of ["script-src 'none'", "connect-src 'none'", "frame-src 'none'", "object-src 'none'", "form-action 'none'", "base-uri 'none'"]) assert.ok(HTML_PREVIEW_CSP.includes(directive));
});

test("only the internal size script gets a nonce; fallback restrictions still apply", () => {
  for (const allowRemote of [false, true]) {
    const policies = htmlPreviewPolicies({ allowRemote, nonce: "123-456" });
    assert.equal(policies[0], HTML_PREVIEW_CSP.replace("script-src 'none'", "script-src 'nonce-123-456'"));
    assert.equal(policies.length, allowRemote ? 1 : 2);
  }
  assert.throws(() => htmlPreviewPolicies({ nonce: "x' 'unsafe-inline" }));
});
