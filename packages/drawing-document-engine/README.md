# Drawing Document Engine

This standalone package provides PDF inspection, page and bounded region rendering, visual comparison, and streamed indexing of native text and geometry. Hosts supply an authorized document loader. Indexed output can be written through the blob store interface.

## Build and verify

Use Node.js 22.12 or newer, and Python with PyMuPDF 1.27.2.3 and Pillow 12.3.0 installed.

```sh
npm ci
npm run build
npm test
npm run test:native
```

Set `DRAWING_DOCUMENT_TEST_PYTHON` if the Python executable is outside the default path. The native smoke test creates its own synthetic PDF and verifies PNG rendering and streamed native text and geometry.

Import `createDrawingDocumentEngine` from `@foundry-platform/drawing-document-engine`. Configure its Python executable and give each operation the source size, SHA-256 digest, and a lazy byte loader. A single engine instance shares admission across rendering and indexing.

The public engine indexes PDF text already present in the document. Image-only text recognition requires a separate integration and qualification.
