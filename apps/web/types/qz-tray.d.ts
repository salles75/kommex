declare module 'qz-tray' {
  interface QzTrayModule {
    websocket: {
      isActive: () => boolean;
      connect: (options?: { retries?: number; delay?: number }) => Promise<null>;
    };
    configs: {
      create: (printer: string, options?: { encoding?: string }) => unknown;
    };
    print: (config: unknown, data: unknown[]) => Promise<void>;
    printers: {
      find: (query?: string) => Promise<string | string[]>;
    };
  }
  const qz: QzTrayModule;
  export default qz;
}
