import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
const base=process.env.ASSET_WEB_BASE||'/assets/';
const version=process.env.VITE_ASSET_VERSION||'0.1.0-staging-20261212';
if(!/^\/[a-z0-9_/-]*\/$/.test(base)||!/^[-a-zA-Z0-9._]+$/.test(version))throw Error('Invalid asset release base or version');
export default defineConfig({
 base,plugins:[react(),{name:'asset-pwa-release',writeBundle(options){
  const out=options.dir||'dist',manifest=JSON.parse(fs.readFileSync(path.join(out,'manifest.webmanifest'),'utf8'));
  Object.assign(manifest,{id:base,start_url:base,scope:base});
  fs.writeFileSync(path.join(out,'manifest.webmanifest'),JSON.stringify(manifest));
  const sw=fs.readFileSync(path.join(out,'sw.js'),'utf8').replace("BASE='/assets/'","BASE="+JSON.stringify(base)).replace("'kcs-asset-sentinel-0.1.0-20261212'",JSON.stringify('kcs-asset-sentinel-'+version));
  fs.writeFileSync(path.join(out,'sw.js'),sw);
  fs.writeFileSync(path.join(out,'app-version.json'),JSON.stringify({version}));
 }}],build:{target:'es2022',sourcemap:false}
});
