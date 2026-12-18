import { Code2, Lock, QrCode, Share2, Tag } from 'lucide-react';
import { useState } from 'react';
import { QrDialog } from './QrDialog';
import { toast } from '../state/account';

/** Share a repo's map with teammates (with a rich link preview), embed it in docs, or add a README badge. */
export function ShareBar({ repoName, score, privateRepo = false }: { repoName: string; score: number; privateRepo?: boolean }) {
  const [badgeOpen, setBadgeOpen] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const origin = window.location.origin;
  const link = `${origin}/r/${repoName}`;
  const badge = `[![Architecture map on Sonyx](${origin}/badge/${repoName}.svg)](${link})`;
  const embed = `<iframe src="${origin}/?repo=${repoName}&embed=1" width="720" height="420" style="border:0;border-radius:12px" allow="autoplay; fullscreen" loading="lazy" title="${repoName} on Sonyx"></iframe>`;

  if (privateRepo) {
    return (
      <div className="sharebar">
        <p className="note sharebar__private"><Lock size={13} /> Private repo: public share links, badges and embeds are off.</p>
      </div>
    );
  }

  const share = async () => {
    const text = `Architecture map of ${repoName} (Code DNA ${score.toFixed(0)}): modules, dependencies and hotspots.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${repoName} on Sonyx`, text, url: link });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${link}`);
      toast('Link copied: paste it anywhere for a preview card');
    } catch {
      /* cancelled */
    }
  };
  const copyBadge = async () => {
    try {
      await navigator.clipboard.writeText(badge);
      toast('Badge copied: paste it into your README');
    } catch {
      toast('Select the text and copy it');
    }
  };

  return (
    <div className="sharebar">
      <button className="btn btn--primary btn--sm" onClick={() => void share()}>
        <Share2 size={14} /> Share
      </button>
      <button className="btn btn--ghost btn--sm" onClick={() => setQrOpen(true)}>
        <QrCode size={14} /> QR code
      </button>
      {qrOpen && (
        <QrDialog
          url={link}
          title={repoName}
          subtitle="Scan to walk around this codebase as a 3D city."
          onClose={() => setQrOpen(false)}
        />
      )}
      <button className="btn btn--ghost btn--sm" onClick={() => (setEmbedOpen(!embedOpen), setBadgeOpen(false))} aria-expanded={embedOpen}>
        <Code2 size={14} /> Embed
      </button>
      <button className="btn btn--ghost btn--sm" onClick={() => (setBadgeOpen(!badgeOpen), setEmbedOpen(false))} aria-expanded={badgeOpen}>
        <Tag size={14} /> README badge
      </button>
      {embedOpen && (
        <div className="sharebar__badge">
          <textarea readOnly value={embed} rows={4} onFocus={(e) => e.currentTarget.select()} aria-label="Embed code" />
          <button
            className="btn btn--accent btn--sm"
            onClick={() =>
              void navigator.clipboard
                .writeText(embed)
                .then(() => toast('Embed code copied: paste it into your docs or blog'))
                .catch(() => toast('Select the text and copy it'))
            }
          >
            Copy embed code
          </button>
          <p className="note">A live, interactive map for your README, wiki or onboarding docs.</p>
        </div>
      )}
      {badgeOpen && (
        <div className="sharebar__badge">
          <img src={`/badge/${repoName}.svg`} alt="Sonyx badge preview" height={20} />
          <textarea readOnly value={badge} rows={3} onFocus={(e) => e.currentTarget.select()} aria-label="Badge Markdown" />
          <button className="btn btn--accent btn--sm" onClick={() => void copyBadge()}>
            Copy Markdown
          </button>
          <p className="note">Shows the Code DNA score and links teammates straight to the map.</p>
        </div>
      )}
    </div>
  );
}
