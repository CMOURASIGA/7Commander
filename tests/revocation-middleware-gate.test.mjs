import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('server-to-server revocation POST bypasses only local-session middleware', () => {
  const middleware = read('middleware.ts');
  const endpoint = read('app/api/integrations/7service/revocation/route.ts');
  assert.match(middleware, /const signedRevocationRoute =\s*\(request\.nextUrl\.pathname==="\/api\/integrations\/7service\/revocation" \|\|\s*request\.nextUrl\.pathname==="\/api\/integrations\/7service\/account-status"\) &&\s*request\.method==="POST"/);
  assert.match(middleware, /publicPage\(request\.nextUrl\.pathname\)\|\|authBootstrapRoute\|\|signedRevocationRoute/);
  assert.match(endpoint, /timingSafeEqual/);
  assert.match(endpoint, /createHmac\('sha256', secret\)/);
  assert.match(endpoint, /\.eq\('status', 'ACTIVE'\)/);
  assert.match(endpoint, /!\['SUSPEND','RESTORE'\]\.includes\(String\(data\.operation\)\)/);
  assert.match(endpoint, /CHECK_REGRANT/);
  assert.match(endpoint, /expected\[code\] !== current\.data\.role/);
  assert.match(endpoint, /No recorded central suspension to restore/);
  const account=read('app/api/integrations/7service/account-status/route.ts');
  assert.match(account,/timingSafeEqual/);
  assert.match(account,/CHECK_ACCOUNTS/);
  assert.doesNotMatch(account.replace(/createHmac\('sha256', secret\)\.update\([^\n]*?\)\.digest\(\)/g,''),/\.(?:update|insert|delete|upsert|rpc)\(/);
  assert.match(endpoint, /data\.productCode !== 'COMMANDER7'/);
});
