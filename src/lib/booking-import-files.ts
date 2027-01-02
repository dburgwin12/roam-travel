/**
 * Shared, local-only selection validation for booking imports. Limits mirror
 * the actual local PDF and OCR readers; no content is read or uploaded here.
 */
export const MAX_IMPORT_SCREENSHOTS = 6;
export const MAX_IMPORT_SCREENSHOT_BYTES = 15 * 1024 * 1024;
export const MAX_IMPORT_PDF_BYTES = 20 * 1024 * 1024;
export const BOOKING_IMPORT_ACCEPT = '.pdf,application/pdf,image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

type BookingType = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
const supportedTypes = new Set<BookingType>(['application/pdf','image/png','image/jpeg','image/webp']);
export type BookingImportFileResult =
  | { kind: 'pdf'; file: File }
  | { kind: 'screenshots'; files: File[] }
  | { kind: 'invalid'; error: string };

function bookingType(file: File): BookingType | undefined {
  // Some browsers give local files an empty MIME type. Infer from the known
  // extensions only when MIME is absent; never override a contradictory
  // declared type. The PDF/image decoders still check the actual contents.
  const mime=file.type.toLowerCase();
  if(mime)return supportedTypes.has(mime as BookingType)?mime as BookingType:undefined;
  if(/\.pdf$/i.test(file.name))return 'application/pdf';
  if(/\.png$/i.test(file.name))return 'image/png';
  if(/\.jpe?g$/i.test(file.name))return 'image/jpeg';
  if(/\.webp$/i.test(file.name))return 'image/webp';
  return undefined;
}

function typedFile(file: File, type: BookingType): File {
  return file.type===type ? file : new File([file],file.name,{type,lastModified:file.lastModified});
}

export function validateBookingImportFiles(files: readonly File[], options: { screenshotsOnly?: boolean } = {}): BookingImportFileResult {
  if(!files.length)return {kind:'invalid',error:'Add a PDF or one to six screenshots.'};
  if(files.length>MAX_IMPORT_SCREENSHOTS)return {kind:'invalid',error:'Import one PDF or up to six screenshots at a time.'};
  const classified = files.map(file=>({file,type:bookingType(file)}));
  if(classified.some(item=>!item.type))return {kind:'invalid',error:'Choose PDF, JPG, PNG or WebP files only. Other formats are not supported.'};
  const pdfs=classified.filter(item=>item.type==='application/pdf');
  if(options.screenshotsOnly&&pdfs.length)return {kind:'invalid',error:'Paste screenshots only here. Drop or choose one PDF in the import area instead.'};
  if(pdfs.length&&pdfs.length!==classified.length)return {kind:'invalid',error:'Import a PDF or screenshots, not both in the same batch.'};
  if(pdfs.length>1)return {kind:'invalid',error:'Import one PDF at a time.'};
  if(files.some(file=>!Number.isFinite(file.size)||file.size<=0))return {kind:'invalid',error:'A selected file is empty. Choose files with visible booking details.'};
  if(pdfs.length){
    if(pdfs[0].file.size>MAX_IMPORT_PDF_BYTES)return {kind:'invalid',error:'Choose a PDF no larger than 20 MB.'};
    return {kind:'pdf',file:typedFile(pdfs[0].file,'application/pdf')};
  }
  if(files.some(file=>file.size>MAX_IMPORT_SCREENSHOT_BYTES))return {kind:'invalid',error:'Each screenshot must be no larger than 15 MB.'};
  return {kind:'screenshots',files:classified.map(item=>typedFile(item.file,item.type!))};
}

/** Handles browser clipboard implementations with files OR DataTransferItem. */
export function filesFromBookingTransfer(transfer: Pick<DataTransfer,'files'|'items'> | null | undefined): File[] {
  if(!transfer)return [];
  const direct=Array.from(transfer.files??[]);
  if(direct.length)return direct;
  return Array.from(transfer.items??[]).flatMap(item=>{
    if(item.kind!=='file')return [];
    try { const file=item.getAsFile();return file?[file]:[]; }
    catch { return []; }
  });
}

/** Detect file drags even when the browser protects the FileList until drop. */
export function isBookingFileTransfer(transfer: Pick<DataTransfer,'types'|'files'|'items'> | null | undefined): boolean {
  if(!transfer)return false;
  return Array.from(transfer.types??[]).includes('Files') ||
    Boolean(transfer.files?.length) ||
    Array.from(transfer.items??[]).some(item=>item.kind==='file');
}

/** Distinguish a clipboard image from an ordinary text paste. Unsupported image
 * types still count as an image paste so the validator can show a clear error. */
export function includesBookingClipboardImage(files: readonly File[]): boolean {
  return files.some(file=>/^image\//i.test(file.type)||(!file.type&&/\.(?:png|jpe?g|webp|gif|heic|heif|bmp|tiff?)$/i.test(file.name)));
}
