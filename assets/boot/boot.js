// Shows the logo, and plays the Clottie sound with it when the app asks for
// it (?sound=1). Getting a sound going takes a moment (more over Bluetooth),
// so with the sound on the logo waits for it, and they arrive together
// rather than the logo sitting there in silence first. If the sound won't
// play, or is slow to start, the logo shows anyway.
const go = () => document.body.classList.add('go');
if (new URLSearchParams(location.search).get('sound') === '1') {
  const sound = new Audio('clottie.mp3');
  sound.addEventListener('playing', go, { once: true });
  sound.play().catch(go);
  setTimeout(go, 700);
} else {
  go();
}
