import '@fontsource-variable/archivo/wdth.css'
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './battle.css';
import { BattlePage } from './BattlePage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BattlePage />
  </StrictMode>,
);
