import React from 'react';
import { createRoot } from 'react-dom/client';
import { WizardApp } from './WizardApp';
import './wizard.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WizardApp />
  </React.StrictMode>,
);
