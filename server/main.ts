import { buildApp } from './app.ts';
import { config } from './core.ts';

const settings=config();
const app=await buildApp(settings);
for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>void app.close());
await app.listen({port:settings.port,host:settings.host});
