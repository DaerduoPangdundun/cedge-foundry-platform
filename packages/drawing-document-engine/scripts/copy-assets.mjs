import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url));
const {DRAWING_DOCUMENT_ENGINE_BUNDLE:bundle}=await import(new URL('../dist/runtime.js',import.meta.url));
await fs.mkdir(path.join(root,'dist/assets'),{recursive:true});
// This is only this package's generated output, never a legacy/API asset tree.
const outputAssets=path.resolve(root,'dist/assets'),cache=path.resolve(outputAssets,'__pycache__');
if(!cache.startsWith(outputAssets+path.sep))throw new Error('Invalid generated cache path.');
await fs.rm(cache,{recursive:true,force:true});
for(const [name,expected] of Object.entries(bundle.assets)){
  const bytes=await fs.readFile(path.join(root,'src/assets',name));
  if(bytes.length!==expected.sizeBytes||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw new Error(`Asset seal changed: ${name}`);
  await fs.writeFile(path.join(root,'dist/assets',name),bytes);
}
await fs.writeFile(path.join(root,'dist/assets/bundle.json'),JSON.stringify(bundle,null,2)+'\n');
console.log(JSON.stringify({ok:true,bundleVersion:bundle.version,assets:Object.keys(bundle.assets).length,apiAssetsWritten:0}));
