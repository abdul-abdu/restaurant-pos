// Environment configuration for kitchen-ticket printing. Everything here is
// optional: without any of these variables the branch's own printer settings
// (Settings > Printer) are used and nothing prints unless staff press Print.
//
//   KITCHEN_AUTO_PRINT=true        print every new kitchen ticket automatically
//   KITCHEN_PRINTER_HOST=10.0.0.50 force a network printer for ALL branches
//   KITCHEN_PRINTER_PORT=9100      (default 9100; only read with the host)
//   KITCHEN_PRINT_RETRY_MINUTES=240 how long an unprinted ticket keeps being retried
import type { BranchPrinterTarget } from '../printer-transport';

export interface KitchenPrintConfig {
  autoPrint: boolean;
  printerHost: string | null;
  printerPort: number;
  retryWindowMs: number;
}

const DEFAULT_PORT = 9100;
const DEFAULT_RETRY_MINUTES = 240;

function flag(value: string | undefined): boolean {
  return ['1', 'true', 'yes', 'on'].includes(
    (value ?? '').trim().toLowerCase(),
  );
}

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function readKitchenPrintConfig(
  env: NodeJS.ProcessEnv = process.env,
): KitchenPrintConfig {
  const host = (env.KITCHEN_PRINTER_HOST ?? '').trim();
  return {
    autoPrint: flag(env.KITCHEN_AUTO_PRINT),
    printerHost: host || null,
    printerPort: int(env.KITCHEN_PRINTER_PORT, DEFAULT_PORT),
    retryWindowMs:
      int(env.KITCHEN_PRINT_RETRY_MINUTES, DEFAULT_RETRY_MINUTES) * 60_000,
  };
}

/**
 * The printer a job really goes to: the env override when set (a headless
 * install where the printer address is deployment config, not a setting the
 * owner edits), otherwise the branch's saved printer settings.
 */
export function resolvePrinterTarget(
  branch: BranchPrinterTarget,
  config: KitchenPrintConfig = readKitchenPrintConfig(),
): BranchPrinterTarget {
  if (!config.printerHost) return branch;
  return {
    printerConnection: 'NETWORK',
    printerHost: config.printerHost,
    printerPort: config.printerPort,
  };
}
