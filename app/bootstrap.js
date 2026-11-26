async function boot() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./fresh-worker.js', {updateViaCache:'none'});
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await Promise.race([
        new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true})),
        new Promise(resolve => setTimeout(resolve,2500)),
      ]);
    } catch { /* Continue when browser policy disables workers. */ }
  }
  if (!new URLSearchParams(location.search).has('podcastId') && !new URLSearchParams(location.search).has('episode')) {
    location.replace('../'); return;
  }
  const home = document.createElement('a'); home.href = '../'; home.textContent = '← 全部课程';
  home.style.cssText = 'display:block;max-width:750px;margin:14px auto 0;padding:0 15px;color:#397558';
  document.body.prepend(home);
  await import(`./app.js?refresh=${Date.now()}`);
}
boot().catch(() => {
  const error = document.createElement('p'); error.textContent = '页面加载失败，请检查网络后刷新。';
  document.body.prepend(error);
});
