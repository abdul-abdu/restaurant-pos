import {
  readKitchenPrintConfig,
  resolvePrinterTarget,
} from './kitchen-print.config';

const saved = {
  printerConnection: 'USB',
  printerHost: null,
  printerPort: 9100,
};

describe('kitchen print config', () => {
  it('is off and uses the branch settings when nothing is set', () => {
    const cfg = readKitchenPrintConfig({});
    expect(cfg.autoPrint).toBe(false);
    expect(cfg.printerHost).toBeNull();
    expect(cfg.printerPort).toBe(9100);
    expect(resolvePrinterTarget(saved, cfg)).toBe(saved);
  });

  it('reads the env and forces a network printer when a host is given', () => {
    const cfg = readKitchenPrintConfig({
      KITCHEN_AUTO_PRINT: 'true',
      KITCHEN_PRINTER_HOST: ' 192.168.1.50 ',
      KITCHEN_PRINTER_PORT: '9101',
      KITCHEN_PRINT_RETRY_MINUTES: '30',
    });
    expect(cfg.autoPrint).toBe(true);
    expect(cfg.retryWindowMs).toBe(30 * 60_000);
    expect(resolvePrinterTarget(saved, cfg)).toEqual({
      printerConnection: 'NETWORK',
      printerHost: '192.168.1.50',
      printerPort: 9101,
    });
  });

  it('falls back to defaults for garbage numbers', () => {
    const cfg = readKitchenPrintConfig({
      KITCHEN_PRINTER_HOST: 'printer.local',
      KITCHEN_PRINTER_PORT: 'abc',
      KITCHEN_PRINT_RETRY_MINUTES: '-5',
    });
    expect(cfg.printerPort).toBe(9100);
    expect(cfg.retryWindowMs).toBe(240 * 60_000);
  });
});
