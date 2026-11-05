let contexto: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!window.AudioContext) return null;
  contexto ??= new window.AudioContext();
  return contexto;
}

/** Tom curto de acerto ou erro para o coletor. Não depende de arquivo de áudio. */
export function bipe(ok: boolean): void {
  const ctx = audio();
  if (!ctx) return;
  void ctx.resume().catch(() => undefined);
  const oscilador = ctx.createOscillator();
  const ganho = ctx.createGain();
  oscilador.type = 'square';
  oscilador.frequency.value = ok ? 880 : 196;
  ganho.gain.value = 0.06;
  oscilador.connect(ganho);
  ganho.connect(ctx.destination);
  const agora = ctx.currentTime;
  oscilador.start(agora);
  oscilador.stop(agora + (ok ? 0.08 : 0.28));
}
