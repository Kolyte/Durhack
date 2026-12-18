import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Download, Link2, Printer, X } from 'lucide-react';
import { toast } from '../state/account';

const INK = '#0c2340';
const PAPER = '#ffffff';

/** File-name-safe version of a repo or label ("facebook/react" → "facebook-react"). */
export const fileSlug = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'sonyx';

function download(href: string, name: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Wraps text onto at most `maxLines` lines that fit `width`, ending with an ellipsis if it had to cut. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= width) line = next;
    else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s+\S*$/, '')}…`;
    return kept;
  }
  return lines;
}

/**
 * A printable card: the QR code, what it opens, and the address, laid out like a drawing sheet.
 * For office walls, conference booths and the end of a slide deck.
 */
export async function renderCard(url: string, title: string, subtitle: string): Promise<string> {
  const W = 1200;
  const H = 1500;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  await document.fonts?.ready;

  ctx.fillStyle = '#12345a';
  ctx.fillRect(0, 0, W, H);
  // Drafting grid.
  ctx.strokeStyle = 'rgba(143,179,217,0.12)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) (ctx.beginPath(), ctx.moveTo(x + 0.5, 0), ctx.lineTo(x + 0.5, H), ctx.stroke());
  for (let y = 0; y <= H; y += 40) (ctx.beginPath(), ctx.moveTo(0, y + 0.5), ctx.lineTo(W, y + 0.5), ctx.stroke());

  // Sheet border.
  ctx.strokeStyle = '#cfe3f2';
  ctx.lineWidth = 4;
  ctx.strokeRect(60, 60, W - 120, H - 120);

  // QR on white, with its quiet zone, so any phone camera reads it.
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, url, { errorCorrectionLevel: 'M', margin: 2, width: 760, color: { dark: INK, light: PAPER } });
  ctx.drawImage(qr, (W - 760) / 2, 140);

  // Title block under the code.
  const top = 980;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(60, top);
  ctx.lineTo(W - 60, top);
  ctx.stroke();

  ctx.fillStyle = '#eef3f8';
  ctx.font = '800 68px Overpass, sans-serif';
  const titleLines = wrap(ctx, title, W - 200, 2);
  titleLines.forEach((l, i) => ctx.fillText(l, 100, top + 100 + i * 78));

  const y = top + 100 + titleLines.length * 78;
  ctx.fillStyle = '#a9bdd3';
  ctx.font = '400 38px Overpass, sans-serif';
  wrap(ctx, subtitle, W - 200, 2).forEach((l, i) => ctx.fillText(l, 100, y + 10 + i * 50));

  ctx.font = '400 30px "Overpass Mono", monospace';
  ctx.fillStyle = '#cfe3f2';
  ctx.fillText(url.replace(/^https?:\/\//, ''), 100, H - 110);

  // Wordmark: the plan-view block and the name.
  ctx.fillStyle = '#eef3f8';
  ctx.font = '800 40px Overpass, sans-serif';
  const word = 'Sonyx';
  const ww = ctx.measureText(word).width;
  ctx.fillText(word, W - 100 - ww, H - 110);
  const bx = W - 100 - ww - 56;
  ctx.strokeStyle = '#eef3f8';
  ctx.lineWidth = 3;
  ctx.strokeRect(bx, H - 146, 40, 40);
  ctx.fillRect(bx + 7, H - 139, 12, 16);
  ctx.fillStyle = '#ff8a3d';
  ctx.fillRect(bx + 23, H - 126, 10, 13);

  return canvas.toDataURL('image/png');
}

/**
 * A QR code that opens a map on a phone: the repo's 3D city, a pull request review, or a battle.
 * Download the bare code (PNG or SVG) or a printable card.
 */
export function QrDialog({
  url,
  title,
  subtitle,
  onClose,
}: {
  url: string;
  /** What the code opens, e.g. "facebook/react". */
  title: string;
  /** One line under the title on the printable card. */
  subtitle: string;
  onClose: () => void;
}) {
  const [svg, setSvg] = useState('');

  useEffect(() => {
    let alive = true;
    void QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: INK, light: PAPER } }).then(
      (s) => alive && setSvg(s),
    );
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => {
      alive = false;
      window.removeEventListener('keydown', esc);
    };
  }, [url, onClose]);

  const name = fileSlug(title);
  const png = async () => download(await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 1024, color: { dark: INK, light: PAPER } }), `${name}-qr.png`);
  const svgFile = () => download(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, `${name}-qr.svg`);
  const card = async () => download(await renderCard(url, title, subtitle), `${name}-card.png`);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch {
      toast("Couldn't copy: your browser blocked the clipboard");
    }
  };

  // Rendered at the page root, so panels with their own stacking order can't sit above the backdrop.
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="qr-title" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal__card panel qr">
        <button className="btn btn--icon modal__close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <h2 className="modal__title" id="qr-title">
          Scan to open on a phone
        </h2>
        <p className="modal__lead">
          Opens <strong>{title}</strong> in 3D. Print it for a wall, a booth or the last slide of a talk.
        </p>
        <div className="qr__code" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="qr__url">{url.replace(/^https?:\/\//, '')}</p>
        <div className="qr__actions">
          <button className="btn btn--primary btn--sm" onClick={() => void card()}>
            <Printer size={14} /> Printable card
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => void png()}>
            <Download size={14} /> PNG
          </button>
          <button className="btn btn--ghost btn--sm" onClick={svgFile} disabled={!svg}>
            <Download size={14} /> SVG
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => void copy()}>
            <Link2 size={14} /> Copy link
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
