import { assertNetworkHost, parsePrinters } from './host-printers';

describe('parsePrinters', () => {
  it('marks a USB port and keeps a single printer object', () => {
    const printers = parsePrinters(
      JSON.stringify({ Name: 'EPSON TM-T20', PortName: 'USB001', PrinterStatus: 'Normal' }),
    );

    expect(printers).toEqual([
      {
        name: 'EPSON TM-T20',
        portName: 'USB001',
        connection: 'USB',
        usb: true,
        online: true,
      },
    ]);
  });

  it('keeps a wireless printer that Windows already installed', () => {
    const printers = parsePrinters(
      JSON.stringify({ Name: 'HP DeskJet', PortName: 'WSD-1a2b', PrinterStatus: 0 }),
    );

    expect(printers[0]?.connection).toBe('WIRELESS');
    expect(printers[0]?.usb).toBe(false);
  });

  it('returns an empty list when Windows has no printers', () => {
    expect(parsePrinters('   ')).toEqual([]);
  });

  it('accepts an IPv4 printer and rejects a blank host', () => {
    expect(assertNetworkHost('192.168.0.50')).toBe('192.168.0.50');
    expect(() => assertNetworkHost(' ')).toThrow(/Invalid printer host/);
  });
});
