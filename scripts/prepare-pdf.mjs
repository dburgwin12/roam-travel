import { mkdir, copyFile, cp } from 'node:fs/promises';
import { resolve } from 'node:path';
const source=resolve('node_modules/pdfjs-dist');
const output=resolve('public/pdf');
await mkdir(output,{recursive:true});
for(const file of ['pdf.min.mjs','pdf.worker.min.mjs'])await copyFile(resolve(source,'legacy/build',file),resolve(output,file));
for(const dir of ['cmaps','standard_fonts','wasm','iccs'])await cp(resolve(source,dir),resolve(output,dir),{recursive:true});
await copyFile(resolve(source,'LICENSE'),resolve(output,'PDFJS-LICENSE.txt'));
