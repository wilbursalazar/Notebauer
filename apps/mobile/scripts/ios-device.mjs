// Builds the iOS app, signs it with the Xcode team, and installs and opens it on the first
// connected iPhone or iPad. Run: npm run ios:device -w @notebauer/mobile  (team: NOTEBAUER_TEAM; device: NOTEBAUER_DEVICE)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const team = process.env.NOTEBAUER_TEAM ?? 'JYWCN7XCS7';
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options });
const scratch = mkdtempSync(path.join(tmpdir(), 'notebauer-ios-'));
try {
  run('xcrun', ['devicectl', 'list', 'devices', '--json-output', path.join(scratch, 'devices.json')], { stdio: 'ignore' });
  const devices = JSON.parse(readFileSync(path.join(scratch, 'devices.json'), 'utf8')).result.devices
    // Real devices only: devicectl also lists booted Simulators, and "iPad" matched one ("NB iPad Pro 11").
    .filter(device => device.hardwareProperties?.reality !== 'simulated')
    .filter(device => device.connectionProperties?.tunnelState === 'connected' || device.connectionProperties?.transportType === 'wired'
      // Paired over Wi-Fi: devicectl opens the connection itself (the device must be awake and unlocked).
      || (device.connectionProperties?.transportType === 'localNetwork' && device.connectionProperties?.pairingState === 'paired'));
  if (!devices.length) throw new Error('Connect (or pair over Wi-Fi) and unlock an iPhone or iPad, and tap Trust if asked.');
  // NOTEBAUER_DEVICE picks one by name or model when several are connected (e.g. "iPhone").
  const wanted = process.env.NOTEBAUER_DEVICE?.toLowerCase();
  const device = wanted ? devices.find(each => [each.deviceProperties?.name, each.hardwareProperties?.marketingName, each.hardwareProperties?.deviceType]
    .some(value => value?.toLowerCase().includes(wanted))) : devices[0];
  if (!device) throw new Error(`No connected device matches "${process.env.NOTEBAUER_DEVICE}".`);
  console.log(`Installing on ${device.deviceProperties?.name ?? device.identifier}`);
  // Building for this device (not "any iOS device") lets Xcode add it to the team's profile the first time.
  const udid = device.hardwareProperties?.udid;
  const derived = path.join(scratch, 'build');
  run('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug', '-destination', udid ? `platform=iOS,id=${udid}` : 'generic/platform=iOS',
    '-derivedDataPath', derived, '-allowProvisioningUpdates', `DEVELOPMENT_TEAM=${team}`, '-quiet', 'build']);
  const app = path.join(derived, 'Build', 'Products', 'Debug-iphoneos', 'App.app');
  run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', device.identifier, app]);
  run('xcrun', ['devicectl', 'device', 'process', 'launch', '--device', device.identifier, 'com.notebauer.universal.preview']);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
