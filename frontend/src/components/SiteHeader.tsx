import { useEffect, useRef, useState } from 'react';
import { Compass, GitPullRequest, Menu, X } from 'lucide-react';
import { accountStore, loadMe } from '../state/account';
import { AccountMenu } from './AccountMenu';
import { Logo } from './Logo';
import { PricingModal } from './PricingModal';
import { Toast } from './Toast';

export type Section = 'explore' | 'review';

const LINKS: { id: Section; label: string; href: string; icon: typeof Compass; hint: string }[] = [
  { id: 'explore', label: 'Map a repo', href: '/', icon: Compass, hint: 'See how a repository is structured' },
  { id: 'review', label: 'Review a PR', href: '/?mode=review', icon: GitPullRequest, hint: 'See what a pull request touches' },
];

/**
 * The header: logo, the sections, an optional middle slot (the repo search once a map is open)
 * and the account menu. On phones the sections move into a menu.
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
  const ref = useRef<HTMLElement>(null);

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
        {LINKS.map(({ id, label, href, icon: Icon, hint }) => (
          <a key={id} href={href} className={`site-nav__link${active === id ? ' is-active' : ''}`} aria-current={active === id ? 'page' : undefined} title={hint}>
            <Icon size={16} />
            <span className="site-header__label">{label}</span>
          </a>
        ))}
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
          {LINKS.map(({ id, label, href, icon: Icon, hint }) => (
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
