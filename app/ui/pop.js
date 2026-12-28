// The small message at the bottom of the desktop. The Windows side shows and hides the window around it.
let timer; const box = document.getElementById('say');
const say = payload => {
  document.getElementById('sayIcon').innerHTML = picture(payload); document.getElementById('sayText').textContent = payload.text;
  box.classList.add('show'); clearTimeout(timer); timer = setTimeout(() => box.classList.remove('show'), 2200);
};
__TAURI__.event.listen('say', e => say(e.payload)).then(() => __TAURI__.core.invoke('message')).then(m => m && say(m));
