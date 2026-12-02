import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { KitchenAutoPrintService } from './kitchen-auto-print.service';

type Pending = {
  id: string;
  ticketNumber: string;
  order: { branchId: string };
};

function build(
  pending: Pending[],
  env: Record<string, string> = { KITCHEN_AUTO_PRINT: 'true' },
) {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  const findMany = jest.fn<Promise<Pending[]>, [unknown]>(() =>
    Promise.resolve(pending),
  );
  const printTicket = jest.fn<Promise<unknown>, [string, string, boolean]>(() =>
    Promise.resolve({ ok: true }),
  );
  const service = new KitchenAutoPrintService(
    { kot: { findMany } } as never,
    { printTicket } as never,
  );
  process.env = saved;
  return { service, findMany, printTicket };
}

const kot = (id: string): Pending => ({
  id,
  ticketNumber: `T-${id}`,
  order: { branchId: 'b1' },
});

describe('KitchenAutoPrintService', () => {
  it('prints every unprinted ticket as a first print (never a reprint)', async () => {
    const { service, printTicket, findMany } = build([kot('a'), kot('b')]);
    expect(await service.flush()).toBe(2);
    expect(printTicket).toHaveBeenCalledWith('b1', 'a', false);
    expect(printTicket).toHaveBeenCalledWith('b1', 'b', false);
    // Tickets of orders still waiting for staff acceptance are never selected.
    const where = findMany.mock.calls[0]?.[0] as
      { where: { order: { acceptance: unknown } } } | undefined;
    expect(where?.where.order.acceptance).toEqual({ not: 'PENDING' });
  });

  it('backs off a ticket whose printer is unreachable and keeps the others going', async () => {
    const pending = [kot('a'), kot('b')];
    const { service, printTicket } = build(pending);
    printTicket.mockImplementation((_b, id) =>
      id === 'a'
        ? Promise.reject(
            new ServiceUnavailableException(
              'Printer at 10.0.0.5:9100 did not answer',
            ),
          )
        : Promise.resolve({ ok: true }),
    );
    expect(await service.flush()).toBe(1);
    pending.splice(1, 1); // 'b' is printed now, so the database no longer returns it
    expect(service.pendingRetries()).toEqual([
      expect.objectContaining({ kotId: 'a', attempts: 1 }),
    ]);
    // Immediately sweeping again does not hammer the printer...
    printTicket.mockClear();
    expect(await service.flush()).toBe(0);
    expect(printTicket).not.toHaveBeenCalled();
    // ...but once the backoff has passed it is retried.
    const retry = service.pendingRetries()[0];
    jest.spyOn(Date, 'now').mockReturnValue(retry.nextAt + 1);
    printTicket.mockResolvedValue({ ok: true });
    expect(await service.flush()).toBe(1);
    expect(service.pendingRetries()).toEqual([]);
    jest.restoreAllMocks();
  });

  it('treats ALREADY_PRINTED as done (someone printed it by hand)', async () => {
    const { service, printTicket } = build([kot('a')]);
    printTicket.mockRejectedValue(
      new ConflictException({ code: 'ALREADY_PRINTED' }),
    );
    expect(await service.flush()).toBe(0);
    expect(service.pendingRetries()).toEqual([]);
  });

  it('does nothing when auto-print is off', async () => {
    const { service, findMany } = build([kot('a')], {
      KITCHEN_AUTO_PRINT: 'false',
    });
    await service.sweep();
    service.kick();
    expect(findMany).not.toHaveBeenCalled();
    expect(service.enabled).toBe(false);
  });
});
