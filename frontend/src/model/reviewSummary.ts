import type { SuggestedReviewer } from './codeowners';
import type { PullRequest, ReviewImpact } from './review';
import type { ReviewBrief } from './reviewBrief';

const RISK_LABEL = { low: 'Low', medium: 'Medium', high: 'High' } as const;
const MAX_LISTED = 15;

export function minutesLabel([lo, hi]: [number, number]): string {
  return lo === hi ? `about ${lo} min` : `${lo} to ${hi} min`;
}

/** A Markdown review brief to paste into the pull request or the team chat. */
export function reviewSummaryMarkdown(
  pr: PullRequest,
  impact: ReviewImpact,
  brief: ReviewBrief,
  reviewers: SuggestedReviewer[],
  link: string,
): string {
  const hot = new Set(impact.files.filter((f) => f.hotspot).map((f) => f.path));
  const out: string[] = [];
  out.push(`### Review brief: #${pr.number} ${pr.title}`.trim());
  out.push('');
  out.push(
    `**Risk: ${RISK_LABEL[brief.risk]}** · ${minutesLabel(brief.minutes)} review · ${brief.lines.toLocaleString('en')} changed lines (${brief.size})` +
      ` · ${impact.impacted.size} files depend on the changes, across ${impact.groupsTouched} folders`,
  );
  if (brief.generatedLines > 0) out.push(`_${brief.generatedLines.toLocaleString('en')} lines in lockfiles and generated files not counted._`);
  out.push('');
  out.push('**Why**');
  brief.reasons.forEach((r) => out.push(`- ${r}`));

  out.push('');
  out.push('**Suggested reading order** (what the rest builds on comes first)');
  brief.readingOrder.slice(0, MAX_LISTED).forEach((p, i) => out.push(`${i + 1}. \`${p}\`${hot.has(p) ? ' (hotspot)' : ''}`));
  if (brief.readingOrder.length > MAX_LISTED) out.push(`…and ${brief.readingOrder.length - MAX_LISTED} more`);

  if (brief.suggestSplit) {
    out.push('');
    out.push(`**Could be split into ${brief.parts.length} smaller PRs**`);
    brief.parts.slice(0, 8).forEach((p) => out.push(`- \`${p.label}\`: ${p.paths.length} files, ${p.lines} lines`));
  }

  if (reviewers.length > 0) {
    out.push('');
    out.push(
      `**Suggested reviewers:** ${reviewers
        .slice(0, 6)
        .map((r) =>
          r.changed > 0
            ? `${r.owner} (owns ${r.changed} changed ${r.changed === 1 ? 'file' : 'files'})`
            : `${r.owner} (owns ${r.affected} affected ${r.affected === 1 ? 'file' : 'files'})`,
        )
        .join(', ')}`,
    );
  }

  out.push('');
  out.push(`[Open the review map](${link})`);
  return out.join('\n');
}
