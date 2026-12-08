import fs from 'node:fs';

try {
  const esbuild = await import('esbuild');
  await esbuild.build({
    entryPoints: ['server/vercelApp.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    outfile: 'api/index.mjs',
  });
  console.log('Bundle API de Vercel generado en api/index.mjs.');
} catch (err) {
  if (fs.existsSync('api/index.mjs')) {
    console.log('Usando api/index.mjs precompilado.');
  } else {
    throw err;
  }
}
