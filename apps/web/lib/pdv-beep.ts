function somMudo(): boolean {
  try {
    return localStorage.getItem('kommex-pdv-som') === '0';
  } catch {
    return false;
  }
}

function tocar(frequency: number, duration: number): void {
  if (somMudo()) return;
  try {
    const audioWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Context = window.AudioContext ?? audioWindow.webkitAudioContext;
    if (!Context) return;
    const context = new Context();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.value = 0.03;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + duration);
    oscillator.onended = () => void context.close();
  } catch {
    return;
  }
}

export function beepItem(): void {
  tocar(880, 0.04);
}

export function beepErro(): void {
  tocar(220, 0.12);
}
