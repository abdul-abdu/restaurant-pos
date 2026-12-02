import { readJob } from './escpos/read-job';
import { buildKotEscPosJob } from './escpos-receipt';

const order = {
  orderNumber: '42',
  createdAt: new Date('2026-12-02T12:00:00Z'),
  table: null,
  customer: { name: 'Aziz' },
  items: [
    { nameSnapshot: 'Lagmon', quantity: 2, kitchenNote: null, modifiers: [] },
  ],
};

describe('kitchen ticket for online orders', () => {
  it('marks a website delivery order ONLINE / DOSTAVKA with phone and address', () => {
    const job = buildKotEscPosJob({
      branchName: 'Main',
      timeZone: 'Asia/Tashkent',
      order: {
        ...order,
        type: 'DELIVERY',
        channel: 'ONLINE',
        deliveryPhone: '+998 90 123 45 67',
        deliveryAddress: 'Chilonzor 5, uy 12',
      },
    });
    const { lines } = readJob(job.buffer);
    expect(lines).toContain('*** ONLINE / DOSTAVKA ***');
    expect(lines).toContain('Tel: +998 90 123 45 67');
    expect(lines).toContain('Manzil: Chilonzor 5, uy 12');
    expect(lines.indexOf('*** ONLINE / DOSTAVKA ***')).toBeLessThan(
      lines.indexOf('#42'),
    );
  });

  it('marks an online takeaway OLIB KETISH and a kiosk order plain ONLINE', () => {
    const takeaway = readJob(
      buildKotEscPosJob({
        branchName: 'Main',
        order: { ...order, type: 'TAKEAWAY', channel: 'ONLINE' },
      }).buffer,
    ).lines;
    expect(takeaway).toContain('*** ONLINE / OLIB KETISH ***');
    const kiosk = readJob(
      buildKotEscPosJob({
        branchName: 'Main',
        order: { ...order, type: 'KIOSK', channel: 'ONLINE' },
      }).buffer,
    ).lines;
    expect(kiosk).toContain('*** ONLINE ***');
  });

  it('prints staff orders exactly as before (no banner, no contact lines)', () => {
    const { lines } = readJob(
      buildKotEscPosJob({
        branchName: 'Main',
        order: { ...order, type: 'DINE_IN', channel: 'STAFF' },
      }).buffer,
    );
    expect(lines.some((l) => l.includes('ONLINE'))).toBe(false);
    expect(
      lines.some((l) => l.startsWith('Tel:') || l.startsWith('Manzil:')),
    ).toBe(false);
  });
});
