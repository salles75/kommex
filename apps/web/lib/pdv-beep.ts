export function beepItem(): void {
  try {
    const audioWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Context = window.AudioContext ?? audioWindow.webkitAudioContext;
    if (!Context) return;
    const context = new Context();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.value = 0.03;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.04);
    oscillator.onended = () => void context.close();
  } catch {
    return;
  }
}
