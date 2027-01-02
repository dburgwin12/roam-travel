import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleCarouselRange,carouselCounter,carouselTarget} from '../src/lib/travel-carousel.ts';
test('phone partial peek does not count as fully visible',()=>{
 const cards=[{left:0,right:300},{left:314,right:614},{left:628,right:928}];
 const range=visibleCarouselRange(cards,{left:0,right:326});
 assert.deepEqual(range,{first:0,last:0});
 assert.equal(carouselCounter(range.first,range.last,3),'1 of 3');
 assert.equal(carouselTarget(range.first,range.last,3,1),1);
});
test('tablet two visible cards, next page and clamped previous',()=>{
 const range=visibleCarouselRange([{left:0,right:280},{left:294,right:574},{left:588,right:868}],{left:0,right:590});
 assert.deepEqual(range,{first:0,last:1});
 assert.equal(carouselCounter(range.first,range.last,5),'1–2 of 5');
 assert.equal(carouselTarget(range.first,range.last,5,1),2);
 assert.equal(carouselTarget(range.first,range.last,5,-1),0);
 assert.equal(carouselTarget(4,4,5,1),4);
});
test('mid-swipe fallback chooses strongest visible card',()=>{
 assert.deepEqual(visibleCarouselRange([{left:-120,right:180},{left:194,right:494}],{left:0,right:306}),{first:0,last:0});
});
