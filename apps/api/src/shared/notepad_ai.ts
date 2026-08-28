// Source-mode execution must load runtime validators, not only the package declaration file.
// Production builds still resolve #shared/notepad-ai through apps/api/package.json imports.
export * from "@foundry-platform/shared/notepad-ai";
