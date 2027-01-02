import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKING_IMPORT_ACCEPT, MAX_IMPORT_SCREENSHOTS, MAX_IMPORT_SCREENSHOT_BYTES, MAX_IMPORT_PDF_BYTES,
  validateBookingImportFiles, filesFromBookingTransfer, isBookingFileTransfer, includesBookingClipboardImage,
} from '../src/lib/booking-import-files.ts';

const image=(name='screen.png',type='image/png')=>new File(['image bytes'],name,{type,lastModified:1234});
const pdf=(name='booking.pdf',type='application/pdf')=>new File(['%PDF-1.7\n'],name,{type,lastModified:5678});
function sized(file,bytes){Object.defineProperty(file,'size',{value:bytes});return file;}

test('one PDF is routed to the PDF reader; supported screenshots retain input order',()=>{
  const one=pdf();
  assert.deepEqual(validateBookingImportFiles([one]),{kind:'pdf',file:one});
  const screenshots=[image(),image('page2.jpg','image/jpeg'),image('page3.webp','image/webp')];
  assert.deepEqual(validateBookingImportFiles(screenshots),{kind:'screenshots',files:screenshots});
  assert.ok(BOOKING_IMPORT_ACCEPT.includes('application/pdf'));
  assert.ok(BOOKING_IMPORT_ACCEPT.includes('image/webp'));
});

test('valid six-image batch accepted; mixed, multi-PDF and oversized batch refused entirely',()=>{
  const six=Array.from({length:MAX_IMPORT_SCREENSHOTS},(_,i)=>image('page'+i+'.png'));
  assert.equal(validateBookingImportFiles(six).kind,'screenshots');
  assert.match(validateBookingImportFiles([...six,image()]).error,/six/i);
  assert.match(validateBookingImportFiles([pdf(),pdf('other.pdf')]).error,/one PDF/i);
  assert.match(validateBookingImportFiles([image(),pdf()]).error,/not both/i);
  assert.match(validateBookingImportFiles([pdf()],{screenshotsOnly:true}).error,/screenshots only/i);
});

test('size bounds match actual PDF/OCR readers, including empty-file rejection',()=>{
  assert.equal(validateBookingImportFiles([sized(pdf(),MAX_IMPORT_PDF_BYTES)]).kind,'pdf');
  assert.match(validateBookingImportFiles([sized(pdf(),MAX_IMPORT_PDF_BYTES+1)]).error,/20 MB/);
  assert.equal(validateBookingImportFiles([sized(image(),MAX_IMPORT_SCREENSHOT_BYTES)]).kind,'screenshots');
  assert.match(validateBookingImportFiles([image(),sized(image('large.png'),MAX_IMPORT_SCREENSHOT_BYTES+1)]).error,/15 MB/);
  assert.match(validateBookingImportFiles([new File([],'empty.pdf',{type:'application/pdf'})]).error,/empty/i);
  assert.equal(validateBookingImportFiles([]).kind,'invalid');
});

test('unsupported MIME rejected; blank MIME with allowed extension gets safe decoder-compatible type',()=>{
  assert.equal(validateBookingImportFiles([image('fake.jpg','application/x-msdownload')]).kind,'invalid');
  assert.equal(validateBookingImportFiles([image('animation.gif','image/gif')]).kind,'invalid');
  assert.equal(validateBookingImportFiles([image('capture.heic','image/heic')]).kind,'invalid');
  assert.equal(validateBookingImportFiles([image('folder','')]).kind,'invalid');
  const blankImage=image('CAPTURE.JPEG','');
  const normalized=validateBookingImportFiles([blankImage]);
  assert.equal(normalized.kind,'screenshots');
  assert.equal(normalized.files[0].type,'image/jpeg');
  assert.equal(normalized.files[0].size,blankImage.size);
  assert.equal(normalized.files[0].lastModified,blankImage.lastModified);
  const blankPdf=pdf('booking.PDF','');
  assert.equal(validateBookingImportFiles([blankPdf]).file.type,'application/pdf');
});

test('clipboard files and items fallback avoids duplicates and does not intercept text',()=>{
  const first=image('clipboard.png');
  const second=image('other.png');
  const fileItem={kind:'file',getAsFile:()=>second};
  const stringItem={kind:'string',getAsFile:()=>{throw new Error('Not a file');}};
  assert.deepEqual(filesFromBookingTransfer({files:[first],items:[fileItem]}),[first]);
  assert.deepEqual(filesFromBookingTransfer({files:[],items:[stringItem,fileItem]}),[second]);
  assert.deepEqual(filesFromBookingTransfer({files:[],items:[stringItem]}),[]);
  assert.deepEqual(filesFromBookingTransfer(null),[]);
  assert.equal(includesBookingClipboardImage([first]),true);
  assert.equal(includesBookingClipboardImage([image('unsupported.gif','image/gif')]),true);
  assert.equal(includesBookingClipboardImage([pdf()]),false);
  assert.equal(includesBookingClipboardImage([]),false);
});

test('detects protected file drags but not ordinary text or URL drags',()=>{
  assert.equal(isBookingFileTransfer({types:['Files'],files:[],items:[]}),true);
  assert.equal(isBookingFileTransfer({types:[],files:[],items:[{kind:'file'}]}),true);
  assert.equal(isBookingFileTransfer({types:[],files:[pdf()],items:[]}),true);
  assert.equal(isBookingFileTransfer({types:['text/plain','text/uri-list'],files:[],items:[{kind:'string'}]}),false);
  assert.equal(isBookingFileTransfer(null),false);
});
