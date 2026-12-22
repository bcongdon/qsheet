#!/usr/bin/env node
import { main } from '../cli/commands.mjs';
try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
