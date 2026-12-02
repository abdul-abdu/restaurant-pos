import { kioskOrderSchema } from '@nodedr-restaurant/types';

const base = {
  requestId: '6f1c2a3e-6f1c-4a3e-8f1c-2a3e6f1c2a3e',
  items: [{ menuItemId: 'm1', quantity: 1, modifierIds: [] }],
};

describe('kiosk / online order schema', () => {
  it('still accepts a plain kiosk order without any contact', () => {
    expect(
      kioskOrderSchema.parse({ ...base, serviceType: 'TAKEAWAY' }),
    ).toMatchObject({ serviceType: 'TAKEAWAY' });
  });

  it('accepts an online takeaway with name and phone', () => {
    const parsed = kioskOrderSchema.parse({
      ...base,
      serviceType: 'TAKEAWAY',
      contact: { name: ' Aziz ', phone: '+998 90 123 45 67' },
    });
    expect(parsed.contact).toEqual({
      name: 'Aziz',
      phone: '+998 90 123 45 67',
    });
  });

  it('requires an address for delivery', () => {
    const r = kioskOrderSchema.safeParse({
      ...base,
      serviceType: 'DELIVERY',
      contact: { name: 'Aziz', phone: '+998901234567' },
    });
    expect(r.success).toBe(false);
    expect(
      kioskOrderSchema.safeParse({
        ...base,
        serviceType: 'DELIVERY',
        contact: {
          name: 'Aziz',
          phone: '+998901234567',
          address: 'Chilonzor 5, uy 12',
        },
      }).success,
    ).toBe(true);
  });

  it('rejects a phone number that is not a phone number', () => {
    for (const phone of ['call me', '12', '+998 90 abc']) {
      expect(
        kioskOrderSchema.safeParse({
          ...base,
          serviceType: 'TAKEAWAY',
          contact: { name: 'A', phone },
        }).success,
      ).toBe(false);
    }
  });
});
