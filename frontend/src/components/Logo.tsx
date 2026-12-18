/** Sonyx mark: a city block in plan view, four plots with one marked, like a changed file on a site plan. */
export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="logo-mark">
      <rect x="1" y="1" width="30" height="30" fill="none" stroke="var(--text)" strokeWidth="2" />
      <rect x="6" y="6" width="9" height="12" fill="var(--text)" />
      <rect x="18" y="6" width="8" height="7" fill="var(--text)" />
      <rect x="18" y="16" width="8" height="10" fill="var(--accent)" />
      <rect x="6" y="21" width="9" height="5" fill="var(--text)" />
    </svg>
  );
}

export function Logo() {
  return (
    <a className="logo" href="/" aria-label="Sonyx home">
      <LogoMark />
      <span className="logo__word">Sonyx</span>
    </a>
  );
}
