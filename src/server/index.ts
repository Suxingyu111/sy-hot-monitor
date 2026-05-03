import { createApp } from './app.js';
import { getServerConfig } from './config/env.js';

const config = getServerConfig();
const app = createApp();

app.listen(config.port, '127.0.0.1', () => {
  console.log(`sy-hot-monitor api listening on http://127.0.0.1:${config.port}`);
});
