import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './styles.css';
import { GameDevHostApp } from './host-app';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <GameDevHostApp />
    </StrictMode>,
  );
}
