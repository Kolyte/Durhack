import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import { fileSlug } from '../QrDialog';

describe('QR codes', () => {
  it('encodes the map link', async () => {
    const svg = await QRCode.toString('https://sonyx.dev/r/facebook/react', { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox');
  });

  it('names downloads after what they open', () => {
    expect(fileSlug('facebook/react')).toBe('facebook-react');
    expect(fileSlug('acme/orders #482')).toBe('acme-orders-482');
    expect(fileSlug('react vs vue')).toBe('react-vs-vue');
    expect(fileSlug('///')).toBe('sonyx');
  });
});
