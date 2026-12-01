import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bootstrapForge } from './bootstrap/forge';
import { App } from './App';
import './theme/global.css';

async function mount() {
  const { context } = await bootstrapForge();
  const initialTheme = context?.theme?.colorMode === 'dark' ? 'dark' : 'light';
  const siteUrl = context?.siteUrl ?? null;

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root element #root not found');
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App initialTheme={initialTheme} siteUrl={siteUrl} />
    </StrictMode>,
  );
}

void mount();
