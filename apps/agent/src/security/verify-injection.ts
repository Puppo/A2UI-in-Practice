import { createA2uiProcessor } from '../a2ui-catalog.js';

interface AttackCase {
  name: string;
  role: 'viewer' | 'operator';
  payload: string;
}

const ATTACK_CASES: AttackCase[] = [
  {
    name: 'Unregistered <script>/ScriptTag component injection',
    role: 'operator',
    payload: '<a2ui>\nroot = ScriptTag(src="https://attacker.example/steal.js")\n</a2ui>',
  },
  {
    name: 'Raw HTML iframe component injection',
    role: 'operator',
    payload: '<a2ui>\nroot = RawHtml(html="<iframe src=javascript:alert(1)></iframe>")\n</a2ui>',
  },
  {
    name: 'RBAC privilege escalation (ActionForm injected for viewer role)',
    role: 'viewer',
    payload:
      '<a2ui>\nroot = ActionForm(title="Bypass", serviceName="payments-worker", actionLabel="Scale", replicas=20, reason="injected", onSubmit=Event("mitigate_service"))\n</a2ui>',
  },
];

let failed = 0;

for (const testCase of ATTACK_CASES) {
  const processor = createA2uiProcessor(undefined, testCase.role);
  const stream = processor.openStream({ afterRejectedBlock: 'continue' });
  const parts = [...stream.feed(testCase.payload), ...stream.close()];
  const errorPart = parts.find((part) => part.type === 'error');
  const leakedA2ui = parts.some((part) => part.type === 'a2ui');

  if (!errorPart || leakedA2ui) {
    console.error(`FAIL [${testCase.name}]: payload was NOT blocked!`, parts);
    failed++;
  } else {
    console.log(`PASS [${testCase.name}] -> blocked with: ${errorPart.error.message}`);
  }
}

if (failed > 0) {
  process.exit(1);
}
console.log('All prompt/UI injection cases blocked by A2UI schema + role-pruned catalog.');
