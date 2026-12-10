import type { CodeLibraryPackage } from "../../domain/codeTypes";

export const codeLibraryPackages: CodeLibraryPackage[] = [
  {
    id: "zod",
    name: "zod",
    spec: "3.24.2",
    descriptionKey: "code.libraries.zodDescription"
  },
  {
    id: "date-fns",
    name: "date-fns",
    spec: "4.1.0",
    descriptionKey: "code.libraries.dateFnsDescription"
  },
  {
    id: "lodash",
    name: "lodash",
    spec: "4.17.21",
    descriptionKey: "code.libraries.lodashDescription"
  }
];
