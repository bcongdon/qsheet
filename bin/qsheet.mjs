#!/usr/bin/env node
// Everything else is TypeScript, which Node runs as it is. This file is JavaScript so that it can say so when Node
// is too old to.
import module from 'node:module';

try {
  if (!process.features.typescript)
    throw new Error(`qsheet needs Node 22.18 or newer; this is ${process.version}.`);
  module.enableCompileCache(); // or stripping the types would add 40 ms to every command
  const { main } = await import('../cli/commands.ts');
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
