import type { CodeLibraryPackage } from "../../domain/codeTypes";

export const codeLibraryPackages: CodeLibraryPackage[] = [
  {
    id: "transforms-python-api",
    name: "transforms-python-api",
    descriptionKey: "code.libraries.transformsPythonDescription",
    installed: true
  },
  {
    id: "transforms-adapters",
    name: "transforms-external-systems",
    descriptionKey: "code.libraries.transformsAdaptersDescription"
  },
  {
    id: "foundry-transforms-lib",
    name: "foundry-transforms-lib",
    descriptionKey: "code.libraries.foundryTransformsDescription",
    installed: true
  },
  {
    id: "pyspark",
    name: "pyspark",
    descriptionKey: "code.libraries.pysparkDescription",
    installed: true
  },
  {
    id: "pandas",
    name: "pandas",
    descriptionKey: "code.libraries.pandasDescription",
    installed: true
  }
];
