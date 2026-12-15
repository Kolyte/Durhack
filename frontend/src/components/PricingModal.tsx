import { X } from 'lucide-react';
import { useEffect } from 'react';
import { accountStore, closePricing } from '../state/account';
import { useStore } from '../state/store';
import { Plans } from './Plans';


/** Free vs Pro, with the upgrade action. Payments run on Stripe Checkout (Stripe hosts the card form). */
export function PricingModal() {
  const { pricingOpen } = useStore(accountStore);

  useEffect(() => {
    if (!pricingOpen) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closePricing();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [pricingOpen]);

  if (!pricingOpen) return null;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="pricing-title" onMouseDown={(e) => e.target === e.currentTarget && closePricing()}>
      <div className="modal__card panel">
        <button className="btn btn--icon modal__close" onClick={closePricing} aria-label="Close">
          <X size={18} />
        </button>
        <h2 id="pricing-title" className="modal__title">
          Plans
        </h2>
        <p className="modal__lead">Free is the whole city. Pro and Team are for people who share it, ship with it and use it on private code.</p>
        <Plans />
        <p className="modal__fine">Payments by Stripe. Cancel any time from Manage billing. <a href="/pricing.html">Compare plans in detail</a></p>
      </div>
    </div>
  );
}
