import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bootstrapForge } from './bootstrap/forge';
import { App } from './App';
import './theme/global.css';

async function mount() {
  const { context, history } = await bootstrapForge();
  const initialTheme = context?.theme?.colorMode === 'dark' ? 'dark' : 'light';
  const siteUrl = context?.siteUrl ?? null;
  const accountId = context?.accountId ?? null;
  const issueKey =
    typeof context?.extension?.issue?.key === 'string' && context.extension.issue.key.trim()
      ? context.extension.issue.key.trim()
      : null;

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root element #root not found');
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App
        initialTheme={initialTheme}
        siteUrl={siteUrl}
        accountId={accountId}
        forgeHistory={issueKey ? null : history}
        initialEntries={issueKey ? [`/changes/${encodeURIComponent(issueKey)}`] : undefined}
      />
    </StrictMode>,
  );
}

void mount();
