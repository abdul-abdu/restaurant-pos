// Port (hexagonal architecture): what the ordering domain needs from "a
// kitchen printer", independent of ESC/POS, USB or TCP. The only adapter today
// is EscposKitchenPrinterAdapter; tests plug in a fake.
import type { PrinterProfile } from '../escpos/encoder';
import type { EscposKotOrder, KotTicketInfo } from '../escpos-receipt';
import type { BranchPrinterTarget } from '../printer-transport';

export const KITCHEN_PRINTER = Symbol('KITCHEN_PRINTER');

/** One kitchen ticket, fully resolved: nothing here needs the database. */
export interface KitchenTicketJob {
  branchName: string;
  timeZone: string;
  profile: PrinterProfile;
  ticket: KotTicketInfo;
  order: EscposKotOrder;
}

export interface RenderedTicket {
  /** Printer-ready bytes. Also handed to a phone/tablet that prints itself. */
  bytes: Buffer;
  /** Characters the printer's character set cannot show (printed as '?'). */
  unsupportedChars: string[];
}

export interface KitchenPrinterPort {
  /** Lays the ticket out for the printer. Pure: no I/O. */
  render(job: KitchenTicketJob): RenderedTicket;
  /**
   * Sends rendered bytes to the branch's printer. Rejects with
   * PrinterNotFoundError when the printer is off / unreachable (worth
   * retrying later) and with a plain Error for anything else.
   */
  deliver(target: BranchPrinterTarget, bytes: Buffer): Promise<void>;
}
