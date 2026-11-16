// Fails when the committed bundle in plugins/learning/dist/ differs from a fresh build.
import { execFileSync } from 'node:child_process';

execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
const status = execFileSync('git', ['status', '--porcelain', '--', 'plugins/learning/dist'], { encoding: 'utf8' });
if (status.trim()) {
  console.error('check-dist: plugins/learning/dist/ is stale. Run `npm run build` and commit the result.');
  console.error(status);
  process.exit(1);
}
console.log('check-dist: plugins/learning/dist/ matches the sources.');
