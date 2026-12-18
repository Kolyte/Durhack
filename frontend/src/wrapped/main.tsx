import '@fontsource/overpass/400.css';
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass-mono/400.css';
import '@fontsource/overpass-mono/600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './wrapped.css';
import { WrappedPage } from './WrappedPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WrappedPage />
  </StrictMode>,
);
