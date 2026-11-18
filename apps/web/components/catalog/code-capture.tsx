'use client';

import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cameraConstraint, savedCameraId } from '@/lib/camera-device';

interface BarcodeHit {
  rawValue?: string;
}

interface BarcodeReader {
  detect: (source: CanvasImageSource) => Promise<BarcodeHit[]>;
}

type BarcodeReaderConstructor = new (options?: { formats?: string[] }) => BarcodeReader;

async function openCamera(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ video: cameraConstraint(), audio: false });
  } catch (error) {
    if (!savedCameraId()) throw error;
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  }
}

function readerConstructor(): BarcodeReaderConstructor | null {
  const candidate = (globalThis as { BarcodeDetector?: BarcodeReaderConstructor }).BarcodeDetector;
  return candidate ?? null;
}

export function CodeCapture({
  onCode,
  label = 'Ler com a câmera',
}: {
  onCode: (code: string) => void;
  label?: string;
}): React.ReactNode {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const unsupported = open && readerConstructor() == null;

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    if (!open) return;
    const Detector = readerConstructor();
    if (!Detector) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    const detector = new Detector({
      formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'itf'],
    });

    void (async () => {
      try {
        stream = await openCamera();
        if (stopped || !videoRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const scan = async () => {
          if (stopped || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const value = codes.find((code) => code.rawValue?.trim())?.rawValue?.trim();
            if (value) {
              stopped = true;
              stream?.getTracks().forEach((track) => track.stop());
              setOpen(false);
              onCodeRef.current(value);
              return;
            }
          } catch {
            // O quadro ainda não está pronto.
          }
          if (!stopped) requestAnimationFrame(() => void scan());
        };
        void scan();
      } catch {
        if (!stopped) setMessage('Não foi possível abrir a câmera.');
      }
    })();

    return () => {
      stopped = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open]);

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          setMessage(null);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-xl border border-border bg-surface p-4 text-foreground">
            <h2 className="text-base font-semibold">Ler código</h2>
            <p className="mt-1 text-sm text-muted">Aponte a câmera para o código de barras ou QR.</p>
            {unsupported ? (
              <p className="mt-3 text-sm text-danger">
                Este navegador não lê código pela câmera. Use o leitor USB no campo.
              </p>
            ) : message ? (
              <p className="mt-3 text-sm text-danger">{message}</p>
            ) : null}
            <video ref={videoRef} className="mt-3 aspect-video w-full rounded-lg bg-black" muted playsInline />
            <div className="mt-3 flex justify-end">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                Fechar
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
