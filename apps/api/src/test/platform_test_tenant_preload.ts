const TEST_TENANT_SCOPE_SYMBOL = Symbol.for("foundry-platform.test-tenant-scope");

if (process.env.FOUNDRY_TEST_TENANT_PRELOAD !== "enabled") {
  throw new Error("the platform test tenant preload requires the explicit test-runner capability");
}

if (!process.argv.some((argument) => argument.endsWith("platform_tenant_scope.test.ts"))) {
  Object.defineProperty(globalThis, TEST_TENANT_SCOPE_SYMBOL, {
    configurable: true,
    value: Object.freeze({ organizationId: "platform", spaceId: "platform-default" })
  });
}
