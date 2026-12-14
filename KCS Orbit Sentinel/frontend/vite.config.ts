import {createHash} from 'node:crypto';
import {mandatoryUpdatePlugin} from './client-runtime/vite.mjs';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
const base=process.env.ASSET_WEB_BASE||'/assets/';
const version=process.env.VITE_ASSET_VERSION||'0.1.0-staging-20261212';
const pdfEngine=createHash('sha256').update(fs.readFileSync('public/vendor/pdf.js')).update(fs.readFileSync('public/vendor/pdf.worker.js')).digest('hex').slice(0,20);
if(!/^\/[a-z0-9_/-]*\/$/.test(base)||!/^[-a-zA-Z0-9._]+$/.test(version))throw Error('Invalid asset release base or version');
export default defineConfig({
 base,define:{'import.meta.env.VITE_PDF_ENGINE_ID':JSON.stringify(pdfEngine)},plugins:[react(),mandatoryUpdatePlugin("KCS_ASSET_SENTINEL"),{name:'asset-pwa-release',writeBundle(options){
  const out=options.dir||'dist',manifest=JSON.parse(fs.readFileSync(path.join(out,'manifest.webmanifest'),'utf8'));
  Object.assign(manifest,{id:base,start_url:base,scope:base});
  fs.writeFileSync(path.join(out,'manifest.webmanifest'),JSON.stringify(manifest));
  const sw=fs.readFileSync(path.join(out,'sw.js'),'utf8').replace("BASE='/assets/'","BASE="+JSON.stringify(base)).replace("'kcs-asset-sentinel-0.1.0-20261212'",JSON.stringify('kcs-asset-sentinel-'+version)).replace("'kcs-asset-pdf-engine-v1'",JSON.stringify('kcs-asset-pdf-'+pdfEngine));
  fs.writeFileSync(path.join(out,'sw.js'),sw);

 }}],build:{target:'es2022',sourcemap:false}
});
