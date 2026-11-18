'use client';

import { IconCamera } from '@tabler/icons-react';
import { useEffect, useState } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Select } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { listCameras, saveCameraId, savedCameraId, type CameraOption } from '@/lib/camera-device';

export default function CamerasPage(): React.ReactNode {
  const [devices, setDevices] = useState<CameraOption[]>([]);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    setSelected(savedCameraId() ?? '');
  }, []);
  const [scanning, setScanning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [lastCode, setLastCode] = useState<string | null>(null);

  async function scan() {
    setScanning(true);
    setFailure(null);
    setSaved(null);
    try {
      const found = await listCameras();
      setDevices(found);
      setSelected((current) => current || found[0]?.deviceId || '');
      if (found.length === 0) setFailure('Nenhuma câmera apareceu neste computador.');
    } catch {
      setFailure('O Windows não liberou a câmera. Permita o acesso quando o sistema pedir e tente de novo.');
    } finally {
      setScanning(false);
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    saveCameraId(selected || null);
    setFailure(null);
    setSaved(selected ? 'Esta câmera fica salva neste computador.' : 'A leitura volta a usar a câmera padrão.');
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Câmera"
        description="Escolha qual câmera lê o código de barras. Um leitor USB continua digitando no campo, sem passar por aqui."
      />
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">{saved}</InlineAlert> : null}
      <Card className="space-y-4 p-4">
        <form className="space-y-4" onSubmit={save}>
          <Field
            id="barcode-camera"
            label="Câmera da leitura"
            info="A lista só mostra o nome depois que o Windows libera a câmera. A escolha fica neste computador."
          >
            <Select id="barcode-camera" value={selected} onChange={(event) => setSelected(event.target.value)}>
              <option value="">Câmera padrão</option>
              {devices.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
              {selected && !devices.some((device) => device.deviceId === selected) ? (
                <option value={selected}>Câmera salva neste computador</option>
              ) : null}
            </Select>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={scanning} onClick={() => void scan()}>
              <IconCamera className="size-4" />
              {scanning ? 'Procurando...' : 'Procurar câmeras'}
            </Button>
            <Button type="submit">Usar esta câmera</Button>
          </div>
        </form>
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <CodeCapture label="Testar leitura" onCode={setLastCode} />
          {lastCode ? <p className="text-sm text-muted">Último código: {lastCode}</p> : null}
        </div>
      </Card>
    </div>
  );
}
