import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const styleRoot = join(repoRoot, "apps", "foundry-web", "src", "styles");
const responsiveModuleRoot = join(styleRoot, "responsive");

const files = {
  foundation: join(styleRoot, "foundation.css"),
  layout: join(styleRoot, "layout.css"),
  responsive: join(styleRoot, "responsive.css")
};

const errors = [];

function read(file) {
  return readFileSync(file, "utf8");
}

function addError(message) {
  errors.push(message);
}

function cssBlocks(css) {
  const blocks = [];
  const blockRegex = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = blockRegex.exec(css)) !== null) {
    blocks.push({
      selector: match[1].trim().replace(/\s+/g, " "),
      body: match[2]
    });
  }
  return blocks;
}

const foundation = read(files.foundation);
const layout = read(files.layout);
const responsive = read(files.responsive);

const requiredTokens = [
  "--top-nav-height",
  "--product-rail-expanded-width",
  "--product-rail-collapsed-width",
  "--workspace-rail-width",
  "--inspector-min-width",
  "--inspector-max-width"
];

for (const token of requiredTokens) {
  if (!foundation.includes(token)) {
    addError(`Missing shell token in foundation.css: ${token}`);
  }
}

for (const literal of ["252px", "236px", "232px", "230px", "52px", "50px"]) {
  const directRailWidth = new RegExp(`--product-rail-width:\\s*${literal}\\s*;`);
  if (directRailWidth.test(foundation)) {
    addError(`foundation.css must assign --product-rail-width through shell tokens, not ${literal}.`);
  }
}

const forbiddenShellLiterals = /\b(?:252px|236px|232px|230px|52px|50px)\b/;
const shellDeclaration = /(?:grid-template-columns|grid-template-rows|height)\s*:[^;]+;/g;

for (const [name, css] of [["layout.css", layout], ["responsive.css", responsive]]) {
  for (const block of cssBlocks(css)) {
    if (!block.selector.includes(".main-grid")) continue;
    const declarations = block.body.match(shellDeclaration) ?? [];
    for (const declaration of declarations) {
      if (forbiddenShellLiterals.test(declaration)) {
        addError(`${name} ${block.selector} uses a shell pixel literal in "${declaration.trim()}". Use shell CSS variables.`);
      }
    }
  }
}

const expectedGlobalBreakpoints = ["1560", "1400", "1320", "1220", "1080", "980", "680"];
const responsiveImportRegex = /@import\s+["']\.\/responsive\/Responsive(\d+)\.css["'];/g;
const actualGlobalBreakpoints = [...responsive.matchAll(responsiveImportRegex)].map((match) => match[1]);
if (actualGlobalBreakpoints.join(",") !== expectedGlobalBreakpoints.join(",")) {
  addError(
    `responsive.css global breakpoints changed. Expected ${expectedGlobalBreakpoints.join(", ")}; got ${actualGlobalBreakpoints.join(", ")}. Update docs/foundry-responsive-design.md if intentional.`
  );
}

for (const breakpoint of actualGlobalBreakpoints) {
  const moduleCss = read(join(responsiveModuleRoot, `Responsive${breakpoint}.css`));
  const moduleBreakpoint = new RegExp(`@media\\s*\\(max-width:\\s*${breakpoint}px\\)`);
  if (!moduleBreakpoint.test(moduleCss)) {
    addError(`Responsive${breakpoint}.css must define @media (max-width: ${breakpoint}px).`);
  }
}

if (errors.length) {
  console.error("Foundry responsive contract check failed:");
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log("Foundry responsive contract check passed.");
