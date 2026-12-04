import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

// Temporary development entry point. Resolve the package's public exports,
// not its source files. Replace with a reviewed immutable Git dependency
// once the provider has committed its compiled distribution.
const root=process.env.TG_GATEWAY_DIR;
if(!root) throw Error('Set TG_GATEWAY_DIR to the locally built Gateway package');
const manifest=resolve(root,'package.json');
const pkg=JSON.parse(readFileSync(manifest,'utf8'));
if(pkg.name!=='@nuxt-layers/temporal-gateway')throw Error('Unexpected Gateway package');
const require=createRequire(manifest);
export const {Gateway,resourceReference}=await import(pathToFileURL(require.resolve(pkg.name)).href);
export const {desktopProvider,DesktopWorker}=await import(pathToFileURL(require.resolve(pkg.name+'/temporal')).href);
