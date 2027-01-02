/* Roam service worker: notifications only, deliberately no offline private-data cache. */
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  let data={};try{data=event.data?event.data.json():{};}catch{}
  const path=typeof data.path==='string'&&/^\/trips\/[0-9a-f-]{36}\?tab=chat$/i.test(data.path)?data.path:'/dashboard';
  event.waitUntil(self.registration.showNotification('Roam',{body:'A new trip announcement is ready to read.',icon:'/icons/roam-192.png',badge:'/icons/roam-192.png',data:{path}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const path=event.notification.data?.path;
  if(!path||!/^\/(?:dashboard|trips\/[0-9a-f-]{36}\?tab=chat)$/i.test(path))return;
  const url=new URL(path,self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
    const target=clients.find(c=>c.url===url);
    if(target){await target.focus();return;}
    await self.clients.openWindow(url);
  }));
});
