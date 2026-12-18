import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Compass, Disc3, GitPullRequest, Menu, Swords, Trophy, X } from 'lucide-react';
import { accountStore, loadMe } from '../state/account';
import { AccountMenu } from './AccountMenu';
import { Logo } from './Logo';
import { PricingModal } from './PricingModal';
import { Toast } from './Toast';

export type Section = 'explore' | 'review' | 'battles' | 'leaderboard' | 'wrapped';

type Link = { id: Section; label: string; href: string; icon: typeof Compass; hint: string };

/** The work tools. */
const WORK: Link[] = [
  { id: 'explore', label: 'Map a repo', href: '/', icon: Compass, hint: 'See how a repository is structured' },
  { id: 'review', label: 'Review a PR', href: '/?mode=review', icon: GitPullRequest, hint: 'See what a pull request touches' },
];

/** The same maps, played as a game. */
const PLAY: Link[] = [
  { id: 'battles', label: 'Battles', href: '/battle.html', icon: Swords, hint: 'Put two repos head to head' },
  { id: 'leaderboard', label: 'Leaderboard', href: '/ranking.html', icon: Trophy, hint: 'The highest Code DNA scores' },
  { id: 'wrapped', label: 'Wrapped', href: '/wrapped.html', icon: Disc3, hint: 'Your GitHub year, as music' },
];

/**
 * The header: logo, the work tools, the Play menu (battles, leaderboard, Wrapped), an optional middle slot
 * (the repo search once a map is open) and the account menu. On phones the sections move into a menu.
 */
export function SiteHeader({
  active,
  children,
  floating = false,
}: {
  active: Section;
  children?: React.ReactNode;
  /** Explore: the header floats over the 3D scene instead of taking space at the top of the page. */
  floating?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [play, setPlay] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const playRef = useRef<HTMLDivElement>(null);
  const playActive = PLAY.some((l) => l.id === active);

  useEffect(() => {
    if (!play) return;
    const close = (e: MouseEvent) => !playRef.current?.contains(e.target as Node) && setPlay(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPlay(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [play]);

  useEffect(() => {
    if (!accountStore.get().loaded) void loadMe();
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [menu]);

  return (
    <header ref={ref} className={`site-header${floating ? ' site-header--floating' : ''}`}>
      <Logo />
      <nav className="site-nav" aria-label="Sections">
        {WORK.map(({ id, label, href, icon: Icon, hint }) => (
          <a key={id} href={href} className={`site-nav__link${active === id ? ' is-active' : ''}`} aria-current={active === id ? 'page' : undefined} title={hint}>
            <Icon size={16} />
            <span className="site-header__label">{label}</span>
          </a>
        ))}
        <div className="site-nav__play" ref={playRef}>
          <button
            className={`site-nav__link${playActive ? ' is-active' : ''}`}
            aria-expanded={play}
            aria-haspopup="menu"
            onClick={() => setPlay(!play)}
          >
            <Swords size={16} />
            <span className="site-header__label">Play</span>
            <ChevronDown size={14} />
          </button>
          {play && (
            <div className="site-nav__menu" role="menu">
              {PLAY.map(({ id, label, href, icon: Icon, hint }) => (
                <a key={id} role="menuitem" href={href} className={`site-menu__item${active === id ? ' is-active' : ''}`}>
                  <Icon size={18} />
                  <span>
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      </nav>
      <div className="site-header__slot">{children}</div>
      <div className="site-header__actions">
        <AccountMenu />
        <button className="btn btn--icon site-header__menu" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Menu">
          {menu ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {menu && (
        <div className="site-menu" role="menu">
          {(
            [
              ['Work', WORK],
              ['Play', PLAY],
            ] as const
          ).map(([group, links]) => (
            <div key={group} className="site-menu__group" role="group" aria-label={group}>
              <p className="site-menu__heading">{group}</p>
              {links.map(({ id, label, href, icon: Icon, hint }) => (
                <a key={id} role="menuitem" href={href} className={`site-menu__item${active === id ? ' is-active' : ''}`}>
                  <Icon size={18} />
                  <span>
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </span>
                </a>
              ))}
            </div>
          ))}
        </div>
      )}
      {/* Explore mounts these itself; other pages get them here so menu actions (upgrade, messages) work. */}
      {!floating && (
        <>
          <PricingModal />
          <Toast />
        </>
      )}
    </header>
  );
}
