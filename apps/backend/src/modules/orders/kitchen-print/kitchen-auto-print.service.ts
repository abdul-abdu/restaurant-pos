import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../../prisma/prisma.service';
import { KotPrintService } from '../kot-print.service';
import { readKitchenPrintConfig } from './kitchen-print.config';

const KICK_DELAY_MS = 500;
const BASE_BACKOFF_MS = 10_000;
const MAX_BACKOFF_MS = 5 * 60_000;
const BATCH = 50;

/**
 * Prints new kitchen tickets without anyone pressing Print, and keeps trying
 * while the printer is off.
 *
 * Order creation never waits for the printer: tickets are written inside the
 * order's own transaction, and this service picks up unprinted tickets
 * afterwards (a `kick()` right after an order, plus a sweep every 10 s as the
 * safety net, which also catches tickets that failed earlier). Each ticket's
 * print goes through KotPrintService, so its duplicate guard (claim before
 * sending, release on failure) and the manual Print / Reprint buttons share one
 * source of truth. Failed tickets back off exponentially (10 s ... 5 min) and
 * are given up after KITCHEN_PRINT_RETRY_MINUTES; the KDS still shows them and
 * staff can print by hand.
 */
@Injectable()
export class KitchenAutoPrintService implements OnModuleInit {
  private readonly logger = new Logger(KitchenAutoPrintService.name);
  private readonly config = readKitchenPrintConfig();
  private readonly backoff = new Map<
    string,
    { attempts: number; nextAt: number; lastError: string }
  >();
  private kickTimer: NodeJS.Timeout | null = null;
  private flushing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly kotPrint: KotPrintService,
  ) {}

  onModuleInit() {
    if (!this.config.autoPrint) {
      this.logger.log(
        'Kitchen auto-print is off (set KITCHEN_AUTO_PRINT=true to print every new ticket)',
      );
      return;
    }
    const where = this.config.printerHost
      ? `tcp://${this.config.printerHost}:${this.config.printerPort} (KITCHEN_PRINTER_HOST override)`
      : "each branch's Settings > Printer";
    this.logger.log(`Kitchen auto-print is on: new tickets go to ${where}`);
  }

  get enabled(): boolean {
    return this.config.autoPrint;
  }

  /** Call after an order commits: prints within half a second. Never throws. */
  kick(): void {
    if (!this.config.autoPrint || this.kickTimer) return;
    this.kickTimer = setTimeout(() => {
      this.kickTimer = null;
      void this.flush();
    }, KICK_DELAY_MS);
  }

  @Cron(CronExpression.EVERY_10_SECONDS)
  async sweep(): Promise<void> {
    if (!this.config.autoPrint) return;
    await this.flush();
  }

  /** Prints every due unprinted ticket. Returns how many went out. */
  async flush(): Promise<number> {
    if (this.flushing) return 0;
    this.flushing = true;
    let printed = 0;
    try {
      const pending = await this.prisma.kot.findMany({
        where: {
          printedCount: 0,
          status: { in: ['NEW', 'ACCEPTED', 'PREPARING'] },
          createdAt: { gte: new Date(Date.now() - this.config.retryWindowMs) },
          // Online orders waiting for staff to accept, and table orders held
          // for an online payment, must not reach the kitchen yet.
          order: {
            status: 'OPEN',
            acceptance: { not: 'PENDING' },
            heldForPayment: false,
          },
        },
        select: {
          id: true,
          ticketNumber: true,
          order: { select: { branchId: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      });
      const pendingIds = new Set(pending.map((k) => k.id));
      for (const id of this.backoff.keys()) {
        if (!pendingIds.has(id)) this.backoff.delete(id); // printed by hand, served or expired
      }

      const now = Date.now();
      for (const kot of pending) {
        const wait = this.backoff.get(kot.id);
        if (wait && wait.nextAt > now) continue;
        try {
          await this.kotPrint.printTicket(kot.order.branchId, kot.id, false);
          this.backoff.delete(kot.id);
          printed++;
          this.logger.log(`Printed kitchen ticket ${kot.ticketNumber}`);
        } catch (err) {
          if (err instanceof ConflictException) {
            // ALREADY_PRINTED: a tablet or a staff member got there first.
            this.backoff.delete(kot.id);
            continue;
          }
          this.recordFailure(kot.id, kot.ticketNumber, err);
        }
      }
    } catch (err) {
      this.logger.error(
        `Kitchen auto-print sweep failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.flushing = false;
    }
    return printed;
  }

  private recordFailure(kotId: string, ticketNumber: string, err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const prev = this.backoff.get(kotId);
    const attempts = (prev?.attempts ?? 0) + 1;
    const delay = Math.min(
      BASE_BACKOFF_MS * 2 ** (attempts - 1),
      MAX_BACKOFF_MS,
    );
    this.backoff.set(kotId, {
      attempts,
      nextAt: Date.now() + delay,
      lastError: message,
    });
    // One warning per distinct error per ticket, not one every 10 seconds.
    if (!prev || prev.lastError !== message) {
      this.logger.warn(
        `Kitchen ticket ${ticketNumber} not printed (attempt ${attempts}, next try in ${Math.round(delay / 1000)} s): ${message}`,
      );
    }
  }

  /** For tests and diagnostics. */
  pendingRetries(): { kotId: string; attempts: number; nextAt: number }[] {
    return [...this.backoff.entries()].map(([kotId, b]) => ({
      kotId,
      attempts: b.attempts,
      nextAt: b.nextAt,
    }));
  }
}
