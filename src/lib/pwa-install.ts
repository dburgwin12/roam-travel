export type PwaPlatform='ios'|'android'|'mac'|'desktop'|'other';
export type PwaBrowser='safari'|'chrome'|'edge'|'firefox'|'samsung'|'other';
export interface DeviceInfo{platform:PwaPlatform;browser:PwaBrowser}
export interface DeviceInput{userAgent:string;platform?:string;maxTouchPoints?:number}
export interface NativeInstallPrompt extends Event{
  prompt:()=>Promise<unknown>;
  userChoice:Promise<{outcome:'accepted'|'dismissed';platform?:string}>;
}
export interface InstallCapture{prompt:NativeInstallPrompt|null;installed:boolean}
export type InstallOutcome='accepted'|'dismissed'|'manual'|'failed';
export function deviceInfo(input:DeviceInput):DeviceInfo{
  const ua=input.userAgent??'';
  const ios=/iPhone|iPad|iPod/i.test(ua)||(/MacIntel|Macintosh/i.test((input.platform??'')+' '+ua)&&(input.maxTouchPoints??0)>1);
  const browser:PwaBrowser=/EdgiOS|EdgA|Edg\//i.test(ua)?'edge':/FxiOS|Firefox\//i.test(ua)?'firefox':/SamsungBrowser\//i.test(ua)?'samsung':/CriOS|Chrome\//i.test(ua)?'chrome':/Safari\//i.test(ua)?'safari':'other';
  if(ios)return {platform:'ios',browser};
  if(/Android/i.test(ua))return {platform:'android',browser};
  if(/Macintosh|Mac OS X|MacIntel/i.test(ua+' '+(input.platform??'')))return {platform:'mac',browser};
  if(/Windows|Linux|CrOS/i.test(ua+' '+(input.platform??'')))return {platform:'desktop',browser};
  return {platform:'other',browser};
}
export function isInstalledDisplay(standalone:boolean|undefined,displayMatches:boolean):boolean{
  return standalone===true||displayMatches;
}
export function manualInstallInstructions(device:DeviceInfo):{title:string;steps:string[];note?:string}{
  if(device.platform==='ios')return {
    title:'Add Roam to your Home Screen',
    steps:device.browser==='safari'
      ? [
        'In Safari, tap the Page Menu icon (the small icon with lines or a puzzle-piece to the left of the address bar), then tap Share. If the Share icon is already visible in your toolbar, tap it directly.',
        'In the Share sheet, tap View More, then Add to Home Screen. If Add to Home Screen is already visible, tap it directly. If it is still missing, look for Edit Actions.',
        'Turn on Open as Web App if offered, then tap Add. Open Roam from its new Home Screen icon.',
        'Inside Roam, open your trip, tap Chat, and choose Enable phone alerts.',
      ]
      : [
        'Open your browser’s Share menu and choose Add to Home Screen if available.',
        'If that option is missing, open Roam in Safari: tap the Page Menu icon to the left of the address bar, then Share → View More → Add to Home Screen. If Share or Add to Home Screen is already visible, use it directly.',
        'Turn on Open as Web App if offered, then tap Add. Open Roam from its new Home Screen icon.',
        'Inside Roam, open your trip, tap Chat, and choose Enable phone alerts.',
      ],
    note:'Phone announcements on iPhone and iPad require a Home Screen web app on iOS/iPadOS 16.4 or newer. These installation steps must be done in your browser; Roam cannot open the native iPhone install prompt for you.',
  };
  if(device.platform==='android')return {
    title:'Add Roam to your Android Home Screen',
    steps:[device.browser==='chrome'?'Open Chrome’s ⋮ menu.':device.browser==='edge'?'Open Edge’s browser menu.':'Open your browser’s menu.','Look for Install app, Add to Home screen, or Create shortcut.','Confirm if offered. Open Roam from the icon.'],
    note:'If your browser has Web Push support, announcements can work without installing. Enable them in your trip’s Chat tab.',
  };
  if(device.platform==='mac'&&device.browser==='safari')return {title:'Add Roam to your Dock',steps:['Open Roam in Safari.','Choose File → Add to Dock, if available.','Confirm to open Roam as its own app.'],note:'If this option is unavailable, you can bookmark Roam instead.'};
  if(device.browser==='chrome'||device.browser==='edge')return {title:'Install Roam from your browser',steps:['Look for an install icon in the address bar or open the browser menu.','Choose Install app, or Apps → Install this site as an app, if offered.','Confirm the browser’s installation prompt.'],note:'If no install option appears, bookmark Roam for easy access.'};
  return {title:'Keep Roam handy',steps:['Open Roam in a supported browser such as Chrome or Edge.','Look for Install app or Add to Home Screen in the browser menu, if available.'],note:'Installation is not supported in every browser. You can always use Roam in your browser or bookmark it.'};
}
export type PushCapability='checking'|'unconfigured'|'ios-install'|'available'|'unsupported';
export function pushCapability(configured:boolean,device:DeviceInfo,standalone:boolean,secure:boolean,hasServiceWorker:boolean,hasPushManager:boolean,hasNotification:boolean):Exclude<PushCapability,'checking'>{
  if(!configured)return 'unconfigured';
  if(device.platform==='ios'&&!standalone)return 'ios-install';
  if(!secure||!hasServiceWorker||!hasPushManager||!hasNotification)return 'unsupported';
  return 'available';
}
/** One native event can only be used once. The caller must invoke this from
 * a real button click; simply capturing the event never initiates install. */
export async function consumeNativeInstall(capture:InstallCapture|undefined):Promise<InstallOutcome>{
  const event=capture?.prompt;
  if(!capture||capture.installed||!event)return 'manual';
  capture.prompt=null;
  try{
    await event.prompt();
    const choice=await event.userChoice;
    return choice.outcome==='accepted'?'accepted':'dismissed';
  }catch{return 'failed';}
}
