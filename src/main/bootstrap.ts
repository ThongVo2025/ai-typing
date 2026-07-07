import { app } from 'electron';
import path from 'node:path';

// productName is "AI Typing" (display), but userData stays where v1.0 wrote it.
app.setPath('userData', path.join(app.getPath('appData'), 'ai-typing'));
