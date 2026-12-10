# CAD and native PDF connector

The connector runs outside the API process. It can read drawings and emit normalized records and artifacts for Data Connection, Ontology, and takeoff workflows. For native PDFs it can render pages and regions and index available text and vector geometry.

## Build the service

After installing the repository's Node dependencies and building its workspace packages, run these commands from `apps/connectors`.

```powershell
npx tsc -p tsconfig.cad.public.build.json
node tools/package_cad_runtime.mjs dist dist-cad-runtime public
```

The packager writes a fresh `dist-cad-runtime` directory. From that directory, `npm run start:cad-takeoff` starts the packaged service once its runtime dependencies are provisioned.

## Configure the runtime

- Provision the required external CAD kernel and DWG reader. The source release and the generated Node runtime omit those binaries. Configure their paths and pins with the [connector deployment options](../../../apps/connectors/src/vendors/cad_takeoff/server_core.ts).
- Set `CAD_CONNECTOR_SERVICE_TOKEN` to a locally stored shared secret for authenticated calls and give the API the same value. Set the API's `CAD_CONNECTOR_SERVICE_URL` to the connector's address.
- For native PDF operations, install the pinned Python dependencies in [the native engine setup guide](../../../packages/drawing-document-engine/README.md). Set `CAD_PDF_ENABLED=true` and `CAD_PDF_STORAGE_ROOT` to a dedicated directory. Use `CAD_PDF_PYTHON_EXECUTABLE` if the connector should use a specific interpreter.

The [CAD plugin registry example](platform-plugin-registry.example.json) shows how to enable the connector in an existing plugin registry. The [deployment guide](../../deployment/README.md) covers platform setup.
