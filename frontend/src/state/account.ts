import { apiFetch } from '../api/http';
import { createStore } from './store';
import { track } from './track';

/** What GET /api/me returns. */
export interface Me {
  signInAvailable: boolean;
  billingEnabled: boolean;
  priceLabel: string;
  /** May use Pro features (always true while billing isn't configured). */
  canUsePro: boolean;
  signedIn: boolean;
  login?: string;
  name?: string;
  avatarUrl?: string;
  pro?: boolean;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
  hasBillingAccount?: boolean;
  /** Private repositories connected (GitHub "repo" scope, kept in the session only). */
  privateRepos?: boolean;
  /** "app": private repos come from the Sonyx GitHub App (read-only, repos the person picks). */
  privateReposMode?: 'app' | 'oauth';
  /** Where "Connect private repos" goes (the App's install page, or GitHub sign-in with the repo scope). */
  privateConnectUrl?: string;
  /** Where to change which repos Sonyx may read, or remove its access, on GitHub. */
  privateManageUrl?: string;
  /** Sonyx Team is on sale (a per-seat Stripe price is set up). */
  teamEnabled?: boolean;
  teamPriceLabel?: string;
  /** Pro through a seat on someone's team. */
  teamSeat?: boolean;
  /** Pays for a team (can add teammates). */
  teamOwner?: boolean;
  /** May see the usage numbers (ADMIN_LOGINS). */
  admin?: boolean;
}

const SIGNED_OUT: Me = { signInAvailable: false, billingEnabled: false, priceLabel: '', canUsePro: true, signedIn: false };

export const accountStore = createStore<{
  me: Me;
  loaded: boolean;
  pricingOpen: boolean;
  toast: string | null;
  busy: boolean;
}>({ me: SIGNED_OUT, loaded: false, pricingOpen: false, toast: null, busy: false });

export async function loadMe(): Promise<Me> {
  try {
    const res = await apiFetch('/api/me');
    const me = res.ok ? ((await res.json()) as Me) : SIGNED_OUT;
    accountStore.set({ me, loaded: true });
    return me;
  } catch {
    accountStore.set({ loaded: true });
    return accountStore.get().me;
  }
}

const AFTER_LOGIN = 'sonyx.afterLogin';

/** What to reopen after coming back from GitHub sign-in. */
export type AfterLogin = 'upgrade' | 'shop' | 'wrapped' | 'private';

/** Full-page redirect to GitHub. `then` reopens the pricing dialog / shop / Wrapped when we come back. */
export function signIn(then?: AfterLogin) {
  // Without GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET on the server there is no sign-in page to go to.
  if (!accountStore.get().me.signInAvailable) {
    toast("Sign-in with GitHub isn't set up on this server yet.");
    return;
  }
  track('sign_in', then);
  try {
    if (then) localStorage.setItem(AFTER_LOGIN, then);
  } catch {
    /* private mode: just skip the follow-up */
  }
  window.location.href = '/oauth2/authorization/github';
}

/** Asks GitHub for access to private repositories (Pro). Pro is checked by the caller. */
export function connectPrivateRepos() {
  try {
    localStorage.setItem(AFTER_LOGIN, 'private');
  } catch {
    /* ignore */
  }
  window.location.href = accountStore.get().me.privateConnectUrl ?? '/oauth2/authorization/github?private=1';
}

export async function disconnectPrivateRepos() {
  await apiFetch('/api/github/private/disconnect', { method: 'POST' }).catch(() => undefined);
  await loadMe();
  toast(
    accountStore.get().me.privateReposMode === 'app'
      ? 'Private repos disconnected for this session. To remove Sonyx from your repos, use "Choose private repos" and uninstall it on GitHub.'
      : 'Private repos disconnected. You can also revoke access on GitHub: Settings → Applications.',
  );
}

export async function signOut() {
  await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  await loadMe();
  toast('Signed out');
}

export function openPricing() {
  track('pricing_view', 'modal');
  accountStore.set({ pricingOpen: true });
}

export function closePricing() {
  accountStore.set({ pricingOpen: false });
}

export function toast(message: string) {
  accountStore.set({ toast: message });
  window.setTimeout(() => {
    if (accountStore.get().toast === message) accountStore.set({ toast: null });
  }, 4500);
}

/** Starts Stripe Checkout (Stripe hosts the payment page): Pro, or Team with a number of seats. */
export async function upgrade(plan: 'pro' | 'team' = 'pro', seats = 3) {
  if (!accountStore.get().me.signedIn) return signIn('upgrade');
  accountStore.set({ busy: true });
  track('checkout_start', plan);
  try {
    const res = await apiFetch('/api/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(plan === 'team' ? { plan, seats } : {}),
    });
    const data = (await res.json().catch(() => ({}))) as { url?: string; message?: string; error?: string };
    if (res.status === 401) return signIn('upgrade');
    if (!res.ok || !data.url) throw new Error(data.message ?? 'Could not start checkout');
    window.location.href = data.url;
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Could not start checkout');
    accountStore.set({ busy: false });
  }
}

/** Opens the Stripe Customer Portal: change card, see invoices, cancel. */
export async function manageSubscription() {
  accountStore.set({ busy: true });
  try {
    const res = await apiFetch('/api/billing/portal', { method: 'POST' });
    const data = (await res.json().catch(() => ({}))) as { url?: string; message?: string };
    if (!res.ok || !data.url) throw new Error(data.message ?? 'Could not open billing');
    window.location.href = data.url;
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Could not open billing');
    accountStore.set({ busy: false });
  }
}

/**
 * On page load: fetch the account, then handle returns from GitHub sign-in and Stripe Checkout.
 * After a successful checkout the webhook may arrive a moment later, so poll briefly until Pro shows up.
 */
export async function initAccount(): Promise<string | null> {
  const me = await loadMe();
  const params = new URLSearchParams(window.location.search);
  const checkout = params.get('checkout');
  if (checkout) {
    const teamPlan = params.get('plan') === 'team';
    params.delete('checkout');
    params.delete('plan');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    if (checkout === 'cancelled') toast('Checkout cancelled: you have not been charged.');
    if (checkout === 'success') {
      toast('Payment received: activating Pro…');
      for (let i = 0; i < 10 && !accountStore.get().me.pro; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        await loadMe();
      }
      const team = teamPlan;
      toast(
        accountStore.get().me.pro
          ? team
            ? 'Welcome to Sonyx Team. Add your teammates on the pricing page.'
            : 'Welcome to Sonyx Pro'
          : 'Payment received. Pro will appear in a moment; refresh if not.',
      );
    }
  }
  let next: string | null = null;
  try {
    next = localStorage.getItem(AFTER_LOGIN);
    localStorage.removeItem(AFTER_LOGIN);
  } catch {
    /* ignore */
  }
  if (next === 'upgrade' && me.signedIn && !me.pro && me.billingEnabled) openPricing();
  if (next === 'private' && me.privateRepos) toast('Private repos connected. Open any of your private repos to hear it.');
  return me.signedIn ? next : null;
}
