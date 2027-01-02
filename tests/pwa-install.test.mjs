import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {safePushDestination} from '../src/lib/push-notifications.ts';
import {deviceInfo,isInstalledDisplay,manualInstallInstructions,pushCapability,consumeNativeInstall} from '../src/lib/pwa-install.ts';

const iphone=deviceInfo({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1'});
const ipad=deviceInfo({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15',platform:'MacIntel',maxTouchPoints:5});
const android=deviceInfo({userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36'});
const edge=deviceInfo({userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36 EdgA/124.0'});
test('iPhone and desktop-mode iPad recognized; needs Home Screen before push',()=>{
  assert.deepEqual(iphone,{platform:'ios',browser:'safari'});assert.equal(ipad.platform,'ios');
  for(const device of [iphone,ipad]){
    assert.equal(pushCapability(true,device,false,true,true,true,true),'ios-install');
    assert.equal(pushCapability(true,device,true,true,true,true,true),'available');
    assert.equal(pushCapability(true,device,true,true,true,false,true),'unsupported');
    assert.match(manualInstallInstructions(device).steps.join(' '),/Add to Home Screen/);
    assert.match(manualInstallInstructions(device).note,/16\.4/);
  }
  const chromeIos=deviceInfo({userAgent:'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/124 Mobile/15E148 Safari/604.1'});
  assert.equal(chromeIos.browser,'chrome');assert.match(manualInstallInstructions(chromeIos).steps.join(' '),/Safari/);
});
test('iOS Safari prioritizes the compact Page Menu sequence and supports expanded layouts',()=>{
  const {steps,note}=manualInstallInstructions(iphone);
  assert.ok(steps[0].indexOf('Page Menu')<steps[0].indexOf('then tap Share'));
  assert.match(steps[0],/left of the address bar/);
  assert.match(steps[0],/Share icon is already visible/);
  assert.ok(steps[1].indexOf('View More')<steps[1].indexOf('Add to Home Screen'));
  assert.match(steps[1],/already visible, tap it directly/);
  assert.match(steps[1],/Edit Actions/);
  assert.match(steps[2],/Open as Web App.*tap Add.*Home Screen icon/);
  assert.match(steps[3],/Chat.*Enable phone alerts/);
  assert.match(note,/cannot open the native iPhone install prompt/);
});
test('third-party iOS browsers offer their Share menu and exact Safari fallback',()=>{
  for(const browser of ['chrome','edge','firefox','other']){
    const {steps}=manualInstallInstructions({platform:'ios',browser});
    assert.match(steps[0],/Share menu.*Add to Home Screen/);
    assert.match(steps[1],/Safari: tap the Page Menu icon.*Share → View More → Add to Home Screen/);
    assert.match(steps[1],/already visible, use it directly/);
    assert.match(steps[2],/Open as Web App.*tap Add.*Home Screen icon/);
    assert.match(steps[3],/Chat.*Enable phone alerts/);
  }
});
test('Android Chrome and Edge do not require install to opt in to supported push',()=>{
  assert.deepEqual(android,{platform:'android',browser:'chrome'});assert.deepEqual(edge,{platform:'android',browser:'edge'});
  for(const device of [android,edge]){
    assert.equal(pushCapability(true,device,false,true,true,true,true),'available');
    assert.equal(pushCapability(true,device,false,true,true,false,true),'unsupported');
    assert.match(manualInstallInstructions(device).note,/without installing/);
  }
  assert.equal(pushCapability(false,android,false,true,true,true,true),'unconfigured');
  assert.equal(pushCapability(true,android,false,false,true,true,true),'unsupported');
});
test('installed display and fallback instructions remain conservative',()=>{
  assert.equal(isInstalledDisplay(undefined,false),false);assert.equal(isInstalledDisplay(true,false),true);assert.equal(isInstalledDisplay(false,true),true);
  const mac=deviceInfo({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Version/17 Safari/605.1.15',platform:'MacIntel',maxTouchPoints:0});
  assert.equal(mac.platform,'mac');assert.match(manualInstallInstructions(mac).steps.join(' '),/Add to Dock/);
  assert.match(manualInstallInstructions({platform:'other',browser:'other'}).note,/not supported in every browser/);
});
test('native prompt is consumed once only and reports acceptance, dismissal or failure',async()=>{
  let calls=0;
  const capture={installed:false,prompt:{prompt:async()=>{calls++;},userChoice:Promise.resolve({outcome:'dismissed'})}};
  assert.equal(calls,0); // capturing/passing the event never prompts
  assert.equal(await consumeNativeInstall(capture),'dismissed');
  assert.equal(await consumeNativeInstall(capture),'manual');
  assert.equal(calls,1);
  capture.prompt={prompt:async()=>{calls++;},userChoice:Promise.resolve({outcome:'accepted'})};
  assert.equal(await consumeNativeInstall(capture),'accepted');assert.equal(calls,2);
  capture.prompt={prompt:async()=>{throw new Error('unavailable');},userChoice:Promise.resolve({outcome:'dismissed'})};
  assert.equal(await consumeNativeInstall(capture),'failed');assert.equal(capture.prompt,null);
  capture.installed=true;capture.prompt={prompt:async()=>{calls++;},userChoice:Promise.resolve({outcome:'accepted'})};
  assert.equal(await consumeNativeInstall(capture),'manual');assert.equal(calls,2);
});

test('early capture script defers the native prompt and clears it on appinstalled',()=>{
  const window=new EventTarget();const source=readFileSync(new URL('../public/roam-install.js',import.meta.url),'utf8');
  vm.runInNewContext(source,{window,Event});
  let calls=0;const prompt=new Event('beforeinstallprompt',{cancelable:true});
  prompt.prompt=async()=>{calls++;};prompt.userChoice=Promise.resolve({outcome:'accepted'});
  window.dispatchEvent(prompt);
  assert.equal(prompt.defaultPrevented,true);
  assert.equal(window.__roamInstallCapture.prompt,prompt);
  assert.equal(calls,0);
  window.dispatchEvent(new Event('appinstalled'));
  assert.equal(window.__roamInstallCapture.installed,true);
  assert.equal(window.__roamInstallCapture.prompt,null);
});
test('existing dispatcher admits legitimate Android FCM and iOS Apple provider URLs',()=>{
  const keys={p256dh:'B'+'a'.repeat(86),auth_key:'b'.repeat(22)};
  assert.ok(safePushDestination({endpoint:'https://fcm.googleapis.com/fcm/send/'+'a'.repeat(40),...keys}));
  assert.ok(safePushDestination({endpoint:'https://web.push.apple.com/'+'a'.repeat(40),...keys}));
  assert.ok(safePushDestination({endpoint:'https://updates.push.services.mozilla.com/wpush/'+'a'.repeat(40),...keys}));
  assert.equal(safePushDestination({endpoint:'https://web.push.apple.com.other.example/'+'a'.repeat(40),...keys}),null);
});
