// Picks the transport for a branch's thermal printer: USB attached to the
// machine running the backend, or a network printer over raw TCP.
import { sendViaNetwork } from './escpos-network';
import { PrinterNotFoundError, sendRaw } from './escpos-usb';
import { resolvePrinterTarget } from './kitchen-print/kitchen-print.config';

export interface BranchPrinterTarget {
  printerConnection: string;
  printerHost: string | null;
  printerPort: number;
}

export async function sendToBranchPrinter(
  saved: BranchPrinterTarget,
  buffer: Buffer,
): Promise<void> {
  // KITCHEN_PRINTER_HOST in the environment wins over the saved settings.
  const branch = resolvePrinterTarget(saved);
  if (branch.printerConnection === 'NETWORK') {
    if (!branch.printerHost) {
      throw new PrinterNotFoundError(
        'Network printing is selected but no printer address is set - add it in Settings > Printer',
      );
    }
    return sendViaNetwork(
      { host: branch.printerHost, port: branch.printerPort },
      buffer,
    );
  }
  return sendRaw(buffer);
}
