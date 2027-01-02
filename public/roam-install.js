/* Capture only; nothing is installed or prompted until a person taps Install. */
(function(){
  if(window.__roamInstallCapture)return;
  var state={prompt:null,installed:false};
  window.__roamInstallCapture=state;
  window.addEventListener('beforeinstallprompt',function(event){
    event.preventDefault();
    if(state.installed)return;
    state.prompt=event;
    window.dispatchEvent(new Event('roam-install-change'));
  });
  window.addEventListener('appinstalled',function(){
    state.installed=true;
    state.prompt=null;
    window.dispatchEvent(new Event('roam-install-change'));
  });
})();
