/** Recognize user-selected screenshots entirely in the browser.
 * Raw images and text never leave this device; worker/data come from this site's static files.
 */
export async function recognizeBookingScreenshotPages(files: File[], onProgress?: (status: string) => void): Promise<string[]> {
  if (!files.length || files.length > 6) throw new Error('Choose one to six screenshots.');
  for (const file of files) {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error('Choose JPG, PNG or WebP screenshots.');
    if (file.size > 15 * 1024 * 1024) throw new Error('Choose screenshots under 15 MB each.');
  }
  const {createWorker, PSM} = await import('tesseract.js');
  const base = window.location.origin + '/ocr';
  onProgress?.('Preparing local text recognition…');
  const worker = await createWorker('eng',1,{
    workerPath:base+'/worker.min.js', corePath:base, langPath:base,
    workerBlobURL:false, cacheMethod:'none',
    logger: message => {if(message.status==='recognizing text') onProgress?.('Reading screenshot… '+Math.round(message.progress*100)+'%');},
  });
  try {
    await worker.setParameters({tessedit_pageseg_mode:PSM.AUTO});
    const texts:string[]=[];
    for (const [i,file] of files.entries()) {
      onProgress?.('Reading screenshot '+(i+1)+' of '+files.length+'…');
      const image=await createImageBitmap(file);
      try{
        const ratio=Math.min(1,2600/Math.max(image.width,image.height));
        const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
        const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Could not prepare the screenshot.');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const result=await worker.recognize(canvas);
        texts.push(result.data.text);
      }finally{image.close();}
    }
    return texts;
  }finally{await worker.terminate();}
}

export async function recognizeBookingScreenshots(files: File[], onProgress?: (status: string) => void): Promise<string> {
  return (await recognizeBookingScreenshotPages(files,onProgress)).join('\n\n').trim().slice(0,28000);
}
