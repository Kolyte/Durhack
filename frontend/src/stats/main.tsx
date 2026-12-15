import '@fontsource-variable/archivo/wdth.css'
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import '../components/siteShell.css';
import '../pricing/pricing.css';
import { StatsPage } from './StatsPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StatsPage />
  </StrictMode>,
);
