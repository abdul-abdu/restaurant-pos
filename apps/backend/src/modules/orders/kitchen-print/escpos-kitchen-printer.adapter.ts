// Adapter: kitchen tickets as ESC/POS, delivered over the branch's transport
// (raw TCP 9100 for the Xprinter XP-80T, or USB on a Linux host).
import { Injectable } from '@nestjs/common';
import { buildKotEscPosJob } from '../escpos-receipt';
import {
  sendToBranchPrinter,
  type BranchPrinterTarget,
} from '../printer-transport';
import type {
  KitchenPrinterPort,
  KitchenTicketJob,
  RenderedTicket,
} from './kitchen-printer.port';

@Injectable()
export class EscposKitchenPrinterAdapter implements KitchenPrinterPort {
  render(job: KitchenTicketJob): RenderedTicket {
    const built = buildKotEscPosJob({
      branchName: job.branchName,
      timeZone: job.timeZone,
      profile: job.profile,
      ticket: job.ticket,
      order: job.order,
    });
    return { bytes: built.buffer, unsupportedChars: built.unsupportedChars };
  }

  deliver(target: BranchPrinterTarget, bytes: Buffer): Promise<void> {
    return sendToBranchPrinter(target, bytes);
  }
}
