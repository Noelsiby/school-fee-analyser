/**
 * new-school.js — creates mobile/schools/<id>/ for a new school's student app.
 *
 *   node scripts/new-school.js <id> <server address> <app id> [expo project id]
 *   node scripts/new-school.js sunrise https://portal.sunrise.in in.sunrise.app
 *
 * It reads the school's name and logo from its own website (the "School details" page), so the
 * admin types them only once. Then follow the printed checklist (app picture, Firebase, Expo).
 */
const fs = require('fs');
const path = require('path');

(async () => {
  const [id, server, appId, projectId] = process.argv.slice(2);
  if (!id || !server || !appId) throw new Error('Usage: node scripts/new-school.js <id> <server address> <app id> [expo project id]\n  e.g.  node scripts/new-school.js sunrise https://portal.sunrise.in in.sunrise.app');
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(id)) throw new Error('The id is lowercase letters, numbers and dashes, e.g. sunrise');
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(appId)) throw new Error('The app id looks like in.sunrise.app (lowercase, dots, no dashes)');
  const dir = path.join(__dirname, '..', 'schools', id);
  if (fs.existsSync(dir)) throw new Error(`schools/${id} already exists. Nothing was changed.`);
  const base = server.replace(/\/$/, '');

  const res = await fetch(`${base}/api/public/school`).catch(() => null);
  if (!res || !res.ok) throw new Error(`Could not read ${base}/api/public/school. Is the website running?`);
  const s = await res.json();
  if (s.unconfigured) console.log('! That school has not finished its setup guide yet, so its name is still "' + s.name + '". Run this again after it has.');

  fs.mkdirSync(dir, { recursive: true });
  const short = s.shortName || s.name;
  fs.writeFileSync(path.join(dir, 'school.json'), JSON.stringify({
    name: short, slug: id, scheme: id.replace(/-/g, ''), androidPackage: appId, iosBundleId: appId, apiUrl: base,
    easProjectId: projectId || 'PASTE-EXPO-PROJECT-ID-HERE',
    fallback: { name: s.name, shortName: short, place: (s.place || '').split(',')[0].trim() },
  }, null, 2) + '\n');

  const m = /^data:image\/png;base64,(.+)$/.exec(s.logo || '');
  if (m) {
    const png = Buffer.from(m[1], 'base64');
    for (const f of ['icon.png', 'splash-icon.png', 'android-icon-foreground.png', 'favicon.png']) fs.writeFileSync(path.join(dir, f), png);
  }

  console.log(`✓ Created mobile/schools/${id}/`);
  console.log(`\nStill to do for ${s.name}:`);
  console.log(m ? `  1. Replace the pictures in schools/${id}/ with proper ones: icon.png and android-icon-foreground.png should be 1024×1024. (The website's small logo was used for now.)`
    : `  1. Add the pictures to schools/${id}/: icon.png, splash-icon.png, android-icon-foreground.png (1024×1024) and favicon.png.`);
  console.log(`  2. Firebase (push notifications): create an Android app named ${appId} in the school's Firebase project and save its file as schools/${id}/google-services.json.`);
  console.log(`  3. Expo: create the project (npx eas init, with SCHOOL=${id}) and ${projectId ? 'check' : 'paste'} easProjectId in schools/${id}/school.json.`);
  console.log(`  4. Build:  SCHOOL=${id} npx eas build -p android --profile production`);
})().catch((e) => { console.error('✗', e.message); process.exitCode = 1; });
