import { readJob } from './read-job';
import { EscposWriter, resolveProfile } from './encoder';
import { CODEPAGES } from './codepages';

describe('Cyrillic code pages', () => {
  it('CP866 and CP1251 have 128 high-half entries and select the Epson table', () => {
    expect([...CODEPAGES.CP866.high]).toHaveLength(128);
    expect([...CODEPAGES.CP1251.high]).toHaveLength(128);
    expect(CODEPAGES.CP866.escposTable).toBe(17);
    expect(CODEPAGES.CP1251.escposTable).toBe(73);
  });

  it('encodes Russian and Uzbek Cyrillic as single bytes on CP866', () => {
    const w = new EscposWriter(resolveProfile({ codepage: 'CP866' }));
    w.text('Шашлык из баранины');
    w.text('Қовурма лағмон ҳам'); // Қ Ғ Ҳ are not in CP866: nearest letters
    const buf = w.finish();
    expect(buf.subarray(2, 5)).toEqual(Buffer.from([0x1b, 0x74, 17]));
    const { lines } = readJob(buf, 'CP866');
    expect(lines).toContain('Шашлык из баранины');
    expect(lines).toContain('Ковурма лагмон хам');
    expect(w.unsupported.size).toBe(0);
  });

  it('keeps Uzbek Latin apostrophe letters readable on any code page', () => {
    const w = new EscposWriter(resolveProfile({ codepage: 'CP858' }));
    w.text('Oʻzbek goʻsht, Gʻijduvon');
    const { lines } = readJob(w.finish(), 'CP858');
    expect(lines).toContain("O'zbek go'sht, G'ijduvon");
    expect(w.unsupported.size).toBe(0);
  });

  it('is accepted as a branch setting', () => {
    expect(resolveProfile({ codepage: 'CP866' }).codepage).toBe('CP866');
    expect(resolveProfile({ codepage: 'CP1251' }).codepage).toBe('CP1251');
  });
});
