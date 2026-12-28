import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initSystemThemeListener } from './lib/theme.ts';

initSystemThemeListener();

createRoot(document.getElementById('root')!).render(<App />);
