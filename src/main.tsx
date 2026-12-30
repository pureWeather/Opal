import { createRoot } from 'react-dom/client';
import './styles/fonts.css';
import App from './App';
import './styles/tokens.css';
import './styles/global.css';
import './styles/motion-controls.css';
import './styles/shared-player.css';

const root = document.getElementById('root');
if (!root) throw new Error('无法打开主窗口');
createRoot(root).render(<App />);
