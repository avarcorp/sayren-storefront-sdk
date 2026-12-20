import assert from "node:assert/strict";

for (const [entry, name] of Object.entries({
  "": "createStorefrontClient",
  "/analytics": "createAnalytics",
  "/auth": "createStorefrontAuth",
  "/payments": "createPayments",
  "/server": "buyerTokenOf",
})) {
  const specifier = `@sayren/storefront-sdk${entry}`;
  const sdk = await import(specifier);
  assert.equal(typeof sdk[name], "function", `${specifier} is missing ${name}`);
  console.log("OK", specifier);
}
