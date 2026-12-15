import '@fontsource-variable/archivo/wdth.css'
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import '../deck.css';
import '../components/siteShell.css';
import './pricing.css';
import { PricingPage } from './PricingPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PricingPage />
  </StrictMode>,
);
