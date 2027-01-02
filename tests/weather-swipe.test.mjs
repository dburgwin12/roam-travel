import test from 'node:test';
import assert from 'node:assert/strict';
import {weatherPanelAfterSwipe} from '../src/lib/weather-swipe.ts';
test('clear horizontal swipes select next or prior panel without wrapping',()=>{
 assert.equal(weatherPanelAfterSwipe('today',-90,10),'weekly');
 assert.equal(weatherPanelAfterSwipe('weekly',90,10),'today');
 assert.equal(weatherPanelAfterSwipe('weekly',-90,10),'weekly');
 assert.equal(weatherPanelAfterSwipe('today',90,10),'today');
});
test('short, vertical, diagonal and malformed movements preserve panel',()=>{
 for(const [x,y] of [[-50,0],[-20,100],[-100,90],[NaN,0],[0,100]])assert.equal(weatherPanelAfterSwipe('today',x,y),'today');
});
