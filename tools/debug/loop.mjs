const { startSen, sleep } = await import('../../tests/e2e/harness.js');
const { Sen } = await import('../../web/js/sen.js');
import { writeFileSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const extra = process.env.VARIANT === 'unicast' ? '\n    busConfig: {multicastDisabled: true}' : '';
const make = (from, name) => { const to = `${process.env.LOGS}/${name}.yaml`; writeFileSync(to, readFileSync(from, 'utf8').replace(/# (- name: ether)\r?\n  # (  group: 5)/, '$1\n  $2').replace(/(- name: ether\r?\n +group: \d)/, `$1${extra}`)); return to; };
const F = make((process.env.APP ?? '.') + '/config/fleet.yaml', 'fleet'), G = make('.' + '/tests/guests/guests.yaml', 'guests'), I = make('.' + '/tests/guests/iris.yaml', 'iris');

const plain = { fov: null, clip: null, mirror: 'none', sensorObject: '' }, level = { position: { x: -30, y: 0, z: 5 }, orientation: { yaw: 0, pitch: 0, roll: 0 } };
const end = Date.now() + Number(process.argv[2]) * 1000; let n = 0, bad = 0;
while (Date.now() < end) {
  const go = [() => startSen(F), () => startSen(G), () => startSen(I)], apart = process.env.VARIANT === 'stagger';
  const run = [];
  if (apart) for (const start of go) { run.push(await start()); await sleep(2); }
  else run.push(...await Promise.all(go.map(start => start())));
  const [sen, guests, iris] = run;
  if (process.env.VARIANT === 'late') await sleep(3);
  const wait = [0, 100, 300, 800][n % 4]; await sleep(wait / 1000);
  const views = new Map(), seen = new Set(); let why = '';
  const fleet = await sen.connect(); await fleet.watchCameras();
  const there = await new Sen(iris.socket).open();
  await there.watch('e', 'SELECT * FROM ig.result', { properties: ['spatial'], added: x => seen.add(x), removed: x => seen.delete(x) });
  await there.watch('v', 'SELECT * FROM ig.env', { added: x => views.set(x, 1), removed: x => views.delete(x) });
  try { why = 'start'; await fleet.until(() => fleet.aircraft.size === 5 && fleet.contacts.size === 6 && fleet.iris && seen.has('viper1') && seen.has('rafale'), 12);
    why = 'camera'; await fleet.setCamera({ name: 'behind', ...plain, kind: { type: 'fleet.AttachedCamera', value: { entity: 'viper1', situation: level } } });
    await fleet.until(() => views.size > 0 && fleet.feedback.get('behind'), 6); why = '';
  } catch { ++bad; console.log('BAD', n, why, { aircraft: fleet.aircraft.size, contacts: fleet.contacts.size, iris: !!fleet.iris, seen: seen.size, views: views.size, feedback: fleet.feedback.size }); writeFileSync(`${process.env.LOGS}/bad${n}.log`, [sen, guests, iris].map(p => p.output).join('\n======\n') + (process.platform === 'win32' ? execSync('netsh int ipv4 show joins & netstat -ano -p udp & tasklist | findstr /i "sen cli_run"', { shell: 'cmd.exe' }) : '')); }
  ++n; fleet.close(); there.close(); const l = console.log; console.log = () => {}; await Promise.all([sen.stop(), guests.stop(), iris.stop()]); console.log = l;
}
console.log({ n, bad });
