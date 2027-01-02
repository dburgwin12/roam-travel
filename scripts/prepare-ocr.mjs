import { mkdir, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const output = resolve('public/ocr');
await mkdir(output,{recursive:true});
await copyFile('node_modules/tesseract.js/dist/worker.min.js',resolve(output,'worker.min.js'));
await copyFile('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',resolve(output,'eng.traineddata.gz'));
for(const basename of ['tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js']){
  await copyFile('node_modules/tesseract.js-core/'+basename,resolve(output,basename));
}
await copyFile('node_modules/tesseract.js-core/LICENSE',resolve(output,'TESSERACT-LICENSE.txt'));
await copyFile('node_modules/tesseract.js/LICENSE.md',resolve(output,'TESSERACT-JS-LICENSE.md'));
