import {defineConfig} from 'vite';
import insights from './api/insights.mjs';

function localInsights({middlewares}) {
  middlewares.use('/api/insights', (req, res, next) => {
    if (req.url.split('?')[0] !== '/') return next();
    insights(req, res).catch(next);
  });
}

export default defineConfig({plugins: [{name: 'local-insights', configureServer: localInsights, configurePreviewServer: localInsights}]});
